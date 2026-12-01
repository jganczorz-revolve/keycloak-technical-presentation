# Authorization Services: Keycloak decides, the API enforces

**Apps:** [`authorization-services/client`](../../authorization-services/client) (React + Vite SPA, `:3003`) and [`authorization-services/server`](../../authorization-services/server) (Express resource server, `:3004`).
**Realm:** `authz` ([`realms/authz-realm.json`](../../realms/authz-realm.json)), separate from `demo`.

Everything else in this presentation is about **authentication**: who the user is, and how a token gets to the app. This part is about **authorization**: what that user may do. Keycloak can answer that question too, with **Authorization Services**: the rules live in Keycloak, the API only asks.

## Roles in the token vs permissions from Keycloak

| | Plain RBAC (the other apps) | Authorization Services (this demo) |
|---|---|---|
| What the token carries | `realm_access.roles` | the same roles, but the API ignores them |
| Where the rule "editors may write user data" lives | `if (roles.includes("editor"))` in every API | a **permission** in Keycloak (`user:write` ← policy `Editor`) |
| Changing who may do what | code change + deploy | edit a policy in the admin console, effective on the next request |
| What the API knows | role names | resource + scope names (`user#write`) |
| Cost | none: the token is self-contained | one call to Keycloak per check (or an RPT, see [below](#one-call-per-request-or-an-rpt)) |

## The model

Keycloak Authorization Services are configured **on a client**, which then becomes a *resource server*. Here that's `authz-api`, a confidential client that never logs anyone in: it only holds the authorization model.

| Concept | In this demo | Meaning |
|---|---|---|
| **Resource server** | client `authz-api` | the API being protected |
| **Resource** | `user` (`/api/user/*`), `admin` (`/api/admin/*`) | a thing that's protected |
| **Scope** | `read`, `write` | an action on a resource |
| **Policy** | role policies `Viewer`, `Editor`, `Support`, `Administrator` | a condition: *the user has realm role X*. Keycloak also has user, group, client, time, aggregated and JavaScript policies |
| **Permission** | `user:read`, `user:write`, `admin:read`, `admin:write` | binds resource + scope to policies: *`user#write` is granted if policy `Editor` **or** `Support` permits* |

```mermaid
flowchart LR
  subgraph Users
    V[viewer@demo.com]
    E[editor@demo.com]
    S[support@demo.com]
    A[admin@demo.com]
  end
  subgraph Roles["Realm roles"]
    rv[viewer]
    re[editor]
    rs[support]
    ra[administrator]
  end
  subgraph Policies["Role policies"]
    pv[Viewer]
    pe[Editor]
    ps[Support]
    pa[Administrator]
  end
  subgraph Permissions["Scope permissions (AFFIRMATIVE)"]
    ur["user:read<br/>user#read"]
    uw["user:write<br/>user#write"]
    ar["admin:read<br/>admin#read"]
    aw["admin:write<br/>admin#write"]
  end
  V --> rv --> pv
  E --> re --> pe
  S --> rs --> ps
  A --> ra --> pa
  pv --> ur
  pe --> ur & uw
  ps --> ur & uw & ar
  pa --> ar & aw
```

The resulting matrix (what the [app](03-app.md) shows after *Call all*):

| User | Realm role | `GET /api/public/info` | `GET /api/user/notes`<br/>`user:read` | `POST /api/user/notes`<br/>`user:write` | `GET /api/admin/settings`<br/>`admin:read` | `PUT /api/admin/settings`<br/>`admin:write` |
|---|---|---|---|---|---|---|
| (no token) | | ✅ 200 | 401 | 401 | 401 | 401 |
| `viewer@demo.com` | viewer | ✅ 200 | ✅ 200 | ⛔ 403 | ⛔ 403 | ⛔ 403 |
| `editor@demo.com` | editor | ✅ 200 | ✅ 200 | ✅ 201 | ⛔ 403 | ⛔ 403 |
| `support@demo.com` | support | ✅ 200 | ✅ 200 | ✅ 201 | ✅ 200 | ⛔ 403 |
| `admin@demo.com` | administrator | ✅ 200 | ⛔ 403 | ⛔ 403 | ✅ 200 | ✅ 200 |

`admin@demo.com` can't read user data: the administrator runs the system, support looks after users. In RBAC code that's easy to get wrong (`isAdmin` usually means *everything*); here it's just which policies a permission lists.

### Decision strategies

A decision strategy says how several *votes* combine. It appears in three places:

| Where | Setting here | Effect |
|---|---|---|
| Permission | **Affirmative** | one permitting policy is enough (`user:read` ← Viewer **or** Editor **or** Support). *Unanimous* would require all of them, which no single user satisfies |
| Resource server | **Unanimous** (default) | if several permissions cover the same resource#scope, all must permit. Each resource#scope here has exactly one permission |
| Policy (aggregated / role with several roles) | Unanimous | not used: each role policy checks one role |

### Enforcement mode

`authz-api` uses **Enforcing**: a resource#scope with no permission is **denied**. *Permissive* would allow it; *Disabled* skips evaluation altogether. The mode is a resource-server setting ([admin console → Authorization → Settings](02-admin-console.md#authorization--settings)).

## How the API asks: the UMA grant

The server forwards the caller's access token to Keycloak's token endpoint with the UMA grant type (`urn:ietf:params:oauth:grant-type:uma-ticket`), names the resource server (`audience`) and the permission it needs, and asks for a yes/no (`response_mode=decision`).

```mermaid
sequenceDiagram
  participant B as SPA (:3003)
  participant N as nginx (/api proxy)
  participant S as authz-server (:3004)
  participant K as Keycloak (realm authz)
  B->>N: POST /api/user/notes<br/>Authorization: Bearer <access token>
  N->>S: same request
  S->>S: requirePermission("user", "write")
  S->>K: POST /token<br/>Bearer <access token><br/>grant_type=uma-ticket · audience=authz-api<br/>permission=user#write · response_mode=decision
  K->>K: check token → find permission user:write<br/>→ policies Editor, Support (AFFIRMATIVE)<br/>→ does the user have role editor or support?
  alt granted
    K-->>S: 200 { "result": true }
    S-->>B: 201 { created: … }
  else denied
    K-->>S: 403 { "error": "access_denied" }
    S-->>B: 403 { required: "user:write" }
  end
```

[`server/src/auth/KeycloakAuthz.ts`](../../authorization-services/server/src/auth/KeycloakAuthz.ts):

```ts
async decide(token: string, resource: string, scope: string): Promise<Decision> {
  const { status, body } = await this.umaRequest(token, {
    permission: `${resource}#${scope}`,
    response_mode: "decision",
  });
  if (status === 200 && body.result === true) return "permit";
  if (status === 403) return "deny";
  if (isInvalidToken(status, body)) return "invalid_token";
  throw new KeycloakAuthzError(`Unexpected Keycloak response ${status}`, status, body);
}

private async umaRequest(token: string, params: Record<string, string>) {
  return fetch(this.tokenEndpoint, {                       // http://keycloak:8080/realms/authz/…/token
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,                    // the caller's token, not a client secret
      "Content-Type": "application/x-www-form-urlencoded",
      Forwarded: "host=localhost:8080;proto=http",         // token iss = public URL (see below)
    },
    body: new URLSearchParams({ grant_type: UMA_GRANT, audience: "authz-api", ...params }),
  });
}
```

[`server/src/middleware/requirePermission.ts`](../../authorization-services/server/src/middleware/requirePermission.ts) turns that into an Express guard, and the routes only name what they need. There's no role check anywhere in the server:

```ts
router.get ("/public/info",    (req, res) => …);                       // no token, no Keycloak call
router.get ("/user/notes",     can("user", "read"),   (req, res) => …);
router.post("/user/notes",     can("user", "write"),  (req, res) => …);
router.get ("/admin/settings", can("admin", "read"),  (req, res) => …);
router.put ("/admin/settings", can("admin", "write"), (req, res) => …);
```

| Situation | Keycloak answers | API answers |
|---|---|---|
| no `Authorization` header | (not asked) | `401` + `WWW-Authenticate: Bearer realm="authz-api"` |
| bad signature / expired / logged out | `401` or `400 invalid_grant` | `401` + `error="invalid_token"` |
| valid token, permission denied | `403 access_denied` | `403 { error: "forbidden", required: "user:write" }` |
| valid token, permission granted | `200 { "result": true }` | the route runs |

> **Issuer.** The SPA gets its token from `http://localhost:8080`, so `iss` is `http://localhost:8080/realms/authz`. The server reaches Keycloak at `http://keycloak:8080` inside Docker, and Keycloak rejects a token whose issuer doesn't match the URL it was called on. The `Forwarded` header tells Keycloak (`KC_PROXY_HEADERS=forwarded`) which public host is meant, the same fix as [introspection](../service-account/04-token-validation.md) and the [SSR refresh](../private-client/01-login-flow.md).

> **No secret.** The resource server client `authz-api` is confidential (Keycloak requires a service account for Authorization Services), but the server never uses its secret: the caller's token authenticates the UMA request, and Keycloak validates it before it evaluates anything. A revoked token is therefore denied immediately, as with introspection.

### What may I do? `response_mode=permissions`

Without a `permission` parameter, Keycloak evaluates every resource and returns the granted list. The SPA uses it (via `GET /api/permissions`) to show the permission chips; it's not in the token.

```bash
curl -s -X POST http://localhost:8080/realms/authz/protocol/openid-connect/token \
  -H "Authorization: Bearer $T" \
  -d grant_type=urn:ietf:params:oauth:grant-type:uma-ticket \
  -d audience=authz-api -d response_mode=permissions | jq
```

```json
[
  { "scopes": ["read", "write"], "rsid": "…", "rsname": "user" },
  { "scopes": ["read"],          "rsid": "…", "rsname": "admin" }
]
```

(that's `support@demo.com`). With nothing granted, Keycloak answers `403 access_denied`, which the server turns into `[]`.

### Trying it with curl

`authz-client` has direct access grants (password grant) off, as a public SPA should. Take a token from the running SPA: log in at http://localhost:3003, DevTools → Application → Session Storage → `oidc.user:http://localhost:8080/realms/authz:authz-client` → `access_token`.

```bash
curl -i http://localhost:3004/api/public/info                                     # 200, no token needed
curl -i http://localhost:3004/api/user/notes                                      # 401
curl -i -H "Authorization: Bearer $T" http://localhost:3004/api/user/notes        # 200 or 403
curl -i -H "Authorization: Bearer $T" -X PUT -H 'Content-Type: application/json' \
  -d '{"maxUploadMb":20}' http://localhost:3004/api/admin/settings                 # 200 only for admin@
```

Every protected response carries `X-Authz-Decision-Ms`: the time the Keycloak round trip took.

## One call per request, or an RPT?

This demo asks Keycloak on **every** protected request (`response_mode=decision`). That keeps the server trivial and makes policy changes and logouts take effect immediately, at the cost of a Keycloak round trip per call (a few ms on the Docker network, visible in the [trace](03-app.md#tracing-the-decision)).

The alternative is the **RPT** (Requesting Party Token): the client sends the same UMA grant *without* `response_mode` and gets back an access token whose `authorization.permissions` claim lists the granted resource#scopes. The API then validates the RPT locally (JWKS, like [`/protected/jwks`](../service-account/04-token-validation.md)) and reads the permissions from it.

| | Decision per request (this demo) | RPT |
|---|---|---|
| Keycloak calls | one per protected request | one per RPT, then none until it expires |
| Policy change / logout takes effect | immediately | when the RPT expires |
| API needs | the caller's token and the token endpoint | the JWKS and RPT parsing |
| Good for | low traffic, rules that change, demos | hot paths; combine with a short RPT lifespan |

A middle ground is caching decisions per token + permission for a few seconds in the API.

## Next

- [Configuring it in the admin console, step by step](02-admin-console.md)
- [The app: each user, each endpoint](03-app.md)
