# Validating access tokens: introspection vs JWKS

**App:** `express/` acting as a **resource server**: it receives someone else's access token and decides whether to trust it.
**Endpoints:** two routes that do the same job in different ways, so you can compare them on the same token:

| Endpoint | Strategy | Asks Keycloak? | Credentials needed |
|---|---|---|---|
| `GET /protected` | **Remote**: token introspection ([RFC 7662](https://www.rfc-editor.org/rfc/rfc7662)) | on **every** request (`POST …/token/introspect`) | Express's client ID + secret |
| `GET /protected/jwks` | **Local**: verify the JWT signature with Keycloak's public keys (JWKS) and check the claims | only to download the keys (`GET …/certs`), once | none: the JWKS is public |

Both read `Authorization: Bearer <token>` from the caller and return `401` (with `WWW-Authenticate: Bearer`) when it's missing or rejected. Each response includes `durationMs`, the time the validation took inside Express.

## Getting a token to send

Any access token issued by the `demo` realm works. These are the two easiest:

```bash
# 1. A service token (client_credentials), the same grant Express uses for itself
T=$(curl -s -d grant_type=client_credentials -d client_id=express-client \
  -d client_secret=express-client-secret \
  http://localhost:8080/realms/demo/protocol/openid-connect/token | jq -r .access_token)

# 2. Or a user's token: log in to the PWA (http://localhost:3000) and copy access_token
#    from the oidc.user:… entry in sessionStorage (DevTools → Application)
```

```bash
curl -H "Authorization: Bearer $T" http://localhost:3002/protected        # introspection
curl -H "Authorization: Bearer $T" http://localhost:3002/protected/jwks   # local JWKS check
```

> **Issuer.** Callers get tokens from `http://localhost:8080`, so `iss` is `http://localhost:8080/realms/demo`, and both endpoints expect that issuer (`KEYCLOAK_PUBLIC_URL`). Express itself talks to Keycloak at `http://keycloak:8080` over the Docker network. For introspection that mismatch matters: Keycloak only accepts tokens whose issuer matches the URL it was called on, so Express sends `Forwarded: host=localhost:8080;proto=http`. The SSR app uses the same trick for its token calls ([private client](../private-client/01-login-flow.md)).

## 1. Remote: token introspection (`GET /protected`)

```mermaid
sequenceDiagram
  participant C as Caller (PWA user, service, curl)
  participant E as Express (:3002)
  participant K as Keycloak
  C->>E: GET /protected<br/>Authorization: Bearer <token>
  E->>K: POST /token/introspect<br/>token + client_id + client_secret
  K->>K: verify signature, exp, issuer<br/>look up session, user, client
  K-->>E: { active: true, sub, scope, realm_access, … }<br/>or { active: false }
  E-->>C: 200 claims  /  401 token inactive
  Note over E,K: on every request
```

[`express/src/auth/IntrospectionValidator.ts`](../../express/src/auth/IntrospectionValidator.ts):

```ts
const response = await fetch(`${internalRealmUrl}/protocol/openid-connect/token/introspect`, {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", Forwarded: "host=localhost:8080;proto=http" },
  body: new URLSearchParams({ token, client_id: clientId, client_secret: clientSecret }),
});
return response.json();   // { active: boolean, ...claims }
```

The route ([`protected.ts`](../../express/src/routes/protected.ts)) accepts the token only if `active` is `true` **and** `typ` is `Bearer`. Keycloak's introspection reports ID tokens as `active` too, so without the `typ` check an ID token would pass as an access token.

**A user's token from the PWA, introspected.** Keycloak returns the full claim set, including the current `active` state:

![GET /protected with the PWA user's token](img/08-protected-introspection.png)

## 2. Local: JWT signature + claims with the JWKS (`GET /protected/jwks`)

```mermaid
sequenceDiagram
  participant C as Caller
  participant E as Express (:3002)
  participant K as Keycloak
  C->>E: GET /protected/jwks<br/>Authorization: Bearer <token>
  opt first request, or unknown kid (key rotation)
    E->>K: GET /protocol/openid-connect/certs
    K-->>E: JWKS { keys: [ { kid, kty: RSA, n, e }, … ] }
  end
  E->>E: pick key by kid → verify RS256 signature<br/>check iss, exp/nbf, typ = Bearer
  E-->>C: 200 claims  /  401 { code: ERR_JWT_… }
  Note over E: no call to Keycloak once the keys are cached
```

[`express/src/auth/JwksTokenVerifier.ts`](../../express/src/auth/JwksTokenVerifier.ts) (with [`jose`](https://github.com/panva/jose)):

```ts
const jwks = createRemoteJWKSet(new URL(`${internalRealmUrl}/protocol/openid-connect/certs`), {
  cooldownDuration: 30_000,   // min. time between re-fetches on an unknown kid
  cacheMaxAge: 10 * 60_000,   // refresh the key set at least every 10 minutes
});

const { payload, protectedHeader } = await jwtVerify(token, jwks, {
  issuer: "http://localhost:8080/realms/demo",
  algorithms: ["RS256"],      // never "none" or HS256 with the public key as secret
  clockTolerance: 5,
});
if (payload.typ !== "Bearer") throw …;   // ID and refresh tokens are signed with the same keys
```

**The same user token, verified locally.** The response lists the header (`kid` picks the key from the JWKS) and the checks that ran:

![GET /protected/jwks with the PWA user's token](img/09-protected-jwks.png)

**A service token** (client_credentials) passes too. Note `aud: realm-management` and `sub` = the service-account user:

![GET /protected/jwks with a client_credentials token](img/01-protected-token.png)

> **Audience.** A production API should also require its own `aud`. In Keycloak you add an *Audience* mapper to a client scope, and the API then rejects tokens minted for someone else. The demo skips the check, because PWA tokens carry `aud: account` and service tokens `realm-management`, and neither is meant for Express.

## Rejections: both strategies agree

| Case | `GET /protected` (introspection) | `GET /protected/jwks` (local) |
|---|---|---|
| No `Authorization` header | `401 missing bearer token` | `401 missing bearer token` |
| One character of the signature changed | `401 token inactive` (`active: false`) | `401 ERR_JWS_SIGNATURE_VERIFICATION_FAILED` |
| ID token instead of an access token | `401 not an access token (typ: ID)`, from Express's own `typ` check | `401 ERR_JWT_CLAIM_VALIDATION_FAILED` (`typ`) |
| Expired | `401 token inactive` | `401 ERR_JWT_EXPIRED` |

![No token](img/10-no-token-401.png)
![Tampered token, local check](img/13-tampered-jwks.png)
![Tampered token, introspection](img/14-tampered-introspection.png)

## Revocation: where they disagree

A JWT is a signed statement that stays valid until `exp`. Only Keycloak knows what happened **after** it was issued. The demo takes the PWA user's token, logs the user out in the PWA (that ends the Keycloak session), and sends the **same** token again:

| | Before logout | After logout (same token) |
|---|---|---|
| `GET /protected` (introspection) | `200 active: true` | **`401 token inactive`**: the session is gone |
| `GET /protected/jwks` (local) | `200` | **`200`**: signature and `exp` are still fine |

![Introspection after logout](img/11-revoked-introspection.png)
![JWKS after logout](img/12-revoked-jwks.png)

The local check keeps accepting the token until it expires, which here is at most 5 minutes (the realm's access token lifespan, 300 s). Logout is the demo, but the same gap applies to anything an admin does after issuing: disabling the user, ending sessions in the admin console, or a *not before* revocation. Introspection asks Keycloak, so it sees the current state.

## The cost, in Jaeger

**Introspection: a Keycloak round-trip on every request.** `POST …/token/introspect` with Keycloak's own spans below it: client authentication, user session and DB lookups.

![GET /protected trace](../otel/img/05-trace-express-protected.png)

**JWKS, first request: one `GET …/certs`.** The key set is downloaded and cached:

![GET /protected/jwks, cold](../otel/img/08-trace-express-jwks-cold.png)

**JWKS, every later request: Express only.** No outgoing call; the whole request takes about 2 ms:

![GET /protected/jwks, warm](../otel/img/09-trace-express-jwks-warm.png)

Measured on the demo stack (`durationMs` in the responses: validation time inside Express, Keycloak on the same Docker host):

| | Introspection | JWKS |
|---|---|---|
| First request | ~20–40 ms | ~10–50 ms (downloads the JWKS) |
| Later requests | ~7–30 ms, every time | ~0.5–2.5 ms |

Across a real network to a shared Keycloak, the introspection numbers grow; the local check stays in microseconds to milliseconds.

## Comparison

| | Introspection (remote) | JWKS (local) |
|---|---|---|
| **Network per request** | 1 round-trip to Keycloak | none (after the key download) |
| **Latency** | network + Keycloak work | crypto only (~ms) |
| **Load on Keycloak** | grows with API traffic (client auth, session and DB lookups for every call) | ~0 (a `/certs` GET now and then) |
| **If Keycloak is down** | the API rejects everything (or must fail open) | keeps working with the cached keys until they rotate |
| **Revocation, logout, disabled user/client** | seen immediately | not seen until `exp` (300 s here) |
| **Credentials on the API** | a client ID + secret (a confidential client) | none: `/certs` is public |
| **Token format** | anything Keycloak issued: JWT, opaque, or *lightweight* access tokens (Keycloak's option to drop claims from the JWT) | needs a self-contained JWT with all the claims the API needs |
| **Key rotation** | not the API's concern | handled: an unknown `kid` triggers a JWKS re-fetch (rate-limited) |
| **What the API must get right** | `active` **and** `typ`/`token_type` (ID tokens are "active" too), the client secret | `alg` allow-list, `iss`, `exp`/`nbf`, `typ`, `aud`, clock skew |
| **Where it fits** | edge cases that need the truth *now* | the default for APIs, gateways and sidecars |

## When to use which

- **JWKS (local) as the default.** It suits high-volume APIs, many services, and anything latency-sensitive. Keep access tokens short-lived (5 minutes here) so the revocation gap stays small; refresh tokens and SSO sessions still give users long sessions.
- **Introspection** fits when the token must be checked against the current state:
  - high-value operations: payments, admin actions, deleting data
  - opaque or lightweight tokens that don't carry the claims you need
  - APIs that must honour logout or account suspension immediately
- **Hybrid** combines the two:
  - JWKS on every route, plus introspection only on the sensitive ones
  - or introspection with a short cache (e.g. 30 s per token), which trades a little freshness for less load

Back: [login flow](01-login-flow.md) · [account management](02-account-management.md) · [token storage](03-token-storage.md)
