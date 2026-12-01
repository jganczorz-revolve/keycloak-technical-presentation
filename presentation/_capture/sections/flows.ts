import type { Browser, BrowserContext, Page } from "playwright";
import { authenticator } from "otplib";
import { URLS, USERS, newContext, saveState, shot } from "../lib.ts";
import { adminApi } from "./admin.ts";

const DIR = "keycloak";
const ACCOUNT = `${URLS.realm}/account/`;
const SIGNING_IN = `${URLS.realm}/account/account-security/signing-in`;
const U = USERS.flows;

/** Chrome's virtual authenticator: a platform authenticator with resident keys + UV, like a phone/laptop. */
async function addVirtualAuthenticator(ctx: BrowserContext, page: Page) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  return { cdp, authenticatorId };
}

async function dump(page: Page, label: string) {
  await page.screenshot({ path: `.state/fail-${label}.png`, fullPage: true });
  console.log(`  ✖ ${label} at ${page.url()}`);
  console.log(await page.locator("button, a, input").evaluateAll((es) =>
    es.map((e) => `${e.tagName}#${e.id}[${(e as HTMLInputElement).type ?? ""}] ${e.textContent?.trim().slice(0, 40) ?? ""}`)));
}

let lastOtp = "";
async function freshOtp(secret: string): Promise<string> {
  // Keycloak rejects a code that was already used, so wait for the next 30 s window if needed.
  let code = authenticator.generate(secret);
  while (code === lastOtp) {
    await new Promise((r) => setTimeout(r, 2000));
    code = authenticator.generate(secret);
  }
  lastOtp = code;
  return code;
}

async function setUp(page: Page, label: RegExp, nth = 0) {
  await page.goto(SIGNING_IN);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: label }).nth(nth).click();
  await page.waitForURL(/login-actions|protocol\/openid-connect\/auth/);
  await page.waitForLoadState("networkidle");
}

async function backInConsole(page: Page) {
  await page.waitForURL(/\/account\//, { timeout: 20_000 });
  await page.waitForLoadState("networkidle");
}

async function logout(ctx: BrowserContext) {
  await ctx.clearCookies(); // drops the Keycloak SSO cookie: next visit = fresh login
}

async function usernameStep(page: Page) {
  await page.goto(ACCOUNT);
  await page.waitForSelector("#username");
  await page.fill("#username", U.username);
  await page.click("#kc-login");
  await page.waitForLoadState("networkidle");
}

export async function flows(browser: Browser) {
  // Clean slate: drop a flows user left by an earlier run (passkeys live in this run's virtual authenticator).
  const existing = await adminApi<{ id: string }[]>(`/users?username=${encodeURIComponent(U.username)}&exact=true`);
  for (const u of existing) {
    await fetch(`${URLS.keycloak}/admin/realms/demo/users/${u.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${await (await import("./admin.ts")).kcAdminToken()}` } });
  }

  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  const { cdp, authenticatorId } = await addVirtualAuthenticator(ctx, page);
  // With "Enable Passkeys" the username/password pages start a conditional (autofill) WebAuthn request.
  // An auto-approving virtual authenticator would answer it at once and sign in with the passkey, so
  // presence is off for the password logins and switched on only right before a passkey button is clicked.
  const presence = (enabled: boolean) =>
    cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled });
  page.on("dialog", (d) => void d.accept(d.message().toLowerCase().includes("label") ? "Demo device" : undefined));

  try {
    // ── Registration ───────────────────────────────────────────────────────
    await page.goto(ACCOUNT);
    await page.waitForSelector("#username");
    await page.getByRole("link", { name: /register/i }).click();
    await page.waitForSelector("#email");
    await page.fill("#email", U.username);
    await page.fill("#password", U.password);
    await page.fill("#password-confirm", U.password);
    await page.fill("#firstName", U.firstName);
    await page.fill("#lastName", U.lastName);
    await page.fill("#institution", "Institution C");
    await shot(page, DIR, "flows-10-register", { fullPage: true });
    await page.locator('input[type="submit"]').click();
    await backInConsole(page);

    await page.goto(SIGNING_IN);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1000);
    await shot(page, DIR, "flows-11-signing-in-empty", { fullPage: true });

    // ── OTP (CONFIGURE_TOTP) ───────────────────────────────────────────────
    await setUp(page, /Set up Authenticator application/i);
    await shot(page, DIR, "flows-12-configure-totp", { fullPage: true });
    await page.locator("#mode-manual").click();
    const secret = (await page.locator("#kc-totp-secret-key").innerText()).replace(/\s+/g, "");
    await page.fill("#totp", await freshOtp(secret));
    await page.fill("#userLabel", "Demo phone");
    await page.locator('#saveTOTPBtn, input[type="submit"]').first().click();
    await backInConsole(page);

    // ── Recovery codes (CONFIGURE_RECOVERY_AUTHN_CODES) ────────────────────
    await setUp(page, /Set up Recovery authentication codes/i);
    await shot(page, DIR, "flows-13-recovery-codes", { fullPage: true });
    const codes = (await page.locator("#kc-recovery-codes-list li, .kc-recovery-codes-list li").allInnerTexts())
      .map((t) => t.replace(/^\d+:\s*/, "").trim());
    await page.locator("#kcRecoveryCodesConfirmationCheck").check();
    await page.locator('#saveRecoveryAuthnCodesBtn, input[type="submit"]').first().click();
    await backInConsole(page);

    // ── Security key, 2nd factor (webauthn-register) ───────────────────────
    await setUp(page, /Set up Passkey/i, 0);
    await shot(page, DIR, "flows-14-webauthn-register");
    await page.locator("#registerWebAuthn, #authenticateWebAuthnButton").first().click();
    await backInConsole(page);

    // ── Passkey, passwordless (webauthn-register-passwordless) ─────────────
    await setUp(page, /Set up Passkey/i, 1);
    await shot(page, DIR, "flows-15-passkey-register");
    await page.locator("#registerWebAuthn, #authenticateWebAuthnButton").first().click();
    await backInConsole(page);

    await page.goto(SIGNING_IN);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1000);
    await page.setViewportSize({ width: 1280, height: 1700 });
    await shot(page, DIR, "flows-16-signing-in-configured");
    await page.setViewportSize({ width: 1280, height: 800 });

    // ── Login: password + OTP ──────────────────────────────────────────────
    await presence(false);
    await logout(ctx);
    await usernameStep(page);
    await shot(page, DIR, "flows-20-password-step");
    await page.fill("#password", U.password);
    await page.click("#kc-login");
    await page.waitForLoadState("networkidle");
    await shot(page, DIR, "flows-21-second-factor");
    const otpField = page.locator("#otp");
    if (!(await otpField.count())) {
      await page.locator("#try-another-way").click();
      await page.getByText(/Authenticator Application/i).first().click();
    }
    await page.fill("#otp", await freshOtp(secret));
    await page.click("#kc-login");
    await backInConsole(page);

    // ── Login: password + "Try another way" → security key ─────────────────
    await logout(ctx);
    await usernameStep(page);
    await page.fill("#password", U.password);
    await page.click("#kc-login");
    await page.waitForLoadState("networkidle");
    await page.locator("#try-another-way").click();
    await page.waitForLoadState("networkidle");
    await shot(page, DIR, "flows-22-try-another-way");
    await page.getByText(/Passkey|Security Key/i).first().click();
    await page.waitForLoadState("networkidle");
    await shot(page, DIR, "flows-23-webauthn-login");
    await presence(true);
    await page.locator("#authenticateWebAuthnButton").click();
    await backInConsole(page);
    await presence(false);

    // ── Login: password + recovery code ────────────────────────────────────
    await logout(ctx);
    await usernameStep(page);
    await page.fill("#password", U.password);
    await page.click("#kc-login");
    await page.waitForLoadState("networkidle");
    await page.locator("#try-another-way").click();
    await page.getByText(/Recovery Authentication Code/i).first().click();
    await page.waitForLoadState("networkidle");
    await page.fill("#recoveryCodeInput", codes[0]);
    await shot(page, DIR, "flows-24-recovery-code-login");
    await page.click("#kc-login");
    await backInConsole(page);

    // ── Login: passkey only (no password, no 2nd factor) ───────────────────
    await logout(ctx);
    await usernameStep(page);
    await page.locator("#try-another-way").click();
    await page.waitForLoadState("networkidle");
    await shot(page, DIR, "flows-25-first-factor-choice");
    await page.getByText(/Passkey/i).first().click();
    await page.waitForLoadState("networkidle");
    await shot(page, DIR, "flows-26-passkey-login");
    await presence(true);
    await page.locator("#authenticateWebAuthnButton").click();
    await backInConsole(page);
    await presence(false);
    await page.waitForTimeout(1000);
    await shot(page, DIR, "flows-27-logged-in-with-passkey");

    // ── Login: "Sign in with Passkey" on the username page (realm: Enable Passkeys) ──
    await logout(ctx);
    await page.goto(ACCOUNT);
    await page.waitForSelector("#authenticateWebAuthnButton");
    await page.waitForLoadState("networkidle");
    await shot(page, DIR, "flows-28-username-passkey-button");
    await presence(true);
    await page.locator("#authenticateWebAuthnButton").click();
    await backInConsole(page);
    await page.waitForTimeout(1000);
    await shot(page, DIR, "flows-29-logged-in-from-username");

    saveState("flows.json", { secretLength: secret.length, recoveryCodes: codes.length });
  } catch (e) {
    await dump(page, "flows");
    throw e;
  } finally {
    await ctx.close();
  }
}
