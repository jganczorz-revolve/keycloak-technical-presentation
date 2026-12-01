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
  C->>E: GET /protected/users
  alt no cached token or expired
    E->>K: POST /token grant_type=client_credentials (client_id + client_secret)
    K-->>E: access_token (5 min, no refresh token)
  end
  E->>K: GET /admin/realms/demo/users-sorted<br/>Authorization: Bearer <service account token>
  K-->>E: users JSON
  E-->>C: users JSON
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

**1. The service-account token.** The same grant from the command line, with the token sent to Express's `/protected/jwks`, which verifies it and shows its claims:

```bash
curl -s -d grant_type=client_credentials -d client_id=express-client -d client_secret=express-client-secret \
  http://localhost:8080/realms/demo/protocol/openid-connect/token
```

The subject is the service-account user (`azp: express-client`). `aud: realm-management` and `resource_access.realm-management.roles` come from the service-account roles assigned in the admin console.

![Service-account token, verified by GET /protected/jwks](img/01-protected-token.png)

> The `iss` depends on the URL the token was requested from: `http://localhost:8080/realms/demo` for this curl call, `http://keycloak:8080/realms/demo` for the token Express gets itself over the Docker network. Express only sends its own token back to Keycloak (same network, same issuer). Tokens it *receives* are expected to carry the public issuer; see [token validation](04-token-validation.md).

**2. The client in the admin console.** Only *Client authentication* + *Service accounts roles* are enabled. Standard flow (browser redirects) is off.

![express-client capability config](img/02-admin-express-client.png)

**3. Service account roles.** What the service may do is plain role mapping on its service-account user: `realm-management` → `view-users`, `query-users`, `query-groups`.

![Service account roles](img/03-admin-service-account-roles.png)

Next: [account management (via the Admin API)](02-account-management.md) · [token storage](03-token-storage.md) · [validating callers' tokens: introspection vs JWKS](04-token-validation.md)
