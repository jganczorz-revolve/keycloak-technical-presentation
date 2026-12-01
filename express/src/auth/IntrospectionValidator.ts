/**
 * IntrospectionValidator: remote validation (RFC 7662).
 *
 * Every check is a `POST …/token/introspect` round-trip to Keycloak, authenticated with this
 * service's own client ID + secret. Keycloak looks the token up and answers `{ active: true, … }`
 * or `{ active: false }`. Because Keycloak decides, the answer reflects the current state:
 * revoked tokens, logged-out sessions, disabled users or clients are reported inactive at once.
 */
export class IntrospectionValidator {
  private readonly endpoint: string;
  private readonly forwarded: string | null;

  constructor(
    internalRealmUrl: string,
    publicBaseUrl: string,
    private readonly clientId: string,
    private readonly clientSecret: string
  ) {
    this.endpoint = `${internalRealmUrl}/protocol/openid-connect/token/introspect`;
    // Callers get their tokens from http://localhost:8080, so `iss` is the public URL, while
    // Express reaches Keycloak at http://keycloak:8080. Keycloak only accepts tokens whose issuer
    // matches the URL it was called on, so the Forwarded header (honoured because Keycloak runs
    // with KC_PROXY_HEADERS=forwarded) makes it resolve the public issuer. Same trick as SSR.
    const pub = new URL(publicBaseUrl);
    this.forwarded = new URL(internalRealmUrl).host !== pub.host
      ? `host=${pub.host};proto=${pub.protocol.replace(":", "")}`
      : null;
  }

  async validate(token: string): Promise<Record<string, unknown> & { active: boolean }> {
    const response = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        ...(this.forwarded ? { Forwarded: this.forwarded } : {}),
      },
      body: new URLSearchParams({
        token,
        client_id: this.clientId,
        client_secret: this.clientSecret,
      }),
    });
    if (!response.ok) {
      throw new Error(`Introspection failed: HTTP ${response.status} ${await response.text()}`);
    }
    return (await response.json()) as Record<string, unknown> & { active: boolean };
  }
}
