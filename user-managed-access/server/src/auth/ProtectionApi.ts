import { KeycloakConfig, KeycloakError, basicAuth, kcFetch, realmUrl } from "./keycloak";

/**
 * ProtectionApi: the resource server's side of UMA 2.0 (Keycloak "Protection API").
 *
 * The resource server authenticates with a PAT (Protection API Token): a client_credentials token
 * of the resource server client (`uma-api`), whose service account has the `uma_protection` role.
 *
 *   POST /realms/uma/authz/protection/resource_set   register a resource on behalf of its owner
 *   GET  /realms/uma/authz/protection/resource_set   find resources
 *   POST /realms/uma/authz/protection/permission     create a permission ticket for a request
 *
 *   GET  /realms/uma/authz/protection/permission/ticket   read permission tickets (requests + grants)
 *
 * Sharing decisions are NOT made here: the owner makes them with their own token, in the
 * Account Console or through the Account REST API (see the client's `account.ts`). With the PAT
 * the resource server could grant tickets on anybody's resource, so it doesn't offer that.
 */

export const RECORD_TYPE = "urn:uma-api:resources:health-record";
export const RECORD_SCOPES = ["read", "write"] as const;
export type RecordScope = (typeof RECORD_SCOPES)[number];

export interface KeycloakResource {
  _id: string;
  name: string;
  displayName?: string;
  type?: string;
  owner: { id: string; name?: string };
  ownerManagedAccess: boolean;
  uris?: string[];
}

export interface PermissionTicket {
  id: string;
  resource: string;
  resourceName?: string;
  scopeName?: string;
  granted: boolean;
  owner: string;
  ownerName?: string;
  requester: string;
  requesterName?: string;
}

export class ProtectionApi {
  private pat: { token: string; expiresAt: number } | null = null;
  private readonly base: string;

  constructor(private readonly cfg: KeycloakConfig) {
    this.base = `${realmUrl(cfg)}/authz/protection`;
  }

  /** PAT via client_credentials, cached until 30 s before expiry. */
  private async token(): Promise<string> {
    if (this.pat && Date.now() < this.pat.expiresAt) return this.pat.token;
    const { status, body } = await kcFetch(this.cfg, `${realmUrl(this.cfg)}/protocol/openid-connect/token`, {
      method: "POST",
      headers: { Authorization: basicAuth(this.cfg), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials" }),
    });
    if (status !== 200) throw new KeycloakError(`PAT request failed (${status})`, status, body);
    const { access_token, expires_in } = body as { access_token: string; expires_in: number };
    this.pat = { token: access_token, expiresAt: Date.now() + (expires_in - 30) * 1000 };
    return access_token;
  }

  private async call(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${await this.token()}`);
    if (init.body) headers.set("Content-Type", "application/json");
    return kcFetch(this.cfg, `${this.base}${path}`, { ...init, headers });
  }

  /**
   * Registers a record in Keycloak, owned by a user. `owner` may be a user id or a username.
   * `ownerManagedAccess: true` lets the owner share it (Account Console → Resources) and makes
   * Keycloak accept access requests for it.
   */
  async createResource(r: { name: string; displayName: string; owner: string; uri: string }): Promise<KeycloakResource> {
    const { status, body } = await this.call("/resource_set", {
      method: "POST",
      body: JSON.stringify({
        name: r.name,
        displayName: r.displayName,
        type: RECORD_TYPE,
        owner: r.owner,
        ownerManagedAccess: true,
        resource_scopes: RECORD_SCOPES,
        uris: [r.uri],
      }),
    });
    if (status === 201) return body as KeycloakResource;
    if (status === 409) throw new KeycloakError("A resource with this name already exists for this owner", 409, body);
    throw new KeycloakError(`Creating resource failed (${status})`, status, body);
  }

  /** Every health record registered on the resource server (deep = full representations). */
  async listResources(): Promise<KeycloakResource[]> {
    const { status, body } = await this.call(`/resource_set?deep=true&max=-1&type=${encodeURIComponent(RECORD_TYPE)}`);
    if (status !== 200) throw new KeycloakError(`Listing resources failed (${status})`, status, body);
    return body as KeycloakResource[];
  }

  /** Permission tickets a user asked for: granted = shared with them, not granted = pending request. */
  async ticketsOfRequester(requesterId: string): Promise<PermissionTicket[]> {
    const { status, body } = await this.call(`/permission/ticket?requester=${encodeURIComponent(requesterId)}&returnNames=true&max=-1`);
    if (status !== 200) throw new KeycloakError(`Listing permission tickets failed (${status})`, status, body);
    return body as PermissionTicket[];
  }

  /**
   * Permission ticket: "someone wants `scopes` on `resourceId`". The resource server hands it to
   * the client in a 401; the client exchanges it at the token endpoint for an RPT.
   */
  async createTicket(resourceId: string, scopes: string[]): Promise<string> {
    const { status, body } = await this.call("/permission", {
      method: "POST",
      body: JSON.stringify([{ resource_id: resourceId, resource_scopes: scopes }]),
    });
    if (status !== 201 && status !== 200) throw new KeycloakError(`Creating permission ticket failed (${status})`, status, body);
    return (body as { ticket: string }).ticket;
  }
}
