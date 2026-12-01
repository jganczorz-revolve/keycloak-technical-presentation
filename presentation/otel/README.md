# OpenTelemetry: tracing across apps and Keycloak

The four client apps, the two authorization demo servers and **Keycloak itself** export traces over OTLP/HTTP to **Jaeger** (`http://localhost:16686`, collector on `:4318`).

| Service | `service.name` | SDK | Setup |
|---|---|---|---|
| PWA (browser) | `pwa` | `sdk-trace-web` + `instrumentation-fetch` | [`pwa/src/telemetry/tracing.ts`](../../pwa/src/telemetry/tracing.ts). Jaeger needs CORS for `http://localhost:3000` (`--collector.otlp.http.cors.*` in compose) |
| SSR (Next.js) | `ssr` | `sdk-node` + auto-instrumentations | [`ssr/instrumentation.ts`](../../ssr/instrumentation.ts) (Next.js instrumentation hook, Node runtime only) |
| Express | `express` | `sdk-node` + auto-instrumentations | [`express/src/telemetry/tracing.ts`](../../express/src/telemetry/tracing.ts), imported first in `index.ts` |
| Mobile (RN) | `mobile` | `sdk-trace-base` + a small custom OTLP JSON exporter on RN `fetch` | [`mobile/src/telemetry/tracing.ts`](../../mobile/src/telemetry/tracing.ts). The stock HTTP exporter resolves to browser APIs under Metro. Manual spans: `auth.login`, `auth.refresh`, `auth.action`, `auth.logout` |
| Authorization Services API | `authz-server` | `sdk-node` + auto-instrumentations | [`authorization-services/server/src/telemetry/tracing.ts`](../../authorization-services/server/src/telemetry/tracing.ts). Every protected call has a Keycloak UMA `decision` child span ([traces](../authorization/03-app.md)) |
| UMA API | `uma-server` | `sdk-node` + auto-instrumentations | [`user-managed-access/server/src/telemetry/tracing.ts`](../../user-managed-access/server/src/telemetry/tracing.ts). Introspection, Protection API and ticket calls show as Keycloak child spans ([traces](../user-managed-access/02-request-access.md)) |
| Keycloak | `keycloak` | built in (Quarkus OTel) | `KC_TRACING_ENABLED=true`, `KC_TRACING_ENDPOINT=http://jaeger:4318`, `KC_TELEMETRY_SERVICE_NAME=keycloak` |

## The headline: one trace across SSR → Express → Keycloak

Opening the SSR `/users` page makes the Next.js server call Express, which calls Keycloak's admin API. The Node auto-instrumentation injects a **W3C `traceparent`** header on every outgoing HTTP call, and Express and Keycloak both continue the trace:

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as ssr
  participant E as express
  participant K as keycloak
  B->>S: GET /users
  S->>E: GET /protected/users<br/>traceparent: 00-<trace-id>-<span-id>-01
  E->>K: POST /token (client_credentials, when the cache is empty)<br/>traceparent
  E->>K: GET /admin/realms/demo/users-sorted<br/>traceparent
  K-->>E: users
  E-->>S: users
  S-->>B: HTML
```

![SSR → Express → Keycloak trace](img/02-trace-ssr-express-keycloak.png)

*3 services, 93 spans, depth 11, one trace ID.* You can follow the request from the Next.js route render, through the `fetch` to `express:3000`, the Express middleware chain, down to Keycloak's internal spans for the admin endpoint.

## Other traces worth showing

**Search view.** Jaeger's service dropdown lists every traced service (`keycloak`, `pwa`, `ssr`, `express`, `mobile`, `authz-server`, `uma-server`).
![Jaeger search](img/01-search-ssr.png)

**Keycloak's own view of a token request** (`POST /realms/{realm}/protocol/{protocol}/token`), with internal spans for client authentication, session and DB work. Handy for showing where the login time goes.
![Keycloak token trace](img/04-trace-keycloak-token.png)

**Express `GET /protected`:** validates the caller's token by introspection, so every request carries a Keycloak `POST …/token/introspect` child span (client auth, session and DB lookups).
![Express protected trace](img/05-trace-express-protected.png)

**Express `GET /protected/jwks`:** validates the same token locally. Only the first request fetches Keycloak's keys (`GET …/certs`); later requests have no Keycloak span at all. Compared in [introspection vs JWKS](../service-account/04-token-validation.md).
![Express JWKS trace, first request](img/08-trace-express-jwks-cold.png)
![Express JWKS trace, later requests](img/09-trace-express-jwks-warm.png)

**PWA browser span:** the SPA's `fetch` calls (e.g. the PKCE token request) are traced in the browser and exported directly to Jaeger.
![PWA trace](img/03-trace-pwa-token.png)

**Mobile spans:** the app traces its auth operations (`auth.login`, `auth.refresh`, `auth.action` for AIA, `auth.logout`).
![Mobile search](img/07-search-mobile.png)
![Mobile auth.action](img/06-trace-mobile-auth-action.png)

> Why the PWA and mobile traces don't connect to Keycloak's: browsers don't let JavaScript add `traceparent` to **navigations**, and the authorization request is a navigation (or a system-browser hop on mobile). The PWA could propagate on its `fetch` to `/token`, but `instrumentation-fetch` only adds the header for origins in `propagateTraceHeaderCorsUrls`, which isn't configured for `:8080`. The server-side SSR → Express hop has no such limits, so it's the clean propagation demo.

## Try it

```bash
open http://localhost:3001/users                                  # generate a connected trace
open "http://localhost:16686/search?service=ssr&operation=GET%20/users"
```
