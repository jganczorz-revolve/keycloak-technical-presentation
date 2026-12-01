# Implementation Progress

## Status

| Phase | Description | Status |
|---|---|---|
| 0 | PLAN.md + MEMORY.md | ✅ Done |
| 1 | `realms/demo-realm.json` | ✅ Done |
| 2 | `docker-compose.yml` updates | ✅ Done |
| 3 | `express/` app | ✅ Done |
| 4 | `pwa/` app | ✅ Done |
| 5 | `ssr/` app | ✅ Done |
| 5b | `ssr/` session refactor: split cookies | ✅ Done |
| 6 | `mobile/` app | ✅ Done |
| 7 | OpenTelemetry (all apps) | ✅ Done |
| 8 | `keycloak-theme/` Keycloakify theme (login, account, email) | ✅ Done |
| 9 | PWA + SSR links to account console | ⏳ Pending |
| 10 | Mobile Profile + Security screens (Account REST API, AIA) | ⏳ Pending |

## Notes

- Working language: **English**
- After each phase: user verifies, then commits
- Keycloak realm must be verified in admin console before proceeding to docker-compose phase

## Key Decisions

- PWA auth library: `react-oidc-context` (not `oidc-react`)
- Mobile framework: Expo (~51.x) with `react-native-app-auth`
- SSR session: `iron-session` with split cookies:
  - `access_token`: `maxAge = token.expires_in`
  - `refresh_token`: session cookie (cleared on browser close)
- SSR Docker networking: `KEYCLOAK_INTERNAL_URL` for server calls, `KEYCLOAK_PUBLIC_URL` for browser redirects
- Keycloak theme: Keycloakify 11, theme name `revolve`, branding from revolve.healthcare
  - Login: default keycloakify pages, CSS only
  - Account: Single-Page (`@keycloakify/keycloak-account-ui` pinned to `~260502.x` to match Keycloak 26.5), CSS only, navy masthead + white logo
  - Email: `@keycloakify/email-native`, only `template.ftl` owned/restyled; logo as data URI
  - Synced extension files are gitignored by Keycloakify; only `own`ed files are committed
  - Built in Docker (`theme-builder` stage, Node + Maven) → `/opt/keycloak/providers/keycloak-theme.jar`
- Realm: no custom `clientScopes` block, so Keycloak creates its standard scopes (`profile`, `email`, `roles`, `offline_access`, …). The old custom-only `roles` scope left `profile` missing, and the Account Console looped on `invalid_scope`. The built-in `roles` scope still maps `realm_access.roles` into the access token and adds `aud: account`
- Mobile networking (Phase 10): switch from `10.0.2.2` to `adb reverse` + `localhost` so WebAuthn works (secure context)
