// Tracing must be initialized before any other imports
import "./telemetry/tracing";

import express, { NextFunction, Request, Response } from "express";
import { KeycloakConfig, KeycloakError, realmUrl } from "./auth/keycloak";
import { ProtectionApi } from "./auth/ProtectionApi";
import { TokenIntrospector } from "./auth/TokenIntrospector";
import { createApiRouter } from "./routes/api";
import { syncWithKeycloak } from "./store";

const port = process.env.PORT ?? 3000;

const cfg: KeycloakConfig = {
  internalUrl: process.env.KEYCLOAK_INTERNAL_URL!,
  // Callers get their tokens from the browser-facing URL, so that's the issuer Keycloak must accept.
  publicUrl: process.env.KEYCLOAK_PUBLIC_URL ?? process.env.KEYCLOAK_INTERNAL_URL!,
  realm: process.env.KEYCLOAK_REALM ?? "uma",
  clientId: process.env.RESOURCE_SERVER_CLIENT_ID ?? "uma-api",
  clientSecret: process.env.RESOURCE_SERVER_CLIENT_SECRET!,
};

const protection = new ProtectionApi(cfg);
const introspector = new TokenIntrospector(cfg);
// The authorization server the client must take the ticket to (the `as_uri` in the 401).
const asUri = realmUrl(cfg, "public");

const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api", createApiRouter(protection, introspector, asUri));

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  if (err instanceof KeycloakError) {
    res.status(502).json({ error: "keycloak_error", message: err.message, keycloak: err.body });
    return;
  }
  res.status(500).json({ error: "internal_error" });
});

/** Registers the seeded records in Keycloak; retries while Keycloak is still starting. */
async function sync(attempt = 1): Promise<void> {
  try {
    await syncWithKeycloak(protection);
    console.log("Records registered in Keycloak (Protection API)");
  } catch (err) {
    if (attempt >= 30) throw err;
    console.warn(`Keycloak not ready (${(err as Error).message}), retrying in 5 s…`);
    await new Promise((r) => setTimeout(r, 5000));
    return sync(attempt + 1);
  }
}

sync().then(() => {
  app.listen(port, () => {
    console.log(`uma-server listening on port ${port}`);
    console.log(`Resource server ${cfg.clientId} in realm ${cfg.realm}; tickets point to ${asUri}`);
  });
});
