# Keycloak OAuth 2.0 / OIDC Demo

Four OAuth 2.0 / OIDC authentication patterns against Keycloak 26, plus Keycloak Authorization Services and User-Managed Access (UMA 2.0) demos, fully containerized, with OpenTelemetry tracing across all apps.

---

## Architecture

| App | Stack | OAuth 2.0 Flow | Client Type | Key Library |
|-----|-------|----------------|-------------|-------------|
| `pwa/` | React 18 + Vite | Authorization Code + PKCE | Public | `react-oidc-context` / `oidc-client-ts` |
| `ssr/` | Next.js 14 App Router | Authorization Code | Confidential | `openid-client` + `iron-session` |
| `express/` | Express 4 | Client Credentials | Confidential (service account) | `openid-client` |
| `mobile/` | Expo SDK 58 / React Native 0.88 (Android + iOS) | Authorization Code + PKCE + offline tokens | Public | `expo-auth-session` + `expo-secure-store` |
| `authorization-services/` | React 18 + Vite SPA, Express 4 API (realm `authz`) | Authorization Code + PKCE, then UMA grant for permission decisions | Public SPA + confidential resource server | `react-oidc-context`, Keycloak Authorization Services |
| `user-managed-access/` | React 18 + Vite SPA, Express 4 API (realm `uma`) | Authorization Code + PKCE, then permission ticket → RPT (UMA 2.0) | Public SPA + confidential resource server | `react-oidc-context`, Keycloak Protection API + Account REST API |

```
Browser  ──►  PWA (:3000)     ──►  Keycloak (:8080)  ◄──  PostgreSQL (:5432)
Browser  ──►  SSR (:3001)     ──►  Keycloak           │
                  │ traceparent                        ├──  MailHog (:8025)
              Express (:3002)  ──►  Keycloak           └──  Jaeger (:16686)

Emulator ──►  Mobile (expo run:android)  ──►  Keycloak (localhost via adb reverse)

Browser  ──►  authz SPA (:3003) ──/api──►  authz-server (:3004)  ──UMA decision──►  Keycloak (realm authz)

Browser  ──►  UMA SPA (:3005)   ──/api──►  uma-server (:3006)    ──PAT: resources, tickets──►  Keycloak (realm uma)
           └── ticket → RPT, Account REST (owner) ──────────────────────────────────►  Keycloak (realm uma)
```

The four client apps, both authorization demo servers (`authz-server`, `uma-server`) and Keycloak export traces to Jaeger. The SSR → Express call demonstrates W3C `traceparent` propagation as a single connected trace.

---

## Prerequisites

- Docker + Docker Compose
- **(Mobile only)** Node.js 22+ and either Android Studio (emulator or USB device, JDK 17/21) or Xcode + CocoaPods (iOS simulator)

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
| Express API | http://localhost:3002/protected (needs `Authorization: Bearer`) |
| Authorization demo SPA | http://localhost:3003 |
| Authorization demo API | http://localhost:3004/api/public/info (others need `Authorization: Bearer`) |
| UMA demo SPA (health records) | http://localhost:3005 |
| UMA demo API | http://localhost:3006/api/records (needs `Authorization: Bearer`) |
| Keycloak Admin | http://localhost:8080 |
| MailHog | http://localhost:8025 |
| Jaeger UI | http://localhost:16686 |

---

## Test Credentials

| Email | Password | Roles |
|-------|----------|-------|
| user@demo.com | password | `app-user` |
| admin@demo.com | password | `app-user`, `app-admin` |

Realm `authz` (Authorization Services demo, [`realms/authz-realm.json`](realms/authz-realm.json)), password `password`:

| Email | Realm role | Keycloak grants |
|-------|------------|-----------------|
| viewer@demo.com | `viewer` | `user:read` |
| editor@demo.com | `editor` | `user:read`, `user:write` |
| support@demo.com | `support` | `user:read`, `user:write`, `admin:read` |
| admin@demo.com | `administrator` | `admin:read`, `admin:write` |

Realm `uma` (User-Managed Access demo, [`realms/uma-realm.json`](realms/uma-realm.json)), password `password`; self-registration is on:

| Email | Owns (seeded by `uma-server`) |
|-------|-------------------------------|
| alice@demo.com | *Blood test results 2026*, *Vaccination record* |
| bob@demo.com | *Bob's allergy list* |

Keycloak admin console: `admin` / `admin`

---

## Apps

### PWA — Authorization Code + PKCE

Public client `pwa-client`, PKCE S256 (default in `oidc-client-ts`). The home page links to the Keycloak Account Console (see [Account Console links](#account-console-links)). React app served via nginx with SPA fallback (`try_files $uri /index.html`). Browser traces exported directly to Jaeger via OTLP/HTTP (CORS configured on the Jaeger container).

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

**Docker networking:** server-side calls use `KEYCLOAK_INTERNAL_URL` (`http://keycloak:8080`); browser redirects use `KEYCLOAK_PUBLIC_URL` (`http://localhost:8080`). `authorization_endpoint` and `end_session_endpoint` are rewritten to the public URL after discovery. Back-channel calls (code exchange, refresh) send `Forwarded: host=localhost:8080;proto=http` (honoured because Keycloak runs with `KC_PROXY_HEADERS=forwarded`), so Keycloak resolves the public issuer and accepts refresh tokens issued to the browser-facing URL.

**Logout** is a plain `<a href="/api/auth/logout">`, not a Next.js `<Link>`: a `<Link>` prefetches the route as an RSC request (which already runs the logout and drops the id token), and the real navigation then reaches Keycloak without `id_token_hint`, so Keycloak asks for confirmation.

The home page links to the Keycloak Account Console (see [Account Console links](#account-console-links)).

The `/users` page calls the Express API server-side, injecting a W3C `traceparent` header — visible as a single connected trace in Jaeger.

### Express — Client Credentials

Confidential client `express-client`, no user context — the subject is Keycloak's service account. `ServiceAccountClient` fetches and caches the token until expiry, then re-fetches automatically (used for the Admin API calls).

Express is also a **resource server**: `/protected` and `/protected/jwks` validate the **caller's** `Authorization: Bearer` token in two different ways (see [presentation/service-account/04-token-validation.md](presentation/service-account/04-token-validation.md)). Both expect the public issuer `http://localhost:8080/realms/demo` (`KEYCLOAK_PUBLIC_URL`).

| Route | Description |
|-------|-------------|
| `GET /protected` | Validates the caller's bearer token **remotely** via Keycloak token introspection (every request; `401` if missing, inactive or not an access token) |
| `GET /protected/jwks` | Validates the caller's bearer token **locally**: RS256 signature against Keycloak's JWKS (`/certs`, cached), plus `iss`, `exp`, `typ` (`jose`) |
| `GET /protected/users` | Lists realm users via the [`users-sorted`](#keycloak-extension-sorted-user-list) extension. Forwards every built-in filter plus `sort` (e.g. `?sort=-createdTimestamp&briefRepresentation=true`) |
| `GET /protected/users/count` | Number of users matching the same filters |

### Mobile — Authorization Code + PKCE + offline tokens

Public client `mobile-client`. Requires a **native build** (not Expo Go) because of the custom URI scheme `com.democlient.mobile://callback`.

```bash
adb reverse tcp:8080 tcp:8080   # Keycloak
adb reverse tcp:4318 tcp:4318   # Jaeger (OTLP)
cd mobile
npm install
npx expo run:android
```

Re-run the `adb reverse` commands whenever the emulator or device reconnects. They work the same for a physical device over USB.

**iOS simulator:** no port forwarding is needed, because the simulator shares the Mac's network, so `localhost:8080` just works. The build needs Xcode and CocoaPods (`brew install cocoapods`):

```bash
cd mobile
USE_OFFLINE_SESSION=false npx expo run:ios
```

Expo SDK 58 is required for iOS 27: the iOS 27 SDK refuses to launch apps without the UIScene life cycle (crash in `UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`), and SDK 58's template adds the `SceneDelegate`. With Xcode 27 there is no separate Simulator.app, so if `expo run:ios` stops with "Can't determine id of Simulator app", build with `xcodebuild` (or Xcode) against a booted simulator, start Metro with `npx expo start --dev-client`, and open `com.democlient.mobile://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081` on the simulator.

`app.config.ts` sets `NSAllowsLocalNetworking` (App Transport Security) so the app may call plain-HTTP `localhost`. The login runs in `ASWebAuthenticationSession`, which shares Safari's cookies (non-ephemeral), so the SSO behaviour matches Android.

**Gradle needs JDK 17 or 21.** Android Studio's bundled JDK (25) fails with "Unsupported class file major version 69", so point `JAVA_HOME` at a 17/21 JDK.

**Android emulator networking:** `adb reverse` forwards the emulator's `localhost:8080` to the host, so the app talks to `http://localhost:8080` exactly like the browser apps do. That keeps token issuers matching Keycloak's advertised URLs, and `localhost` is a *secure context*: the browser only allows WebAuthn / passkey registration on a secure context (an address like `10.0.2.2` over plain HTTP isn't one). The discovery document is still static in [`src/auth/config.ts`](mobile/src/auth/config.ts) so the endpoints are visible.

**Session mode: `USE_OFFLINE_SESSION`** (env variable, default `true`). [`app.config.ts`](mobile/app.config.ts) copies it to `EXPO_PUBLIC_USE_OFFLINE_SESSION`, which Metro inlines into the JS bundle, so restarting Metro is enough. No native rebuild is needed; add `--clear` if a cached bundle still shows the old value:

```bash
USE_OFFLINE_SESSION=false npx expo run:android   # or: USE_OFFLINE_SESSION=false npm start
```

| | `USE_OFFLINE_SESSION=true` (default) | `USE_OFFLINE_SESSION=false` |
|---|---|---|
| Login scopes | `openid offline_access` | `openid` |
| Refresh token | Offline token: survives Keycloak's SSO timeouts and restarts | Regular refresh token, tied to the SSO session (realm idle 30 min / max 10 h) |
| User experience | "Always logged in" on the device: the user is never logged out until the token is revoked | Logged out when the SSO session ends; passkeys make logging in again quick |
| Browser SSO session | **Gone.** Keycloak converts the freshly created SSO session into the offline session once the code is exchanged (the `first.offline.access` session note) | **Kept.** AIA (Security screen), the Account Console and other apps in the same browser reuse it without asking to log in |

The trade-off: offline sessions maximise "stay signed in" on the device. SSO keeps a single browser session the user can reuse across services and Keycloak's self-service (account management, AIA, WebAuthn/passkeys). With `true`, every AIA starts with a fresh login in the Custom Tab, because the cookie points at a session that no longer exists.

Either way, the refresh token is stored in Android Keystore via `expo-secure-store` (the access token only in memory). On launch the app restores it and refreshes silently.

**Screens:**

| Screen | What it demonstrates |
|--------|----------------------|
| Profile (`app/profile.tsx`) | Account REST API: `GET {realm}/account/?userProfileMetadata=true` builds the form from Keycloak's user profile config; `POST {realm}/account/` saves it (field errors shown inline) |
| Security (`app/security.tsx`) | **Application Initiated Actions**: buttons for `UPDATE_PASSWORD`, `UPDATE_PROFILE`, `VERIFY_EMAIL`. **Authenticators** from `GET {realm}/account/credentials`: Set up / Update / Remove for password, OTP, security key (WebAuthn), passkey, recovery codes |
| Token Claims (`app/claims.tsx`) | Decoded access token claims |

**How AIA works here** (`runAction` in [`useAuth.tsx`](mobile/src/auth/useAuth.tsx)): a normal PKCE authorization request plus `kc_action=<action>` (e.g. `CONFIGURE_TOTP`, `webauthn-register`, `delete_credential:<credentialId>`). The browser's SSO session skips the login form, Keycloak runs the action, then redirects back with a code and `kc_action_status=success|cancelled|error`. The code is exchanged, so tokens reflect the change. Each action is traced as an `auth.action` span.

The Account REST API calls send the user's access token: it carries `aud: account` and the `account` client's `view-profile` / `manage-account` roles (built-in `roles` scope + `default-roles-demo`). On a 401 the app refreshes once with the offline token and retries.

**WebAuthn / passkeys on Android:** verified on a physical device. With `adb reverse`, the relying party is `localhost` (a secure context), and Google Password Manager accepts it:
1. Security → Passkey → Set up (`webauthn-register-passwordless`) → Register → Google Password Manager "Create passkey".
2. Log in → username → Try Another Way → Passkey → Sign in with Passkey. No password is typed. (Verified before the realm turned on *Enable Passkeys*. The username page now also has *Sign in with Passkey* directly; on Android that path isn't verified.)

Both steps ask for the device's screen lock or fingerprint (user verification). Android blocks screenshots while that prompt is shown.

After a passkey sign-in, Chrome shows a small "Open OAuth2 Demo — Mobile?" bar before returning to the app. Keycloak's passkey page submits by script after WebAuthn, so the redirect to the custom URL scheme has no user tap behind it, and Chrome asks first. An emulator needs a screen lock and a signed-in Google account for passkeys.

`usesCleartextTraffic: true` is set in `app.config.ts` (required for HTTP on Android 9+).

### Authorization Services — Keycloak decides, the API enforces

`authorization-services/client` (SPA, `:3003`) logs in like the PWA against realm `authz` (public client `authz-client`) and calls `authorization-services/server` (`:3004`) through an nginx `/api` proxy. The server holds no role checks: each protected route asks Keycloak with the caller's token (`grant_type=urn:ietf:params:oauth:grant-type:uma-ticket`, `audience=authz-api`, `permission=<resource>#<scope>`, `response_mode=decision`) and answers `401` / `403` / the data. Resources, scopes, role policies and permissions live on the resource-server client `authz-api`. Details and admin console walkthrough: [presentation/authorization/](presentation/authorization/01-authorization-services.md).

| Route | Requires |
|-------|----------|
| `GET /api/public/info` | nothing |
| `GET /api/user/notes` / `POST /api/user/notes` | `user:read` / `user:write` |
| `GET /api/admin/settings` / `PUT /api/admin/settings` | `admin:read` / `admin:write` |
| `GET /api/permissions` | a token; returns what Keycloak grants (`response_mode=permissions`) |

### User-Managed Access — the owner decides

`user-managed-access/client` (SPA, `:3005`, public client `uma-client`) and `user-managed-access/server` (`:3006`, resource server `uma-api`) in realm `uma`. Each health record is a Keycloak **resource owned by a user** (`ownerManagedAccess: true`), registered by the server through the Protection API with a PAT. Anyone but the owner gets `401` + `WWW-Authenticate: UMA … ticket="…"`; the SPA exchanges the ticket at the token endpoint for an **RPT**, or files an access request (`submit_request=true`). Owners approve, share and revoke with their own token through the Account REST API (in the app) or the Account Console → *Resources*. New users can register and create records. Details: [presentation/user-managed-access/](presentation/user-managed-access/01-concepts.md).

| Route | Requires |
|-------|----------|
| `GET /api/records` | a token; returns my records and the ones I hold a permission ticket for |
| `POST /api/records` | a token; creates a record owned by the caller and registers it in Keycloak |
| `GET /api/records/:id` / `POST /api/records/:id/notes` | owner, or an RPT with `read` / `write` on that record; otherwise `401` + ticket |

---

## Account Console links

The PWA and SSR home pages link to the Keycloak Account Console:

```
http://localhost:8080/realms/demo/account/?referrer=<client_id>&referrer_uri=<app root>
```

The existing SSO session means no second login, and `referrer` / `referrer_uri` make the console show a "Back to <client>" link. `referrer_uri` must match one of the client's valid redirect URIs, which is why `ssr-client` also lists `http://localhost:3001/`.

---

## Login Flow and Authenticators

The realm binds a custom browser flow, `browser-passkeys`:

```
Cookie                                   ALTERNATIVE
browser-passkeys forms                   ALTERNATIVE
├── Username Form                        REQUIRED
├── first factor                         REQUIRED
│   ├── Password Form                    ALTERNATIVE
│   └── WebAuthn Passwordless (passkey)  ALTERNATIVE
└── second factor                        CONDITIONAL
    ├── Condition - user configured      REQUIRED
    ├── Condition - credential           REQUIRED   (skip if a passkey was used)
    ├── OTP Form                         ALTERNATIVE
    ├── WebAuthn Authenticator           ALTERNATIVE
    └── Recovery Authentication Code     ALTERNATIVE
```

Keycloak only offers an authenticator for setup (Account Console, `GET /account/credentials`, the mobile Security screen) when the login flow uses it, so this flow is what makes WebAuthn, passkeys and recovery codes available. Login is two steps: username, then password (or "Try another way" → passkey once one is registered). The realm also turns on **Enable Passkeys** (`webAuthnPolicyPasswordlessPasskeysEnabled`, Keycloak 26.4+), so the username and password pages show a *Sign in with Passkey* button and mark the e-mail field for passkey autofill. A passkey login from the username page skips the password and the second factor. The required actions used by the Security screen are listed explicitly in `requiredActions` in the realm file.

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

## Keycloak Extension: Sorted User List

The built-in `GET /admin/realms/{realm}/users` filters and pages but always orders by username. [`keycloak-extension/`](keycloak-extension/) is a Java provider (`AdminRealmResourceProvider` SPI) that adds a sortable twin:

```
GET /admin/realms/{realm}/users-sorted?sort=lastName,-createdTimestamp&first=0&max=20
GET /admin/realms/{realm}/users-sorted/count?search=demo
```

- **Everything else is unchanged.** The endpoint wraps Keycloak's own `UsersResource`, so `search` (`foo*`, `*foo*`, `"foo"`, `id:`), `firstName`, `lastName`, `email`, `username`, `exact`, `emailVerified`, `enabled`, `idpAlias`, `idpUserId`, `q`, `briefRepresentation`, `first`, `max`, the response shape and all permission checks are exactly those of `/users`. The same token works: `query-users` / `view-users` on `realm-management`.
- **`sort`**: comma-separated, `-` prefix for descending, repeatable. Keys: `username`, `email`, `firstName`, `lastName`, `createdTimestamp`, `enabled`, `emailVerified`, `attributes.<name>`. Unknown keys return `400`. Text is case-insensitive and follows the realm's default locale when internationalization is on (language-neutral otherwise). Missing values sort last; `username` breaks ties so pages are stable. No `sort` = plain pass-through to `/users`.
- **How it sorts:** it loads every match as brief representations (full ones only for `attributes.*` keys), sorts in memory, cuts the page, and re-reads that page in the requested shape. This keeps Keycloak's search semantics, user federation and caching intact, at the cost of memory, so a request matching more than `maxSortWindow` users (default 10 000) gets a `400` asking for narrower filters. Change the cap with `KC_SPI_ADMIN_REALM_RESTAPI_EXTENSION__USERS_SORTED__MAX_SORT_WINDOW`.
- **Build:** the `extension-builder` stage in the root `Dockerfile` runs `mvn package` (with the unit tests) and copies `keycloak-extension.jar` into `/opt/keycloak/providers/`. Keycloak logs a warning at build time because this SPI is internal and may change between versions; `keycloak.version` in `pom.xml` must match the image.

```bash
cd keycloak-extension
docker run --rm -v "$PWD":/ext -w /ext maven:3.9-eclipse-temurin-21 mvn -B package   # build + unit tests without a local Maven
```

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

**User profile:** besides the built-in fields, the realm declares a multi-valued `institution` attribute that both admins and the user can view and edit (Account Console → Personal info). `user@demo.com` has `Institution A`; `admin@demo.com` has `Institution A` and `Institution B`. Filter with `q`, quoting values that contain spaces: `GET /admin/realms/demo/users?q=institution:"Institution A"` (exact, case-insensitive; add `exact=false` for a substring match). The declaration lives in `components` → `org.keycloak.userprofile.UserProfileProvider` in the realm file.

Roles `app-user` and `app-admin` are realm roles mapped into the access token under `realm_access.roles` by Keycloak's built-in `roles` client scope. The realm defines no custom client scopes, so Keycloak creates its standard ones (`profile`, `email`, `roles`, `offline_access`, …), which the Account Console needs. Access token lifespan is 300 s (demonstrates the refresh flow).

---

## Presentation

[`presentation/`](presentation/README.md) holds the presentation material: markdown pages illustrated with screenshots captured on the running stack, the iOS simulator and an Android device.

| Folder | Pages |
|--------|-------|
| `public-client/` (PWA), `private-client/` (SSR), `mobile/` (iOS + Android), `service-account/` (Express) | Login flow · account management · token storage / SSO |
| `keycloak/` | Configuration (Docker image, realm import, admin console) · Keycloakify theming · supported sign-in flows |
| `otel/` | Tracing setup per service and the SSR → Express → Keycloak trace |

Web screenshots are reproducible: [`presentation/_capture/capture-web.ts`](presentation/_capture/README.md) (Playwright on the installed Chrome) drives a fresh stack (`docker compose down -v && docker compose up --build -d`), using Chrome's virtual authenticator for WebAuthn/passkeys and `otplib` for TOTP. Mobile screenshots are manual; see [`presentation/_capture/mobile.md`](presentation/_capture/mobile.md). Steps that can't be captured (OS biometric prompts, Keychain/Keystore contents) are explained in notes on the pages.

---

## Project Structure

```
.
├── docker-compose.yml
├── Dockerfile                          # Theme (Keycloakify) + extension (Maven) builds + Keycloak 26.5.6 multi-stage build
├── realms/demo-realm.json              # Auto-imported realm: 4 clients, 2 users, roles, revolve theme
├── keycloak-theme/
│   ├── vite.config.ts                  # keycloakify plugin: themeName "revolve", Single-Page account
│   ├── src/shared-brand.css            # Revolve colour/font tokens
│   ├── src/login/main.css              # Login theme CSS
│   ├── src/account/main.css            # Account Console CSS (PatternFly 5 tokens)
│   └── src/email/html/template.ftl     # Branded email layout
├── keycloak-extension/
│   ├── pom.xml                         # Provided-scope Keycloak 26.5.6 deps, JUnit 5
│   └── src/main/java/demo/keycloak/sortedusers/
│       ├── SortedUsersResourceProviderFactory.java  # id "users-sorted", maxSortWindow config
│       ├── SortedUsersResource.java    # Delegates to UsersResource, sorts + pages
│       └── UserSort.java               # sort parameter parsing + comparator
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
    ├── app/profile.tsx                 # Account REST API profile form
    ├── app/security.tsx                # AIA + authenticators (set up / update / remove)
    ├── app/claims.tsx                  # Decoded token claims
    ├── src/account/api.ts              # Account REST API client (+ 401 → refresh → retry)
    ├── src/auth/config.ts              # Static OIDC discovery (localhost via adb reverse)
    ├── src/auth/useAuth.tsx            # AuthContext + PKCE + SecureStore + runAction (AIA)
    └── src/telemetry/tracing.ts        # Custom RN OTLP exporter
└── presentation/
    ├── README.md                       # Index: client matrix, token storage at a glance
    ├── public-client/ private-client/ mobile/ service-account/   # login flow, account management, token storage
    ├── keycloak/                       # configuration, Keycloakify theming, sign-in flows
    ├── otel/                           # tracing + Jaeger screenshots
    └── _capture/                       # Playwright capture script + mobile capture checklist
```
