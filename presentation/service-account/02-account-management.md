# Service account: managing user accounts through the Admin REST API

A service account has no account of its own to manage, so there's no Account Console here. What it *can* do is act on **other users' accounts** through Keycloak's **Admin REST API**, within the roles it was given (`view-users` here, so read-only).

The demo goes through a custom Keycloak extension, [`users-sorted`](../../keycloak-extension/). It's a sortable twin of `GET /admin/realms/{realm}/users`, because the built-in endpoint always orders by username.

```mermaid
sequenceDiagram
  participant C as Caller (or SSR /users)
  participant E as Express
  participant K as Keycloak
  C->>E: GET /protected/users?sort=-createdTimestamp
  E->>E: getAccessToken() (cached client_credentials token)
  E->>K: GET /admin/realms/demo/users-sorted?sort=-createdTimestamp<br/>Authorization: Bearer <service account token>
  K->>K: AdminPermissionEvaluator: view-users ✓ → delegate to UsersResource → sort in memory
  K-->>E: users JSON
  E-->>C: users JSON
```

Express forwards a whitelist of query parameters ([`express/src/routes/protected.ts`](../../express/src/routes/protected.ts)). Every built-in filter works unchanged because the extension wraps Keycloak's own `UsersResource` ([`SortedUsersResource.java`](../../keycloak-extension/src/main/java/demo/keycloak/sortedusers/SortedUsersResource.java)).

**1. Newest users first:** `sort=-createdTimestamp&briefRepresentation=true`. The list includes `flows@demo.com`, which the [sign-in flows](../keycloak/03-sign-in-flows.md) capture registered.

![Users newest first](img/04-users-newest-first.png)

**2. Filter on a custom attribute + multi-key sort:** `q=institution:"Institution B"&sort=lastName,firstName`. Values with spaces must be quoted in `q`. Unquoted, they silently match nothing.

![Filtered and sorted](img/05-users-filtered-sorted.png)

**3. Count with the same filters:** `GET /protected/users/count` → `users-sorted/count`.

![Count](img/06-users-count.png)

**4. Unknown sort key → `400`**, with the list of supported keys.

![Bad sort key](img/07-users-bad-sort.png)

Talking points:

- **Least privilege:** the token can read users but not change them. Writing would need `manage-users`.
- **Fine-grained:** the same endpoint honours Keycloak's admin permission checks and user-profile attribute visibility, because it delegates instead of querying the DB.
- The SSR `/users` page ([private client](../private-client/02-account-management.md)) uses this service-to-service path. The logged-in user never needs admin rights.

Next: [token storage](03-token-storage.md) · [token validation: introspection vs JWKS](04-token-validation.md)
