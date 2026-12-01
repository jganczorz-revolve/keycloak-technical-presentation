import type { Browser } from "playwright";
import { URLS, USERS, accountSecurity, keycloakLogin, newContext, redact, renderTable, saveState, shot } from "../lib.ts";

const DIR = "public-client";

export async function pwa(browser: Browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();

  // Record the two OAuth requests a public client makes itself (no secret involved).
  const requests: Record<string, string> = {};
  page.on("request", (req) => {
    const url = req.url();
    if (url.includes("/protocol/openid-connect/auth?")) requests.authorize = url;
    if (url.endsWith("/protocol/openid-connect/token") && req.method() === "POST")
      requests.token = req.postData() ?? "";
  });

  // 1. Logged out
  await page.goto(URLS.pwa);
  await page.getByRole("button", { name: "Log in" }).waitFor();
  await shot(page, DIR, "01-home-logged-out");

  // 2-3. Redirect to Keycloak: username, then password
  await page.getByRole("button", { name: "Log in" }).click();
  await keycloakLogin(page, USERS.user, { dir: DIR, usernameShot: "02-keycloak-username", passwordShot: "03-keycloak-password" });

  // 4. Back in the SPA, logged in
  await page.waitForURL(`${URLS.pwa}/**`);
  await page.getByText("Welcome,").waitFor();
  await shot(page, DIR, "04-home-logged-in");

  // 5. Token claims
  await page.getByRole("link", { name: "View token claims" }).click();
  await page.getByText("Token Claims").waitFor();
  await page.locator("summary").click();
  await shot(page, DIR, "05-token-claims", { fullPage: true });

  // 6. Authorize + token requests (rendered from captured network data)
  const authUrl = new URL(requests.authorize);
  const tokenBody = new URLSearchParams(requests.token);
  const show = (k: string, v: string) =>
    ["code", "code_verifier", "state", "code_challenge", "nonce"].includes(k) ? redact(v, 12) : v;
  await renderTable(
    browser, DIR, "06-pkce-requests",
    "Network — requests made by the browser (public client)",
    ["request", "parameter", "value"],
    [
      ...[...authUrl.searchParams].map(([k, v]) => ["GET /auth", k, show(k, v)]),
      ...[...tokenBody].map(([k, v]) => ["POST /token", k, show(k, v)]),
    ],
    "Captured with Playwright during the login above. Note: code_challenge (S256) on /auth, code_verifier on /token, and no client_secret anywhere.",
  );
  saveState("pwa-requests.json", { authorize: requests.authorize, tokenParams: [...tokenBody.keys()] });

  // 7. Token storage: oidc-client-ts keeps the user (incl. tokens) in sessionStorage
  const storage = await page.evaluate(() =>
    Object.keys(sessionStorage).map((k) => [k, sessionStorage.getItem(k) ?? ""] as const),
  );
  const rows: string[][] = [];
  for (const [key, raw] of storage) {
    try {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      for (const [f, v] of Object.entries(obj)) {
        const val = typeof v === "string" ? redact(v) : JSON.stringify(v).slice(0, 120);
        rows.push([key, f, val]);
      }
    } catch {
      rows.push([key, "", redact(raw)]);
    }
  }
  const localKeys = await page.evaluate(() => Object.keys(localStorage));
  await renderTable(
    browser, DIR, "07-session-storage",
    `Application ▸ Session Storage ▸ ${URLS.pwa}`,
    ["key", "field", "value"],
    rows,
    `sessionStorage read from the logged-in SPA (values shortened). localStorage keys: ${localKeys.length ? localKeys.join(", ") : "none"}. Cookies on :3000: none.`,
  );
  saveState("pwa-storage.json", { keys: storage.map(([k]) => k), fields: rows.map((r) => r[1]), localKeys });

  // 8-9. Account Console via SSO — no second login
  await page.goto(URLS.pwa);
  await page.getByRole("link", { name: "Manage account" }).click();
  await page.waitForURL(/\/account/);
  await page.getByText(/Personal info/i).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await shot(page, DIR, "08-account-console");
  await accountSecurity(page, DIR, "08");
  const back = page.getByRole("link", { name: /Back to/i });
  if (await back.count()) {
    await back.first().scrollIntoViewIfNeeded();
    await back.first().click();
    await page.waitForURL(`${URLS.pwa}/**`);
    await page.getByText("Welcome,").waitFor();
    await shot(page, DIR, "09-back-to-app");
  }

  // 10-11. New tab: sessionStorage is per tab, so the SPA starts logged out, but "Log in"
  // returns immediately without a form because Keycloak's SSO cookie is still there.
  const fresh = await ctx.newPage();
  await fresh.goto(URLS.pwa);
  await fresh.getByRole("button", { name: "Log in" }).waitFor();
  await shot(fresh, DIR, "10-new-tab-logged-out");
  let sawForm = false;
  fresh.on("framenavigated", (f) => { if (f.url().includes("/login-actions/")) sawForm = true; });
  await fresh.getByRole("button", { name: "Log in" }).click();
  await fresh.getByText("Welcome,").waitFor();
  await shot(fresh, DIR, "11-new-tab-sso");
  saveState("pwa-sso.json", { loginFormShown: sawForm });
  await fresh.close();

  // 11. Logout → Keycloak end_session → back to the logged-out home
  await page.goto(URLS.pwa);
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL(/localhost:(3000|8080)/);
  if (page.url().includes(":8080")) {
    await shot(page, DIR, "12-logout-confirm");
    const confirm = page.locator("#kc-logout");
    if (await confirm.count()) await confirm.click();
  }
  await page.getByRole("button", { name: "Log in" }).waitFor();
  await shot(page, DIR, "12-logged-out");

  await ctx.close();
}
