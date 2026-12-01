# Service account: "login" flow (Express)

**App:** `express/` (Express 4 on `:3002`)
**Client:** `express-client`, **confidential**, **Client Credentials** grant only (`standardFlowEnabled: false`, `serviceAccountsEnabled: true`)
**Library:** `openid-client` 5

No user, no browser, no redirect. The service authenticates **as itself** with its client ID and secret, and Keycloak issues a token whose subject is the client's service-account user (`service-account-express-client`).

```mermaid
sequenceDiagram
  participant C as Caller
  participant E as Express (:3002)
  participant K as Keycloak (keycloak:8080)
  C->>E: GET /protected
  alt no cached token or expired
    E->>K: POST /token grant_type=client_credentials (client_id + client_secret)
    K-->>E: access_token (5 min, no refresh token)
  end
  E->>K: POST /token/introspect (proves the token is active)
  K-->>E: { active: true, … }
  E-->>C: claims + introspection
```

[`express/src/auth/ServiceAccountClient.ts`](../../express/src/auth/ServiceAccountClient.ts):

```ts
async getAccessToken(): Promise<string> {
  if (this.tokenSet && !this.tokenSet.expired()) return this.tokenSet.access_token!;
  const client = await this.getClient();                       // discovery, cached
  this.tokenSet = await client.grant({ grant_type: "client_credentials" });
  return this.tokenSet.access_token!;
}
```

## Walkthrough

**1. `GET /protected`.** The token's subject is the service account. `aud: realm-management` and `resource_access.realm-management.roles` come from the service-account roles assigned in the admin console.

![GET /protected](img/01-protected-token.png)

> The `iss` is `http://keycloak:8080/realms/demo` because Express reaches Keycloak over the Docker network. Tokens are only ever consumed inside that network, so the issuer stays consistent.

**2. The client in the admin console.** Only *Client authentication* + *Service accounts roles* are enabled. Standard flow (browser redirects) is off.

![express-client capability config](img/02-admin-express-client.png)

**3. Service account roles.** What the service may do is plain role mapping on its service-account user: `realm-management` → `view-users`, `query-users`, `query-groups`.

![Service account roles](img/03-admin-service-account-roles.png)

Next: [account management (via the Admin API)](02-account-management.md) · [token storage](03-token-storage.md)
