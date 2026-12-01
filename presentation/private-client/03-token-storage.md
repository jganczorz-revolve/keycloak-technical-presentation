# Private client: token storage and SSO (SSR)

## Encrypted, HttpOnly cookies: tokens never reach JavaScript

The SSR app stores tokens in **three iron-session cookies**, each sealed (encrypted + authenticated) with `SESSION_SECRET` ([`ssr/lib/session.ts`](../../ssr/lib/session.ts)):

| Cookie | Contents | Lifetime | Why |
|---|---|---|---|
| `access_token` | access token, id token, `expiresAt`, user summary | `maxAge = expires_in` (300 s) | The browser discards it when the token expires, and the middleware then refreshes |
| `refresh_token` | refresh token | session cookie (no `maxAge`) | Cleared when the browser closes, which forces a fresh login |
| `oidc_state` | `state`, `code_verifier`, `next` | login → callback only | PKCE handshake; deleted in the callback |

Captured right after login:

![Cookies](img/05-cookies.png)

> 📷 Rendered from `context.cookies()` after the login (values shortened). DevTools can't be screenshotted headlessly.

What the capture shows:

- `access_token` / `refresh_token` are **HttpOnly** and their values are `Fe26.2*…` iron seals, not JWTs. In the page, `document.cookie` was `""` and both `sessionStorage` and `localStorage` were empty. An XSS bug can't steal the tokens.
- The `access_token` cookie expires in ~300 s. `refresh_token` is a session cookie.
- `KEYCLOAK_IDENTITY` / `KEYCLOAK_SESSION` (path `/realms/demo/`) are **Keycloak's SSO session**, not the app's.
- Cookies are scoped by host, not port, so all of these sit on `localhost`. In production the app and Keycloak live on different hosts.
- Cookie size: the sealed `access_token` cookie is ~3.7 KB, close to the 4 KB per-cookie limit. That's one reason the tokens are split. Larger tokens (many roles or claims) would need a server-side session store with only an ID in the cookie.

## Two sessions, two lifetimes

```mermaid
flowchart LR
  subgraph App ["SSR app (localhost:3001)"]
    AT["access_token cookie<br/>5 min"] --> RT["refresh_token cookie<br/>browser session"]
  end
  subgraph KC ["Keycloak (localhost:8080)"]
    SSO["SSO session cookie<br/>30 min idle / 10 h max"]
  end
  AT -- expired --> R["/api/auth/refresh<br/>(server → Keycloak, refresh_token grant)"]
  RT -- gone --> L["/api/auth/login"] --> SSO
  SSO -- valid --> Silent["code issued without a form"]
  SSO -- gone --> Form["login form"]
```

- **Expired access token:** silent server-side refresh. The refresh token is bound to the Keycloak SSO session, so it stops working when that session times out.
- **Browser restarted** (`refresh_token` gone): the app redirects to Keycloak. If the SSO cookie survived, no form appears. Otherwise the user logs in again.
- **Logout** ends both: the app's cookies are destroyed and `end_session` (with `id_token_hint`) kills the SSO session. Other apps in that browser lose the SSO session too: their next login shows a form. Tokens they already hold (e.g. the PWA's `sessionStorage`) stay usable until they expire, because no front- or back-channel logout is configured in this demo.

Compare: [public client storage](../public-client/03-token-storage.md) (tokens in `sessionStorage`) and [mobile](../mobile/03-token-storage.md) (refresh token in Keychain / Keystore).
