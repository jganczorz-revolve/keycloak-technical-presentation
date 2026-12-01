import type { Browser, Page } from "playwright";
import { URLS, USERS, newContext, saveState, shot } from "../lib.ts";

const DIR = "keycloak";
const CONSOLE = `${URLS.keycloak}/admin/master/console/#/demo`;

export async function kcAdminToken(): Promise<string> {
  const res = await fetch(`${URLS.keycloak}/realms/master/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "password", client_id: "admin-cli", ...USERS.kcAdmin }),
  });
  return ((await res.json()) as { access_token: string }).access_token;
}

export async function adminApi<T>(path: string): Promise<T> {
  const res = await fetch(`${URLS.keycloak}/admin/realms/demo${path}`, {
    headers: { Authorization: `Bearer ${await kcAdminToken()}` },
  });
  return (await res.json()) as T;
}

/** The console scrolls an inner pane, so fullPage doesn't help: grow the viewport instead. */
async function tallShot(page: Page, name: string, height: number) {
  await page.setViewportSize({ width: 1440, height });
  await page.waitForTimeout(800);
  await shot(page, DIR, name);
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function open(page: Page, hash: string, waitText: string | RegExp) {
  // Hash-only navigation keeps the SPA's current realm, so reload to make it re-route.
  await page.goto(`${CONSOLE}${hash}`);
  await page.reload();
  await page.waitForLoadState("networkidle");
  // The text is only a readiness hint: warn (and check the screenshot) rather than fail.
  await page.getByText(waitText).first().waitFor({ timeout: 10_000 })
    .catch(() => console.warn(`  ⚠ "${waitText}" not found on ${hash}`));
  await page.waitForTimeout(1000);
}

export async function admin(browser: Browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });

  // Master realm login uses the stock keycloak.v2 theme: handy as the "before" for theming.
  await page.goto(`${URLS.keycloak}/admin/master/console/`);
  await page.waitForSelector("#username");
  await shot(page, DIR, "theme-00-default-keycloak-login");
  await page.fill("#username", USERS.kcAdmin.username);
  await page.fill("#password", USERS.kcAdmin.password);
  await page.click("#kc-login");
  await page.getByText(/master|Welcome/i).first().waitFor({ timeout: 30_000 });

  const clients = await adminApi<{ id: string; clientId: string }[]>("/clients");
  const id = (c: string) => clients.find((x) => x.clientId === c)!.id;
  const users = await adminApi<{ id: string; username: string }[]>("/users?briefRepresentation=true");
  const flowsList = await adminApi<{ id: string; alias: string }[]>("/authentication/flows");

  await open(page, "/realm-settings", "Realm settings");
  await shot(page, DIR, "config-01-realm-general");
  await open(page, "/realm-settings/login", "Login screen customization");
  await shot(page, DIR, "config-02-realm-login");
  await open(page, "/realm-settings/email", "Template");
  await shot(page, DIR, "config-03-realm-email");
  await open(page, "/realm-settings/themes", "Login theme");
  await shot(page, DIR, "config-04-realm-themes");
  await open(page, "/realm-settings/tokens", "Access Token Lifespan");
  await shot(page, DIR, "config-05-realm-tokens");
  await open(page, "/realm-settings/sessions", "SSO Session Idle");
  await shot(page, DIR, "config-06-realm-sessions");
  await open(page, "/realm-settings/user-profile", "Attributes");
  await shot(page, DIR, "config-07-user-profile");

  await open(page, "/clients", "Clients are applications");
  await shot(page, DIR, "config-08-clients");
  await open(page, `/clients/${id("pwa-client")}/settings`, "Capability config");
  await page.getByText("Capability config").first().scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  await shot(page, DIR, "config-09-client-pwa");
  await open(page, `/clients/${id("ssr-client")}/settings`, "Capability config");
  await page.getByText("Capability config").first().scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  await shot(page, DIR, "config-10-client-ssr");
  await open(page, `/clients/${id("ssr-client")}/credentials`, "Client Authenticator");
  await shot(page, DIR, "config-11-client-ssr-credentials");
  await open(page, `/clients/${id("mobile-client")}/settings`, "Access settings");
  await shot(page, DIR, "config-12-client-mobile");
  await open(page, `/clients/${id("express-client")}/settings`, "Capability config");
  await page.getByText("Capability config").first().scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  await shot(page, "service-account", "02-admin-express-client");
  await open(page, `/clients/${id("express-client")}/serviceAccount`, /Assign role/);
  await shot(page, "service-account", "03-admin-service-account-roles");

  await open(page, "/client-scopes", "Client scopes are");
  await shot(page, DIR, "config-13-client-scopes");
  await open(page, "/roles", "app-admin");
  await shot(page, DIR, "config-14-realm-roles");
  await open(page, "/users", "user@demo.com");
  await shot(page, DIR, "config-15-users");
  const admin = users.find((u) => u.username === "admin@demo.com")!;
  await open(page, `/users/${admin.id}/settings`, "Institution");
  await tallShot(page, "config-16-user-details", 1300);
  await open(page, `/users/${admin.id}/role-mapping`, "app-admin");
  await shot(page, DIR, "config-17-user-role-mapping");

  await open(page, "/authentication", "browser-passkeys");
  await shot(page, DIR, "flows-01-authentication-list");
  const flow = flowsList.find((f) => f.alias === "browser-passkeys")!;
  await page.getByRole("link", { name: "browser-passkeys" }).first().click();
  await page.getByText("Username Form").first().waitFor();
  await page.waitForTimeout(800);
  await tallShot(page, "flows-02-browser-passkeys", 1500);
  await open(page, "/authentication/required-actions", "Configure OTP");
  await tallShot(page, "flows-03-required-actions", 1500);
  await open(page, "/authentication/policies", "Password policy");
  const otpTab = page.getByRole("tab", { name: /OTP Policy/i });
  if (await otpTab.count()) { await otpTab.click(); await page.waitForTimeout(600); await shot(page, DIR, "flows-04-otp-policy"); }
  const wa = page.getByRole("tab", { name: /^Webauthn Passwordless Policy/i });
  if (await wa.count()) {
    await wa.click();
    await page.waitForTimeout(600);
    // Taller viewport so the "Enable Passkeys" switch at the bottom of the form is in the shot
    // (the admin console scrolls inside its own container, so fullPage wouldn't help).
    const vp = page.viewportSize();
    await page.setViewportSize({ width: vp?.width ?? 1440, height: 1350 });
    await shot(page, DIR, "flows-05-passkey-policy");
    if (vp) await page.setViewportSize(vp);
  }

  await open(page, "/sessions", /Sessions/);
  await shot(page, DIR, "config-18-sessions");
  saveState("admin.json", { clients: clients.map((c) => c.clientId), flowId: flow.id });
  await ctx.close();
}
