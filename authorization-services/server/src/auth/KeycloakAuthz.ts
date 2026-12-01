/**
 * KeycloakAuthz: asks Keycloak Authorization Services whether a caller may do something.
 *
 * The server holds no authorization rules. It forwards the caller's access token to Keycloak's
 * token endpoint with the UMA grant type and names the resource server (`audience`) and the
 * permission it needs (`resource#scope`). Keycloak evaluates the permissions and policies stored
 * on the resource server client (`authz-api`) and answers.
 *
 *   POST /realms/authz/protocol/openid-connect/token
 *   Authorization: Bearer <caller's access token>
 *   grant_type=urn:ietf:params:oauth:grant-type:uma-ticket
 *   audience=authz-api
 *   permission=user#read
 *   response_mode=decision         → 200 { "result": true }  |  403 access_denied
 *
 * `response_mode=permissions` without a `permission` parameter evaluates every resource and
 * returns what the caller is granted: [{ rsname: "user", scopes: ["read"] }, …].
 *
 * No client secret is sent: the caller's token authenticates the request, and Keycloak checks
 * it (signature, expiry, session) before evaluating anything.
 */

export type Decision = "permit" | "deny" | "invalid_token";

export interface GrantedPermission {
  rsid: string;
  rsname: string;
  scopes?: string[];
}

export class KeycloakAuthzError extends Error {
  constructor(message: string, readonly status: number, readonly body: unknown) {
    super(message);
  }
}

const UMA_GRANT = "urn:ietf:params:oauth:grant-type:uma-ticket";

export class KeycloakAuthz {
  readonly tokenEndpoint: string;

  /**
   * @param internalRealmUrl  Keycloak as Express reaches it (http://keycloak:8080/realms/authz)
   * @param publicKeycloakUrl Keycloak as the browser reaches it (http://localhost:8080): the
   *                          issuer in the caller's token. Keycloak rejects a token whose `iss`
   *                          differs from the URL it was called on, so the back-channel call says
   *                          which host it means with a `Forwarded` header (KC_PROXY_HEADERS=forwarded).
   * @param resourceServer    client ID of the resource server holding the permissions
   */
  constructor(
    internalRealmUrl: string,
    private readonly publicKeycloakUrl: string,
    readonly resourceServer: string,
  ) {
    this.tokenEndpoint = `${internalRealmUrl}/protocol/openid-connect/token`;
  }

  /** Is the caller allowed `scope` on `resource`? One call to Keycloak per check. */
  async decide(token: string, resource: string, scope: string): Promise<Decision> {
    const { status, body } = await this.umaRequest(token, {
      permission: `${resource}#${scope}`,
      response_mode: "decision",
    });
    if (status === 200 && (body as { result?: boolean }).result === true) return "permit";
    if (status === 403) return "deny";
    if (isInvalidToken(status, body)) return "invalid_token";
    throw new KeycloakAuthzError(`Unexpected Keycloak response ${status}`, status, body);
  }

  /** Everything the caller is granted on this resource server (empty when nothing). */
  async permissions(token: string): Promise<GrantedPermission[] | "invalid_token"> {
    const { status, body } = await this.umaRequest(token, { response_mode: "permissions" });
    if (status === 200) return body as GrantedPermission[];
    if (status === 403) return [];
    if (isInvalidToken(status, body)) return "invalid_token";
    throw new KeycloakAuthzError(`Unexpected Keycloak response ${status}`, status, body);
  }

  private async umaRequest(token: string, params: Record<string, string>) {
    const publicUrl = new URL(this.publicKeycloakUrl);
    const response = await fetch(this.tokenEndpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Forwarded: `host=${publicUrl.host};proto=${publicUrl.protocol.replace(":", "")}`,
      },
      body: new URLSearchParams({ grant_type: UMA_GRANT, audience: this.resourceServer, ...params }),
    });
    const text = await response.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // keep the raw text for the error message
    }
    return { status: response.status, body };
  }
}

/** Keycloak answers 401 for a bad bearer token, 400 invalid_grant for an expired/inactive one. */
function isInvalidToken(status: number, body: unknown): boolean {
  if (status === 401) return true;
  return status === 400 && (body as { error?: string })?.error === "invalid_grant";
}
