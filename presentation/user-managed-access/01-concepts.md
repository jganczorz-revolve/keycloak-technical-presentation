# User-Managed Access: the owner decides

**Apps:** [`user-managed-access/client`](../../user-managed-access/client) (React + Vite SPA, `:3005`) and [`user-managed-access/server`](../../user-managed-access/server) (Express resource server, `:3006`).
**Realm:** `uma` ([`realms/uma-realm.json`](../../realms/uma-realm.json)), separate from `demo` and `authz`.

[Authorization Services](../authorization/01-authorization-services.md) let an **administrator** write the rules: role policies, permissions, *editors may write user data*. That fits company data. It does not fit **personal** data: nobody in IT should decide who may read Alice's blood test results. Alice should decide.

**UMA 2.0** (User-Managed Access, a Kantara standard built on OAuth 2.0) moves that decision to the **resource owner**. Keycloak implements it on top of Authorization Services: a resource can belong to a *user*, the user shares it, and anyone else has to **ask**.

## The story

| | User | Owns |
|---|---|---|
| A | `alice@demo.com`, patient | *Blood test results 2026*, *Vaccination record* |
| B | `bob@demo.com`, Dr Bob | *Bob's allergy list* |
| C | `carol@demo.com`, registers during the demo | her first record, created in the app |

1. Dr Bob wants Alice's blood test results. He can't list them; Alice sends him a link. Opening it fails, so he **requests access**.
2. Alice sees the request (in the app and in the Account Console) and **approves** it. Bob can now read the record, but not add notes to it (that's a second scope he didn't get).
3. Alice **revokes** it later.
4. Carol **registers**, creates a record (the API registers it in Keycloak as a resource owned by Carol), and **shares** it with Dr Bob without waiting for a request.

## Admin-managed vs user-managed

| | Authorization Services ([`authz`](../authorization/01-authorization-services.md)) | User-Managed Access (this demo) |
|---|---|---|
| Who writes the rules | admin, in the admin console | each resource's owner, in the Account Console or the app |
| Resources | a few, defined up front (`user`, `admin`) | one per record, created at runtime, **owned by a user** |
| Rule shape | *role X may do scope Y on resource Z* | *Alice lets Bob read this record* (a granted **permission ticket**) |
| Someone without access | `403`, end of story | gets a **ticket**, can **request** access, the owner is notified |
| Resource server config | resources, scopes, policies, permissions | scopes only, `allowRemoteResourceManagement: true`, **no policies** |
| Token the API checks | the user's access token (+ a decision call) | an **RPT** carrying the granted permissions |

## Vocabulary

| UMA role | Here |
|---|---|
| **Resource owner** | Alice (or Bob, or Carol) for her own records |
| **Requesting party** | Dr Bob, asking for Alice's record |
| **Client** | the SPA, acting for whoever is logged in |
| **Resource server** | `uma-server`, Keycloak client `uma-api` |
| **Authorization server** | Keycloak, realm `uma` |

| Token / artefact | What it is | Who gets it |
|---|---|---|
| **PAT** (Protection API Token) | a `client_credentials` token of `uma-api`, whose service account has the `uma_protection` role | the resource server, to register resources and create tickets |
| **Permission ticket** | a short-lived JWT meaning *"someone wants `read` on resource X"* | the client, in the API's `401` |
| **RPT** (Requesting Party Token) | an access token with an `authorization.permissions` claim listing what owners granted | the client, from the token endpoint in exchange for a ticket |
| **Permission ticket record** | Keycloak's stored state per *(resource, requester, scope)*: `granted: false` = pending request, `true` = shared | Keycloak; the owner manages it |

## The flow

```mermaid
sequenceDiagram
  autonumber
  participant Bob as Dr Bob (SPA :3005)
  participant API as uma-server (:3006)
  participant KC as Keycloak (realm uma)
  participant Alice as Alice (SPA / Account Console)

  Note over API,KC: at startup: PAT (client_credentials), register records<br/>POST /authz/protection/resource_set { owner: "alice@demo.com", ownerManagedAccess: true }
  Bob->>API: GET /api/records/3f9c1a7e<br/>Bearer <Bob's access token>
  API->>KC: introspect token (who is it?)
  API->>KC: POST /authz/protection/permission [{ resource_id, resource_scopes: ["read"] }] (PAT)
  KC-->>API: { ticket }
  API-->>Bob: 401 WWW-Authenticate: UMA realm="uma-api", as_uri="…/realms/uma", ticket="…"
  Bob->>KC: POST /token grant_type=uma-ticket, ticket, submit_request=false<br/>Bearer <Bob's access token>
  KC-->>Bob: 403 access_denied / not_authorized
  Bob->>KC: same, submit_request=true ("Request read")
  KC-->>Bob: 403 access_denied / request_submitted
  Note over KC: permission ticket stored: Bob → read → record, granted=false
  Alice->>KC: GET /account/resources/{id}/permissions/requests (Alice's token)
  Alice->>KC: PUT /account/resources/{id}/permissions [{ username: bob, scopes: ["read"] }]
  Note over KC: granted=true
  Bob->>API: GET /api/records/3f9c1a7e (access token)
  API-->>Bob: 401 + new ticket
  Bob->>KC: POST /token grant_type=uma-ticket, ticket
  KC-->>Bob: 200 { access_token: RPT }  authorization.permissions = [{ rsid, scopes: ["read"] }]
  Bob->>API: GET /api/records/3f9c1a7e<br/>Bearer <RPT>
  API->>KC: introspect RPT (active?)
  API-->>Bob: 200 { entries … }   X-Uma-Step: rpt
```

### 1. Registering resources: the Protection API

The records live in the app. Keycloak only holds a **resource** that stands for each one: name, owner, scopes, URI. The server registers it with its PAT ([`ProtectionApi.ts`](../../user-managed-access/server/src/auth/ProtectionApi.ts)):

```ts
await this.call("/resource_set", {
  method: "POST",
  body: JSON.stringify({
    name: "Blood test results 2026",
    displayName: "Blood test results 2026",
    type: "urn:uma-api:resources:health-record",
    owner: "alice@demo.com",          // a user id or username
    ownerManagedAccess: true,         // the owner may share it; others may request it
    resource_scopes: ["read", "write"],
    uris: ["/api/records/3f9c1a7e"],
  }),
});
```

The three seeded records are registered at server start (idempotent). Carol's record is registered when she creates it ([03](03-registration-new-resource.md)). For that the resource server needs `allowRemoteResourceManagement: true`, and its service account needs `uma_protection`. Keycloak adds that role when Authorization Services are enabled; the realm file grants it to `service-account-uma-api` explicitly.

### 2. The guard: owner, RPT, or ticket

[`umaProtect.ts`](../../user-managed-access/server/src/middleware/umaProtect.ts) protects `GET /api/records/:id` (`read`) and `POST /api/records/:id/notes` (`write`):

```ts
if (caller.sub === record.ownerId) → next()                       // X-Uma-Step: owner
if (rptGrants(caller, record, scope)) → next()                    // X-Uma-Step: rpt
const ticket = await protection.createTicket(record.resourceId, [scope]);
res.status(401)
   .set("WWW-Authenticate", `UMA realm="uma-api", as_uri="${asUri}", ticket="${ticket}"`)
   .json({ error: "uma_ticket", ticket, record: { title, owner } });  // X-Uma-Step: ticket
```

- **The owner check is the app's.** Keycloak does *not* grant owners access to their own resources: Alice's UMA grant for her own record answers `not_authorized`. Either the app checks ownership (as here) or the resource server gets a policy for it.
- **Who is calling:** one introspection call covers both token kinds. It returns `sub`/`email` for an access token and for an RPT; the RPT's `authorization.permissions` claim is read from the token itself once Keycloak has confirmed it's genuine and active ([`TokenIntrospector.ts`](../../user-managed-access/server/src/auth/TokenIntrospector.ts)).

### 3. The client: ticket → RPT

[`uma.ts`](../../user-managed-access/client/src/uma.ts) calls the API with the RPT if it has one (else the access token). On `401 UMA` it takes the ticket to the token endpoint, straight from the browser (Keycloak allows the `uma-client` web origin):

```ts
const form = new URLSearchParams({
  grant_type: "urn:ietf:params:oauth:grant-type:uma-ticket",
  ticket,
  submit_request: "false",
});
if (this.rpt) form.set("rpt", this.rpt);   // the new RPT keeps the old RPT's permissions
await fetch(`${AUTHORITY}/protocol/openid-connect/token`, {
  method: "POST",
  headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/x-www-form-urlencoded" },
  body: form,
});
```

| Token endpoint answer | Meaning | SPA shows |
|---|---|---|
| `200 { access_token }` | the owner granted the scope: that's the RPT | retries with the RPT → record |
| `403 access_denied` / `not_authorized` | not granted, **or** a request is already pending | *locked*, with *Request read / write* |
| `403 access_denied` / `request_submitted` | a request was filed (`submit_request=true`) | *requested* |

> **`submit_request` defaults to `true` in Keycloak.** Exchanging a ticket without the parameter already files a request, so every failed attempt would notify the owner. The SPA sends `false` and files a request only when the user clicks *Request*.

### 4. The owner decides: Account REST API

Requests and grants are **permission tickets** in Keycloak. The owner manages them with **their own token**, either in the Account Console (*Resources*, shown when the realm has `userManagedAccessAllowed: true`) or, in this app, through the Account REST API it uses ([`account.ts`](../../user-managed-access/client/src/account.ts)):

| Call (Alice's token) | Use |
|---|---|
| `GET /realms/uma/account/resources/{id}/permissions/requests` | pending requests on my record |
| `GET /realms/uma/account/resources/{id}/permissions` | who has which scopes |
| `PUT /realms/uma/account/resources/{id}/permissions` `[{ "username": "bob@demo.com", "scopes": ["read"] }]` | sets Bob's scopes: adding = approve / share, leaving out = deny / revoke |

Keycloak checks ownership: Bob sending that `PUT` for Alice's record gets `400 invalid_resource`. Send `Accept: application/json`, otherwise the endpoint serves the Account Console's HTML.

Why not let the resource server approve through the Protection API? With its PAT, `uma-server` could create granted tickets on **anyone's** resource (`POST /authz/protection/permission/ticket { granted: true }` doesn't check who owns it). Keeping sharing on the owner's token means the API can't hand out access even if it's buggy or compromised.

### What a requesting party can see

`GET /api/records` returns only my own records and the ones I hold a ticket for (granted or pending). The server's PAT could list every resource on `uma-api`, so this endpoint has to filter; an earlier version listed everything and leaked titles like *Blood test results 2026* to every user. To ask for a record you need its **link** from the owner, and record ids are random. A `401` for a link tells the holder the title and owner, and nothing else.

The requester's view comes from the Protection API (`GET /authz/protection/permission/ticket?requester=<caller's id>`). Keycloak's own `GET /account/resources/pending-requests` would be the natural choice, but in **26.5.6 it fails with a `NullPointerException`** (`JPAPermissionTicketStore.findById`, null resource server) once the caller has a pending ticket. The Account Console doesn't use that endpoint, so only custom apps hit it.

## RPT trade-off: revocation is not instant

The API trusts the permissions **inside** the RPT. Introspection says the RPT is active (Bob is still logged in), so a revoked grant keeps working until the RPT expires (`accessTokenLifespan` = 300 s here). The [request flow page](02-request-access.md#revoking) shows exactly that, and that a *new* exchange is refused right away.

| | RPT (this demo) | Ask Keycloak per request ([`authz`](../authorization/01-authorization-services.md#one-call-per-request-or-an-rpt)) |
|---|---|---|
| Keycloak calls | introspection per request (could be JWKS: zero), one exchange per new permission | one decision call per request |
| Revocation | at RPT expiry | immediately |
| Fits | the UMA protocol as specified: the client holds the RPT | admin-managed rules, server-side only |

Options when revocation must be instant: a short RPT lifespan, or a server that re-checks with `response_mode=decision` using the RPT's `sub`.

## Next

- [The request flow, step by step, in the app and the Account Console](02-request-access.md)
- [Carol registers and creates a record](03-registration-new-resource.md)
