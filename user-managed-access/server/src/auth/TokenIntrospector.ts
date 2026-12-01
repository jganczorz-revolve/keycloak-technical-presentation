import { KeycloakConfig, KeycloakError, basicAuth, kcFetch, realmUrl } from "./keycloak";

/** A permission carried by an RPT: scopes on one resource. */
export interface RptPermission {
  rsid: string;
  rsname?: string;
  scopes?: string[];
}

export interface Caller {
  sub: string;
  email?: string;
  username?: string;
  /** Present only when the bearer token is an RPT (a token issued by the UMA grant). */
  permissions: RptPermission[] | null;
}

/**
 * Validates the caller's bearer token by asking Keycloak (token introspection, as in Phase 13).
 *
 * The same check covers both kinds of token the client sends:
 *  - a plain access token (from the login): `active`, `sub`, `email`
 *  - an RPT (Requesting Party Token, from the UMA grant): the same, plus an
 *    `authorization.permissions` claim listing what the owner(s) granted.
 *
 * Introspection without a hint returns `sub`/`email` but not the permissions, so the permissions
 * are read from the token's own payload. That is safe here because Keycloak has just confirmed
 * that this exact token is genuine and active.
 */
export class TokenIntrospector {
  private readonly endpoint: string;

  constructor(private readonly cfg: KeycloakConfig) {
    this.endpoint = `${realmUrl(cfg)}/protocol/openid-connect/token/introspect`;
  }

  async introspect(token: string): Promise<Caller | null> {
    const { status, body } = await kcFetch(this.cfg, this.endpoint, {
      method: "POST",
      headers: { Authorization: basicAuth(this.cfg), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
    });
    if (status !== 200) throw new KeycloakError(`Introspection failed (${status})`, status, body);

    const result = body as { active?: boolean; typ?: string; sub?: string; email?: string; preferred_username?: string };
    // Keycloak also reports ID tokens as active, so require an access token.
    if (!result.active || result.typ !== "Bearer" || !result.sub) return null;

    const payload = decodePayload(token);
    const permissions = (payload?.authorization as { permissions?: RptPermission[] } | undefined)?.permissions ?? null;
    return { sub: result.sub, email: result.email, username: result.preferred_username, permissions };
  }
}

function decodePayload(token: string): Record<string, unknown> | null {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
}
