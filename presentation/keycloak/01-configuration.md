# Keycloak configuration: realm import and admin console

**Keycloak 26.5.6** on PostgreSQL 15, started by `docker compose`. Everything in the `demo` realm comes from **one versioned file**, [`realms/demo-realm.json`](../../realms/demo-realm.json), imported at startup. The admin console is for inspecting it, not for the source of truth.

## The image: three build stages

[`Dockerfile`](../../Dockerfile):

```mermaid
flowchart LR
  T["theme-builder<br/>node:22 + maven<br/>keycloakify build"] -- keycloak-theme.jar --> B
  E["extension-builder<br/>maven:3.9 / JDK 21<br/>mvn package (+ unit tests)"] -- keycloak-extension.jar --> B
  B["keycloak-builder<br/>/opt/keycloak/providers/*.jar<br/>kc.sh build (optimised)"] --> R["runtime image<br/>kc.sh start --optimized"]
```

- Providers (the theme and the `users-sorted` admin endpoint) are plain JARs in `/opt/keycloak/providers/`, picked up by `kc.sh build`.
- `kc.sh build` bakes build-time options (DB vendor, health, tracing) into an optimised server, and `start --optimized` skips that work at boot.

## Realm import

`docker-compose.yml` mounts `./realms` at `/opt/keycloak/data/import` and starts Keycloak with `--import-realm`:

```yaml
keycloak:
  volumes: [ "./realms:/opt/keycloak/data/import:ro" ]
  command: ["--import-realm"]
  environment:
    KC_BOOTSTRAP_ADMIN_USERNAME: admin   # temporary master-realm admin
    KC_TRACING_ENABLED: true             # OTel → Jaeger
    KC_PROXY_HEADERS: forwarded          # trust Forwarded (used by SSR back-channel)
```

> ⚠️ `--import-realm` **skips a realm that already exists**. After changing the JSON, run `docker compose down -v` to wipe the Postgres volume and re-import. These screenshots were taken right after such a reset.

What the file defines, and where to see it in the console:

| In `demo-realm.json` | Console |
|---|---|
| realm settings: display name, registration, reset password, login with email | 1, 2 |
| SMTP → `mailhog:1025` | 3 |
| `loginTheme` / `accountTheme` / `emailTheme` = `revolve` | 4 |
| `accessTokenLifespan: 300`, SSO idle 30 min / max 10 h, offline idle 30 days | 5, 6 |
| user profile (`components` → `UserProfileProvider`): custom multi-valued `institution` | 7 |
| 4 clients | 8–12 |
| no custom client scopes → Keycloak's standard ones (`profile`, `email`, `roles`, `offline_access`, …) | 13 |
| realm roles `app-user`, `app-admin` | 14 |
| users `user@demo.com`, `admin@demo.com` + service account | 15–17 |
| `browserFlow: browser-passkeys`, explicit `requiredActions` | [sign-in flows](03-sign-in-flows.md) |

## Admin console tour

Logged in to `http://localhost:8080/admin` as the bootstrap admin (the yellow banner is Keycloak telling you to replace that temporary account in production).

**1. Realm settings → General**
![Realm general](img/config-01-realm-general.png)

**2. Login tab:** user registration, forgot password, remember me, email as username.
![Realm login](img/config-02-realm-login.png)

**3. Email:** SMTP to MailHog (no auth, no TLS; demo only).
![Realm email](img/config-03-realm-email.png)

**4. Themes:** the Keycloakify `revolve` theme for login, account and email ([theming](02-theming-keycloakify.md)).
![Realm themes](img/config-04-realm-themes.png)

**5. Tokens:** access token lifespan **5 minutes**, short on purpose so the refresh paths get exercised.
![Realm tokens](img/config-05-realm-tokens.png)

**6. Sessions:** SSO idle / max and offline session idle. These decide how long "logged in" lasts for each client type ([token storage pages](../README.md#token-storage-at-a-glance)).
![Realm sessions](img/config-06-realm-sessions.png)

**7. User profile:** the declarative schema behind the registration form, the Account Console, the mobile Profile screen and the Admin API. `institution` is multi-valued and editable by admin and user.
![User profile](img/config-07-user-profile.png)

**8. Clients:** one per integration pattern.
![Clients](img/config-08-clients.png)

| Client | Type | Flow | Page |
|---|---|---|---|
| `pwa-client` | public | Auth Code + PKCE S256 | [public client](../public-client/01-login-flow.md) |
| `ssr-client` | confidential | Auth Code (+ PKCE) | [private client](../private-client/01-login-flow.md) |
| `mobile-client` | public | Auth Code + PKCE S256, custom URI scheme | [mobile](../mobile/01-login-flow.md) |
| `express-client` | confidential | Client Credentials only | [service account](../service-account/01-login-flow.md) |

**9. `pwa-client`:** client authentication **off** (public), standard flow on.
![pwa-client](img/config-09-client-pwa.png)

**10–11. `ssr-client`:** client authentication **on**. The secret lives on the Credentials tab and in the SSR container's env.
![ssr-client](img/config-10-client-ssr.png)
![ssr-client credentials](img/config-11-client-ssr-credentials.png)

**12. `mobile-client`:** redirect URIs use the app's custom scheme `com.democlient.mobile://callback`.
![mobile-client](img/config-12-client-mobile.png)

**13. Client scopes:** the standard set. The built-in `roles` scope maps realm roles into `realm_access.roles` and adds `aud: account`, which the mobile app needs for the Account REST API.
![Client scopes](img/config-13-client-scopes.png)

**14. Realm roles**
![Realm roles](img/config-14-realm-roles.png)

**15–17. Users**, one user's attributes (multi-valued `institution`) and role mapping.
![Users](img/config-15-users.png)
![User details](img/config-16-user-details.png)
![Role mapping](img/config-17-user-role-mapping.png)

**18. Sessions:** live SSO and offline sessions created while capturing these pages.
![Sessions](img/config-18-sessions.png)

## Extension: sortable users endpoint

The `extension-builder` stage adds a custom admin REST resource (`AdminRealmResourceProvider` SPI) at `/admin/realms/{realm}/users-sorted`. It's covered on the [service account account-management page](../service-account/02-account-management.md), where Express calls it.
