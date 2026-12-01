import type { Browser, Page } from "playwright";
import { URLS, USERS, newContext, shot } from "../lib.ts";
import { adminApi, kcAdminToken } from "./admin.ts";

const DIR = "keycloak";

async function preview(page: Page, query: string, name: string) {
  await page.goto(`${URLS.themePreview}/?${query}`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(800);
  await shot(page, DIR, name);
}

export async function theme(browser: Browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();

  // ── Keycloakify dev server: mocked pages, no Keycloak needed ─────────────
  const devUp = await fetch(URLS.themePreview).then((r) => r.ok).catch(() => false);
  if (devUp) {
    await preview(page, "page=login.ftl", "theme-01-dev-login");
    await preview(page, "page=register.ftl", "theme-02-dev-register");
    await preview(page, "page=login-otp.ftl", "theme-03-dev-otp");
    await preview(page, "page=login-config-totp.ftl&aia=1", "theme-04-dev-config-totp-aia");
  } else {
    console.warn("  ⚠ Keycloakify dev server not running on :5173, skipping dev previews");
  }

  // ── Real Keycloak pages with the revolve theme ───────────────────────────
  await page.goto(`${URLS.realm}/account/`);
  await page.waitForSelector("#username");
  await shot(page, DIR, "theme-05-login-username");
  await page.fill("#username", USERS.user.username);
  await page.click("#kc-login");
  await page.fill("#password", "wrong-password");
  await page.click("#kc-login");
  await page.waitForLoadState("networkidle");
  await shot(page, DIR, "theme-06-login-error");

  // Forgot password → reset email
  // (fresh session: the reset flow reuses the user already identified on the username step)
  await fetch(`${URLS.mailhog}/api/v1/messages`, { method: "DELETE" });
  await ctx.clearCookies();
  await page.goto(`${URLS.realm}/account/`);
  await page.fill("#username", USERS.flows.username);
  await page.click("#kc-login");
  await page.getByRole("link", { name: /Forgot Password/i }).click();
  await page.waitForLoadState("networkidle");
  const field = page.locator("#username");
  if ((await field.count()) && !(await field.inputValue())) await field.fill(USERS.flows.username);
  await shot(page, DIR, "theme-07-reset-password");
  await page.locator('input[type="submit"]').click();
  await page.waitForLoadState("networkidle");
  await shot(page, DIR, "theme-08-reset-sent");

  // Admin "send required actions" email (verify email + update password)
  const [flowsUser] = await adminApi<{ id: string }[]>(`/users?username=${encodeURIComponent(USERS.flows.username)}&exact=true`);
  await fetch(`${URLS.keycloak}/admin/realms/demo/users/${flowsUser.id}/execute-actions-email`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${await kcAdminToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify(["VERIFY_EMAIL", "UPDATE_PASSWORD"]),
  });
  await page.waitForTimeout(2000);

  // ── MailHog: inbox + rendered HTML of each email ─────────────────────────
  await page.goto(URLS.mailhog);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1000);
  await shot(page, DIR, "theme-09-mailhog-inbox");
  const count = await page.locator(".msglist-message").count();
  for (let i = 0; i < count; i++) {
    await page.goto(URLS.mailhog);
    await page.waitForLoadState("networkidle");
    const row = page.locator(".msglist-message").nth(i);
    const subject = (await row.innerText()).toLowerCase();
    await row.click();
    await page.waitForTimeout(1500);
    const name = subject.includes("reset") ? "theme-10-email-reset-password" : "theme-11-email-required-actions";
    await shot(page, DIR, name);
  }

  await ctx.close();
}
