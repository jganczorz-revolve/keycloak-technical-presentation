# Private (confidential) client: login flow (SSR)

**App:** `ssr/` (Next.js 14 App Router on `:3001`)
**Client:** `ssr-client`, **confidential** (`client_secret` stays on the server), Authorization Code (+ PKCE as defence in depth)
**Libraries:** `openid-client` 5 + `iron-session` 8

The browser never talks to Keycloak's token endpoint. It only follows redirects. The Next.js server holds the secret, exchanges the code over the Docker network, and keeps the tokens in encrypted HttpOnly cookies. This is the *backend-for-frontend* pattern.

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant S as SSR server (:3001)
  participant K as Keycloak
  B->>S: GET / (no session)
  S-->>B: 307 → /api/auth/login (middleware.ts)
  S->>S: state + code_verifier → oidc_state cookie (sealed)
  S-->>B: 307 → localhost:8080/…/auth?client_id=ssr-client&code_challenge=…
  B->>K: login form → credentials
  K-->>B: 302 → :3001/api/auth/callback?code=…&state=…
  B->>S: GET /api/auth/callback
  S->>K: POST keycloak:8080/…/token (code, code_verifier, client_id + client_secret)
  K-->>S: access, id, refresh tokens
  S-->>B: 307 → / + Set-Cookie access_token, refresh_token (sealed, HttpOnly), oidc_state deleted
```

Key code:

- [`ssr/app/api/auth/login/route.ts`](../../ssr/app/api/auth/login/route.ts): creates `state` + PKCE, stores them in the temporary `oidc_state` cookie, redirects.
- [`ssr/app/api/auth/callback/route.ts`](../../ssr/app/api/auth/callback/route.ts): `client.callback(…, { state, code_verifier })`, writes both token cookies.
- [`ssr/lib/keycloak.ts`](../../ssr/lib/keycloak.ts): **dual URLs.** Discovery and token calls use `http://keycloak:8080` (Docker network). The browser-facing `authorization_endpoint` / `end_session_endpoint` are rewritten to `http://localhost:8080`. A `Forwarded: host=localhost:8080` header on back-channel calls makes Keycloak resolve the public issuer, so refresh tokens validate.

## Walkthrough

**1. Opening any page redirects straight to Keycloak.** `middleware.ts` protects every route except `/api/auth/*`.

![Keycloak login from SSR](img/01-keycloak-username.png)

**2. Logged in.** The page is rendered on the server from the session cookie.

![SSR home](img/02-home-logged-in.png)

**3. What the browser actually sees.** Only redirects and HTML. No token request, no secret, no JWT in any response body.

![Redirect chain](img/03-redirect-chain.png)

> 📷 Rendered from the responses Playwright recorded during the login (long `Location` values shortened).

**4. Token claims**, decoded on the server and rendered as HTML.

![SSR token claims](img/04-token-claims.png)

## Refresh

The `access_token` cookie has `maxAge = expires_in` (300 s), so the browser drops it when the token expires. On the next request the middleware sees "no access token, but a refresh token" and redirects to `/api/auth/refresh?next=…`. That route calls Keycloak's token endpoint with `grant_type=refresh_token` and writes a fresh `access_token` cookie.

The capture deletes the cookie to simulate expiry. The navigation then went `/profile → /api/auth/refresh?next=/profile → /profile`, with no login page, and the cookie was replaced:

![After refresh](img/09-after-refresh.png)

## Logout

`/api/auth/logout` destroys both cookies and redirects to Keycloak's `end_session_endpoint` with `id_token_hint` + `post_logout_redirect_uri`. Keycloak ends the SSO session without a confirmation page and sends the user back to `/`. Since there's no session left, `/` leads straight to the login form:

![After logout](img/10-after-logout.png)

> Two bugs fixed while capturing this (commit *Fix SSR refresh issuer mismatch and double logout request*):
> 1. Refresh always failed with `Invalid token issuer. Expected 'http://keycloak:8080/realms/demo'`, because the back-channel host differs from the public issuer. The app silently fell back to an SSO re-login.
> 2. The "Log out" `<Link>` first fetched the route as an RSC prefetch (consuming the `id_token`), then navigated without `id_token_hint`, so Keycloak asked "Do you want to log out?". It's now a plain `<a>`.

Next: [account management](02-account-management.md) · [token storage](03-token-storage.md)
