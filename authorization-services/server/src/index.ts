// Tracing must be initialized before any other imports
import "./telemetry/tracing";

import express, { NextFunction, Request, Response } from "express";
import { KeycloakAuthz, KeycloakAuthzError } from "./auth/KeycloakAuthz";
import { createApiRouter } from "./routes/api";

const app = express();
const port = process.env.PORT ?? 3000;

const keycloakUrl = process.env.KEYCLOAK_INTERNAL_URL!;
// Callers get their tokens from the browser-facing URL, so that's the issuer Keycloak must accept.
const keycloakPublicUrl = process.env.KEYCLOAK_PUBLIC_URL ?? keycloakUrl;
const realm = process.env.KEYCLOAK_REALM ?? "authz";
const resourceServer = process.env.RESOURCE_SERVER_CLIENT_ID ?? "authz-api";

const authz = new KeycloakAuthz(`${keycloakUrl}/realms/${realm}`, keycloakPublicUrl, resourceServer);

app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api", createApiRouter(authz));

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  if (err instanceof KeycloakAuthzError) {
    res.status(502).json({ error: "authz_unavailable", message: err.message, keycloak: err.body });
    return;
  }
  res.status(500).json({ error: "internal_error" });
});

app.listen(port, () => {
  console.log(`authz-server listening on port ${port}`);
  console.log(`Decisions from ${authz.tokenEndpoint} (resource server ${resourceServer})`);
});
