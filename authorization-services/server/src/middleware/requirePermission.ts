import { NextFunction, Request, Response } from "express";
import { bearerToken, unauthorized } from "../auth/bearer";
import { KeycloakAuthz } from "../auth/KeycloakAuthz";

/**
 * Route guard: `requirePermission(authz, "user", "read")` lets the request through only when
 * Keycloak grants `user#read` to the caller.
 *
 *   no / malformed token         → 401 (WWW-Authenticate: Bearer)
 *   token rejected by Keycloak   → 401 (error="invalid_token")
 *   Keycloak denies the scope    → 403 { required: "user:read" }
 *   Keycloak permits             → next()
 *
 * The route itself never looks at roles: which roles may do what lives in Keycloak.
 */
export function requirePermission(authz: KeycloakAuthz, resource: string, scope: string) {
  const required = `${resource}:${scope}`;

  return async (req: Request, res: Response, next: NextFunction) => {
    const token = bearerToken(req);
    if (!token) {
      unauthorized(res, { error: "unauthorized", message: "Missing Authorization: Bearer token", required }, false);
      return;
    }

    const started = performance.now();
    try {
      const decision = await authz.decide(token, resource, scope);
      const decisionMs = Math.round(performance.now() - started);
      res.set("X-Authz-Decision-Ms", String(decisionMs));
      res.locals.authz = { required, decision, decisionMs };

      if (decision === "invalid_token") {
        unauthorized(res, { error: "invalid_token", message: "Keycloak rejected the token", required }, true);
        return;
      }
      if (decision === "deny") {
        res.status(403).json({ error: "forbidden", message: `Keycloak denied ${resource}#${scope}`, required, decisionMs });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
