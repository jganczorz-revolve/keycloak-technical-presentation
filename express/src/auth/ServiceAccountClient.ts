import { Issuer, Client, TokenSet } from "openid-client";

/**
 * ServiceAccountClient — Client Credentials flow demo.
 *
 * Obtains and caches an access token using the OAuth2 Client Credentials grant.
 * There is no user context — the token subject is the Keycloak service account
 * associated with the configured client.
 *
 * Token caching strategy: reuse the token until it expires, then fetch a new one.
 */
export class ServiceAccountClient {
  private client: Client | null = null;
  private tokenSet: TokenSet | null = null;

  constructor(
    private readonly issuerUrl: string,
    private readonly clientId: string,
    private readonly clientSecret: string
  ) {}

  private async getClient(): Promise<Client> {
    if (this.client) return this.client;

    const issuer = await Issuer.discover(this.issuerUrl);
    this.client = new issuer.Client({
      client_id: this.clientId,
      client_secret: this.clientSecret,
    });
    return this.client;
  }

  async getAccessToken(): Promise<string> {
    // Reuse cached token if still valid
    if (this.tokenSet && !this.tokenSet.expired()) {
      return this.tokenSet.access_token!;
    }

    const client = await this.getClient();

    // Client Credentials grant — no user context
    this.tokenSet = await client.grant({ grant_type: "client_credentials" });

    return this.tokenSet.access_token!;
  }

  /** Returns the decoded claims of the current token for inspection. */
  getClaims(): Record<string, unknown> | null {
    if (!this.tokenSet?.access_token) return null;
    const payload = this.tokenSet.access_token.split(".")[1];
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf-8"));
  }
}
