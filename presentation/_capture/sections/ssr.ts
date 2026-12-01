import type { Browser } from "playwright";
import { URLS, USERS, accountSecurity, keycloakLogin, newContext, redact, renderTable, saveState, shot } from "../lib.ts";

const DIR = "private-client";

export async function ssr(browser: Browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();

  // Every browser-visible hop of the login: the browser never talks to the token endpoint.
  const hops: string[][] = [];
  page.on("response", (res) => {
    const u = new URL(res.url());
    if (u.port === "3001" && u.pathname.startsWith("/_next")) return;
    if (res.request().headers()["rsc"]) return; // Next.js <Link> prefetches
    if (![3001, 8080].includes(Number(u.port))) return;
    if (u.pathname.match(/\.(css|js|woff2?|ttf|png|svg|jpg|ico)$/)) return;
    const loc = res.headers()["location"];
    hops.push([String(res.request().method()), `${u.host}${u.pathname}`, String(res.status()), loc ? redact(loc, 60) : ""]);
  });

  // 1. Protected home → middleware redirects to /api/auth/login → Keycloak
  await page.goto(URLS.ssr);
  await keycloakLogin(page, USERS.user, { dir: DIR, usernameShot: "01-keycloak-username" });
  await page.waitForURL(`${URLS.ssr}/**`);
  await page.getByText("Welcome,").waitFor();
  await shot(page, DIR, "02-home-logged-in");

  await renderTable(
    browser, DIR, "03-redirect-chain",
    "Network — what the browser sees during an SSR login",
    ["method", "url", "status", "Location"],
    hops,
    "Only redirects and HTML. The code → token exchange (with client_secret) happens server-side between the SSR container and Keycloak.",
  );

  // 4. Claims (rendered server-side from the encrypted cookie)
  await page.getByRole("link", { name: "View token claims" }).click();
  await page.getByText("Token Claims").waitFor();
  await page.locator("summary").click();
  await shot(page, DIR, "04-token-claims", { fullPage: true });

  // 5. Cookies: three HttpOnly iron-session cookies, nothing in JS storage
  const cookies = await ctx.cookies();
  const now = Date.now() / 1000;
  await renderTable(
    browser, DIR, "05-cookies",
    "Application ▸ Cookies",
    ["name", "domain", "value", "expires", "HttpOnly", "SameSite"],
    cookies.map((c) => [
      c.name, `${c.domain}${c.path}`, redact(c.value, 16),
      c.expires < 0 ? "Session" : `in ${Math.round(c.expires - now)} s`,
      c.httpOnly ? "✓" : "", c.sameSite,
    ]),
    "Cookies after SSR login. access_token / refresh_token on localhost are iron-session (sealed, encrypted); the localhost:8080 ones are Keycloak's SSO cookies.",
  );
  const jsView = await page.evaluate(() => ({ cookie: document.cookie, ss: Object.keys(sessionStorage), ls: Object.keys(localStorage) }));
  saveState("ssr-storage.json", { cookies: cookies.map((c) => ({ name: c.name, domain: c.domain, expires: c.expires, httpOnly: c.httpOnly })), jsView });

  // 6. Trace propagation page (SSR → Express → Keycloak Admin API)
  await page.goto(`${URLS.ssr}/users`);
  await page.getByText("Trace Propagation Demo").waitFor();
  await shot(page, DIR, "06-users-page");

  // 7-8. Account Console via SSO, then back
  await page.goto(URLS.ssr);
  await page.getByRole("link", { name: "Manage account" }).click();
  await page.waitForURL(/\/account/);
  await page.getByText(/Personal info/i).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await shot(page, DIR, "07-account-console");
  await accountSecurity(page, DIR, "07");
  await page.getByRole("link", { name: /Back to/i }).first().click();
  await page.waitForURL(`${URLS.ssr}/**`);
  await shot(page, DIR, "08-back-to-app");

  // 9. Access token cookie gone (simulate expiry) → middleware refreshes with refresh_token
  const before = (await ctx.cookies()).find((c) => c.name === "access_token")?.value;
  await ctx.clearCookies({ name: "access_token" });
  const refreshHops: string[] = [];
  page.on("request", (r) => { if (r.url().startsWith(URLS.ssr) && !r.url().includes("/_next")) refreshHops.push(new URL(r.url()).pathname + new URL(r.url()).search); });
  await page.goto(`${URLS.ssr}/profile`);
  await page.getByText("Token Claims").waitFor();
  const after = (await ctx.cookies()).find((c) => c.name === "access_token")?.value;
  await shot(page, DIR, "09-after-refresh");
  saveState("ssr-refresh.json", { hops: refreshHops, newCookie: before !== after });

  // 10. Logout → Keycloak end_session (id_token_hint) → back
  await page.goto(URLS.ssr);
  await page.getByRole("link", { name: "Log out" }).click();
  await page.waitForURL(/localhost:(3001|8080)/);
  await page.waitForLoadState("networkidle");
  await shot(page, DIR, "10-after-logout");
  saveState("ssr-logout.json", { url: page.url(), cookies: (await ctx.cookies()).map((c) => c.name) });

  await ctx.close();
}
