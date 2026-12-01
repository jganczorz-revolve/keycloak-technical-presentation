import type { Browser, BrowserContext, Page } from "playwright";
import { URLS, USERS, keycloakLoginOnePage, newContext, saveState, shot } from "../lib.ts";
import { kcAdminToken } from "./admin.ts";

/**
 * realms/uma-realm.json + user-managed-access/: Alice and Bob own health records, Bob asks for one of
 * Alice's through the UMA flow, Carol registers and creates her own.
 *
 * Starts from a clean sharing state: deletes every permission ticket on uma-api and the user Carol
 * (Keycloak deletes the resources she owned with her). The seeded records stay.
 */

const DIR = "user-managed-access";
const REALM = `${URLS.keycloak}/realms/uma`;
const ACCOUNT_RESOURCES = `${REALM}/account/resources`;
const ALICE_BLOOD_TESTS = "3f9c1a7e"; // record id from user-managed-access/server/src/store.ts

async function pat(): Promise<string> {
  const res = await fetch(`${REALM}/protocol/openid-connect/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from("uma-api:uma-api-secret").toString("base64")}` },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });
  return ((await res.json()) as { access_token: string }).access_token;
}

async function adminApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${URLS.keycloak}/admin/realms/uma${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${await kcAdminToken()}`, ...(init.headers ?? {}) },
  });
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

async function reset() {
  const token = await pat();
  const tickets = (await (await fetch(`${REALM}/authz/protection/permission/ticket?max=-1`, { headers: { Authorization: `Bearer ${token}` } })).json()) as { id: string }[];
  for (const t of tickets)
    await fetch(`${REALM}/authz/protection/permission/ticket/${t.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
  for (const u of await adminApi<{ id: string }[]>(`/users?username=${encodeURIComponent(USERS.uma.carol.username)}&exact=true`))
    await adminApi(`/users/${u.id}`, { method: "DELETE" });
  console.log(`  reset: ${tickets.length} tickets deleted, Carol removed`);
}

/** One person, one browser context (own Keycloak SSO cookie), kept open across the story. */
async function person(browser: Browser, user?: { username: string; password: string }): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(URLS.uma);
  if (user) {
    await page.getByRole("button", { name: "Log in" }).click();
    await keycloakLoginOnePage(page, user);
    await settled(page);
  }
  return { ctx, page };
}

/** Logged in and the lists loaded. */
async function settled(page: Page) {
  await page.getByTestId("user-email").waitFor({ timeout: 30_000 });
  await page.getByTestId("my-records").waitFor();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(600);
}

async function reload(page: Page) {
  await page.goto(URLS.uma);
  await settled(page);
}

const appShot = (page: Page, name: string) => shot(page, DIR, name, { fullPage: true });

async function accountConsole(page: Page) {
  await page.goto(ACCOUNT_RESOURCES);
  await page.getByText(/My Resources/i).first().waitFor({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1000);
}

async function adminConsoleResources(browser: Browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${URLS.keycloak}/admin/master/console/`);
  await page.waitForSelector("#username");
  await page.fill("#username", USERS.kcAdmin.username);
  await page.fill("#password", USERS.kcAdmin.password);
  await page.click("#kc-login");
  await page.getByText(/master|Welcome/i).first().waitFor({ timeout: 30_000 });
  const [api] = await adminApi<{ id: string }[]>("/clients?clientId=uma-api");
  const base = `${URLS.keycloak}/admin/master/console/#/uma/clients/${api.id}`;
  for (const [hash, wait, name] of [
    ["/authorization/settings", "Remote resource management", "console-01-authz-settings"],
    ["/authorization/resources", "My first health record", "console-02-resources"],
  ] as const) {
    await page.goto(`${base}${hash}`);
    await page.reload();
    await page.waitForLoadState("networkidle");
    await page.getByText(wait).first().waitFor({ timeout: 10_000 }).catch(() => console.warn(`  ⚠ "${wait}" not found`));
    await page.waitForTimeout(1000);
    await shot(page, DIR, name);
  }
  await ctx.close();
}

interface Trace {
  traceID: string;
  spans: { operationName: string }[];
  processes: Record<string, { serviceName: string }>;
}

/** GET /api/records/:id that ended in 401 + ticket: introspection, then ticket creation in Keycloak. */
async function ticketTrace(browser: Browser) {
  const q = new URLSearchParams({ service: "uma-server", operation: "GET /api/records/:id", lookback: "1h", limit: "50", tags: JSON.stringify({ "http.status_code": "401" }) });
  const data = ((await (await fetch(`${URLS.jaeger}/api/traces?${q}`)).json()) as { data: Trace[] }).data;
  const t = data.filter((x) => x.spans.some((s) => s.operationName.includes("protection/permission"))).sort((a, b) => b.spans.length - a.spans.length)[0];
  if (!t) return console.warn("  ⚠ no uma-server 401 trace with a ticket span");
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto(`${URLS.jaeger}/trace/${t.traceID}`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  await shot(page, DIR, "trace-01-ticket");
  await ctx.close();
  return t.traceID;
}

export async function uma(browser: Browser) {
  await reset();

  // ── Logged out ──────────────────────────────────────────────────────────────
  const anon = await person(browser);
  await appShot(anon.page, "app-01-logged-out");
  await anon.ctx.close();

  // ── Alice: her records, a link for Bob ──────────────────────────────────────
  const alice = await person(browser, USERS.uma.alice);
  await alice.page.getByTestId(`copy-link-${ALICE_BLOOD_TESTS}`).click();
  await alice.page.getByTestId("message").waitFor();
  await appShot(alice.page, "app-02-alice-copy-link");

  // ── Bob: only his own record; Alice's opens from the link → locked ─────────
  const bob = await person(browser, USERS.uma.bob);
  await appShot(bob.page, "app-03-bob-start");
  await bob.page.getByTestId("record-link").fill(`${URLS.uma}/?record=${ALICE_BLOOD_TESTS}`);
  await bob.page.getByTestId("open-link").click();
  await bob.page.getByTestId("message").waitFor();
  await bob.page.locator("ol.log li").nth(1).waitFor();
  await appShot(bob.page, "app-04-bob-locked");
  await bob.page.getByTestId(`request-${ALICE_BLOOD_TESTS}-read`).click();
  await bob.page.getByTestId(`status-${ALICE_BLOOD_TESTS}-read`).filter({ hasText: "requested" }).waitFor();
  await appShot(bob.page, "app-05-bob-requested");

  // ── Alice: the request, in the app and in the Account Console; approve there ─
  await reload(alice.page);
  await alice.page.getByTestId(`request-${ALICE_BLOOD_TESTS}`).waitFor();
  await appShot(alice.page, "app-06-alice-inbox");
  await accountConsole(alice.page);
  await shot(alice.page, DIR, "account-01-alice-resources");
  await alice.page.locator("button:has(.pf-v5-c-badge)").first().click();
  await alice.page.getByRole("button", { name: "Accept" }).waitFor();
  await shot(alice.page, DIR, "account-02-alice-request");
  await alice.page.getByRole("button", { name: "Accept" }).click();
  await alice.page.waitForTimeout(1500);
  await reload(alice.page);
  await alice.page.getByTestId(`granted-${ALICE_BLOOD_TESTS}`).waitFor();
  await appShot(alice.page, "app-07-alice-shared");

  // ── Bob: ticket → RPT → 200; write still needs another grant ───────────────
  await reload(bob.page);
  await bob.page.getByTestId(`other-${ALICE_BLOOD_TESTS}`).getByRole("button", { name: "Open" }).click();
  await bob.page.getByTestId("record").waitFor();
  await bob.page.locator("ol.log li").nth(2).waitFor();
  await appShot(bob.page, "app-08-bob-rpt");
  await bob.page.getByTestId(`other-${ALICE_BLOOD_TESTS}`).getByRole("button", { name: "Add note" }).click();
  await bob.page.getByTestId("message").filter({ hasText: "write" }).waitFor();
  await appShot(bob.page, "app-09-bob-write-denied");
  await accountConsole(bob.page);
  await bob.page.getByRole("tab", { name: /Shared with Me/i }).click();
  await bob.page.getByText("Blood test results 2026").first().waitFor();
  await bob.page.waitForTimeout(800);
  await shot(bob.page, DIR, "account-03-bob-shared-with-me");
  await reload(bob.page); // a fresh page: no RPT yet

  // ── Revocation: the RPT Bob holds keeps working until it expires ───────────
  await bob.page.getByTestId(`other-${ALICE_BLOOD_TESTS}`).getByRole("button", { name: "Open" }).click();
  await bob.page.getByTestId("record").waitFor(); // Bob now holds an RPT with read
  await reload(alice.page);
  await alice.page.getByTestId(`granted-${ALICE_BLOOD_TESTS}`).getByRole("button", { name: "Revoke" }).click();
  await alice.page.getByTestId("message").filter({ hasText: "Revoked" }).waitFor();
  await appShot(alice.page, "app-10-alice-revoked");
  await bob.page.getByTestId("record").getByRole("button", { name: "Close" }).click();
  await bob.page.getByTestId(`other-${ALICE_BLOOD_TESTS}`).getByRole("button", { name: "Open" }).click();
  await bob.page.getByTestId("record").waitFor();
  await appShot(bob.page, "app-11-bob-stale-rpt");
  await bob.page.getByTestId("discard-rpt").click();
  await bob.page.getByTestId("record").getByRole("button", { name: "Close" }).click();
  // The row is gone (no ticket left after the revoke), so Bob uses the link again.
  await bob.page.getByTestId("record-link").fill(`${URLS.uma}/?record=${ALICE_BLOOD_TESTS}`);
  await bob.page.getByTestId("open-link").click();
  await bob.page.getByTestId("message").waitFor();
  await bob.page.locator("ol.log li").nth(1).waitFor();
  await appShot(bob.page, "app-12-bob-after-revoke");
  await alice.ctx.close();

  // ── Carol registers and creates her first record ────────────────────────────
  const carol = await person(browser);
  const C = USERS.uma.carol;
  await carol.page.getByTestId("register").click();
  await carol.page.waitForSelector("#email");
  await carol.page.fill("#email", C.username);
  await carol.page.fill("#password", C.password);
  await carol.page.fill("#password-confirm", C.password);
  await carol.page.fill("#firstName", C.firstName);
  await carol.page.fill("#lastName", C.lastName);
  await shot(carol.page, DIR, "reg-01-register", { fullPage: true });
  await carol.page.locator('input[type="submit"]').click();
  await settled(carol.page);
  await appShot(carol.page, "reg-02-carol-empty");
  await carol.page.getByTestId("new-title").fill("My first health record");
  await carol.page.getByTestId("new-entries").fill("Blood pressure 118/76 (normal)\nAsthma: uses inhaler as needed");
  await carol.page.getByTestId("create").click();
  await carol.page.getByTestId("message").filter({ hasText: "Created" }).waitFor();
  await appShot(carol.page, "reg-03-carol-created");
  await carol.page.getByTestId("share-record").selectOption({ label: "My first health record" });
  await carol.page.getByTestId("share-user").fill(USERS.uma.bob.username);
  await carol.page.getByTestId("share").click();
  await carol.page.getByTestId("message").filter({ hasText: "Shared" }).waitFor();
  await appShot(carol.page, "reg-04-carol-shared");
  await accountConsole(carol.page);
  await carol.page.getByText("My first health record").first().waitFor();
  await shot(carol.page, DIR, "account-04-carol-resources");
  await carol.ctx.close();

  await adminConsoleResources(browser);

  // ── Bob reads Carol's record without having asked ──────────────────────────
  await reload(bob.page);
  const carolRow = bob.page.locator('[data-testid^="other-"]', { hasText: "My first health record" });
  await carolRow.getByRole("button", { name: "Open" }).click();
  await bob.page.getByTestId("record").waitFor();
  await appShot(bob.page, "reg-05-bob-reads-carol");
  await bob.ctx.close();

  await new Promise((r) => setTimeout(r, 5000)); // let the batch span processors flush
  saveState("uma.json", { trace: await ticketTrace(browser) });
}
