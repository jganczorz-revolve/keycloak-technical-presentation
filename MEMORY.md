# Implementation Progress

## Status

| Phase | Description | Status |
|---|---|---|
| 0 | PLAN.md + MEMORY.md | ✅ Done |
| 1 | `realms/demo-realm.json` | ⏳ Pending |
| 2 | `docker-compose.yml` updates | ⏳ Pending |
| 3 | `express/` app | ⏳ Pending |
| 4 | `pwa/` app | ⏳ Pending |
| 5 | `ssr/` app | ⏳ Pending |
| 6 | `mobile/` app | ⏳ Pending |
| 7 | OpenTelemetry (all apps) | ⏳ Pending |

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
