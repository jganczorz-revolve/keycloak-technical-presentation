# Supported sign-in flows

The realm binds a custom browser flow, **`browser-passkeys`**, in place of Keycloak's default `browser` flow:

```
Cookie                                   ALTERNATIVE   ← existing SSO session: no form at all
browser-passkeys forms                   ALTERNATIVE
├── Username Form                        REQUIRED      ← step 1: identify the user
├── first factor                         REQUIRED
│   ├── Password Form                    ALTERNATIVE   ← step 2a
│   └── WebAuthn Passwordless (passkey)  ALTERNATIVE   ← step 2b: "Try another way"
└── second factor                        CONDITIONAL
    ├── Condition - user configured      REQUIRED      ← only if the user has a 2nd factor
    ├── Condition - credential           REQUIRED      ← skipped when a passkey was used
    ├── OTP Form                         ALTERNATIVE
    ├── WebAuthn Authenticator           ALTERNATIVE   ← security key as 2nd factor
    └── Recovery Authentication Code     ALTERNATIVE
```

Why a custom flow: Keycloak only offers an authenticator for **setup** (Account Console, `GET /account/credentials`, the mobile Security screen) when the login flow can actually **use** it. With the default flow, users could only set up a password and OTP.

```mermaid
flowchart TD
  S([/auth]) --> C{SSO cookie?}
  C -- yes --> OK([code issued])
  C -- no --> U[Username]
  U --> F{first factor}
  F -- password --> P[Password]
  F -- try another way --> PK["Passkey (WebAuthn, UV)"]
  PK --> OK
  P --> Q{2nd factor configured?}
  Q -- no --> OK
  Q -- yes --> T{choose}
  T --> OTP[OTP code] --> OK
  T --> SK["Security key (WebAuthn)"] --> OK
  T --> RC[Recovery code] --> OK
```

## Configuration in the admin console

**Authentication → flows.** `browser-passkeys` is bound as the *browser flow*.
![Authentication flows](img/flows-01-authentication-list.png)

**The flow itself**
![browser-passkeys flow](img/flows-02-browser-passkeys.png)

**Required actions.** Every action a user can be sent to (by an admin, at registration, or as an AIA with `kc_action`). They're listed explicitly in the realm JSON.
![Required actions](img/flows-03-required-actions.png)

**Policies:** OTP (TOTP, SHA1, 6 digits, 30 s) and the passwordless WebAuthn policy (user verification for passkeys, and **Enable Passkeys** switched on, which adds passkey sign-in to the username and password pages; see step 5 below).
![OTP policy](img/flows-04-otp-policy.png)
![Passkey policy](img/flows-05-passkey-policy.png)

## Enrolling every factor (self-service)

Captured with a fresh user, `flows@demo.com`, registered through the themed registration page. The rest happens in the Account Console → *Account security → Signing in*. Each "Set up" button is an AIA.

> 📷 **About the WebAuthn screens:** a headless browser has no real authenticator, so the capture script uses **Chrome's CDP virtual authenticator** (`WebAuthn.addVirtualAuthenticator`: platform, resident keys, user verification). Keycloak gets real WebAuthn ceremonies, but there's no OS prompt (Touch ID / Windows Hello / security-key blink) to show. For real OS passkey sheets see the [iOS captures](../mobile/02-account-management.md). TOTP codes come from `otplib` using the secret Keycloak shows under "Unable to scan?".

| Register | Signing in (nothing set up) |
|---|---|
| ![Register](img/flows-10-register.png) | ![Signing in empty](img/flows-11-signing-in-empty.png) |

| `CONFIGURE_TOTP` | `CONFIGURE_RECOVERY_AUTHN_CODES` |
|---|---|
| ![Configure TOTP](img/flows-12-configure-totp.png) | ![Recovery codes](img/flows-13-recovery-codes.png) |

| `webauthn-register` (security key, 2nd factor) | `webauthn-register-passwordless` (passkey) |
|---|---|
| ![WebAuthn register](img/flows-14-webauthn-register.png) | ![Passkey register](img/flows-15-passkey-register.png) |

**Everything configured:**
![Signing in configured](img/flows-16-signing-in-configured.png)

## Signing in with each path

Each login below starts with no SSO cookie (cookies cleared), so the whole flow runs.

**1. Username → password → second factor (OTP is the default when configured)**

| Password step | Second factor |
|---|---|
| ![Password step](img/flows-20-password-step.png) | ![Second factor](img/flows-21-second-factor.png) |

**2. "Try another way" → security key as the second factor**

| Choose second factor | WebAuthn (security key) |
|---|---|
| ![Try another way](img/flows-22-try-another-way.png) | ![WebAuthn login](img/flows-23-webauthn-login.png) |

**3. Lost the device: a recovery code (one-time use)**
![Recovery code](img/flows-24-recovery-code-login.png)

**4. Passwordless: username → "Try another way" → passkey.** No password, and **no second factor**, because the `Condition - credential` step skips 2FA after a passkey (the passkey already combines possession + user verification).

| Choose first factor | Passkey | Logged in |
|---|---|---|
| ![First factor choice](img/flows-25-first-factor-choice.png) | ![Passkey login](img/flows-26-passkey-login.png) | ![Logged in with passkey](img/flows-27-logged-in-with-passkey.png) |

**5. *Enable Passkeys*: "Sign in with Passkey" right on the username page.** Since Keycloak 26.3 (preview; fully supported in 26.4), the passwordless policy's *Enable Passkeys* switch adds passkeys to the default username forms. The username page gets a *Sign in with Passkey* button (modal UI). The e-mail field also becomes an autofill target (`autocomplete="username webauthn"`, conditional UI). One click and the authenticator sign the user in: no e-mail, no password, no second factor. Path 4 still works from the password page. The `revolve` theme needed no change: Keycloakify 11.16 renders both. On phones, see [mobile: passkeys in the login form](../mobile/01-login-flow.md#passkeys-in-the-login-form-enable-passkeys).

| Username page with *Sign in with Passkey* | Logged in |
|---|---|
| ![Username page with passkey button](img/flows-28-username-passkey-button.png) | ![Logged in with passkey from the username page](img/flows-29-logged-in-from-username.png) |

**6. Already logged in somewhere: the `Cookie` authenticator** satisfies the flow with no form. The [PWA new-tab capture](../public-client/03-token-storage.md) and every AIA in the [mobile app](../mobile/02-account-management.md) show this.

## Application Initiated Actions (AIA)

The same required actions can be started **by a client app** instead of the Account Console: a normal authorization request plus `kc_action=<action>`. Keycloak runs the action (after authenticating the user, via SSO if possible) and redirects back with `kc_action_status=success|cancelled|error`. The mobile app builds its whole Security screen on this ([mobile account management](../mobile/02-account-management.md)):

```
/realms/demo/protocol/openid-connect/auth?client_id=mobile-client&…&kc_action=CONFIGURE_TOTP
/realms/demo/protocol/openid-connect/auth?client_id=mobile-client&…&kc_action=delete_credential:<credentialId>
```
