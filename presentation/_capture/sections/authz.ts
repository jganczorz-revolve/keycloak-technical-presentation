import type { Browser, Page } from "playwright";
import { URLS, USERS, keycloakLoginOnePage, newContext, saveState, shot } from "../lib.ts";
import { kcAdminToken } from "./admin.ts";

const DIR = "authorization";
const CONSOLE = `${URLS.keycloak}/admin/master/console/#/authz`;

async function authzAdminApi<T>(path: string): Promise<T> {
  const res = await fetch(`${URLS.keycloak}/admin/realms/authz${path}`, {
    headers: { Authorization: `Bearer ${await kcAdminToken()}` },
  });
  return (await res.json()) as T;
}

async function open(page: Page, hash: string, waitText: string | RegExp) {
  // Hash-only navigation keeps the SPA's current route state, so reload to make it re-route.
  await page.goto(`${CONSOLE}${hash}`);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await page.getByText(waitText).first().waitFor({ timeout: 10_000 })
    .catch(() => console.warn(`  ⚠ "${waitText}" not found on ${hash}`));
  await page.waitForTimeout(1000);
}

/** The console scrolls an inner pane, so fullPage doesn't help: grow the viewport instead. */
async function tallShot(page: Page, name: string, height: number) {
  await page.setViewportSize({ width: 1440, height });
  await page.waitForTimeout(800);
  await shot(page, DIR, name);
  await page.setViewportSize({ width: 1440, height: 900 });
}

/** Authorization → Evaluate for one user: pick the user, run, screenshot the result table. */
async function evaluate(page: Page, base: string, email: string, role: string, name: string) {
  await open(page, `${base}/authorization/evaluate`, "Identity Information");
  // Typeahead selects: Client (prefilled), Users, Roles. The form needs a user and a role; the
  // role is the user's own realm role, so the result is what that user really gets.
  const [, users, roles] = await page.locator("form").first().getByRole("combobox").all();
  await users.click();
  await users.pressSequentially(email, { delay: 20 });
  await page.getByRole("option", { name: new RegExp(email) }).first().click({ timeout: 10_000 });
  await roles.click();
  await roles.pressSequentially(role, { delay: 20 });
  await page.getByRole("option", { name: role, exact: true }).first().click({ timeout: 10_000 });
  await page.locator("body").click({ position: { x: 5, y: 5 } }); // close the menu
  await page.getByRole("button", { name: "Evaluate", exact: true }).click();
  await page.getByText(/^(Permit|Deny)$/).first().waitFor({ timeout: 15_000 });
  // Expand every resource row so the granted / denied scopes are visible.
  for (const toggle of await page.locator("table button[id^='expandable-toggle'], table td.pf-v5-c-table__toggle button").all())
    await toggle.click().catch(() => {});
  await tallShot(page, name, 1100);
}

async function console_(browser: Browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto(`${URLS.keycloak}/admin/master/console/`);
  await page.waitForSelector("#username");
  await page.fill("#username", USERS.kcAdmin.username);
  await page.fill("#password", USERS.kcAdmin.password);
  await page.click("#kc-login");
  await page.getByText(/master|Welcome/i).first().waitFor({ timeout: 30_000 });

  const [api] = await authzAdminApi<{ id: string }[]>("/clients?clientId=authz-api");
  const base = `/clients/${api.id}`;
  const [support] = await authzAdminApi<{ id: string }[]>("/users?username=support@demo.com&exact=true");
  const rs = `/clients/${api.id}/authz/resource-server`;
  const resources = await authzAdminApi<{ _id: string; name: string }[]>(`${rs}/resource`);
  const policies = await authzAdminApi<{ id: string; name: string; type: string }[]>(`${rs}/policy?first=0&max=50`);
  const byName = (n: string) => policies.find((p) => p.name === n)!;

  // Realm roles and who has them
  await open(page, "/roles", "viewer");
  await shot(page, DIR, "console-01-realm-roles");
  await open(page, `/users/${support.id}/role-mapping`, "support");
  await shot(page, DIR, "console-02-user-role-mapping");

  // The resource server client: Client authentication + Authorization switched on
  await open(page, `${base}/settings`, "Capability config");
  await page.getByText("Capability config").first().scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(500);
  await shot(page, DIR, "console-03-client-capability");

  await open(page, `${base}/authorization/settings`, "Policy enforcement mode");
  await shot(page, DIR, "console-04-authz-settings");
  await open(page, `${base}/authorization/scopes`, "write");
  await shot(page, DIR, "console-05-scopes");
  await open(page, `${base}/authorization/resources`, "admin");
  await shot(page, DIR, "console-06-resources");
  const userRes = resources.find((r) => r.name === "user")!;
  await open(page, `${base}/authorization/resource/${userRes._id}`, "Resource details");
  await tallShot(page, "console-07-resource-user", 1150);

  await open(page, `${base}/authorization/policies`, "Administrator");
  await shot(page, DIR, "console-08-policies");
  await open(page, `${base}/authorization/policy/${byName("Support").id}/role`, "Realm roles");
  await shot(page, DIR, "console-09-policy-support");

  await open(page, `${base}/authorization/permissions`, "user:write");
  await shot(page, DIR, "console-10-permissions");
  await open(page, `${base}/authorization/permission/scope/${byName("user:write").id}`, "Decision strategy");
  await tallShot(page, "console-11-permission-user-write", 1050);

  await evaluate(page, base, "support@demo.com", "support", "console-12-evaluate-support");
  await evaluate(page, base, "admin@demo.com", "administrator", "console-13-evaluate-admin");

  await open(page, `${base}/authorization/export`, "allowRemoteResourceManagement");
  await shot(page, DIR, "console-14-export");

  await ctx.close();
}

/** The SPA for one user (or logged out): Call all, wait for every badge, screenshot. */
async function app(browser: Browser, name: string, user?: { username: string; password: string }, loginShot?: string) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(URLS.authz);
  if (user) {
    await page.getByRole("button", { name: "Log in" }).click();
    await keycloakLoginOnePage(page, user, loginShot ? { dir: DIR, shot: loginShot } : undefined);
    await page.getByTestId("user-email").waitFor({ timeout: 30_000 });
    await page.locator(".chip.granted, .chip.missing").first().waitFor();
  }
  await page.getByTestId("call-all").click();
  await page.waitForFunction(() => document.querySelectorAll(".badge.idle").length === 0);
  await shot(page, DIR, name, { fullPage: true });
  const results = await page.$$eval("td.result .badge", (b) => b.map((x) => x.textContent));
  await ctx.close();
  return results;
}

interface Trace {
  traceID: string;
  spans: { operationName: string; startTime: number }[];
  processes: Record<string, { serviceName: string }>;
}

/**
 * One protected request in Jaeger: authz-server → Keycloak token endpoint (the decision).
 * `status` picks a permitted (200) or denied (403) PUT /api/admin/settings from the runs above.
 */
async function trace(browser: Browser, status: number, name: string) {
  const q = new URLSearchParams({
    service: "authz-server", operation: "PUT /api/admin/settings", lookback: "1h", limit: "50",
    tags: JSON.stringify({ "http.status_code": String(status) }),
  });
  const data = ((await (await fetch(`${URLS.jaeger}/api/traces?${q}`)).json()) as { data: Trace[] }).data;
  const t = data
    .filter((x) => Object.values(x.processes).some((p) => p.serviceName === "keycloak"))
    .sort((a, b) => b.spans.length - a.spans.length)[0];
  if (!t) return console.warn(`  ⚠ no ${status} authz-server trace with a Keycloak span`);
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto(`${URLS.jaeger}/trace/${t.traceID}`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  await shot(page, DIR, name);
  await ctx.close();
  return { id: t.traceID, spans: t.spans.length };
}

export async function authz(browser: Browser) {
  await console_(browser);

  const results = {
    anonymous: await app(browser, "app-01-logged-out"),
    viewer: await app(browser, "app-03-viewer", USERS.authz.viewer, "app-02-keycloak-login"),
    editor: await app(browser, "app-04-editor", USERS.authz.editor),
    support: await app(browser, "app-05-support", USERS.authz.support),
    admin: await app(browser, "app-06-admin", USERS.authz.admin),
  };
  await new Promise((r) => setTimeout(r, 5000)); // let the batch span processors flush
  const traces = {
    permit: await trace(browser, 200, "app-07-trace-permit"),
    deny: await trace(browser, 403, "app-08-trace-deny"),
  };
  saveState("authz.json", { results, traces });
}
