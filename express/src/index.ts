// Tracing must be initialized before any other imports
import "./telemetry/tracing";

import express from "express";
import { ServiceAccountClient } from "./auth/ServiceAccountClient";
import { IntrospectionValidator } from "./auth/IntrospectionValidator";
import { JwksTokenVerifier } from "./auth/JwksTokenVerifier";
import { createProtectedRouter } from "./routes/protected";

const app = express();
const port = process.env.PORT ?? 3000;

const keycloakUrl = process.env.KEYCLOAK_INTERNAL_URL!;
// Callers obtain tokens from the browser-facing URL, so that's the issuer we expect.
const keycloakPublicUrl = process.env.KEYCLOAK_PUBLIC_URL ?? keycloakUrl;
const realm = process.env.KEYCLOAK_REALM!;
const clientId = process.env.KEYCLOAK_CLIENT_ID!;
const clientSecret = process.env.KEYCLOAK_CLIENT_SECRET!;

const internalRealmUrl = `${keycloakUrl}/realms/${realm}`;
const publicIssuer = `${keycloakPublicUrl}/realms/${realm}`;

// Express's own identity (client_credentials), used for the Admin REST API calls.
const serviceAccountClient = new ServiceAccountClient(internalRealmUrl, clientId, clientSecret);

// Two ways to validate a caller's access token.
const introspection = new IntrospectionValidator(internalRealmUrl, keycloakPublicUrl, clientId, clientSecret);
const jwks = new JwksTokenVerifier(internalRealmUrl, publicIssuer);

app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/protected", createProtectedRouter(serviceAccountClient, introspection, jwks));

app.listen(port, () => {
  console.log(`Express service listening on port ${port}`);
  console.log(`Keycloak: ${internalRealmUrl} (expected issuer ${publicIssuer})`);
  console.log(`Client ID: ${clientId}`);
});
