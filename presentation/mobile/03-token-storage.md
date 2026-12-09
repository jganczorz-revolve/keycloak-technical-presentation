# Mobile: token storage, offline tokens vs SSO

## What is stored where

| Token | Where | Survives app restart? |
|---|---|---|
| Access token | React state (memory) only | No: re-created from the refresh token at launch |
| Refresh token | `expo-secure-store` → **iOS Keychain** / **Android Keystore**-encrypted storage, key `refresh_token` | Yes |
| ID token | not kept: user info is decoded from the access token | n/a |
| Keycloak SSO cookie | the **system browser's** cookie jar (Safari / Chrome), not the app | Depends on the mode below |

**Logout** doesn't open the browser. It calls `DELETE /account/sessions?current=true` (Account REST API, ends the Keycloak session) and revokes the refresh token at `/revoke` in parallel, then wipes SecureStore. The next login therefore shows the form again (iOS screenshot 21 in [login flow](01-login-flow.md)).

On launch, [`useAuth.tsx`](../../mobile/src/auth/useAuth.tsx) reads the refresh token from SecureStore and refreshes silently. Account REST calls retry once after a refresh when they get a `401`.

> 📷 **Not captured:** Keychain / Keystore contents. They're encrypted OS stores with no viewer for a third-party app's items (by design). Inspecting them would need a jailbroken or rooted device.

## Two session modes: `USE_OFFLINE_SESSION`

| | `true`: offline token | `false`: SSO session (used for the other captures) |
|---|---|---|
| Scopes | `openid offline_access` | `openid` |
| Refresh token | **Offline token**: survives SSO timeouts and Keycloak restarts (offline idle 30 days) | Regular refresh token, bound to the SSO session (30 min idle / 10 h max) |
| User experience | "Always logged in" on the device | Logged out when the SSO session ends; passkeys make logging in again quick |
| Browser SSO session | **Gone.** Keycloak converts the fresh SSO session into the offline session at code exchange | **Kept.** AIA, the Account Console and other apps reuse it |

Set with an env variable that Metro inlines (`EXPO_PUBLIC_USE_OFFLINE_SESSION`), so no native rebuild is needed:

```bash
USE_OFFLINE_SESSION=true npx expo start --dev-client --clear
```

### The same app in offline mode

| | iOS | Android |
|---|---|---|
| Home ("offline token") | <img src="img/ios/30-offline-home.png" width="240"> | <img src="img/android/30-offline-home.png" width="240"> |
| Claims: scope contains `offline_access` | <img src="img/ios/31-offline-claims.png" width="240"> | <img src="img/android/31-offline-claims.png" width="240"> |
| Security → "Update password" (AIA) **asks to log in again** | <img src="img/ios/32-offline-aia-asks-login.png" width="240"> | <img src="img/android/32-offline-aia-asks-login.png" width="240"> |

Compare the last row with the SSO-mode captures in [account management](02-account-management.md): there, the AIA went straight to the action page. In offline mode the browser's `KEYCLOAK_IDENTITY` cookie points at a session that was turned into the offline session, so Keycloak shows the login form. Closing the browser returns `kc_action_status=cancelled`:

<img src="img/android/33-offline-aia-cancelled.png" width="240">

```mermaid
flowchart TB
  L["Login in system browser<br/>(SSO session created)"] --> X{"scope has offline_access?"}
  X -- yes --> O["code exchange: SSO session → offline session<br/>app: offline refresh token in SecureStore<br/>browser: SSO cookie now dangling"]
  X -- no --> S["SSO session stays<br/>app: refresh token tied to it<br/>browser: SSO reused by AIA / Account Console"]
```

**Rule of thumb for the talk:** choose offline tokens when "never log me out" on the device matters most. Choose the SSO session when the app relies on Keycloak's browser-based self-service (AIA, passkeys, Account Console) or other apps should share the login.

The passkey and the SSO cookie are separate things. The passkey lives in the platform's passkey provider, tied to Keycloak's host name. The SSO cookie lives in the browser's cookie jar. The system browser gets both, and a WebView gets neither by default. See [where else the passkey works](01-login-flow.md#where-else-the-passkey-works-system-browser-external-browser-webview).
