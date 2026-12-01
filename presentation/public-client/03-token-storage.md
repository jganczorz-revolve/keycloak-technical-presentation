# Public client: token storage and SSO (PWA)

## Where the tokens live

`oidc-client-ts` keeps the whole `User` object in **`sessionStorage`** under `oidc.user:<authority>:<client_id>`. This is the library default, and the demo doesn't change it.

![sessionStorage contents](img/07-session-storage.png)

> 📷 Rendered from `sessionStorage` read out of the logged-in page (values shortened). DevTools itself can't be captured headlessly.

What the capture shows:

| Item | Where | Notes |
|---|---|---|
| `access_token` (5 min) | sessionStorage | Sent as `Bearer` by the SPA |
| `refresh_token` | sessionStorage | Tied to the Keycloak SSO session (idle 30 min / max 10 h) |
| `id_token` | sessionStorage | Used as `id_token_hint` at logout |
| localStorage | empty | |
| Cookies on `:3000` | none | The SPA itself sets no cookies |
| `KEYCLOAK_IDENTITY`, `KEYCLOAK_SESSION` | cookies on `localhost:8080` (Keycloak), path `/realms/demo/` | The **SSO session**. HttpOnly, so the SPA can't read them |

Trade-offs to call out in the talk:

- **Any JavaScript on the page can read `sessionStorage`.** An XSS bug exposes the tokens, refresh token included. Mitigations: a strict CSP, short access token lifetime (300 s here), refresh token rotation, or move tokens server-side, which is exactly the [private client](../private-client/03-token-storage.md) pattern (BFF).
- `sessionStorage` is **per tab** and is cleared when the tab closes. That's less exposure than `localStorage`, but a new tab starts logged out…

## …and SSO fills the gap

A new tab has an empty `sessionStorage`, so the SPA shows "Log in":

![New tab, logged out](img/10-new-tab-logged-out.png)

Clicking it runs the full authorization code + PKCE flow again. Keycloak sees its SSO cookie and **doesn't show a form**: the redirect bounces straight back with a code. During the capture no `/login-actions/` page loaded at all.

![New tab, logged in through SSO](img/11-new-tab-sso.png)

So the SPA's "session" is really two layers:

```mermaid
flowchart LR
  A["SPA tokens<br/>(sessionStorage, per tab, 5 min AT)"] -- expired or new tab --> B["Keycloak SSO session<br/>(cookie on :8080, 30 min idle / 10 h max)"]
  B -- still valid --> C["silent new code → new tokens"]
  B -- gone --> D["login form"]
```

The same SSO session is what lets the [Account Console](02-account-management.md), the SSR app and the mobile app's in-browser steps skip the login form.
