# Configuring Authorization Services in the admin console

Everything on this page is in [`realms/authz-realm.json`](../../realms/authz-realm.json) and is imported on startup. The screenshots walk through the same configuration in the admin console (http://localhost:8080, `admin` / `admin`, realm **Authorization Services Demo**), in the order you'd create it by hand.

```mermaid
flowchart LR
  A[1. Realm roles<br/>+ users] --> B[2. Resource server client<br/>Authorization: On]
  B --> C[3. Scopes<br/>read, write]
  C --> D[4. Resources<br/>user, admin]
  D --> E[5. Policies<br/>who: role X]
  E --> F[6. Permissions<br/>resource#scope ← policies]
  F --> G[7. Evaluate<br/>test a user]
```

## 1. Realm roles and users

**Realm roles** describe what people *are*, not what they may do: `viewer`, `editor`, `support`, `administrator`. Nothing about `user:read` here.

![Realm roles in the authz realm](img/console-01-realm-roles.png)

Each test user has one of them (**Users → support@demo.com → Role mapping**). Roles still end up in the access token's `realm_access.roles`, but the API never reads them.

![support@demo.com has the realm role support](img/console-02-user-role-mapping.png)

## 2. The resource server: a client with Authorization on

**Clients → Create client** → `authz-api`, then in **Capability config**:

- **Client authentication: On.** Authorization Services need a confidential client.
- **Authorization: On.** This adds the **Authorization** tab, and Keycloak ticks *Service account roles* by itself (required).
- No login flows: nobody logs in *to* `authz-api`. Users log in to `authz-client` (the SPA, public + PKCE, set up exactly like the [PWA](../public-client/01-login-flow.md)).

![authz-api capability config: Client authentication and Authorization switched on](img/console-03-client-capability.png)

> When you switch Authorization on in the console, Keycloak creates a *Default Resource*, *Default Policy* and *Default Permission* that grant the default resource to everyone. Delete them before going further. The realm import skips them because it provides its own `authorizationSettings`.

### Authorization → Settings

![Authorization settings: Enforcing, Unanimous, remote resource management off](img/console-04-authz-settings.png)

| Setting | Value | Why |
|---|---|---|
| **Policy enforcement mode** | Enforcing | a resource#scope without a permission is **denied** (Permissive would allow it, Disabled skips evaluation) |
| **Decision strategy** | Unanimous | when several permissions cover the same resource#scope, all must permit. Here each resource#scope has exactly one |
| **Remote resource management** | Off | resources are defined here, not registered by the API through the Protection API |

## 3. Authorization scopes

**Authorization → Scopes → Create authorization scope**: the verbs, shared by all resources.

![Scopes read and write](img/console-05-scopes.png)

## 4. Resources

**Authorization → Resources → Create resource**: one per endpoint set the API protects.

![Resources user and admin](img/console-06-resources.png)

| Resource | URIs | Scopes |
|---|---|---|
| `user` (User API) | `/api/user/*` | `read`, `write` |
| `admin` (Admin API) | `/api/admin/*` | `read`, `write` |

The URIs are documentation here: the server names the resource explicitly (`requirePermission("user", "read")`). A path-based policy enforcer (Keycloak's Java/Quarkus adapters) would use them to map a request path to a resource.

![The user resource: URI /api/user/* and scopes read, write](img/console-07-resource-user.png)

## 5. Policies: *who*

**Authorization → Policies → Create client policy → Role**. One role policy per realm role. A policy only says whether a condition holds for the current identity; it doesn't mention any resource.

![Policies list: four role policies and four scope permissions](img/console-08-policies.png)

![The Support policy: realm role support, logic Positive](img/console-09-policy-support.png)

- **Required field** unticked: with several roles in one policy, *any* of them is enough; ticked roles are all required.
- **Logic: Positive.** *Negative* would invert the result (e.g. "anyone **without** role X").
- Other policy types: User, Group, Client, Client scope, Time, Regex, Aggregated, JavaScript (needs a deployed JAR). Role policies keep this demo readable.

## 6. Permissions: *what* ← *who*

**Authorization → Permissions → Create permission → Scope-based**. A permission binds a resource and its scope(s) to policies.

![Four scope-based permissions](img/console-10-permissions.png)

![user:write: resource user, scope write, policies Editor and Support, decision strategy Affirmative](img/console-11-permission-user-write.png)

| Permission | Resource | Scope | Policies | Strategy |
|---|---|---|---|---|
| `user:read` | user | read | Viewer, Editor, Support | Affirmative |
| `user:write` | user | write | Editor, Support | Affirmative |
| `admin:read` | admin | read | Support, Administrator | Affirmative |
| `admin:write` | admin | write | Administrator | Affirmative |

**Affirmative** is what makes the lists above mean *or*: one permitting policy is enough. With the default **Unanimous**, `user:read` would need a user who is viewer **and** editor **and** support. *Consensus* = more permits than denies.

Permission names are free text. Naming them `resource:scope` makes the admin console, the [app](03-app.md) and the API's `403` bodies line up.

## 7. Evaluate: test a user before shipping

**Authorization → Evaluate** runs the policy engine for a chosen user (and role set) without any app involved. Pick the user, add their realm role, **Evaluate**, and expand a resource to see each permission and how every policy voted.

`support@demo.com`: `user` read+write and `admin` **read** are permitted. Under `admin:write`, only the Administrator policy is listed, and it voted DENY:

![Evaluate support@demo.com: admin read permitted, admin write denied, user read and write permitted](img/console-12-evaluate-support.png)

`admin@demo.com`: the whole `admin` resource is permitted, the whole `user` resource **denied**:

![Evaluate admin@demo.com: admin read and write permitted, user denied](img/console-13-evaluate-admin.png)

This is the quickest way to answer "why did I get a 403?". The same check over the Admin REST API: `POST /admin/realms/authz/clients/{id}/authz/resource-server/policy/evaluate` with `{ "userId": "…" }`.

## Export / import

**Authorization → Export** shows the resource server's whole model as JSON: the same structure as `authorizationSettings` in [`realms/authz-realm.json`](../../realms/authz-realm.json). **Settings → Import** loads such a file into another resource server, so the model can live in Git and move between environments.

![Export: the authorization settings as JSON](img/console-14-export.png)

## Next

- [Concepts and how the API asks Keycloak](01-authorization-services.md)
- [The app: each user, each endpoint](03-app.md)
