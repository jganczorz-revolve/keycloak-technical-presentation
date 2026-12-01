# Keycloak OAuth 2.0 / OIDC Demo

Four OAuth 2.0 / OIDC authentication patterns against Keycloak 26, fully containerized, with OpenTelemetry tracing across all apps.

---

## Architecture

| App | Stack | OAuth 2.0 Flow | Client Type | Key Library |
|-----|-------|----------------|-------------|-------------|
| `pwa/` | React 18 + Vite | Authorization Code + PKCE | Public | `react-oidc-context` / `oidc-client-ts` |
| `ssr/` | Next.js 14 App Router | Authorization Code | Confidential | `openid-client` + `iron-session` |
| `express/` | Express 4 | Client Credentials | Confidential (service account) | `openid-client` |
| `mobile/` | Expo 52 / React Native | Authorization Code + PKCE + offline tokens | Public | `expo-auth-session` + `expo-secure-store` |

```
Browser  ──►  PWA (:3000)     ──►  Keycloak (:8080)  ◄──  PostgreSQL (:5432)
Browser  ──►  SSR (:3001)     ──►  Keycloak           │
                  │ traceparent                        ├──  MailHog (:8025)
              Express (:3002)  ──►  Keycloak           └──  Jaeger (:16686)

Emulator ──►  Mobile (expo run:android)  ──►  Keycloak (via 10.0.2.2)
```

All four apps export traces to Jaeger. The SSR → Express call demonstrates W3C `traceparent` propagation as a single connected trace.

---

## Prerequisites

- Docker + Docker Compose
- **(Mobile only)** Android Studio with an emulator, Node.js 22+, Expo CLI

---

## Quick Start

```bash
docker compose up --build
```

Keycloak imports the realm on first startup — allow ~90 s for the healthcheck to pass. Once up, open [http://localhost:3000](http://localhost:3000).

> **Realm changes need a fresh database.** `--import-realm` skips a realm that already exists, so after pulling changes to `realms/demo-realm.json` run `docker compose down -v` (wipes the PostgreSQL volume) before `docker compose up --build`.

---

## URLs

| Service | URL |
|---------|-----|
| PWA | http://localhost:3000 |
| SSR | http://localhost:3001 |
| Express API | http://localhost:3002/protected |
| Keycloak Admin | http://localhost:8080 |
| MailHog | http://localhost:8025 |
| Jaeger UI | http://localhost:16686 |

---

## Test Credentials

| Email | Password | Roles |
|-------|----------|-------|
| user@demo.com | password | `app-user` |
| admin@demo.com | password | `app-user`, `app-admin` |

Keycloak admin console: `admin` / `admin`

---

## Apps

### PWA — Authorization Code + PKCE

Public client `pwa-client`, PKCE S256 (default in `oidc-client-ts`). React app served via nginx with SPA fallback (`try_files $uri /index.html`). Browser traces exported directly to Jaeger via OTLP/HTTP (CORS configured on the Jaeger container).

### SSR — Authorization Code (confidential)

Confidential client `ssr-client` with server-side secret. Custom auth routes under `/api/auth/`:

| Route | Action |
|-------|--------|
| `GET /api/auth/login` | PKCE challenge + redirect to Keycloak |
| `GET /api/auth/callback` | Code exchange, write session cookies |
| `GET /api/auth/logout` | Destroy cookies + Keycloak `end_session` |
| `GET /api/auth/refresh` | Silent token refresh |

**Split iron-session cookies:**
- `access_token` — encrypted, `maxAge = expires_in` (expires with the token)
- `refresh_token` — encrypted, session cookie (cleared on browser close)
- `oidc_state` — temporary PKCE state cookie (deleted after callback)

**Docker networking:** server-side calls use `KEYCLOAK_INTERNAL_URL` (`http://keycloak:8080`); browser redirects use `KEYCLOAK_PUBLIC_URL` (`http://localhost:8080`). `authorization_endpoint` and `end_session_endpoint` are rewritten to the public URL after discovery.

The `/users` page calls the Express API server-side, injecting a W3C `traceparent` header — visible as a single connected trace in Jaeger.

### Express — Client Credentials

Confidential client `express-client`, no user context — the subject is Keycloak's service account. `ServiceAccountClient` fetches and caches the token until expiry, then re-fetches automatically.

| Route | Description |
|-------|-------------|
| `GET /protected` | Returns the decoded access token |
| `GET /protected/users` | Calls Keycloak Admin REST API to list realm users |

### Mobile — Authorization Code + PKCE + offline tokens

Public client `mobile-client`. Requires a **native build** (not Expo Go) because of the custom URI scheme `com.democlient.mobile://callback`.

```bash
cd mobile
npm install
npx expo run:android
```

**Android emulator networking:** the emulator cannot reach `localhost` — a manual OIDC discovery object uses `10.0.2.2` endpoints instead of relying on Keycloak's `/.well-known/openid-configuration` (same issuer-rewriting pattern as SSR).

**Offline tokens:** scope `offline_access` is requested → Keycloak returns a long-lived offline refresh token alongside the access token. Both are stored in Android Keystore via `expo-secure-store`. On launch the app restores tokens from SecureStore and silently refreshes if the access token has expired.

`usesCleartextTraffic: true` is set in `app.config.ts` (required for HTTP on Android 9+).

---

## Keycloak Theme (Keycloakify)

[`keycloak-theme/`](keycloak-theme/) is a [Keycloakify](https://www.keycloakify.dev/) project that builds one theme, `revolve`, covering all three theme types. Branding (colours, Poppins font, logo, favicon, background photo) comes from [revolve.healthcare](https://revolve.healthcare/).

| Theme type | Implementation | What's customised |
|------------|----------------|-------------------|
| Login | keycloakify `DefaultPage` + `Template` (default Keycloak markup) | CSS only: [`src/login/main.css`](keycloak-theme/src/login/main.css) |
| Account | Single-Page: `@keycloakify/keycloak-account-ui` (Keycloak 26 Account Console, PatternFly 5) | CSS only: [`src/account/main.css`](keycloak-theme/src/account/main.css) |
| Email | `@keycloakify/email-native` (Keycloak base FreeMarker templates) | Layout wrapper only: [`src/email/html/template.ftl`](keycloak-theme/src/email/html/template.ftl) |

No page structure is changed, only styles. Shared brand tokens live in [`src/shared-brand.css`](keycloak-theme/src/shared-brand.css).

**How it gets into Keycloak:** the root `Dockerfile` has a `theme-builder` stage (Node + Maven) that runs `keycloakify build`, then copies `dist_keycloak/keycloak-theme.jar` into `/opt/keycloak/providers/` before `kc.sh build`. The realm sets `loginTheme`, `accountTheme` and `emailTheme` to `revolve`.

**Synced sources:** the account UI and email templates are copied into `src/account`, `src/shared` and `src/email` by the `postinstall` script (`keycloakify sync-extensions`) and gitignored via the Keycloakify-managed `src/.gitignore`. Only the files claimed with `npx keycloakify own` are committed: `account/KcPage.tsx` (imports the stylesheet) and `email/html/template.ftl`.

**Local preview:**

```bash
cd keycloak-theme
npm install
npm run dev    # mocked login page at http://localhost:5173/?page=login.ftl (try register.ftl, login-otp.ftl, …)
```

**Email logo:** emails embed the logo as a data URI, because theme resource URLs carry a build hash and email images need an absolute URL. MailHog renders it; production clients like Gmail block data URIs, so a real deployment should host the logo publicly.

---

## OpenTelemetry

| Service | `service.name` | SDK | Notes |
|---------|----------------|-----|-------|
| PWA | `pwa` | `sdk-trace-web` | Browser fetch auto-instrumentation |
| SSR | `ssr` | `sdk-node` | Auto-instrumentations, injects `traceparent` |
| Express | `express` | `sdk-node` | Auto-instrumentations, propagates `traceparent` |
| Mobile | `mobile` | `sdk-trace-base` | Custom RN OTLP exporter (native `fetch`) |
| Keycloak | `keycloak` | Built-in | `KC_TRACING_ENABLED=true` |

**Trace propagation demo:** open the SSR `/users` page, then find the trace in Jaeger — SSR and Express appear as a single connected span tree.

---

## Realm Configuration

The realm is auto-imported from [`realms/demo-realm.json`](realms/demo-realm.json) via `--import-realm` on Keycloak startup.

| Client | Type | Flow |
|--------|------|------|
| `pwa-client` | public | Authorization Code + PKCE |
| `ssr-client` | confidential | Authorization Code |
| `express-client` | confidential | Client Credentials |
| `mobile-client` | public | Authorization Code + PKCE |

Roles `app-user` and `app-admin` are realm roles mapped into the access token under `realm_access.roles` by Keycloak's built-in `roles` client scope. The realm defines no custom client scopes, so Keycloak creates its standard ones (`profile`, `email`, `roles`, `offline_access`, …), which the Account Console needs. Access token lifespan is 300 s (demonstrates the refresh flow).

---

## Project Structure

```
.
├── docker-compose.yml
├── Dockerfile                          # Theme build (Keycloakify) + Keycloak 26.5.6 multi-stage build
├── realms/demo-realm.json              # Auto-imported realm: 4 clients, 2 users, roles, revolve theme
├── keycloak-theme/
│   ├── vite.config.ts                  # keycloakify plugin: themeName "revolve", Single-Page account
│   ├── src/shared-brand.css            # Revolve colour/font tokens
│   ├── src/login/main.css              # Login theme CSS
│   ├── src/account/main.css            # Account Console CSS (PatternFly 5 tokens)
│   └── src/email/html/template.ftl     # Branded email layout
├── pwa/
│   ├── src/auth/AuthProvider.tsx       # react-oidc-context setup
│   └── src/telemetry/tracing.ts        # Browser OTel + fetch instrumentation
├── ssr/
│   ├── lib/keycloak.ts                 # Dual URL discovery + issuer rewriting
│   ├── lib/session.ts                  # Split iron-session cookie helpers
│   ├── middleware.ts                   # Auth guard + refresh redirect
│   └── instrumentation.ts             # OTel setup (Next.js instrumentation hook)
├── express/
│   └── src/auth/ServiceAccountClient.ts  # Token fetch + cache
└── mobile/
    ├── src/auth/config.ts              # Manual OIDC discovery with 10.0.2.2 endpoints
    ├── src/auth/useAuth.tsx            # AuthContext + PKCE + SecureStore persistence
    └── src/telemetry/tracing.ts        # Custom RN OTLP exporter
```
