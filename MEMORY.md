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
| 9 | PWA + SSR links to account console | ✅ Done |
| 10 | Mobile Profile + Security screens (Account REST API, AIA) | ✅ Done |
| 11 | `keycloak-extension/` sorted user list (`users-sorted` admin endpoint) | ✅ Done |
| 12 | `presentation/` docs with screenshots (web via Playwright, iOS simulator, Android device) | ✅ Done |
| 13 | Express resource server: `/protected` (introspection) vs `/protected/jwks` (local JWKS) + presentation page | ✅ Done |
| 14 | `authorization-services/` (Vite SPA + Express) + realm `authz`: Keycloak Authorization Services, UMA decision per request + presentation pages | ✅ Done |
| 15 | `user-managed-access/` (Vite SPA + Express) + realm `uma`: UMA 2.0 health records (owner-managed resources, ticket → RPT, request/approve/revoke, registration + new resource) + presentation pages | ✅ Done |

## Notes

- Working language: **English**
- After each phase: user verifies, then commits
- Keycloak realm must be verified in admin console before proceeding to docker-compose phase

## Key Decisions

- PWA auth library: `react-oidc-context` (not `oidc-react`)
- Mobile framework: Expo SDK 58 (RN 0.88, React 19.3) with `expo-auth-session`. Upgraded from SDK 52 because the iOS 27 SDK requires the UIScene life cycle (SceneDelegate). Runs on Android (`adb reverse`) and the iOS simulator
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
- Mobile networking (Phase 10): switched from `10.0.2.2` to `adb reverse` + `localhost` so WebAuthn works (secure context)
- Login flow: custom `browser-passkeys` (two-step: username → password or passkey → conditional 2FA OTP/WebAuthn/recovery codes; 2FA skipped after a passkey). Required so `/account/credentials` offers WebAuthn, passkeys and recovery codes
- Mobile `USE_OFFLINE_SESSION` env (default true, `app.config.ts` copies it to `EXPO_PUBLIC_USE_OFFLINE_SESSION`, inlined by Metro at bundle time; `extra` is only a native-build-time fallback): true = `offline_access` (always logged in, but Keycloak converts the new SSO session into the offline session, so no browser SSO is left for AIA); false = online SSO kept and reused by AIA / Account Console / other apps
- Mobile AIA: `runAction(kc_action)` = new `AuthRequest` with `extraParams.kc_action`; Keycloak returns `code` + `kc_action_status` even on cancel; removal uses `delete_credential:<id>`
- Keycloak extension (Phase 11): `AdminRealmResourceProvider` id `users-sorted` → `/admin/realms/{realm}/users-sorted` (+ `/count`). Delegates to Keycloak's `UsersResource` for filters/permissions/representation, sorts in memory (brief reps, full only for `attributes.*`), re-fetches the page via `search=id:…` when the shape differs. Cap `maxSortWindow` (default 10 000) → `400`. Collation = realm default locale if i18n on, else `Locale.ROOT` (which puts `Ł` after `Z`). Deps: Keycloak 26.5.6 + `resteasy-reactive-common` 3.27.2 (for `@NoCache`), all `provided`. Built in Docker `extension-builder` stage; no local Maven
- User profile: realm JSON declares the user profile via `components` → `org.keycloak.userprofile.UserProfileProvider` (`kc.user.profile.config` JSON string). Custom attribute `institution` (multi-valued, view/edit admin+user). Unmanaged attributes stay disabled, so any new attribute must be declared there. `q` filter values with spaces need double quotes (`q=institution:"Institution A"`); unquoted silently matches nothing
- Mobile `profile.tsx` keeps every attribute as `string[]` in form state; `multivalued` attributes render one input per value with remove (−) and "+ Add …", and save sends all non-blank values (writing only `[0]` used to delete the rest)
- Feature work happens on a feature branch, not directly on main. Phases 8–11 and the `institution` attribute were developed on `feature/keycloak-self-service` and merged to main via PR #1 on 2026-12-01. Phase 12 (presentation) and the SSR fixes were developed on `feature/presentation` and merged via PR #2 on 2026-12-01. Phase 13 (Express introspection vs JWKS) was developed on `feature/jwks-validation` and merged via PR #4 on 2026-12-01. Phase 14 (Authorization Services) was developed on `feature/authorization-services` and merged via PR #5 on 2026-12-01. Phase 15 (User-Managed Access) was developed on `feature/user-managed-access` and merged via PR #6 on 2026-12-01
- SSR fixes (2026-12-01): back-channel token calls send `Forwarded: host=localhost:8080;proto=http` so refresh tokens validate (previously every refresh failed with `Invalid token issuer` and silently fell back to an SSO re-login); the logout link is a plain `<a>` (a `<Link>` RSC prefetch consumed the id token, so Keycloak asked for logout confirmation)
- Presentation (Phase 12): `presentation/` = one folder per client type (public/private/mobile/service-account: login flow, account management, token storage) + `keycloak/` (configuration, Keycloakify theming, sign-in flows) + `otel/`. Web screenshots are reproducible with `presentation/_capture/capture-web.ts` (Playwright on installed Chrome, CDP virtual authenticator for WebAuthn, `otplib` for TOTP; run against a fresh `docker compose down -v` stack). Mobile screenshots are manual (`_capture/mobile.md`); `android-shot.sh` refuses to capture while non-demo e-mails are on screen (the physical test phone's Chrome shows the owner's saved-password sheet). Not captured by design: Android passkey/biometric prompts (owner's Google account, FLAG_SECURE), Keychain/Keystore contents
- Account theme sidebar: PatternFly 5's page sidebar is dark by default (nav vars `--pf-v5-c-nav__link--Color: #fff`, hover `#3c3f42`). Because the theme paints the sidebar white, `account/main.css` also overrides the `--pf-v5-c-nav__*` variables inside `.pf-v5-c-page__sidebar .pf-v5-c-nav` (dark text, brand-coloured current item). Before that fix (2026-12-01) the links were white on white
- Express token validation (Phase 13, 2026-12-01): both `/protected` and `/protected/jwks` validate the **caller's** bearer token (the old `/protected` introspected Express's own token, which proved nothing). Expected issuer = public `http://localhost:8080/realms/demo` (`KEYCLOAK_PUBLIC_URL`); introspection sends a `Forwarded` header so Keycloak accepts that issuer while called at `keycloak:8080`. `jose` pinned to v5 (CommonJS; v6 is ESM-only and the Express tsconfig is `module: commonjs`). Both paths require `typ: Bearer`: Keycloak introspection reports ID tokens as `active: true`. No `aud` check in the demo (PWA tokens = `account`, service tokens = `realm-management`). Revocation demo uses PWA logout (no realm state change), not realm `notBefore`
- Authorization Services (Phase 14, 2026-12-01): separate realm `authz` (`realms/authz-realm.json`; a new realm file is imported on the next Keycloak start without `down -v`). Job-function realm roles (`viewer`/`editor`/`support`/`administrator`) → role policies → AFFIRMATIVE scope permissions `user:read|write`, `admin:read|write` on resource server `authz-api`; `admin@` deliberately has no `user:*`. Server asks Keycloak per request (UMA grant, `response_mode=decision`) with the caller's token, no client secret; `Forwarded` header needed for the public issuer, as in Phase 13. 403 from Keycloak = deny, 401 / 400 `invalid_grant` = bad token. Policy changes apply on the next request with the same token (verified). Ports: SPA 3003 (nginx proxies `/api`), API 3004. Admin console Evaluate tab needs both a user and a role selected before *Evaluate* enables; results read "Permit"/"Deny"
- User-Managed Access (Phase 15, 2026-12-01): realm `uma`, ports SPA 3005 / API 3006. Verified Keycloak 26.5.6 behaviour: owners get **no** implicit access to their own resources (UMA grant → `not_authorized`), so the API checks ownership itself; `submit_request` **defaults to true** (a bare ticket exchange files a request), so the SPA sends `false` and files only on *Request*; while a request is pending the exchange answers `not_authorized` (not `request_submitted`); Account REST `GET /account/resources/pending-requests` throws an NPE (`JPAPermissionTicketStore.findById`, null resource server) once the caller has a pending ticket, so the requester view comes from the Protection API (`permission/ticket?requester=<sub>`); Account REST needs `Accept: application/json` (else HTML) and works cross-origin for `uma-client`; Protection API `POST permission/ticket {granted:true}` needs the requester's **id** (not username) and does not check ownership, so owner actions use the owner's own token via Account REST (`PUT …/permissions` = full scope set for that user), which returns `400 invalid_resource` for non-owners; introspection without a hint gives `sub`/`email` but not RPT permissions (with `token_type_hint=requesting_party_token` it gives `permissions` but `sub: null`). Revoked grants keep working until the RPT expires (300 s). `GET /api/records` must filter (the PAT sees every resource): an earlier version listed all titles to every user; requesters now need a record link from the owner, and record ids are random
