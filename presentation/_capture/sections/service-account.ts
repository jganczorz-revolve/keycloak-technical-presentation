import type { Browser, Page } from "playwright";
import { URLS, USERS, keycloakLogin, newContext, redact, saveState, shot } from "../lib.ts";

const DIR = "service-account";

// express-client's secret from docker-compose.yml / realms/demo-realm.json (local demo stack only).
const EXPRESS_CLIENT = { client_id: "express-client", client_secret: "express-client-secret" };

/**
 * Calls an Express endpoint in the browser and shows the response pretty-printed, with the
 * request line on top (headless Chrome's JSON viewer has no working pretty-print toggle).
 * With `token`, the request carries `Authorization: Bearer <token>`; `label` says where it came from.
 */
async function json(page: Page, path: string, name: string, auth?: { token: string; label: string }) {
  await page.setViewportSize({ width: 1280, height: 120 }); // fullPage then hugs the content
  await page.setExtraHTTPHeaders(auth ? { Authorization: `Bearer ${auth.token}` } : {});
  const res = await page.goto(`${URLS.express}${path}`);
  await page.setExtraHTTPHeaders({});
  const body = (await res?.text()) ?? "";
  let pretty = body;
  try { pretty = JSON.stringify(JSON.parse(body), null, 2); } catch { /* not JSON */ }
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const authLine = auth
    ? `<div style="color:#5f6368;margin-top:4px">Authorization: Bearer ${esc(redact(auth.token, 20))}
       <span style="color:#1a73e8">← ${esc(auth.label)}</span></div>`
    : `<div style="color:#5f6368;margin-top:4px">(no Authorization header)</div>`;
  await page.setContent(`<!doctype html><body style="margin:0;font:13px Menlo,monospace">
    <div style="background:#f1f3f4;border-bottom:1px solid #dadce0;padding:8px 12px">
      <b>GET</b> ${esc(decodeURIComponent(`${URLS.express}${path}`))}
      <span style="float:right;color:${res?.ok() ? "#188038" : "#d93025"}">HTTP ${res?.status()}</span>
      ${authLine}</div>
    <pre style="margin:0;padding:12px;white-space:pre-wrap">${esc(pretty)}</pre></body>`);
  await shot(page, DIR, name, { fullPage: true });
  return { status: res?.status(), body: JSON.parse(body || "{}") as Record<string, unknown> };
}

/** A client_credentials token from the public URL, exactly what `curl` in the docs does. */
async function clientCredentialsToken(): Promise<string> {
  const res = await fetch(`${URLS.realm}/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "client_credentials", ...EXPRESS_CLIENT }),
  });
  return ((await res.json()) as { access_token: string }).access_token;
}

/** Flips one character in the signature part, so the JWT no longer verifies. */
function tamper(jwt: string): string {
  const [h, p, s] = jwt.split(".");
  const i = Math.floor(s.length / 2);
  return [h, p, s.slice(0, i) + (s[i] === "A" ? "B" : "A") + s.slice(i + 1)].join(".");
}

export async function serviceAccount(browser: Browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();

  // Service-account token (client_credentials), validated locally: shows its claims.
  const sa = { token: await clientCredentialsToken(), label: "client_credentials token (express-client)" };
  const p1 = await json(page, "/protected/jwks", "01-protected-token", sa);

  // Admin API through the users-sorted extension (Express uses its own cached token).
  const p2 = await json(page, "/protected/users?sort=-createdTimestamp&briefRepresentation=true", "04-users-newest-first");
  const p3 = await json(page, "/protected/users?sort=lastName,firstName&q=institution:%22Institution%20B%22&briefRepresentation=true", "05-users-filtered-sorted");
  const p4 = await json(page, "/protected/users/count", "06-users-count");
  const p5 = await json(page, "/protected/users?sort=bogus", "07-users-bad-sort");

  // Token validation: a real user's token from the PWA, checked both ways.
  const pwaCtx = await newContext(browser);
  const pwa = await pwaCtx.newPage();
  await pwa.goto(URLS.pwa);
  await pwa.getByRole("button", { name: "Log in" }).click();
  await keycloakLogin(pwa, USERS.user);
  await pwa.getByText("Welcome,").waitFor();
  const userToken = await pwa.evaluate(() => {
    const key = Object.keys(sessionStorage).find((k) => k.startsWith("oidc.user:"))!;
    return (JSON.parse(sessionStorage.getItem(key)!) as { access_token: string }).access_token;
  });
  const user = { token: userToken, label: "user@demo.com's access token from the PWA" };

  const v1 = await json(page, "/protected", "08-protected-introspection", user);
  const v2 = await json(page, "/protected/jwks", "09-protected-jwks", user); // JWKS already cached by step 01
  const v3 = await json(page, "/protected/jwks", "10-no-token-401");
  const v4 = await json(page, "/protected/jwks", "13-tampered-jwks", { token: tamper(userToken), label: "same token, one signature character changed" });
  const v5 = await json(page, "/protected", "14-tampered-introspection", { token: tamper(userToken), label: "same token, one signature character changed" });

  // Revocation: log the user out of the PWA (ends the Keycloak session), then re-use the old token.
  await pwa.getByRole("button", { name: "Log out" }).click();
  await pwa.getByRole("button", { name: "Log in" }).waitFor();
  const r1 = await json(page, "/protected", "11-revoked-introspection", { ...user, label: "same token, after logout in the PWA" });
  const r2 = await json(page, "/protected/jwks", "12-revoked-jwks", { ...user, label: "same token, after logout in the PWA" });
  await pwaCtx.close();

  saveState("service-account.json", {
    protected: p1.body,
    statuses: [p1.status, p2.status, p3.status, p4.status, p5.status],
    badSort: p5.body,
    count: p4.body,
    validation: {
      introspection: { status: v1.status, durationMs: v1.body.durationMs },
      jwks: { status: v2.status, durationMs: v2.body.durationMs },
      noToken: v3.status,
      tampered: { jwks: [v4.status, v4.body.code], introspection: v5.status },
      afterLogout: { introspection: [r1.status, r1.body.error], jwks: r2.status },
    },
  });
  await ctx.close();
}
