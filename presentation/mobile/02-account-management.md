# Mobile: account management (iOS + Android)

The web apps link to Keycloak's Account Console. The mobile app builds **native screens** on top of two Keycloak mechanisms:

| Screen | Mechanism | Endpoint / parameter |
|---|---|---|
| **Profile** | Account REST API, using the user's access token (`aud: account`, `manage-account` role) | `GET /realms/demo/account/?userProfileMetadata=true`, `POST /realms/demo/account/` |
| **Security** (list) | Account REST API | `GET /realms/demo/account/credentials` |
| **Security** (actions) | **Application Initiated Actions (AIA)**: a normal authorization request + `kc_action=<action>` | `UPDATE_PASSWORD`, `CONFIGURE_TOTP`, `CONFIGURE_RECOVERY_AUTHN_CODES`, `webauthn-register`, `webauthn-register-passwordless`, `delete_credential:<id>` |

Code: [`mobile/src/account/api.ts`](../../mobile/src/account/api.ts) (REST, retries once after a refresh on 401), [`mobile/app/profile.tsx`](../../mobile/app/profile.tsx), [`mobile/app/security.tsx`](../../mobile/app/security.tsx), and `runAction` in [`mobile/src/auth/useAuth.tsx`](../../mobile/src/auth/useAuth.tsx).

## Profile: a form generated from the realm's user profile

The form fields, labels, validation and "multivalued" flags come from `userProfileMetadata`. The app has no hard-coded fields. `institution` is a custom multi-valued attribute declared in the realm.

| | iOS | Android |
|---|---|---|
| Profile | <img src="img/ios/07-profile.png" width="260"> | <img src="img/android/06-profile.png" width="260"> |
| After save | <img src="img/ios/08-profile-saved.png" width="260"> | <img src="img/android/07-profile-saved.png" width="260"> |

On iOS the capture **added** `Institution B` and saved. Android then loaded the profile already showing both values (same Keycloak user), **removed** `Institution B` and saved. The Admin API confirmed `institution = ["Institution A"]` afterwards.

## Security: credentials + AIA

| | iOS | Android |
|---|---|---|
| Account actions | <img src="img/ios/09-security.png" width="260"> | <img src="img/android/08-security.png" width="260"> |
| Authenticators (from `/account/credentials`) | <img src="img/ios/10-security-authenticators.png" width="260"> | <img src="img/android/09-security-authenticators.png" width="260"> |

`/account/credentials` only lists authenticator types that the realm's login flow can actually use. Without the custom `browser-passkeys` flow, this screen would show just Password + OTP ([sign-in flows](../keycloak/03-sign-in-flows.md)).

### How an AIA works

```mermaid
sequenceDiagram
  participant A as App
  participant SB as System browser (has SSO cookie)
  participant K as Keycloak
  A->>SB: /auth?client_id=mobile-client&…&kc_action=CONFIGURE_TOTP
  SB->>K: SSO cookie → no login form
  K-->>SB: required-action page (e.g. scan QR code)
  SB->>K: submit
  K-->>SB: 302 → callback?code=…&kc_action_status=success|cancelled|error
  SB-->>A: deep link → exchange code → fresh tokens
```

### iOS: set up OTP, register a passkey, remove a credential

| 1. `CONFIGURE_TOTP`, no login thanks to SSO | 2. OTP listed | 3. `webauthn-register-passwordless` |
|---|---|---|
| <img src="img/ios/11-aia-configure-totp.png" width="220"> | <img src="img/ios/12-otp-configured.png" width="220"> | <img src="img/ios/13-aia-passkey-register.png" width="220"> |

| 4. Simulator without Face ID | 5. Cancelled → Keycloak error page | 6. With Face ID enrolled: iOS passkey sheet |
|---|---|---|
| <img src="img/ios/14-passkey-needs-biometrics.png" width="220"> | <img src="img/ios/15-passkey-cancelled-error.png" width="220"> | <img src="img/ios/16-passkey-save-sheet.png" width="220"> |

| 7. Keycloak asks for a label | 8. Passkey listed | 9. `delete_credential:<id>` confirmation |
|---|---|---|
| <img src="img/ios/17-passkey-label.png" width="220"> | <img src="img/ios/18-passkey-registered.png" width="220"> | <img src="img/ios/19-aia-delete-credential.png" width="220"> |

| 10. OTP removed |
|---|
| <img src="img/ios/20-otp-removed.png" width="220"> |

Notes:

- The OTP secret was read from the "Unable to scan?" view and the code was computed with `otplib`, standing in for an authenticator app.
- Step 4 is real simulator behaviour: passkeys need enrolled biometrics. After `notifyutil … enrollmentChanged` the sheet in step 6 appears.
- > 📷 **The Face ID animation isn't captured**: the match is simulated.

### Android: AIA round trip

| 1. `CONFIGURE_RECOVERY_AUTHN_CODES` page (no login) | 2. Cancelled → back in app, still "Not set up" | 3. `webauthn-register-passwordless` page |
|---|---|---|
| <img src="img/android/10-aia-recovery-codes.png" width="220"> | <img src="img/android/11-aia-cancelled.png" width="220"> | <img src="img/android/12-aia-passkey-register.png" width="220"> |

The passkey registered on iOS shows up on Android too (step 2, *Passwordless*), because credentials live in Keycloak, not on the device. The private key itself stays in the iOS simulator's keychain, though, so Android can't use that passkey to sign in.

> 📷 **Android, not captured:** the Google Password Manager "Create passkey" sheet and the fingerprint / screen-lock prompt. They run on the phone owner's personal Google account, and the biometric prompt is FLAG_SECURE (blocked from screencap). The capture stopped at the Keycloak page (step 3) and pressed Cancel.

Next: [token storage](03-token-storage.md)
