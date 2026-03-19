// Tracing must be initialized before any other imports
import "./telemetry/tracing";

import express from "express";
import { ServiceAccountClient } from "./auth/ServiceAccountClient";
import { createProtectedRouter } from "./routes/protected";

const app = express();
const port = process.env.PORT ?? 3000;

const keycloakUrl = process.env.KEYCLOAK_INTERNAL_URL!;
const realm = process.env.KEYCLOAK_REALM!;
const clientId = process.env.KEYCLOAK_CLIENT_ID!;
const clientSecret = process.env.KEYCLOAK_CLIENT_SECRET!;

const serviceAccountClient = new ServiceAccountClient(
  `${keycloakUrl}/realms/${realm}`,
  clientId,
  clientSecret
);

app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/protected", createProtectedRouter(serviceAccountClient));

app.listen(port, () => {
  console.log(`Express service listening on port ${port}`);
  console.log(`Keycloak: ${keycloakUrl}/realms/${realm}`);
  console.log(`Client ID: ${clientId}`);
});
