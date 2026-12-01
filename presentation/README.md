# Keycloak OAuth 2.0 / OIDC: presentation

Four ways to integrate with Keycloak, each a running app in this repo, plus how Keycloak itself is configured, themed and observed. Every screenshot comes from the running stack (`docker compose up`, fresh realm import), the iPhone 18 Pro simulator, or a physical Android 14 phone. Where something can't be captured, the page has a 📷 note explaining why.

```mermaid
flowchart LR
  subgraph Browser
    PWA["PWA :3000<br/>public client"]
    SSRB["SSR pages"]
  end
  SSR["SSR server :3001<br/>confidential client"]
  EX["Express :3002<br/>service account"]
  MOB["Mobile app<br/>iOS + Android<br/>public client"]
  AZC["authz SPA :3003"]
  AZS["authz-server :3004<br/>resource server"]
  UMC["UMA SPA :3005"]
  UMS["uma-server :3006<br/>resource server"]
  KC["Keycloak :8080<br/>realm demo · theme revolve"]
  J["Jaeger :16686"]
  PWA -- Auth Code + PKCE --> KC
  SSRB --> SSR -- Auth Code + secret --> KC
  SSR -- traceparent --> EX -- client_credentials + Admin API --> KC
  MOB -- system browser, PKCE --> KC
  AZC -- Auth Code + PKCE --> KC
  AZC -- /api --> AZS -- UMA decision --> KC
  UMC -- "ticket → RPT, Account REST" --> KC
  UMC -- /api --> UMS -- "PAT: resources, tickets" --> KC
  PWA & SSR & EX & MOB & AZS & UMS & KC -. OTLP .-> J
```

## Clients

| | Login flow | Account management | Token storage / SSO |
|---|---|---|---|
| **Public client**: PWA (React SPA) | [login](public-client/01-login-flow.md) | [Account Console via SSO](public-client/02-account-management.md) | [sessionStorage + SSO cookie](public-client/03-token-storage.md) |
| **Private client**: SSR (Next.js BFF) | [login](private-client/01-login-flow.md) | [Account Console + server-side admin data](private-client/02-account-management.md) | [sealed HttpOnly cookies](private-client/03-token-storage.md) |
| **Mobile**: Expo (iOS + Android) | [login](mobile/01-login-flow.md) | [native Profile + Security (REST API + AIA)](mobile/02-account-management.md) | [Keychain / Keystore, offline vs SSO](mobile/03-token-storage.md) |
| **Service account**: Express | [client credentials](service-account/01-login-flow.md) | [managing users via the Admin API](service-account/02-account-management.md) | [in-memory, no SSO](service-account/03-token-storage.md) |

## Protecting an API: validating access tokens

Express is also a resource server and validates callers' tokens in two ways: **introspection** (ask Keycloak on every request) vs **JWKS** (verify the signature locally). The page compares latency, Keycloak load, revocation and failure modes, with a live logout demo: [introspection vs JWKS](service-account/04-token-validation.md).

## Authorization: Keycloak Authorization Services

Who may do what, decided by Keycloak instead of role checks in code. A Vite SPA (realm `authz`) calls an Express API with public, user and admin endpoints; the API asks Keycloak for `resource#scope` on every call, and four users with job-function roles get `user:read` … `admin:write` through Keycloak policies.

1. [Concepts, the model, and how the API asks Keycloak (UMA grant)](authorization/01-authorization-services.md)
2. [Configuring it in the admin console: resource server, scopes, resources, policies, permissions, Evaluate](authorization/02-admin-console.md)
3. [The app: each user, each endpoint, traces, a live policy change](authorization/03-app.md)

## User-Managed Access (UMA 2.0): the owner decides

Personal data shouldn't be shared by an admin's rules. In realm `uma`, each health record is a Keycloak resource **owned by a user**. Dr Bob gets a link from Alice, is refused, **requests access**, Alice approves it in the app or the Account Console, and Bob reads the record with an RPT. Carol registers, creates her own record and shares it.

1. [Concepts: owner, requesting party, PAT, permission ticket, RPT; admin-managed vs user-managed](user-managed-access/01-concepts.md)
2. [The request flow: link → ticket → request → approve → RPT, write denied, revoke](user-managed-access/02-request-access.md)
3. [Carol registers and creates a record (Protection API), shares it directly](user-managed-access/03-registration-new-resource.md)

## Keycloak management

1. [Configuration: Docker image, realm import, admin console tour](keycloak/01-configuration.md)
2. [Theming with Keycloakify: login, account, email](keycloak/02-theming-keycloakify.md)
3. [Supported sign-in flows: password, OTP, security key, passkey, recovery codes, AIA](keycloak/03-sign-in-flows.md)

## Observability

- [OpenTelemetry: one trace across SSR → Express → Keycloak](otel/README.md)

## Token storage at a glance

| Client | Access token | Refresh token | What keeps the user signed in |
|---|---|---|---|
| PWA | `sessionStorage` (JS-readable) | `sessionStorage` | Keycloak SSO cookie (30 min idle / 10 h) |
| SSR | sealed HttpOnly cookie, `maxAge` = 300 s | sealed HttpOnly session cookie | refresh cookie + Keycloak SSO cookie |
| Mobile | memory | Keychain / Keystore (`expo-secure-store`) | offline token (30 days idle) **or** SSO session in the system browser |
| Service account | process memory | none | nothing: re-authenticates with its secret |

## Test identities

From [`realms/demo-realm.json`](../realms/demo-realm.json): `user@demo.com` and `admin@demo.com` (password `password`). The admin console uses `admin` / `admin`. The `authz` realm ([`realms/authz-realm.json`](../realms/authz-realm.json)) has `viewer@`, `editor@`, `support@` and `admin@demo.com` (password `password`). The `uma` realm ([`realms/uma-realm.json`](../realms/uma-realm.json)) has `alice@` and `bob@demo.com` (password `password`); the capture script registers `carol@demo.com`. The capture script registers `flows@demo.com` to demonstrate every authenticator.

## Regenerating the screenshots

Web screenshots: [`_capture/`](_capture/README.md) (Playwright, re-runnable). Mobile screenshots: [`_capture/mobile.md`](_capture/mobile.md) (manual checklist with `simctl` / `adb`).
