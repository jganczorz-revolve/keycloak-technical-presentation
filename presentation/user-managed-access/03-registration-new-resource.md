# Carol registers and creates her first record

A new user has nothing: no records, no grants. This page follows Carol from Keycloak's registration form to a record that Keycloak knows is hers, and that she shares with Dr Bob without waiting for a request.

## 1. Registration

Realm `uma` has `registrationAllowed: true` and `registrationEmailAsUsername: true` (no separate username field), and no e-mail verification, to keep the demo short. *Register* in the app header starts the normal Authorization Code + PKCE login with `prompt=create`, so Keycloak shows the registration form (themed `revolve`) instead of the login form. Submitting it creates the user and finishes the login in one step.

![Keycloak registration form for carol@demo.com](img/reg-01-register.png)

Carol arrives with an empty list. She already has the `default-roles-uma` role (which includes `manage-account`), so the Account Console and the Account REST API work for her straight away.

![Carol: no records yet, nothing shared](img/reg-02-carol-empty.png)

## 2. A new record = a new Keycloak resource

*Create and register in Keycloak* sends `POST /api/records { title, entries }`. The server ([`store.ts`](../../user-managed-access/server/src/store.ts), [`routes/api.ts`](../../user-managed-access/server/src/routes/api.ts)):

1. introspects Carol's token: `sub`, `email`
2. picks a random 8-character record id, keeps the content in its own store
3. registers the resource with its PAT, **owned by Carol** (her `sub`):

```http
POST /realms/uma/authz/protection/resource_set
Authorization: Bearer <PAT>

{ "name": "My first health record", "displayName": "My first health record",
  "type": "urn:uma-api:resources:health-record",
  "owner": "<Carol's user id>", "ownerManagedAccess": true,
  "resource_scopes": ["read", "write"], "uris": ["/api/records/<record id>"] }
```

→ `201` with the resource `_id`, shown in the confirmation. Resource names are unique **per owner**: a second "My first health record" from Carol gets `409` (the API answers `409 conflict`), the same title from Alice would be fine.

![Carol: record created and registered in Keycloak as resource …](img/reg-03-carol-created.png)

From now on the resource server treats it like the seeded records: Carol always has access (owner check), anyone else gets a ticket.

## 3. Sharing without a request

*Share without a request* sends the same Account REST call as an approval, but nobody asked first: `PUT /account/resources/{id}/permissions [{ "username": "bob@demo.com", "scopes": ["read"] }]`. Keycloak creates a **granted** permission ticket for Bob.

![Carol: Shared "My first health record" with bob@demo.com (read)](img/reg-04-carol-shared.png)

Carol's Account Console lists the record under *My Resources*, like Alice's:

![Carol's Account Console: My Resources → My first health record](img/account-04-carol-resources.png)

## 4. What the admin sees

Admin console → `uma-api` → **Authorization → Settings**: *Remote resource management* is on (that's what lets `uma-server` register resources through the Protection API), and the policy enforcement mode is *Enforcing*.

![Admin console: uma-api Authorization settings, remote resource management on](img/console-01-authz-settings.png)

**Resources**: one row per record with its **owner**: two Alice records, one Bob, one Carol. There are no policies or permissions on this resource server; access to these resources comes only from the tickets their owners grant. (An admin could still add regular permissions on top, e.g. for a resource type; this demo doesn't, so owners are the only source of access.)

![Admin console: uma-api resources with owners alice, bob, carol](img/console-02-resources.png)

## 5. Dr Bob reads it

Carol's record now appears in Bob's *Shared with me* (he holds a granted ticket for it). Opening it runs the usual ticket → RPT exchange, and Keycloak issues the RPT straight away:

![Bob: My first health record by carol@demo.com, access via RPT permission](img/reg-05-bob-reads-carol.png)

## Notes

- **Records survive in Keycloak, content in memory.** The demo store is in memory. After `uma-server` restarts, the seeded records come back in full; Carol's comes back as a title only (rebuilt from the Keycloak resource, *content was lost* note). A real app keeps the content in its database and only the resource in Keycloak.
- **Deleting a user deletes their resources.** The capture script removes Carol before each run; Keycloak deletes the resources she owned and the tickets on them.
- **Registration is the only realm change.** Nothing about Carol needed admin work: no role, no policy, no client setting. Her record and her decisions are all self-service.

Back to: [concepts](01-concepts.md) · [request flow](02-request-access.md)
