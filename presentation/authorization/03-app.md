# The app: one SPA, four users, five endpoints

**URL:** http://localhost:3003 (`authz-client`, realm `authz`). The SPA logs in like the [PWA](../public-client/01-login-flow.md) (`react-oidc-context`, Authorization Code + PKCE, tokens in `sessionStorage`) and calls the resource server through nginx (`/api/*` → `authz-server:3000`), so there's no CORS. *Call all* hits every endpoint with the current access token.

```mermaid
flowchart LR
  B[Browser<br/>SPA :3003] -- "/api/* + Bearer" --> N[nginx]
  N --> S[authz-server<br/>:3004]
  S -- "UMA grant<br/>response_mode=decision" --> K[Keycloak<br/>realm authz]
  B -- "Auth Code + PKCE" --> K
```

## Logged out

No token: the public endpoint answers, everything else is `401` without asking Keycloak.

![Logged out: public 200, the other four endpoints 401](img/app-01-logged-out.png)

## Log in

The `authz` realm uses the stock one-page `browser` flow with the `revolve` theme (the `demo` realm's two-step [passkey flow](../keycloak/03-sign-in-flows.md) isn't needed here).

![Keycloak login for the authz realm](img/app-02-keycloak-login.png)

## Each user after *Call all*

The top card shows two things side by side: the **roles in the access token** (decoded in the browser) and the **permissions granted by Keycloak** (`GET /api/permissions` → UMA grant with `response_mode=permissions`). The second list isn't in the token; Keycloak computes it from the policies.

### `viewer@demo.com`: `user:read`

![viewer: GET user notes 200, every write and admin call 403](img/app-03-viewer.png)

### `editor@demo.com`: `user:read`, `user:write`

![editor: user read and write allowed, admin 403](img/app-04-editor.png)

### `support@demo.com`: `user:read`, `user:write`, `admin:read`

![support: everything except PUT admin settings](img/app-05-support.png)

### `admin@demo.com`: `admin:read`, `admin:write`

![admin: admin endpoints allowed, user endpoints 403](img/app-06-admin.png)

The administrator gets `403` on the user API. The same role in a typical `if (isAdmin)` codebase would usually see everything; here the permission lists decide.

### The 403 body

The server says which permission was missing, nothing about roles:

```json
{
  "error": "forbidden",
  "message": "Keycloak denied user#read",
  "required": "user:read",
  "decisionMs": 4
}
```

## Tracing the decision

`authz-server` exports traces to Jaeger like the other services (service `authz-server`). Each protected request contains one `POST` to Keycloak's token endpoint: the UMA decision. A few milliseconds on the Docker network.

**Permitted** (`admin@demo.com`, `PUT /api/admin/settings` → 200):

![Jaeger: PUT /api/admin/settings with one Keycloak token-endpoint call, no errors](img/app-07-trace-permit.png)

**Denied** (`support@demo.com`, same endpoint → 403). Keycloak answers `403 access_denied`, which the HTTP instrumentation marks as an error on both sides, although it's the expected outcome:

![Jaeger: the same request denied, the Keycloak span marked as error](img/app-08-trace-deny.png)

## Change a rule, no deploy

Because the API only asks Keycloak, a policy change applies on the next request:

1. Admin console → `authz-api` → **Authorization → Permissions → `admin:write`** → add policy **Support** → Save.
2. Back in the SPA as `support@demo.com`, *Call all*: `PUT /api/admin/settings` is now **200**, and the permission chips show `admin:write`, without logging in again (the token didn't change; only the policy did).
3. Remove the policy again to restore the demo.

With RPTs or roles in the token, the change would only show up after a new token. See [one call per request, or an RPT?](01-authorization-services.md#one-call-per-request-or-an-rpt)

## Running it locally

In Docker (`docker compose up --build`): SPA http://localhost:3003, API http://localhost:3004.

Without Docker for the apps (Keycloak and Jaeger still in Docker; stop the `authz-server` / `authz-client` containers first, they hold the ports):

```bash
cd authorization-services/server && npm install && \
  KEYCLOAK_INTERNAL_URL=http://localhost:8080 OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 PORT=3004 npm run dev
cd authorization-services/client && npm install && npm run dev   # :3003, proxies /api → :3004
```

## Next

- [Concepts and how the API asks Keycloak](01-authorization-services.md)
- [Configuring it in the admin console](02-admin-console.md)
