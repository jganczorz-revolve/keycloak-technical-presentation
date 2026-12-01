# Mobile: login flow (iOS + Android)

**App:** `mobile/` (Expo SDK 58, React Native 0.88), one codebase for both platforms
**Client:** `mobile-client`, **public**, Authorization Code + **PKCE S256**
**Libraries:** `expo-auth-session` (system browser + PKCE), `expo-secure-store` (Keychain / Keystore)

A native app is a public client: anyone can unpack the binary, so it can't hold a secret. Following RFC 8252 (OAuth for native apps), the login page runs in the **system browser**, not in a WebView:

| | iOS | Android |
|---|---|---|
| Browser | `ASWebAuthenticationSession` (shares Safari cookies, non-ephemeral) | Chrome Custom Tab |
| Redirect back | custom scheme `com.democlient.mobile:///callback` | same |
| Reaches Keycloak at | `localhost:8080` (simulator shares the Mac's network) | `localhost:8080` via `adb reverse tcp:8080 tcp:8080` |

The app never sees the password, and the browser's Keycloak SSO cookie is shared with later account actions (see [account management](02-account-management.md)).

```mermaid
sequenceDiagram
  autonumber
  participant A as App
  participant SB as System browser
  participant K as Keycloak
  A->>A: code_verifier, state (expo-auth-session, usePKCE)
  A->>SB: open /auth?client_id=mobile-client&code_challenge=…&redirect_uri=com.democlient.mobile:///callback
  SB->>K: login form
  K-->>SB: 302 → com.democlient.mobile:///callback?code=…
  SB-->>A: deep link (browser closes)
  A->>K: POST /token (code + code_verifier) from the app's own HTTP client
  K-->>A: access token (memory), refresh token (SecureStore)
```

The configuration is static and visible in [`mobile/src/auth/config.ts`](../../mobile/src/auth/config.ts) (`DISCOVERY`, `AUTH_CONFIG`). The flow is in [`mobile/src/auth/useAuth.tsx`](../../mobile/src/auth/useAuth.tsx).

## Walkthrough

These captures ran with `USE_OFFLINE_SESSION=false` (the subtitle says "SSO session"). The offline-token variant is compared in [token storage](03-token-storage.md).

| Step | iOS (iPhone 18 Pro simulator) | Android (Nokia X10, Android 14) |
|---|---|---|
| 1. Logged out | <img src="img/ios/01-home-logged-out.png" width="260"> | <img src="img/android/01-home-logged-out.png" width="260"> |
| 2. System consent (iOS only) | <img src="img/ios/02-aswebauth-consent.png" width="260"> | No equivalent: the Custom Tab opens directly |
| 3. Username (Keycloak in the system browser) | <img src="img/ios/03-keycloak-username.png" width="260"> | <img src="img/android/02-custom-tab-username.png" width="260"> |
| 4. Password | <img src="img/ios/04-keycloak-password.png" width="260"> | <img src="img/android/03-custom-tab-password.png" width="260"> |
| 5. Back in the app | <img src="img/ios/05-home-logged-in.png" width="260"> | <img src="img/android/04-home-logged-in.png" width="260"> |
| 6. Decoded access token | <img src="img/ios/06-token-claims.png" width="260"> | <img src="img/android/05-token-claims.png" width="260"> |

Notes:

- **iOS step 2** is the system prompt *"OAuth2DemoMobile wants to use localhost to sign in"*. iOS shows it every time an app opens a non-ephemeral `ASWebAuthenticationSession`, because the session can read Safari's cookies.
- **iOS** also offered to save the password in *Passwords* after step 4. The capture declined ("Not Now").
- > 📷 **Android, not captured:** on the physical phone Chrome shows Google Password Manager's *"Use saved password?"* sheet whenever an empty Keycloak field gets focus. That sheet lists the phone owner's real saved accounts, so those frames were deleted, and every Android screenshot here passed an automated check that no e-mail other than the demo accounts is on screen.

## Passkey login (iOS)

After a passkey was registered through the app (see [account management](02-account-management.md)), the same flow can skip the password. Username → *Try Another Way* → *Passkey* → Face ID:

| Choose method | Passkey page | iOS passkey sheet | Logged in |
|---|---|---|---|
| <img src="img/ios/21-login-try-another-way.png" width="200"> | <img src="img/ios/22-login-passkey.png" width="200"> | <img src="img/ios/23-passkey-signin-sheet.png" width="200"> | <img src="img/ios/24-logged-in-with-passkey.png" width="200"> |

> 📷 **The Face ID scan itself isn't shown:** the simulator answers with a simulated match (`notifyutil -p com.apple.BiometricKit_Sim.pearl.match`).
>
> 📷 **Android passkey login not captured:** creating or using a passkey on the physical phone goes through Google Password Manager on the owner's personal Google account. Android also blocks screenshots (FLAG_SECURE) while the fingerprint / screen-lock prompt is up. The README documents that the flow works on the device: Security → Passkey → Set up → Google Password Manager "Create passkey" → later "Sign in with Passkey".

Next: [account management](02-account-management.md) · [token storage](03-token-storage.md)
