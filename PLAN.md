# Keycloak OAuth2.0 Technical Presentation — Implementation Plan

## Context

A demo repository showcasing different OAuth2.0/OIDC authentication patterns with Keycloak across 4 application types. Serves as material for a technical presentation. Infrastructure (Keycloak 26.5.6, PostgreSQL, MailHog, Jaeger) is already set up.

---

## Repository File Structure

```
keycloak-technical-presentation/
├── Dockerfile                         (existing)
├── docker-compose.yml                 (extend)
├── realms/
│   ├── demo-realm.json                (Phase 1)
│   ├── authz-realm.json               (Phase 14)
│   └── uma-realm.json                 (Phase 15)
├── pwa/                               (Phase 4)
│   ├── Dockerfile
│   ├── nginx.conf
│   ├── package.json
│   ├── vite.config.ts
│   ├── index.html
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── auth/AuthProvider.tsx
│       ├── pages/Home.tsx
│       ├── pages/Profile.tsx
│       └── telemetry/tracing.ts
├── ssr/                               (Phase 5)
│   ├── Dockerfile
│   ├── package.json
│   ├── next.config.js
│   ├── instrumentation.ts
│   ├── middleware.ts
│   ├── lib/keycloak.ts
│   ├── lib/session.ts
│   ├── pages/index.tsx
│   ├── pages/profile.tsx
│   └── pages/api/auth/
│       ├── login.ts
│       ├── callback.ts
│       ├── logout.ts
│       └── refresh.ts
├── express/                           (Phase 3)
│   ├── Dockerfile
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts
│       ├── auth/ServiceAccountClient.ts
│       ├── auth/IntrospectionValidator.ts   (Phase 13)
│       ├── auth/JwksTokenVerifier.ts        (Phase 13)
│       ├── auth/bearer.ts                   (Phase 13)
│       ├── routes/protected.ts
│       └── telemetry/tracing.ts
├── mobile/                            (Phase 6)
│   ├── package.json
│   ├── app.json
│   ├── app/_layout.tsx
│   ├── app/index.tsx
│   ├── app/profile.tsx
│   └── src/auth/useAuth.ts
├── presentation/                      (Phase 12)
│   ├── README.md
│   ├── public-client/ private-client/ mobile/ service-account/
│   ├── keycloak/ otel/
│   └── _capture/                      (capture-web.ts, sections/, ios-shot.sh, android-shot.sh, mobile.md)
├── authorization-services/            (Phase 14)
│   ├── server/   (Express: KeycloakAuthz.ts, requirePermission.ts, routes/api.ts)
│   └── client/   (Vite + react-oidc-context, nginx /api proxy)
├── user-managed-access/               (Phase 15)
│   ├── server/   (Express: ProtectionApi.ts, TokenIntrospector.ts, umaProtect.ts, store.ts, routes/api.ts)
│   └── client/   (Vite + react-oidc-context: uma.ts ticket → RPT, account.ts Account REST, nginx /api proxy)
└── keycloak-extension/                (Phase 11)
    ├── pom.xml
    └── src/
        ├── main/java/demo/keycloak/sortedusers/
        │   ├── SortedUsersResourceProviderFactory.java
        │   ├── SortedUsersResourceProvider.java
        │   ├── SortedUsersResource.java
        │   └── UserSort.java
        ├── main/resources/META-INF/services/
        │   └── org.keycloak.services.resources.admin.ext.AdminRealmResourceProviderFactory
        └── test/java/demo/keycloak/sortedusers/UserSortTest.java
```

---

## Phase 1 — Keycloak Realm (`realms/demo-realm.json`)

**Realm:** `demo`, display name: `OAuth2 Demo`
- Access token lifespan: 300s (demonstrates refresh flow)
- SMTP: `mailhog:1025` (no auth, no TLS)

**Clients:**

| Client | Type | Flow | Redirect URI |
|---|---|---|---|
| `pwa-client` | public | Authorization Code + PKCE (S256) | `http://localhost:3000/*` |
| `ssr-client` | confidential | Authorization Code | `http://localhost:3001/api/auth/callback` |
| `mobile-client` | public | Authorization Code + PKCE (S256) | `com.democlient.mobile://callback` |
| `express-client` | confidential | Client Credentials only | — |

**Test users:**
- `user@demo.com` / `password` → role `app-user`
- `admin@demo.com` / `password` → roles `app-user` + `app-admin`

**Roles:** realm roles `app-user`, `app-admin` with mapper embedding them in access token under `realm_access.roles`.

---

## Phase 2 — `docker-compose.yml` Additions

### Keycloak — add healthcheck:
```yaml
healthcheck:
  test: ["CMD-SHELL", "curl -f http://localhost:8080/health/ready || exit 1"]
  interval: 30s
  timeout: 10s
  retries: 10
  start_period: 90s
```

### New services:

**nginx (PWA)** — port `3000:80`, build `./pwa`, depends on keycloak

**ssr** — port `3001:3000`, build `./ssr`, depends on keycloak (healthy)
```yaml
environment:
  KEYCLOAK_INTERNAL_URL: http://keycloak:8080
  KEYCLOAK_PUBLIC_URL: http://localhost:8080
  KEYCLOAK_REALM: demo
  KEYCLOAK_CLIENT_ID: ssr-client
  KEYCLOAK_CLIENT_SECRET: ssr-client-secret
  SESSION_SECRET: <32+ char string>
  APP_URL: http://localhost:3001
```

**express** — port `3002:3000`, build `./express`, depends on keycloak (healthy)
```yaml
environment:
  KEYCLOAK_INTERNAL_URL: http://keycloak:8080
  KEYCLOAK_REALM: demo
  KEYCLOAK_CLIENT_ID: express-client
  KEYCLOAK_CLIENT_SECRET: express-client-secret
```

### Jaeger — add CORS for PWA browser traces:
```yaml
command: ["--collector.otlp.http.cors.allowed-origins=http://localhost:3000"]
```

---

## Phase 3 — Express (Client Credentials Flow)

**Libraries:** `express` 4.x, `openid-client` 5.x, `typescript` 5.x, `@opentelemetry/sdk-node`, `@opentelemetry/auto-instrumentations-node`

### `ServiceAccountClient.ts` — core demo class:
- Fetches token via `client_credentials` grant
- Caches token until expiry, then re-fetches automatically
- No user context — subject is the Keycloak service account

### Demo route `/protected`:
- Calls `getAccessToken()`
- Makes downstream request to Keycloak Admin REST API with `Authorization: Bearer`
- Returns result — demonstrates real service-to-service use case

**Dockerfile:** `node:20-alpine`, `tsc` → `node dist/index.js`

---

## Phase 4 — PWA (React + react-oidc-context + PKCE)

**Libraries:** `react-oidc-context` 3.x (wraps `oidc-client-ts`), `vite` 5.x

**Auth:** `AuthProvider` with `authority: http://localhost:8080/realms/demo`, `client_id: pwa-client`, PKCE S256 (default in `oidc-client-ts`).

**UI (minimal):** Home (login button) → Profile (token claims: sub, email, roles, expiry)

**Dockerfile:** multi-stage — `node:20-alpine` build → `nginx:alpine` serve

**nginx.conf:** SPA fallback (`try_files $uri /index.html`)

---

## Phase 5 — SSR (Next.js 14 App Router + Custom Auth Routes)

**Libraries:** `next` 14.x, `openid-client` 5.x, `iron-session` 8.x

### Session strategy (current — single cookie):
- Single encrypted `session` iron-session cookie holds all session data (`accessToken`, `refreshToken`, `idToken`, `expiresAt`, `user`)
- HTTP-only, sameSite: lax, secure controlled by `COOKIE_SECURE` env var

### Auth routes:
- `GET /api/auth/login` — generate `state` + PKCE, store in session, redirect to Keycloak
- `GET /api/auth/callback` — validate `state`, exchange code, save tokens to session
- `GET /api/auth/logout` — destroy session, redirect to Keycloak `end_session_endpoint`
- `GET /api/auth/refresh` — refresh access token, update session

### Docker networking (critical):
- Server-side calls: `KEYCLOAK_INTERNAL_URL` (`http://keycloak:8080`)
- Browser redirect URIs: `KEYCLOAK_PUBLIC_URL` (`http://localhost:8080`)
- Issuer metadata patched after discovery: `authorization_endpoint` + `end_session_endpoint` rewritten to public URL; token/jwks endpoints kept internal
- Back-channel requests carry `Forwarded: host=localhost:8080;proto=http` (`custom.http_options` on the client) so Keycloak (`KC_PROXY_HEADERS=forwarded`) resolves the public issuer; without it refresh fails with `Invalid token issuer`
- All server-side redirects use `APP_URL` env var (not `request.url` — resolves to `0.0.0.0` inside Docker)

**middleware.ts:** Protects all non-auth routes; reads session via `getIronSession(request, response, options)` overload

### Implementation notes (lessons learned):
- `export const dynamic = "force-dynamic"` required on all API routes (prevent build-time prerender hitting Keycloak)
- `COOKIE_SECURE=false` in docker-compose — Next.js always sets `NODE_ENV=production` in `next start`
- `getIronSession` in middleware must use `(request, response, options)` overload, not `(request.cookies, ...)`
- Logout link must be a plain `<a>`, not `<Link>`: the RSC prefetch runs the logout first, and the follow-up navigation has no `id_token_hint` (Keycloak then shows a logout confirmation page)

---

## Phase 5b — SSR Session Refactor: Split Cookies

Replace the single `session` iron-session cookie with two separate iron-session cookies to better demonstrate the session strategy described in the original plan.

### New cookie strategy:
- `access_token` cookie: iron-session encrypted, `maxAge = token.expires_in` (expires with the token — browser discards it automatically)
- `refresh_token` cookie: iron-session encrypted, no `maxAge` — session cookie, cleared on browser close
- `oidc_state` cookie: temporary iron-session cookie for PKCE handshake state (login → callback), deleted after use

### Data stored per cookie:
```typescript
// access_token cookie
interface AccessTokenData {
  accessToken: string;
  idToken: string;
  expiresAt: number;
  user: { sub: string; email: string; name: string; roles: string[] };
}

// refresh_token cookie
interface RefreshTokenData {
  refreshToken: string;
}

// oidc_state cookie (temporary)
interface OidcStateData {
  state: string;
  codeVerifier: string;
}
```

### Files to change:
- `lib/session.ts` — replace `getSession()` + `SessionData` with three typed helpers: `getAccessTokenSession()`, `getRefreshTokenSession()`, `getOidcStateSession()`
- `app/api/auth/login/route.ts` — write state+verifier to `oidc_state` cookie instead of main session
- `app/api/auth/callback/route.ts` — read `oidc_state`, write `access_token` + `refresh_token` cookies separately; set `maxAge` on access_token
- `app/api/auth/logout/route.ts` — destroy both cookies
- `app/api/auth/refresh/route.ts` — read `refresh_token` cookie, write new `access_token` cookie
- `middleware.ts` — read `access_token` cookie to check auth + expiry; read `refresh_token` cookie to check if refresh is possible
- `app/page.tsx`, `app/profile/page.tsx` — read from `access_token` cookie via helper

---

## Phase 6 — Mobile (Expo + expo-auth-session + PKCE + Offline Token)

**Libraries:** `expo` ~58.x (upgraded from 52 for iOS 27 / UIScene), `expo-auth-session` 58.x, `expo-web-browser`, `expo-secure-store`, `jwt-decode` 4.x

- Requires `expo run:android` (NOT Expo Go — custom URI scheme needs native build)
- Deep link: `com.democlient.mobile://callback`
- PKCE S256 built into `expo-auth-session` (`usePKCE: true`)
- `android.usesCleartextTraffic: true` in `app.json` (Android 9+ blocks HTTP by default)

**Auth flow:** `useAuthRequest` → `promptAsync()` → Chrome Custom Tab → Keycloak → `exchangeCodeAsync()` with PKCE verifier

**Offline token:**
- Scope `offline_access` explicitly requested → Keycloak returns long-lived offline refresh token
- Offline token + access token + id token stored in `expo-secure-store` (Android Keystore)
- On app launch: restore from SecureStore, check access token expiry, refresh silently if expired

**Android emulator networking (critical):**
- ~~Emulator cannot reach `localhost`, so use `10.0.2.2`~~. Superseded in Phase 10: `adb reverse tcp:8080 tcp:8080` (+ `4318`), and the app uses `localhost`, which is a secure context (needed for WebAuthn)
- A static `DISCOVERY` object in `config.ts` keeps the endpoints visible

**UI:** Home (login button / welcome + profile link + logout) → Profile (decoded JWT claims table: sub, email, name, roles, scope, expiry; collapsible raw token)

**File structure:**
```
mobile/
├── package.json
├── app.json
├── tsconfig.json
├── .gitignore
├── app/
│   ├── _layout.tsx     (AuthProvider + Slot)
│   ├── index.tsx       (Home screen)
│   └── profile.tsx     (Profile screen — token claims)
└── src/auth/
    ├── config.ts       (AUTH_CONFIG, DISCOVERY on localhost via adb reverse)
    └── useAuth.tsx     (AuthContext + AuthProvider + useAuth hook)
```

---

## Phase 7 — OpenTelemetry (all apps)

| App | service.name | Libraries |
|-----|-------------|-----------|
| pwa | `pwa` | sdk-trace-web, exporter-otlp-http, instrumentation-fetch |
| ssr | `ssr` | sdk-node, auto-instrumentations-node |
| express | `express` | sdk-node, auto-instrumentations-node |
| mobile | `mobile` | sdk-trace-web, exporter-otlp-http |

**Trace propagation demo:** SSR → Express via W3C `traceparent` header = one connected trace in Jaeger.

---

## Phase 8 — Keycloakify Theme (`keycloak-theme/`)

One Keycloakify 11 project builds theme `revolve` (login + account + email), branded from revolve.healthcare (primary `#0c47c0`, navy `#062460`, surface `#f3f7fe`, text `#343434`, Poppins, logo, favicon, homepage photo).

- **Rule: no structural changes, CSS only.**
- Login: default `DefaultPage` + `Template` (`doUseDefaultCss`), plus `src/login/main.css`. Selectors are scoped under `.login-pf` so they beat the injected default CSS.
- Account: `accountThemeImplementation: "Single-Page"` → `@keycloakify/keycloak-account-ui` `~260502.x` (matches Keycloak 26.5). The owned `account/KcPage.tsx` only adds `import "./main.css"` (PatternFly 5 token overrides, navy masthead, white logo via CSS `content:`, light sidebar nav: the `--pf-v5-c-nav__*` variables are reset inside the sidebar, because PF5's sidebar nav is dark by default).
- Email: `@keycloakify/email-native`. The owned `email/html/template.ftl` restyles the `emailLayout` wrapper; the logo is a data URI.
- Docker: a `theme-builder` stage (node:22-bookworm + maven) runs `keycloakify build`, and the jar goes to `/opt/keycloak/providers/` before `kc.sh build`.
- Realm: `loginTheme` / `accountTheme` / `emailTheme` = `revolve`. The custom `clientScopes` block is removed so Keycloak creates its standard scopes. Without `profile`, the Account Console failed with `invalid_scope`; the built-in `roles` scope keeps `realm_access.roles` and adds the `account` audience.

## Phase 9 — PWA + SSR → Account Console

A "Manage account" link to `{issuer}/account/?referrer=<clientId>&referrer_uri=<app root>` (the console shows a "Back to …" link, and SSO means no re-login). `ssr-client` needs `http://localhost:3001/` in its redirect URIs, because `referrer_uri` must match one.

## Phase 10 — Mobile Profile + Security

- Networking: `adb reverse tcp:8080 tcp:8080` (+ `4318`), and the app uses `localhost` (a secure context, needed for WebAuthn).
- Realm: `aud: account` already comes from the built-in `roles` scope (Phase 8), plus an explicit `requiredActions` list (TOTP, WebAuthn, passwordless, recovery codes, `delete_credential`, …).
- Realm: a custom browser flow `browser-passkeys` (Username Form → Password | Passkey → conditional second factor: OTP | WebAuthn | recovery code, skipped after a passkey). `/account/credentials` only offers authenticators that the login flow uses, so without it the Security screen would show just Password + OTP.
- `src/account/api.ts`: Account REST API (`GET/POST /account/`, `GET /account/credentials`).
- `useAuth.runAction(kc_action)`: Application Initiated Actions via a new `AuthRequest` with `extraParams.kc_action`, reading `kc_action_status`.
- `USE_OFFLINE_SESSION` env (default true): false → no `offline_access`, so the online SSO session survives (with `offline_access`, Keycloak converts the newly created SSO session into the offline session at code exchange, and AIA then needs a fresh login).
- Root layout is a header-less `Stack` so the `/callback` deep link pops back to the screen that started the AIA.
- Screens: `profile.tsx` (a dynamic form from `userProfileMetadata`), `security.tsx` (account actions + authenticators from `/account/credentials`: set up / update / remove via `delete_credential:<id>`), and `claims.tsx` (the old token claims screen).

## Phase 11 — Keycloak Extension: Sorted User List (`keycloak-extension/`)

The built-in `GET /admin/realms/{realm}/users` filters and pages, but always orders by username. A Java provider adds a sortable twin of that endpoint.

- **SPI:** `AdminRealmResourceProvider` (SPI `admin-realm-restapi-extension`), provider id `users-sorted`, so the endpoint is mounted at `/admin/realms/{realm}/users-sorted` and gets Keycloak's admin auth (`AdminPermissionEvaluator`) for free. The SPI is marked internal, so Keycloak logs a warning at build time.
- **Delegation, not reimplementation:** the resource wraps Keycloak's own `UsersResource`. Every built-in query parameter (`search` incl. `*`/`"…"`/`id:`, `firstName`, `lastName`, `email`, `username`, `exact`, `emailVerified`, `enabled`, `idpAlias`, `idpUserId`, `q`, `briefRepresentation`, `first`, `max`) and all permission checks (`requireQuery`, `canView`, fine-grained admin permissions, user profile attribute visibility) behave exactly as on `/users`.
- **New parameter `sort`:** comma-separated keys, `-` prefix = descending, repeatable (`sort=lastName,-createdTimestamp`). Keys: `username`, `email`, `firstName`, `lastName`, `createdTimestamp`, `enabled`, `emailVerified`, `attributes.<name>`. Unknown key → `400`.
  - Strings compare with a `Collator` at secondary strength (case-insensitive) in the realm's default locale when internationalization is on, else `Locale.ROOT`. Language matters: with `pl`, `Łukasz` sorts after `Lena`; the language-neutral rules put `Ł` after `Z`.
  - Missing values (no email, no attribute) always sort last, in both directions.
  - Implicit tiebreaker `username` then `id`, so pages are stable.
- **Algorithm (in-memory sort over Keycloak's own search):**
  1. No `sort` → pass straight through to `UsersResource.getUsers` (identical to `/users`).
  2. Otherwise fetch every match (`first=0`, `max=window+1`) as **brief** representations (cheap), or full ones when a key is `attributes.*`.
  3. More than `maxSortWindow` matches → `400` asking to narrow the filters (no silently partial sort).
  4. Sort, apply `first`/`max` (same defaults as Keycloak: offset 0, max 100, negative max = unlimited).
  5. If the representation used for sorting differs from the requested one, re-fetch just the page with Keycloak's `search=id:<ids>` path and restore the sorted order.
- **Why not SQL `ORDER BY`:** that means querying `UserEntity` (internal JPA model) and re-implementing search semantics, and it would skip user federation (LDAP) and the user cache. Delegation stays correct across upgrades; the window cap bounds memory.
- **Config:** `maxSortWindow` (default `10000`) → `KC_SPI_ADMIN_REALM_RESTAPI_EXTENSION__USERS_SORTED__MAX_SORT_WINDOW`.
- **Also:** `GET …/users-sorted/count` delegates to `UsersResource.getUsersCount` so clients can page using one base path.
- **Build:** `extension-builder` stage (`maven:3.9-eclipse-temurin-21`, runs unit tests) → `/opt/keycloak/providers/keycloak-extension.jar` before `kc.sh build`.
- **Express:** `/protected/users` forwards the whitelisted query params (incl. `sort`) to `users-sorted`; `/protected/users/count` → `users-sorted/count`. The service account's `view-users` role is enough.
- **Tests:** JUnit 5 for `UserSort` (parsing, direction, nulls last, collation, tiebreak); manual curl checks against the running Keycloak.

## Phase 12 — Presentation (`presentation/`)

Markdown pages illustrated with screenshots from the running stack; a note replaces any step that can't be captured.

- **Per client** (`public-client/`, `private-client/`, `mobile/`, `service-account/`): `01-login-flow.md`, `02-account-management.md`, `03-token-storage.md` (storage + SSO, or why there is none). Mobile pages show iOS | Android side by side. The service account's "account management" = managing users through the Admin API (`users-sorted`).
- **`keycloak/`:** `01-configuration.md` (Docker stages, realm import, admin console tour), `02-theming-keycloakify.md` (stock vs `revolve`, dev preview, emails in MailHog), `03-sign-in-flows.md` (`browser-passkeys`, every factor's enrolment and login path, AIA).
- **`otel/README.md`:** SDK per service, SSR → Express → Keycloak trace.
- **Capture tooling (`presentation/_capture/`):**
  - `capture-web.ts` + `sections/*.ts`: Playwright on the installed Chrome (`channel: "chrome"`), sections `pwa`, `ssr`, `service-account`, `admin`, `flows`, `theme`, `jaeger`. WebAuthn via the CDP virtual authenticator; TOTP via `otplib`; DevTools-only data (storage, cookies, requests) rendered as tables from captured data.
  - Mobile is manual: `ios-shot.sh` (`simctl io screenshot`), `android-shot.sh` (`adb screencap`, refuses while non-demo e-mails are on screen), `android-ui.sh`; checklist in `mobile.md`. Clean status bars via `simctl status_bar` / SystemUI demo mode; simulated Face ID for iOS passkeys.
- **Not captured by design:** Android passkey / biometric prompts (owner's Google account, FLAG_SECURE), Keychain / Keystore contents.

## Phase 13 — Express as a resource server: introspection vs JWKS

Express validates the **caller's** `Authorization: Bearer` token in two interchangeable ways, so they can be compared on the same token. `/protected/users*` still uses Express's own client_credentials token for the Admin API.

- **`GET /protected`, remote:** `IntrospectionValidator` → `POST {internal}/realms/demo/protocol/openid-connect/token/introspect` with Express's client ID and secret. Accepts only `active: true` **and** `typ: Bearer` (Keycloak reports ID tokens as active too). Sends `Forwarded: host=localhost:8080;proto=http` so Keycloak accepts tokens with the public issuer.
- **`GET /protected/jwks`, local:** `JwksTokenVerifier` (`jose` v5, `createRemoteJWKSet` on `{internal}/…/certs`, cooldown 30 s, max age 10 min) → `jwtVerify` with `issuer = KEYCLOAK_PUBLIC_URL/realms/demo`, `algorithms: ["RS256"]`, 5 s clock tolerance, then `typ === "Bearer"`. No `aud` check (documented as what production should add).
- Both return `401` + `WWW-Authenticate: Bearer` (missing / rejected), and `durationMs`. JWKS fetch timeout/invalid → `503`.
- **Config:** `KEYCLOAK_PUBLIC_URL: http://localhost:8080` on the `express` service.
- **Presentation:** `presentation/service-account/04-token-validation.md`: diagrams, code, the rejection matrix (missing / tampered / ID token / expired), a **revocation demo** (PWA logout, then the same token: introspection `401 inactive`, JWKS still `200`), Jaeger cold/warm traces (`otel/img/08-…`, `09-…`), measured latency, a comparison table, and when to use which.
- **Capture:** `sections/service-account.ts` sends tokens via `setExtraHTTPHeaders` (client_credentials token for `01`, PWA user token for `08`–`14`). `sections/jaeger.ts` adds the JWKS cold/warm traces; the `/protected` pick skips traces with a grant or error span.

## Phase 14 — Authorization Services (`authorization-services/`, realm `authz`)

**Status: ✅ completed.** Merged to `main` via PR #5 on 2026-12-01.

Keycloak decides *what* a user may do; the API only asks.

- **Realm `authz`** (`realms/authz-realm.json`, own realm, stock `browser` flow, `revolve` login theme). Realm roles `viewer`, `editor`, `support`, `administrator`; users `viewer@`, `editor@`, `support@`, `admin@demo.com` / `password`.
- **Clients:** `authz-client` (public, PKCE, `http://localhost:3003/*`); `authz-api` = resource server (confidential, service account, `authorizationServicesEnabled`). `authorizationSettings`: ENFORCING / UNANIMOUS; scopes `read`, `write`; resources `user` (`/api/user/*`), `admin` (`/api/admin/*`); role policies `Viewer`, `Editor`, `Support`, `Administrator`; scope permissions (AFFIRMATIVE) `user:read` ← Viewer/Editor/Support, `user:write` ← Editor/Support, `admin:read` ← Support/Administrator, `admin:write` ← Administrator.
- **Server** (`:3004`): `KeycloakAuthz` posts the caller's token to the token endpoint with `grant_type=urn:ietf:params:oauth:grant-type:uma-ticket`, `audience=authz-api`, `permission=<resource>#<scope>`, `response_mode=decision` (+ `Forwarded: host=localhost:8080;proto=http`). `requirePermission(authz, resource, scope)`: no token → 401; Keycloak 401 / 400 `invalid_grant` → 401; 403 → 403 `{ required }`; else next. Routes: `GET /api/public/info`, `GET|POST /api/user/notes`, `GET|PUT /api/admin/settings`, `GET /api/permissions` (`response_mode=permissions`). In-memory data; header `X-Authz-Decision-Ms`; OTel service `authz-server`.
- **Client** (`:3003`): PWA-style login; nginx proxies `/api/` → `authz-server:3000` (Vite dev proxies to `:3004`), so no CORS. One page: token roles, Keycloak-granted permission chips, endpoint table with *Call all*.
- **Presentation:** `presentation/authorization/` (01 concepts + UMA flow + RPT trade-off, 02 admin console walkthrough with Evaluate, 03 app per user + traces + live policy change). Capture section `authz`.

## Phase 15 — User-Managed Access (`user-managed-access/`, realm `uma`)

**Status: ✅ completed.** Merged to `main` via PR #6 on 2026-12-01.

End users own resources and decide who gets access (UMA 2.0 on Keycloak Authorization Services). Story: health records.

- **Realm `uma`** (`realms/uma-realm.json`): `userManagedAccessAllowed: true` (Account Console → Resources), `registrationAllowed` + `registrationEmailAsUsername`, no email verification, `revolve` login + account themes. Users `alice@` (owns *Blood test results 2026*, *Vaccination record*) and `bob@demo.com` (owns *Bob's allergy list*) / `password`; `carol@demo.com` is registered live (capture password in `_capture/lib.ts`).
- **Clients:** `uma-client` (public, PKCE, `http://localhost:3005/*`, web origin for the browser → token endpoint / Account REST calls); `uma-api` = resource server (confidential `uma-api-secret`, service account with `uma_protection`, `allowRemoteResourceManagement: true`, ENFORCING, scopes `read`/`write`, **no resources, no policies**).
- **Server** (`:3006`): PAT (client_credentials) → Protection API: registers records as resources owned by users (`owner` = username or id, `ownerManagedAccess: true`, URI `/api/records/<random id>`), creates permission tickets, lists the caller's tickets. Token check = introspection (access token or RPT; RPT permissions read from `authorization.permissions` after Keycloak says active). `umaProtect(scope)`: owner → allow (Keycloak does **not** grant owners implicitly), RPT with `rsid#scope` → allow, else `401 WWW-Authenticate: UMA realm, as_uri, ticket` + `{ ticket, record: { title, owner } }`. `GET /api/records` = my records + records I hold a ticket for (never the full list); `POST /api/records` creates + registers. Seeds synced at startup (idempotent; matched by URI, then name + owner). In-memory content; `X-Uma-Step` header; OTel `uma-server`.
- **Client** (`:3005`): ticket exchange from the browser (`submit_request=false`, `rpt=` to upgrade); *Request* = `submit_request=true` → `403 request_submitted`. Owner panel via Account REST API with the owner's token (`…/permissions/requests`, `…/permissions`, `PUT …/permissions [{username, scopes}]` = approve / share / deny / revoke). Record links (`/?record=<id>`, kept across login in `sessionStorage`), RPT card, protocol step log, *Register* (`prompt=create`).
- **Presentation:** `presentation/user-managed-access/` (01 concepts + flow + RPT trade-off, 02 request/approve/write-denied/revoke, 03 registration + new resource + admin view). Capture section `uma`.

## Phase 16 — Passkeys in the default login forms (realm `demo`)

**Status: ✅ completed.** Merged to `main` via PR #7 on 2026-12-01 (together with the mobile telemetry fixes).

- **Realm:** `webAuthnPolicyPasswordlessPasskeysEnabled: true` (*Authentication → Policies → Webauthn Passwordless Policy → Enable Passkeys*; Keycloak 26.3 preview, supported since 26.4; the `PASSKEYS` feature is on by default in 26.5). The username and password pages get *Sign in with Passkey* (modal UI) and `autocomplete="username webauthn"` (conditional UI). The custom `browser-passkeys` flow is unchanged: a passkey from the username page skips the password and, via `Condition - credential`, the second factor.
- **Theme:** no change. Keycloakify 11.16 renders `enableWebAuthnConditionalUI` in `LoginUsername` / `LoginPassword` and loads Keycloak's `passkeysConditionalAuth.js` / `webauthnAuthenticate.js` from the theme resources.
- **Presentation:** `mobile/01-login-flow.md` → *Passkeys in the login form* (new iOS 25–27 and Android 13 shots, the before/after table, UX remarks; old 21–24 kept as "before"); iOS 03–04 retaken. `keycloak/03-sign-in-flows.md` step 5 (`flows-28`, `flows-29`, captured by `sections/flows.ts`).

---

## Key Risks / Mitigations

| Risk | Mitigation |
|---|---|
| Keycloak slow startup | `start_period: 90s` + `condition: service_healthy` on dependent services |
| CORS on Jaeger OTLP (PWA) | `--collector.otlp.http.cors.allowed-origins=http://localhost:3000` |
| JWT issuer mismatch in SSR | Pass `{ issuer: KEYCLOAK_PUBLIC_URL }` to `client.callback()` explicitly |
| react-native-app-auth needs native build | Document in `mobile/README.md` |

---

## Verification

1. `docker-compose up` → Keycloak admin (`http://localhost:8080`) → realm `demo` with 4 clients, 2 users
2. PWA `http://localhost:3000` → login → profile with roles → Jaeger traces under `pwa`
3. SSR `http://localhost:3001` → login → inspect cookies in DevTools → refresh → logout
4. Express: get a token (client_credentials curl or PWA), then `curl -H "Authorization: Bearer $T" localhost:3002/protected` and `…/protected/jwks` → both 200; no token → 401; after PWA logout, introspection 401 but JWKS still 200
5. Mobile emulator → `expo run:android` → login via system browser → callback → profile
6. Jaeger `http://localhost:16686` → SSR → Express connected trace as single span tree
7. Express `http://localhost:3002/protected/users?sort=-createdTimestamp&briefRepresentation=true` → users newest first; `?sort=bogus` → `400`
9. UMA demo `http://localhost:3005`: Bob opens Alice's record link → locked → *Request read*; Alice approves (app or Account Console → Resources); Bob reads with an RPT; Carol registers, creates a record (appears in admin console `uma-api` → Authorization → Resources, owner carol) and shares it with Bob
8. Authorization demo `http://localhost:3003`: each `authz` user → *Call all* matches the matrix in `presentation/authorization/01-authorization-services.md`; admin console → `authz-api` → Authorization → Evaluate agrees
