# Private client: account management (SSR)

Like the PWA, the SSR app delegates self-service to Keycloak's **Account Console** and links to it with a referrer:

```
http://localhost:8080/realms/demo/account/?referrer=ssr-client&referrer_uri=http://localhost:3001/
```

`referrer_uri` must match a valid redirect URI of `ssr-client`. That's why the realm lists `http://localhost:3001/` next to `/api/auth/callback`.

**1. Account Console, opened from the SSR app.** No login form: the browser already holds Keycloak's SSO cookie from the SSR login, and the console (public client `account-console`) gets its own tokens from it.

![Account Console from SSR](img/07-account-console.png)

> Known theme issue: the sidebar links render white on white in the `revolve` account theme (see [theming](../keycloak/02-theming-keycloakify.md)).

**2. "Back to ssr-client"** returns to the app, which is still logged in through its own cookies.

![Back in SSR](img/08-back-to-app.png)

## Server-side admin data: the `/users` page

A confidential server can also show data the user's own token isn't allowed to fetch. `/users` asks the [Express service](../service-account/01-login-flow.md) for the realm's users. Express uses **its own service account token**, not the user's:

![SSR /users page](img/06-users-page.png)

This call carries a W3C `traceparent` header, and the [OTel page](../otel/README.md) shows it as one trace across SSR → Express → Keycloak.

Next: [token storage](03-token-storage.md)
