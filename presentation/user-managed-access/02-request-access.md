# Dr Bob asks for Alice's blood test results

**URL:** http://localhost:3005 (`uma-client`, realm `uma`). Each user is in their own browser window (own Keycloak SSO session). Screenshots: [`_capture/sections/uma.ts`](../_capture/sections/uma.ts).

The SPA logs in like the [PWA](../public-client/01-login-flow.md) (`react-oidc-context`, Authorization Code + PKCE) and calls `uma-server` through nginx (`/api/*`), so there's no CORS for the API. Two calls go **directly to Keycloak** from the browser: the ticket exchange at the token endpoint and the Account REST API (the `uma-client` web origin allows both).

```mermaid
flowchart LR
  B[Browser<br/>SPA :3005] -- "/api/* + Bearer (token or RPT)" --> S[uma-server :3006]
  S -- "PAT: resource_set, permission (tickets)<br/>introspect" --> K[Keycloak<br/>realm uma]
  B -- "Auth Code + PKCE<br/>uma-ticket → RPT<br/>Account REST (owner)" --> K
```

## Logged out

Self-registration is on in this realm, so the header has **Register** (it sends `prompt=create`, which opens Keycloak's registration form directly).

![Logged out: Alice and Bob, and a hint to register](img/app-01-logged-out.png)

## 1. Alice sends Bob a link

Alice sees her two records. Nobody else can find them in a list; to let Dr Bob ask for one, she copies its link (`http://localhost:3005/?record=3f9c1a7e`) and sends it to him.

![Alice: her records, "Copy link" on Blood test results 2026](img/app-02-alice-copy-link.png)

## 2. Bob: only his own record

Bob's list has his allergy list and nothing else: `GET /api/records` returns only records he owns or holds a ticket for.

![Bob: own record only, nothing shared with him](img/app-03-bob-start.png)

## 3. Bob opens the link: locked

The *UMA protocol steps* card shows the two hops:

1. `GET /api/records/3f9c1a7e` with Bob's access token → **`401`**, `WWW-Authenticate: UMA realm="uma-api", as_uri="http://localhost:8080/realms/uma", ticket="eyJ…"`. The body also names the record and its owner.
2. `POST /token` (`grant_type=…uma-ticket`, the ticket, `submit_request=false`) → **`403 not_authorized`**: Alice hasn't granted anything.

![Bob: Blood test results 2026 locked, 401 ticket then 403 not_authorized](img/app-04-bob-locked.png)

## 4. Bob requests read

*Request read* gets a fresh ticket for `read` and exchanges it with `submit_request=true` → **`403 request_submitted`**. Keycloak now stores a permission ticket *(Blood test results 2026, bob, read, granted=false)*, and the record shows **read: requested** in Bob's list.

![Bob: read requested, 403 request_submitted](img/app-05-bob-requested.png)

## 5. Alice sees the request

In the app: *Access requests*, from `GET /account/resources/{id}/permissions/requests` with Alice's token.

![Alice's inbox: bob@demo.com wants read on Blood test results 2026](img/app-06-alice-inbox.png)

And the same request in the **Account Console → Resources** (the header link, SSO: no new login). The badge on the row counts pending requests:

![Account Console: My Resources, badge 1 on Blood test results 2026](img/account-01-alice-resources.png)

Alice approves it here (she could equally use *Approve* in the app: both send the same `PUT …/permissions`):

![Account Console: Permission requests modal, Bob Doctor read, Accept / Deny](img/account-02-alice-request.png)

Back in the app, *Shared* lists the grant, with *Revoke*:

![Alice: Shared → bob@demo.com read](img/app-07-alice-shared.png)

## 6. Bob reads it with an RPT

Three hops now:

1. `GET /api/records/3f9c1a7e` (access token) → `401` + ticket
2. `POST /token` with the ticket → **`200`**: an **RPT**, whose `authorization.permissions` holds `{ rsname: "Blood test results 2026", scopes: ["read"] }` (the *RPT* card)
3. `GET /api/records/3f9c1a7e` with the RPT → **`200`**, `X-Uma-Step: rpt`

![Bob: record content, RPT with Blood test results 2026: read, three protocol steps](img/app-08-bob-rpt.png)

## 7. …but not write

*Add note* needs `write`. The RPT doesn't have it, so the API issues a ticket for `write`, and the exchange (sent together with the current RPT, `rpt=…`) is refused. Bob could *Request write*; Alice would see a second request.

![Bob: no write access; 401 ticket, 403 not_authorized](img/app-09-bob-write-denied.png)

Bob's own Account Console shows the record under **Shared with Me**:

![Bob's Account Console: Shared with Me → Blood test results 2026, read](img/account-03-bob-shared-with-me.png)

## Revoking

Alice clicks *Revoke*: `PUT …/permissions [{ "username": "bob@demo.com", "scopes": [] }]` deletes the granted ticket.

![Alice: Revoked bob@demo.com's access](img/app-10-alice-revoked.png)

Bob still holds the RPT he got a minute ago. Its permissions are baked in and introspection reports it **active**, so the API still serves the record (`200`, `X-Uma-Step: rpt`). The record has already disappeared from his *Shared with me* list, because his ticket is gone:

![Bob after the revoke: still 200 with the old RPT](img/app-11-bob-stale-rpt.png)

Once the RPT is gone (expired after 300 s, or *Discard RPT* here), the next exchange is refused at once:

![Bob after discarding the RPT: 401 ticket, 403 not_authorized](img/app-12-bob-after-revoke.png)

This is the [RPT trade-off](01-concepts.md#rpt-trade-off-revocation-is-not-instant): fewer calls to Keycloak, but a revoke takes effect only when the RPT expires.

## Tracing a ticket

`GET /api/records/:id` ending in `401`: `uma-server` introspects the token, then creates the ticket (`POST /realms/{realm}/authz/protection/permission`), both against Keycloak in one trace:

![Jaeger: uma-server GET /api/records/:id → Keycloak introspect → Keycloak protection/permission](img/trace-01-ticket.png)

## Trying it with curl

`uma-client` has direct access grants off, as a public SPA should. Take a token from the running SPA (DevTools → Application → Session Storage → `oidc.user:http://localhost:8080/realms/uma:uma-client` → `access_token`).

```bash
curl -s -H "Authorization: Bearer $BOB" http://localhost:3006/api/records | jq      # Bob's own + shared/requested
curl -si -H "Authorization: Bearer $BOB" http://localhost:3006/api/records/3f9c1a7e  # 401 + WWW-Authenticate: UMA … ticket="…"
TICKET=$(curl -s -H "Authorization: Bearer $BOB" http://localhost:3006/api/records/3f9c1a7e | jq -r .ticket)

# exchange: 200 + RPT if Alice granted read, 403 not_authorized otherwise
curl -s -H "Authorization: Bearer $BOB" http://localhost:8080/realms/uma/protocol/openid-connect/token \
  -d grant_type=urn:ietf:params:oauth:grant-type:uma-ticket -d ticket=$TICKET -d submit_request=false

# Alice: pending requests on her record (resourceId from GET /api/records as Alice)
curl -s -H "Authorization: Bearer $ALICE" -H 'Accept: application/json' \
  http://localhost:8080/realms/uma/account/resources/$RESOURCE_ID/permissions/requests
```

Next: [Carol registers and creates a record](03-registration-new-resource.md)
