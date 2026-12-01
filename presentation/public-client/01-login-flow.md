# Public client: login flow (PWA)

**App:** `pwa/` (React 18 + Vite, served by nginx on `:3000`)
**Client:** `pwa-client`, **public** (no secret), Authorization Code + **PKCE S256**
**Library:** [`react-oidc-context`](https://github.com/authts/react-oidc-context) → `oidc-client-ts`

A public client runs entirely in the user's browser, so it can't keep a secret. PKCE replaces the secret: the SPA makes a random `code_verifier`, sends only its hash (`code_challenge`) on the authorize request, and proves it holds the original when it redeems the code. A stolen code is useless without the verifier.

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser (SPA :3000)
  participant K as Keycloak (:8080)
  B->>B: create code_verifier + state, code_challenge = SHA256(verifier)
  B->>K: GET /auth?client_id=pwa-client&code_challenge=…&code_challenge_method=S256&state=…
  K->>B: login form (username → password, browser-passkeys flow)
  B->>K: credentials
  K-->>B: 302 → :3000/callback?code=…&state=…
  B->>K: POST /token (code + code_verifier, no client_secret)
  K-->>B: access_token, id_token, refresh_token
  B->>B: oidc-client-ts stores the User in sessionStorage
```

The whole configuration ([`pwa/src/auth/AuthProvider.tsx`](../../pwa/src/auth/AuthProvider.tsx)):

```tsx
const oidcConfig = {
  authority: "http://localhost:8080/realms/demo",
  client_id: "pwa-client",
  redirect_uri: window.location.origin + "/callback",
  post_logout_redirect_uri: window.location.origin,
  // PKCE S256 is the default in oidc-client-ts
};
```

Keycloak enforces PKCE for this client (`pkce.code.challenge.method = S256` in [`realms/demo-realm.json`](../../realms/demo-realm.json)). An authorize request without a challenge is rejected.

## Walkthrough

**1. Logged out.** The SPA has no tokens. "Log in" calls `auth.signinRedirect()`.

![PWA logged out](img/01-home-logged-out.png)

**2–3. Keycloak login (revolve theme).** The realm's browser flow is `browser-passkeys`, so login takes two steps: username first, then password. "Try another way" offers a passkey once one is registered (see [sign-in flows](../keycloak/03-sign-in-flows.md)).

![Keycloak username step](img/02-keycloak-username.png)
![Keycloak password step](img/03-keycloak-password.png)

**4. Back in the SPA.** `oidc-client-ts` exchanged the code at the token endpoint directly from the browser.

![PWA logged in](img/04-home-logged-in.png)

**5. Token claims.** The access token is a JWT. Realm roles arrive in `realm_access.roles` through Keycloak's built-in `roles` client scope.

![Token claims](img/05-token-claims.png)

**6. The two requests the browser makes.** Captured from the network during the login above (values shortened). The authorize request carries `code_challenge` + `S256`, the token request carries `code_verifier`, and **no `client_secret` appears anywhere**.

![PKCE request parameters](img/06-pkce-requests.png)

> 📷 This table was rendered from network data that Playwright captured during the login. Browser DevTools can't be screenshotted from a headless browser.

## Logout

`auth.signoutRedirect()` sends the browser to Keycloak's `end_session_endpoint` with `id_token_hint` and `post_logout_redirect_uri`. Keycloak ends the SSO session and returns to the app.

![Logged out](img/12-logged-out.png)

Next: [account management](02-account-management.md) · [token storage](03-token-storage.md)
