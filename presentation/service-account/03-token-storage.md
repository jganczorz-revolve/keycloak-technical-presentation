# Service account: token storage (and why there's no SSO)

| | Service account (Express) |
|---|---|
| Stored where | **In process memory**: one `TokenSet` field on the `ServiceAccountClient` singleton |
| Persisted | Never. A restart simply requests a new token |
| Refresh token | None. Keycloak doesn't issue one for `client_credentials` by default, and none is needed: the service can always re-authenticate with its secret |
| Renewal | Lazy: `tokenSet.expired()` is checked on every call, and a new grant runs when needed (lifetime 300 s) |
| Session / SSO | **None.** No user, no browser, no Keycloak cookie, and no SSO session to reuse or log out of |
| The real long-lived secret | `KEYCLOAK_CLIENT_SECRET` (env var in `docker-compose.yml`). In production it belongs in a secret manager. Consider `private_key_jwt` / mTLS client auth instead of a shared secret |

```mermaid
stateDiagram-v2
  [*] --> NoToken
  NoToken --> Valid: client_credentials grant
  Valid --> Valid: getAccessToken() → cached
  Valid --> Expired: 300 s
  Expired --> Valid: client_credentials grant
  Valid --> NoToken: process restart
```

In Jaeger, the first `GET /protected/users` after startup includes a `POST …/token` (the grant) before the Admin API call. Later requests inside the 5-minute window go straight to the admin endpoint with no grant. That's the cache at work (see [OTel](../otel/README.md)).

**Compared with the user-facing clients:**

| Client | Where the token lives | What keeps the user "logged in" |
|---|---|---|
| [Public (PWA)](../public-client/03-token-storage.md) | `sessionStorage` (JS-readable) | Keycloak SSO cookie |
| [Private (SSR)](../private-client/03-token-storage.md) | sealed HttpOnly cookies | refresh token cookie + Keycloak SSO cookie |
| [Mobile](../mobile/03-token-storage.md) | refresh token in Keychain / Keystore | offline token, or SSO session in the system browser |
| Service account | process memory | nothing. It's not a login, just a credential exchange |

Next: [validating callers' tokens: introspection vs JWKS](04-token-validation.md)
