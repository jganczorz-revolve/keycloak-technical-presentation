# Theming with Keycloakify

[`keycloak-theme/`](../../keycloak-theme/) is a [Keycloakify 11](https://www.keycloakify.dev/) project that builds **one theme, `revolve`**, covering all three theme types. Branding (colours `#0c47c0` / `#062460`, Poppins, logo, background photo) comes from revolve.healthcare.

**Rule: no structural changes, CSS only.** Keycloak's own markup stays, so upgrades don't break the pages.

| Theme type | Implementation | What's customised |
|---|---|---|
| Login | keycloakify `DefaultPage` + `Template` (default Keycloak markup) | [`src/login/main.css`](../../keycloak-theme/src/login/main.css), selectors scoped under `.login-pf` |
| Account | Single-Page: `@keycloakify/keycloak-account-ui` `~260502` (the Keycloak 26.5 Account Console, PatternFly 5) | [`src/account/main.css`](../../keycloak-theme/src/account/main.css): PF5 token overrides, navy masthead, white logo |
| Email | `@keycloakify/email-native` (Keycloak's FreeMarker templates) | [`src/email/html/template.ftl`](../../keycloak-theme/src/email/html/template.ftl): layout wrapper only |

Shared tokens live in [`src/shared-brand.css`](../../keycloak-theme/src/shared-brand.css).

## Before / after

| Stock `keycloak.v2` (master realm) | `revolve` (demo realm) |
|---|---|
| ![Default Keycloak login](img/theme-00-default-keycloak-login.png) | ![Revolve login](img/theme-05-login-username.png) |

Same page, same markup, different CSS.

## Development loop: mocked pages, no Keycloak needed

`npm run dev` renders any login page against a **mock `kcContext`** ([`src/login/mocks.ts`](../../keycloak-theme/src/login/mocks.ts)). Pick the page with `?page=…`, and add `&aia=1` to render it as an Application Initiated Action (adds the Cancel buttons):

```bash
cd keycloak-theme && npm install && npm run dev
# http://localhost:5173/?page=login.ftl | register.ftl | login-otp.ftl | login-config-totp.ftl&aia=1
```

| `login.ftl` | `register.ftl` |
|---|---|
| ![dev login](img/theme-01-dev-login.png) | ![dev register](img/theme-02-dev-register.png) |

| `login-otp.ftl` | `login-config-totp.ftl&aia=1` |
|---|---|
| ![dev otp](img/theme-03-dev-otp.png) | ![dev config totp](img/theme-04-dev-config-totp-aia.png) |

## The same theme on the real server

| Error state (wrong password) | Forgot password | Confirmation |
|---|---|---|
| ![login error](img/theme-06-login-error.png) | ![reset password](img/theme-07-reset-password.png) | ![reset sent](img/theme-08-reset-sent.png) |

More real pages (registration, OTP, recovery codes, passkeys) are on [sign-in flows](03-sign-in-flows.md). The mobile captures show the theme on small screens ([mobile login](../mobile/01-login-flow.md)).

## Email theme

Keycloak sends mail through the realm's SMTP settings, here MailHog (`http://localhost:8025`).

![MailHog inbox](img/theme-09-mailhog-inbox.png)

| Reset password (user-initiated) | Required actions (sent by an admin: verify email + update password) |
|---|---|
| ![reset email](img/theme-10-email-reset-password.png) | ![actions email](img/theme-11-email-required-actions.png) |

The logo is embedded as a **data URI**, because theme resource URLs contain a build hash and emails need absolute URLs. MailHog renders it. Gmail and many other clients block data-URI images, so production should host the logo publicly.

## Account Console

![Account Console](../public-client/img/08-account-console.png)

The sidebar shows a typical CSS-only pitfall. PatternFly 5's page sidebar is **dark by default**, so its nav uses white link text and grey hover backgrounds. Painting the sidebar white (`--pf-v5-c-page__sidebar--BackgroundColor: #fff`) left the links white on white. The theme now also resets the nav's own variables inside the sidebar:

```css
html:not(.pf-v5-theme-dark) body .pf-v5-c-page__sidebar .pf-v5-c-nav {
  --pf-v5-c-nav__link--Color: var(--rv-text);
  --pf-v5-c-nav__link--m-current--Color: var(--rv-primary);
  --pf-v5-c-nav__link--hover--BackgroundColor: var(--rv-surface);
  --pf-v5-c-nav__section-title--Color: var(--rv-primary-darker);
  /* … */
}
```

When you restyle PatternFly, override the component's own `--pf-v5-c-*` variables, not just the container's background.

## Build and deploy

```bash
npx keycloakify build   # → dist_keycloak/keycloak-theme.jar
```

In Docker this runs in the `theme-builder` stage. The JAR goes into `/opt/keycloak/providers/` before `kc.sh build` ([configuration](01-configuration.md)), and the realm selects it with `loginTheme` / `accountTheme` / `emailTheme: "revolve"`.

Only the files claimed with `npx keycloakify own` are committed (`account/KcPage.tsx`, `email/html/template.ftl`). The rest of the account UI and the email templates are re-synced by `postinstall` (`keycloakify sync-extensions`) and gitignored.
