import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const PRESENTATION = resolve(here, "..");
export const STATE_DIR = join(here, ".state");

export const URLS = {
  keycloak: "http://localhost:8080",
  realm: "http://localhost:8080/realms/demo",
  pwa: "http://localhost:3000",
  ssr: "http://localhost:3001",
  express: "http://localhost:3002",
  mailhog: "http://localhost:8025",
  jaeger: "http://localhost:16686",
  themePreview: "http://localhost:5173",
  authz: "http://localhost:3003",
  authzApi: "http://localhost:3004",
  authzRealm: "http://localhost:8080/realms/authz",
  uma: "http://localhost:3005",
  umaApi: "http://localhost:3006",
};

// Test identities from realms/demo-realm.json and docker-compose.yml (local demo stack only).
export const USERS = {
  user: { username: "user@demo.com", password: "password" },
  admin: { username: "admin@demo.com", password: "password" },
  // Registered by the "flows" section; carries OTP, WebAuthn, passkey and recovery codes.
  flows: { username: "flows@demo.com", password: "Flows-demo-1", firstName: "Flow", lastName: "Tester" },
  kcAdmin: { username: "admin", password: "admin" },
  // realms/authz-realm.json: one realm role each, mapped to permissions by Keycloak policies.
  authz: {
    viewer: { username: "viewer@demo.com", password: "password" },
    editor: { username: "editor@demo.com", password: "password" },
    support: { username: "support@demo.com", password: "password" },
    admin: { username: "admin@demo.com", password: "password" },
  },
  // realms/uma-realm.json: each owns health records. Carol is registered by the "uma" section.
  uma: {
    alice: { username: "alice@demo.com", password: "password" },
    bob: { username: "bob@demo.com", password: "password" },
    carol: { username: "carol@demo.com", password: "Carol-demo-1", firstName: "Carol", lastName: "Newpatient" },
  },
};

export const VIEWPORT = { width: 1280, height: 800 };

export async function launch(): Promise<Browser> {
  // Installed Google Chrome: no browser download needed, and CDP WebAuthn emulation works.
  return chromium.launch({ channel: "chrome", headless: process.env.HEADED !== "1" });
}

export async function newContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ viewport: VIEWPORT, locale: "en-US", timezoneId: "Europe/Warsaw" });
}

/** Screenshot into presentation/<dir>/img/<name>.png */
export async function shot(page: Page, dir: string, name: string, opts: { fullPage?: boolean } = {}) {
  const file = join(PRESENTATION, dir, "img", `${name}.png`);
  mkdirSync(dirname(file), { recursive: true });
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(400);
  await page.screenshot({ path: file, fullPage: opts.fullPage ?? false });
  console.log(`  📷 ${dir}/img/${name}.png`);
}

export function saveState(name: string, data: unknown) {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(join(STATE_DIR, name), typeof data === "string" ? data : JSON.stringify(data, null, 2));
}

export function loadState<T>(name: string): T | null {
  const file = join(STATE_DIR, name);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : null;
}

/** Shortens long secrets (JWTs, encrypted cookies) for display. */
export function redact(value: string, keep = 24): string {
  return value.length > keep * 2 ? `${value.slice(0, keep)}…${value.slice(-8)} (${value.length} chars)` : value;
}

/**
 * Renders captured data (storage, cookies, requests) as a DevTools-like table and screenshots it.
 * Used where the real view (browser DevTools) can't be captured headlessly.
 */
export async function renderTable(
  browser: Browser,
  dir: string,
  name: string,
  title: string,
  columns: string[],
  rows: (string | number | boolean)[][],
  caption: string,
) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 400 } });
  const page = await ctx.newPage();
  const esc = (s: unknown) =>
    String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  await page.setContent(`<!doctype html><html><head><style>
    body{font:13px -apple-system,Segoe UI,Roboto,sans-serif;margin:0;background:#fff;color:#202124}
    .bar{background:#f1f3f4;border-bottom:1px solid #dadce0;padding:8px 12px;font-weight:600}
    .cap{padding:6px 12px;color:#5f6368;font-size:12px;border-bottom:1px solid #dadce0}
    table{border-collapse:collapse;width:100%;font-family:Menlo,monospace;font-size:12px}
    th{background:#f8f9fa;text-align:left;border-bottom:1px solid #dadce0;border-right:1px solid #dadce0;padding:4px 8px;font-weight:500}
    td{border-bottom:1px solid #eee;border-right:1px solid #eee;padding:4px 8px;vertical-align:top;word-break:break-all}
    tr:nth-child(even) td{background:#fafafa}
  </style></head><body>
  <div class="bar">${esc(title)}</div><div class="cap">${esc(caption)}</div>
  <table><tr>${columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>
  ${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}
  </table></body></html>`);
  const file = join(PRESENTATION, dir, "img", `${name}.png`);
  await page.locator("body").screenshot({ path: file });
  console.log(`  📷 ${dir}/img/${name}.png (rendered from captured data)`);
  await ctx.close();
}

/** Keycloak two-step login (browser-passkeys flow): username page, then password page. */
export async function keycloakLogin(
  page: Page,
  user: { username: string; password: string },
  capture?: { dir: string; usernameShot?: string; passwordShot?: string },
) {
  await page.waitForSelector("#username");
  await page.fill("#username", user.username);
  if (capture?.usernameShot) await shot(page, capture.dir, capture.usernameShot);
  await page.click("#kc-login");
  await page.waitForSelector("#password");
  await page.fill("#password", user.password);
  if (capture?.passwordShot) await shot(page, capture.dir, capture.passwordShot);
  await page.click("#kc-login");
}

/** Keycloak one-page login (the stock `browser` flow, used by the `authz` realm). */
export async function keycloakLoginOnePage(page: Page, user: { username: string; password: string }, capture?: { dir: string; shot: string }) {
  await page.waitForSelector("#username");
  await page.fill("#username", user.username);
  await page.fill("#password", user.password);
  if (capture) await shot(page, capture.dir, capture.shot);
  await page.click("#kc-login");
}

/** Account Console → Account security → Signing in / Device activity, through the sidebar like a user. */
export async function accountSecurity(page: Page, dir: string, prefix: string) {
  const security = page.getByRole("button", { name: "Account security" });
  if ((await security.getAttribute("aria-expanded")) !== "true") await security.click();
  await page.getByRole("link", { name: "Signing in" }).click();
  await page.getByText(/Basic authentication/i).first().waitFor({ timeout: 30_000 });
  // The console scrolls an inner pane, so fullPage doesn't help: grow the viewport instead.
  await page.setViewportSize({ width: VIEWPORT.width, height: 1500 });
  await page.waitForTimeout(1000);
  await shot(page, dir, `${prefix}a-account-signing-in`);
  await page.setViewportSize(VIEWPORT);
  await page.getByRole("link", { name: "Device activity" }).click();
  await page.getByText(/Signed in devices/i).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  await shot(page, dir, `${prefix}b-account-device-activity`);
  await page.getByRole("link", { name: "Personal info" }).click();
  await page.getByText(/Manage your basic information/i).first().waitFor({ timeout: 30_000 });
}
