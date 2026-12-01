import { createRemoteJWKSet, errors, jwtVerify, JWTPayload, JWTVerifyResult } from "jose";

/**
 * JwksTokenVerifier: local validation of a JWT access token.
 *
 * Keycloak signs access tokens with the realm's private key and publishes the public keys at
 * `…/protocol/openid-connect/certs` (the JWKS, linked from discovery as `jwks_uri`). That endpoint
 * is public: no client secret, no service account token. After the first fetch every check is
 * pure local crypto: no call to Keycloak at all.
 *
 * What is checked:
 *  - signature: the key is picked by the token header's `kid`; an unknown `kid` (key rotation)
 *    triggers a JWKS re-fetch, rate-limited by jose's cooldown
 *  - `alg` is RS256 (never `none` or an HMAC algorithm)
 *  - `iss` is the realm's public issuer
 *  - `exp` / `nbf` with 5 s clock tolerance
 *  - `typ` claim is `Bearer`: ID tokens and refresh tokens are signed with the same keys
 *
 * Not checked here, but a production API should: `aud`. A real resource server requires its own
 * audience (Keycloak: an audience mapper on the client scope). The demo accepts any audience,
 * because PWA tokens carry `aud: account` and service tokens carry `realm-management`.
 *
 * What it cannot see: anything that happened after the token was issued (logout, revocation,
 * disabled user). A signed token stays valid until `exp`.
 */
export class JwksTokenVerifier {
  readonly jwksUri: string;
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;

  constructor(internalRealmUrl: string, private readonly issuer: string) {
    this.jwksUri = `${internalRealmUrl}/protocol/openid-connect/certs`;
    this.jwks = createRemoteJWKSet(new URL(this.jwksUri), {
      cooldownDuration: 30_000, // min. time between re-fetches on an unknown kid
      cacheMaxAge: 10 * 60_000, // refresh the key set at least every 10 minutes
    });
  }

  async verify(token: string): Promise<JWTVerifyResult<JWTPayload & { typ?: string }>> {
    const result = await jwtVerify<JWTPayload & { typ?: string }>(token, this.jwks, {
      issuer: this.issuer,
      algorithms: ["RS256"],
      clockTolerance: 5,
    });
    if (result.payload.typ !== "Bearer") {
      throw new errors.JWTClaimValidationFailed(
        `unexpected "typ" claim value: ${result.payload.typ}`,
        result.payload,
        "typ",
        "check_failed"
      );
    }
    return result;
  }
}
