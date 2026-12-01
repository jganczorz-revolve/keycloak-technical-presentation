import { Router, Request, Response } from "express";
import { ServiceAccountClient } from "../auth/ServiceAccountClient";

export function createProtectedRouter(client: ServiceAccountClient): Router {
  const router = Router();

  /**
   * GET /protected
   *
   * Demonstrates the Client Credentials flow:
   * 1. Obtain a service account access token (cached until expiry)
   * 2. Call the Keycloak token introspection endpoint with that token
   * 3. Return the token claims and introspection result
   *
   * This proves the token is valid without requiring extra admin permissions.
   */
  router.get("/", async (req: Request, res: Response) => {
    try {
      const token = await client.getAccessToken();
      const claims = client.getClaims();

      const keycloakBase = process.env.KEYCLOAK_INTERNAL_URL!;
      const realm = process.env.KEYCLOAK_REALM!;
      const clientId = process.env.KEYCLOAK_CLIENT_ID!;
      const clientSecret = process.env.KEYCLOAK_CLIENT_SECRET!;

      // Introspect the token — demonstrates authenticated service-to-service call
      const introspectResponse = await fetch(
        `${keycloakBase}/realms/${realm}/protocol/openid-connect/token/introspect`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            token,
            client_id: clientId,
            client_secret: clientSecret,
          }),
        }
      );

      const introspection = await introspectResponse.json();

      res.json({
        message: "Service account token obtained via Client Credentials grant",
        tokenClaims: {
          sub: claims?.sub,
          iss: claims?.iss,
          azp: claims?.azp,
          scope: claims?.scope,
          exp: claims?.exp,
        },
        introspection,
      });
    } catch (err) {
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
