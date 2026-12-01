# Capturing the web screenshots

[`capture-web.ts`](capture-web.ts) drives the running demo stack with Playwright and writes every browser screenshot into `presentation/*/img/`. Each section lives in [`sections/`](sections/).

## Prerequisites

- A **fresh** stack, so the realm import and test users match the docs:
  ```bash
  docker compose down -v && docker compose up --build -d
  ```
- Google Chrome installed (the script uses `channel: "chrome"`, so no Playwright browser download).
- For the `theme` section: the Keycloakify dev server on `:5173` (`npm --prefix keycloak-theme run dev`). Without it, the dev-preview screenshots are skipped with a warning.

## Run

```bash
cd presentation/_capture
npm install
npx tsx capture-web.ts                 # all sections, in order
npx tsx capture-web.ts pwa ssr         # only some
HEADED=1 npx tsx capture-web.ts flows  # watch it
```

| Section | Writes to | Notes |
|---|---|---|
| `pwa` | `public-client/img` | records the PKCE requests and `sessionStorage` and renders them as tables |
| `ssr` | `private-client/img` | redirect chain, cookies, forced refresh, logout |
| `service-account` | `service-account/img` | Express JSON responses, pretty-printed with the request line and `Authorization` header. Logs `user@demo.com` into the PWA for a user token (validated by `/protected` and `/protected/jwks`), then logs out for the revocation shots |
| `admin` | `keycloak/img/config-*`, `flows-0*`, `service-account/img/0[23]*` | admin console as `admin/admin` |
| `flows` | `keycloak/img/flows-1*`, `flows-2*` | deletes and re-registers `flows@demo.com`; CDP **virtual authenticator** for WebAuthn/passkeys, `otplib` for TOTP. The authenticator's auto-approval (`setAutomaticPresenceSimulation`) is off during password logins. With *Enable Passkeys* the login pages start a conditional passkey request, which would otherwise sign in at once |
| `theme` | `keycloak/img/theme-*` | Keycloakify dev server + real pages + MailHog emails (run after `flows`) |
| `authz` | `authorization/img` | realm `authz`: admin console Authorization tab (settings, scopes, resources, policies, permissions, Evaluate for two users, export), then the SPA logged out and as each of the four users after *Call all*, and a permitted + a denied trace from Jaeger. Leaves no state behind |
| `uma` | `user-managed-access/img` | realm `uma`: deletes all permission tickets and the user Carol first. Alice copies a link, Bob opens it (locked), requests read, Alice sees it in the app and approves it in the Account Console, Bob reads with an RPT, write denied, Bob's *Shared with Me*, revoke (stale RPT, then refused); Carol registers, creates and shares a record; admin console `uma-api` settings + resources; a `401` + ticket trace from Jaeger |
| `jaeger` | `otel/img` | picks traces through the Jaeger API (run last) |

Images marked "rendered from captured data" are HTML tables built from data the script captured (network requests, storage, cookies), because DevTools can't be screenshotted headlessly.

`.state/` (gitignored) keeps the raw captured data (request params, cookie lists, trace IDs) used for the text of the pages.
