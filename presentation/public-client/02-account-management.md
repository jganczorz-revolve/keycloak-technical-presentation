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

> Known theme issue: in the `revolve` Account Console theme, the sidebar links (*Personal info*, *Account security*, *Applications*) render white on white, so they're invisible in this screenshot. The links are there and keyboard-accessible. The fix belongs in `keycloak-theme/src/account/main.css` (nav link colour).

**2. Back to the app.** The PWA still has its own tokens in `sessionStorage`, so it's still logged in.

![Back in the PWA](img/09-back-to-app.png)

What the user can do in the console: edit **Personal info**, including the multi-valued `institution` attribute declared in the realm's user profile. Under **Account security → Signing in**: change password, set up OTP / recovery codes / security key / passkey, and remove credentials. Under **Device activity**: see and sign out sessions. Under **Applications**: see granted apps. The [sign-in flows](../keycloak/03-sign-in-flows.md) page shows these screens filled in.

Next: [token storage](03-token-storage.md)
