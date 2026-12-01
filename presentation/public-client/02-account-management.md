# Public client: account management (PWA)

The PWA has **no account management code of its own**. It links to Keycloak's **Account Console** (the `account` client, themed with `revolve`) and relies on SSO, so the user never logs in a second time.

```
http://localhost:8080/realms/demo/account/?referrer=pwa-client&referrer_uri=http://localhost:3000/
```

- `referrer` / `referrer_uri` make the console show a **"Back to pwa-client"** link.
- `referrer_uri` must match one of the client's valid redirect URIs (`http://localhost:3000/*`), otherwise Keycloak ignores it.

The link is built in [`pwa/src/auth/AuthProvider.tsx`](../../pwa/src/auth/AuthProvider.tsx) (`ACCOUNT_URL`).

```mermaid
sequenceDiagram
  participant B as Browser
  participant K as Keycloak
  Note over B,K: KEYCLOAK_IDENTITY cookie on :8080 from the PWA login
  B->>K: GET /realms/demo/account/?referrer=pwa-client…
  K->>K: Account Console (its own public OIDC client "account-console")
  K-->>B: SSO cookie valid → no login form, console loads
  B->>B: "Back to pwa-client" → http://localhost:3000/
```

**1. Account Console, opened from the PWA without a login prompt.** The console is a separate OIDC client (`account-console`). It gets its own tokens silently because the browser already holds Keycloak's SSO cookie.

![Account Console](img/08-account-console.png)

**2. Account security → Signing in.** Every credential type the realm's login flow supports, with *Set up* / *Update* / *Delete*. Each *Set up* button is an Application Initiated Action (`kc_action=…`) that the console starts for itself. Credentials belong to the **user**, not to an app: the passkey listed under *Passwordless* (provider *iCloud Keychain*) was registered from the [iOS app](../mobile/02-account-management.md) and shows up here too.

![Signing in](img/08a-account-signing-in.png)

**3. Account security → Device activity.** The user's Keycloak sessions, with the clients that use each one: the current browser session lists *PWA Client* and *Account Console* because both got their tokens from it. *Sign out* ends a session on the server, which also invalidates that session's refresh tokens.

![Device activity](img/08b-account-device-activity.png)

**4. Back to the app.** The PWA still has its own tokens in `sessionStorage`, so it's still logged in.

![Back in the PWA](img/09-back-to-app.png)

What the user can do in the console:

| Section | What it does |
|---|---|
| **Personal info** | Edit the profile, including the multi-valued `institution` attribute declared in the realm's user profile |
| **Account security → Signing in** | Change password; set up or remove OTP, recovery codes, security key, passkey |
| **Account security → Device activity** | See sessions and sign them out |
| **Applications** | See the apps the user has used and the access they were granted |

The [sign-in flows](../keycloak/03-sign-in-flows.md) page shows *Signing in* with every factor set up, and how each one is used at login.

Next: [token storage](03-token-storage.md)
