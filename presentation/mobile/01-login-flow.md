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
- **Steps 3–4 show *Sign in with Passkey*** because the realm has *Enable Passkeys* on (see [passkeys in the login form](#passkeys-in-the-login-form-enable-passkeys) below). The iOS shots were retaken with it. The Android shots of steps 3–4 are older and don't show the button. Retaking them would need the demo e-mail typed, and that is exactly when Chrome shows the owner's saved-password sheet. The Android username page with the button is shown below instead.
- > 📷 **Android, not captured:** on the physical phone Chrome shows Google Password Manager's *"Use saved password?"* sheet whenever an empty Keycloak field gets focus. That sheet lists the phone owner's real saved accounts, so those frames were deleted, and every Android screenshot here passed an automated check that no e-mail other than the demo accounts is on screen.

## Passkeys in the login form (*Enable Passkeys*)

Keycloak 26.3 added an **Enable Passkeys** switch to the default username forms (preview). It became fully supported in 26.4 ([release notes](https://www.keycloak.org/docs/latest/release_notes/index.html#passkeys-integrated-in-the-default-username-forms)). The switch lives under *Authentication → Policies → Webauthn Passwordless Policy*. The demo realm turns it on (`"webAuthnPolicyPasswordlessPasskeysEnabled": true` in [`realms/demo-realm.json`](../../realms/demo-realm.json)), and Keycloak 26.5 has the `PASSKEYS` feature enabled by default.

### iOS: sign in with a passkey from the first screen

A passkey was registered earlier through the app's Security screen (see [account management](02-account-management.md)).

| Username page | iOS passkey sheet (no e-mail typed) | Logged in |
|---|---|---|
| <img src="img/ios/25-username-passkey-button.png" width="220"> | <img src="img/ios/26-passkey-sheet-from-username.png" width="220"> | <img src="img/ios/27-logged-in-with-passkey.png" width="220"> |

**Android (Chrome Custom Tab):** the same page, same button.

<img src="img/android/13-custom-tab-passkey-button.png" width="220">

> 📷 **The Face ID scan itself isn't shown:** the simulator answers with a simulated match (`notifyutil -p com.apple.BiometricKit_Sim.pearl.match`). **Android passkey sign-in isn't captured** (see the note at the end of this page).

### How this changes the mobile experience

| | Switch off (before) | Switch on (now) |
|---|---|---|
| Steps to a passkey login | Log in → consent → **type e-mail** → Sign In → **Try Another Way** → **Passkey** → Sign in with Passkey → Face ID | Log in → consent → **Sign in with Passkey** → Face ID |
| Typing | the e-mail address | nothing |
| Where the passkey option is | hidden behind *Try Another Way*, after the e-mail step | a visible button on the first screen, and again on the password page next to *Try Another Way* |
| Second factor | skipped after a passkey | skipped after a passkey (unchanged: `Condition - credential`) |
| App code / release | n/a | **none**: everything happens in the system browser. The authorization request, PKCE, redirect and tokens are identical |

Remarks for the presentation:

- **The passkey becomes the visible shortcut on the first screen.** The username page gets a second, outlined button under the primary *Sign In*. The `revolve` theme picks it up as-is: Keycloakify 11.16 already renders Keycloak's `enableWebAuthnConditionalUI` flag on the username and password pages, so no theme code changed.
- **Username-less, one Face ID.** The passkey is a discoverable credential, so the iOS sheet names the account itself ("…with your passkey for user@demo.com?"). The user never types the e-mail on a phone keyboard, and the flow skips both the password and the second factor. Counting the iOS sheet's *Use Passkey*, the path went from 7 taps plus typing to 4 taps and one Face ID.
- **The button is shown to everyone.** Keycloak can't know before sign-in whether this phone holds a passkey, so users without one see it too. If they tap it, the iOS sheet's *More Options* offers other devices or a security key. Password users keep the familiar path: type the e-mail, then *Sign In*.
- **Autofill ("conditional UI") is wired up, but iOS didn't show it here.** The e-mail field is marked `autocomplete="username webauthn"` and the page starts a conditional WebAuthn request, which browsers use to list passkeys among the autofill suggestions. Inside `ASWebAuthenticationSession` on the iOS simulator, the keyboard bar showed only the generic *Passwords* key, not an inline passkey suggestion. So on iOS the **button** is the entry point users will actually see. On Android, focusing the field opens Chrome's own saved-credentials sheet, which lists passwords and passkeys from Google Password Manager. That isn't captured, because it shows the phone owner's personal accounts.
- **No app update needed.** This is a server-side switch. Every app that logs in through the system browser (iOS, Android, PWA, SSR) gets the new screen at once, and turning it off brings the old flow back.
- **Registration is unchanged.** Users still create the passkey through the Security screen (`kc_action=webauthn-register-passwordless`). Since 26.3 an app can add `skip_if_exists` to that AIA so it doesn't create a second passkey. The demo app doesn't use it.
- **Passkeys stay per platform.** A passkey in the iOS Keychain can't sign in on the Android phone, even though Keycloak lists it for both (see [account management](02-account-management.md)).

### Where else the passkey works: system browser, external browser, WebView

The app runs in SSO mode (`USE_OFFLINE_SESSION=false`, see [token storage](03-token-storage.md)) and the user has registered a passkey. Can they use it outside the login screen too? Two things decide the answer, and they're independent of each other:

- **The passkey** belongs to the platform's passkey provider (iCloud Keychain, Google Password Manager, or a third-party manager) and to the **RP ID**, which is Keycloak's host name. It doesn't belong to the app or to a browser session.
- **The SSO cookie** (`KEYCLOAK_IDENTITY`) belongs to a **browser's cookie jar**.

> ⚠️ **Not verified on a device.** Only the first row of each table was tried, as noted. The other rows come from the platform documentation (sources below). A device test of the WebView rows needs the setup listed under *What a WebView would need*.

#### iOS

| Where | Passkey? | Why | Shares the SSO cookie? | Verified |
|---|---|---|---|---|
| Login: `ASWebAuthenticationSession` | **Yes** | Has every web platform feature that Safari has, WebAuthn included, and the same iCloud Keychain | Yes (the app uses a non-ephemeral session) | ✅ simulator (screens above) |
| External browser: Safari | **Yes** | Same iCloud Keychain, same RP ID, so Safari offers the passkey for Keycloak's host | Yes, it's Safari's cookie jar | ⚠️ docs only |
| WebView: `react-native-webview` (`WKWebView`) | **Only with an Associated Domain** | Apple: an app can't use passkeys for a service it hasn't configured as an associated domain. Without `webcredentials:<RP ID>`, the WebAuthn call fails and *Sign in with Passkey* shows an error | **No**: WKWebView has its own cookie store | ⚠️ docs only |

#### Android

| Where | Passkey? | Why | Shares the SSO cookie? | Verified |
|---|---|---|---|---|
| Login: Chrome Custom Tab | **Yes** | It's Chrome: same WebAuthn, same passkey provider (Google Password Manager; on Android 14+ also third-party providers), and the autofill (conditional UI) works | Yes | ✅ physical phone (not captured, see the note below) |
| External browser: Chrome | **Yes** | Same provider, same RP ID. The Custom Tab opens in the **default browser**, so if that isn't Chrome, the "external browser" is that other browser and its passkey provider | Yes, if it's the same browser | ⚠️ docs only |
| WebView: `react-native-webview` (System WebView) | **Off by default** | WebView ships with WebAuthn disabled. It has to be turned on in native code, and the app has to be linked to Keycloak's host with Digital Asset Links. No conditional UI (autofill) in a WebView | **No**: the WebView is isolated from Chrome | ⚠️ docs only |

#### What a WebView would need

iOS (`WKWebView`):

- A real HTTPS host for Keycloak. An associated domain can't be `localhost`, and a physical iPhone can't reach the Mac's `localhost` anyway.
- `https://<keycloak host>/.well-known/apple-app-site-association` with `"webcredentials": { "apps": ["<TEAM_ID>.com.democlient.mobile"] }`. Keycloak doesn't serve this file, so a reverse proxy in front of it has to.
- The Associated Domains entitlement `webcredentials:<keycloak host>` in `mobile/ios/OAuth2DemoMobile/OAuth2DemoMobile.entitlements` (empty today). It needs a **paid** Apple Developer team. For testing, add `?mode=developer` and turn on *Settings → Developer → Associated Domains Development*.
- iOS 16 or later.

Android (System WebView):

- `androidx.webkit` ≥ 1.12 and `androidx.credentials`, then, behind `WebViewFeature.isFeatureSupported(WEB_AUTHENTICATION)`: `WebSettingsCompat.setWebAuthenticationSupport(settings, WEB_AUTHENTICATION_SUPPORT_FOR_APP)`. `react-native-webview` has no prop for this, so it needs a patch or an Expo config plugin.
- `https://<keycloak host>/.well-known/assetlinks.json` that lists `com.democlient.mobile` and the SHA-256 fingerprint of its signing certificate. Again, a proxy has to serve it.
- **Keycloak: Extra Origins.** In a WebView, the passkey response names the app as its origin (`android:apk-key-hash:<base64url SHA-256 of the signing certificate>`), not `https://<keycloak host>`. Keycloak rejects that unless the value is in *Authentication → Policies → Webauthn Passwordless Policy → Extra Origins* (since Keycloak 23). Add one entry per signing key (debug, release, Play App Signing).
- Google documents WebView passkeys as **first-party only**. If the identity provider is on a domain where you can't host `assetlinks.json`, use a Custom Tab (or Auth Tab).

Both platforms, for a device test: a public HTTPS host for Keycloak, for example a tunnel to a proxy that sends `Forwarded: host=<host>;proto=https` (Keycloak runs with `KC_PROXY_HEADERS=forwarded`) and serves the two files above. And a **new passkey** registered for that host: a passkey for `localhost` isn't offered on another RP ID.

**Takeaway for the talk:** the system browser (`ASWebAuthenticationSession` / Custom Tab) gets both the passkey and the SSO cookie. A WebView gets neither by default. With the app linked to the domain (on Android also the native opt-in and Extra Origins) it gets the passkey, but still not the SSO cookie, so the user logs in again. RFC 8252 rules out embedded WebViews for OAuth anyway: the app could read what the user types.

Sources: Apple, [Supporting passkeys](https://developer.apple.com/documentation/authenticationservices/supporting-passkeys); [passkeys.dev: iOS & iPadOS](https://passkeys.dev/docs/reference/ios/); [Apple Developer Forums: WKWebView and WebAuthn](https://developer.apple.com/forums/thread/726943); Android, [Choose the right passkey implementation](https://developer.android.com/identity/passkeys/architecture); Android, [Credential Manager in WebView](https://developer.android.com/identity/sign-in/credential-manager-webview); [Keycloak 23.0.0 release notes (Extra Origins)](https://www.keycloak.org/2023/11/keycloak-2300-released).

### Before: passkey behind *Try Another Way* (switch off)

The earlier capture, with *Enable Passkeys* off: username → *Try Another Way* → *Passkey* → Face ID. With the switch on, this path still works from the password page.

| Choose method | Passkey page | iOS passkey sheet | Logged in |
|---|---|---|---|
| <img src="img/ios/21-login-try-another-way.png" width="200"> | <img src="img/ios/22-login-passkey.png" width="200"> | <img src="img/ios/23-passkey-signin-sheet.png" width="200"> | <img src="img/ios/24-logged-in-with-passkey.png" width="200"> |

> 📷 **Android passkey login not captured:** creating or using a passkey on the physical phone goes through Google Password Manager on the owner's personal Google account. Android also blocks screenshots (FLAG_SECURE) while the fingerprint / screen-lock prompt is up. The README documents that the flow works on the device: Security → Passkey → Set up → Google Password Manager "Create passkey" → later "Sign in with Passkey".

Next: [account management](02-account-management.md) · [token storage](03-token-storage.md)
