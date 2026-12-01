import { Router, Request, Response } from "express";
import { errors } from "jose";
import { ServiceAccountClient } from "../auth/ServiceAccountClient";
import { IntrospectionValidator } from "../auth/IntrospectionValidator";
import { JwksTokenVerifier } from "../auth/JwksTokenVerifier";
import { bearerToken, unauthorized } from "../auth/bearer";

export function createProtectedRouter(
  client: ServiceAccountClient,
  introspection: IntrospectionValidator,
  jwks: JwksTokenVerifier
): Router {
  const router = Router();

  /**
   * GET /protected: validates the caller's bearer token REMOTELY (token introspection).
   *
   * Express asks Keycloak `POST …/token/introspect` on every request, authenticating with its own
   * client ID + secret. Keycloak's answer is authoritative and current (revocation, logout and
   * disabled users show up immediately), at the price of one network round-trip per request.
   */
  router.get("/", async (req: Request, res: Response) => {
    const token = bearerToken(req);
    if (!token) {
      unauthorized(res, { error: "missing bearer token", hint: "send Authorization: Bearer <access token>" }, false);
      return;
    }
    try {
      const started = performance.now();
      const result = await introspection.validate(token);
      const durationMs = Math.round((performance.now() - started) * 10) / 10;

      if (!result.active) {
        unauthorized(res, { error: "token inactive", validation: "remote (introspection)", introspection: result, durationMs }, true);
        return;
      }
      // Keycloak also reports ID tokens as active: only accept access tokens.
      if (result.typ !== "Bearer") {
        unauthorized(res, { error: `not an access token (typ: ${result.typ})`, validation: "remote (introspection)", durationMs }, true);
        return;
      }
      res.json({
        message: "Access token accepted: Keycloak says it is active",
        validation: "remote (introspection)",
        introspection: result,
        durationMs,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  /**
   * GET /protected/jwks: validates the caller's bearer token LOCALLY (JWT signature + claims).
   *
   * Express verifies the signature with Keycloak's public keys from the JWKS endpoint (fetched
   * once, then cached) and checks iss / exp / alg / typ itself. No credentials and, after the first
   * request, no call to Keycloak at all; but it can't see revocation before `exp`.
   */
  router.get("/jwks", async (req: Request, res: Response) => {
    const token = bearerToken(req);
    if (!token) {
      unauthorized(res, { error: "missing bearer token", hint: "send Authorization: Bearer <access token>" }, false);
      return;
    }
    const started = performance.now();
    try {
      const { payload, protectedHeader } = await jwks.verify(token);
      const durationMs = Math.round((performance.now() - started) * 10) / 10;
      res.json({
        message: "Access token accepted: signature and claims verified locally",
        validation: "local (JWKS)",
        jwksUri: jwks.jwksUri,
        header: { alg: protectedHeader.alg, kid: protectedHeader.kid, typ: protectedHeader.typ },
        claims: {
          sub: payload.sub,
          iss: payload.iss,
          azp: payload.azp,
          aud: payload.aud,
          scope: payload.scope,
          realm_access: payload.realm_access,
          iat: payload.iat,
          exp: payload.exp,
        },
        checks: [
          `signature: RS256, key "${protectedHeader.kid}" from the JWKS`,
          `iss = ${payload.iss}`,
          `exp in the future (${new Date(payload.exp! * 1000).toISOString()})`,
          "typ = Bearer (not an ID or refresh token)",
        ],
        durationMs,
      });
    } catch (err) {
      // JWKS unreachable / malformed is our problem (503), not the caller's.
      if (err instanceof errors.JWKSTimeout || err instanceof errors.JWKSInvalid) {
        res.status(503).json({ error: err.message, code: err.code });
        return;
      }
      if (err instanceof errors.JOSEError) {
        const durationMs = Math.round((performance.now() - started) * 10) / 10;
        unauthorized(res, { error: err.message, code: err.code, validation: "local (JWKS)", durationMs }, true);
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  /**
   * Sends an Admin REST API GET as the service account and relays the JSON
   * (or Keycloak's error status and body) to the caller.
   */
  async function relayAdminGet(path: string, params: URLSearchParams, res: Response) {
    try {
      const token = await client.getAccessToken();

      const keycloakBase = process.env.KEYCLOAK_INTERNAL_URL!;
      const realm = process.env.KEYCLOAK_REALM!;
      const queryString = params.toString();
      const query = queryString ? `?${queryString}` : "";

      const response = await fetch(
        `${keycloakBase}/admin/realms/${realm}/${path}${query}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (!response.ok) {
        const text = await response.text();
        res.status(response.status).json({
          error: "Keycloak Admin API request failed",
          status: response.status,
          detail: text,
        });
        return;
      }

      res.json(await response.json());
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  }

  /**
   * GET /protected/users
   *
   * Lists realm users through the `users-sorted` Keycloak extension
   * (keycloak-extension/). Takes every filter of the built-in
   * `/admin/realms/{realm}/users` endpoint, plus `sort`, e.g.
   * `?sort=lastName,-createdTimestamp&briefRepresentation=true`.
   * Requires the service account to have the `view-users` role on `realm-management`.
   */
  router.get("/users", (req: Request, res: Response) =>
    relayAdminGet("users-sorted", pickParams(req.query, USER_LIST_PARAMS), res)
  );

  /** GET /protected/users/count: number of users matching the same filters. */
  router.get("/users/count", (req: Request, res: Response) =>
    relayAdminGet("users-sorted/count", pickParams(req.query, USER_COUNT_PARAMS), res)
  );

  return router;
}

/** Filters accepted by both the user list and the user count. */
const USER_COUNT_PARAMS = [
  "search",
  "lastName",
  "firstName",
  "email",
  "username",
  "emailVerified",
  "idpAlias",
  "idpUserId",
  "enabled",
  "exact",
  "q",
] as const;

const USER_LIST_PARAMS = [
  ...USER_COUNT_PARAMS,
  "first",
  "max",
  "briefRepresentation",
  "sort",
] as const;

/** Copies only the allowed query parameters; repeated ones (e.g. `sort`) are kept. */
function pickParams(query: Request["query"], allowed: readonly string[]): URLSearchParams {
  const params = new URLSearchParams();
  for (const name of allowed) {
    const value = query[name];
    const values = Array.isArray(value) ? value : [value];
    for (const v of values) {
      if (typeof v === "string") params.append(name, v);
    }
  }
  return params;
}
