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
   * GET /protected/users
   *
   * Calls the Keycloak Admin REST API to list realm users.
   * Requires the service account to have the `view-users` role on `realm-management`.
   */
  router.get("/users", async (_req: Request, res: Response) => {
    try {
      const token = await client.getAccessToken();

      const keycloakBase = process.env.KEYCLOAK_INTERNAL_URL!;
      const realm = process.env.KEYCLOAK_REALM!;

      const response = await fetch(
        `${keycloakBase}/admin/realms/${realm}/users`,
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

      const users = await response.json();
      res.json(users);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  return router;
}
