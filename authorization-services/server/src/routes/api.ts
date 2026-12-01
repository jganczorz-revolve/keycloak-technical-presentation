import { Router } from "express";
import { bearerToken, unauthorized } from "../auth/bearer";
import { KeycloakAuthz } from "../auth/KeycloakAuthz";
import { requirePermission } from "../middleware/requirePermission";

/** Who made the request, for the demo responses (the token was already checked by Keycloak). */
function caller(token: string | null): string | undefined {
  if (!token) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return payload.email ?? payload.preferred_username;
  } catch {
    return undefined;
  }
}

// In-memory data, so a successful write is visible on the next read.
const notes: { id: number; text: string; author: string }[] = [
  { id: 1, text: "Welcome to the user API", author: "system" },
];
let settings: Record<string, unknown> = { maintenanceMode: false, maxUploadMb: 10 };

export function createApiRouter(authz: KeycloakAuthz) {
  const router = Router();
  const can = (resource: string, scope: string) => requirePermission(authz, resource, scope);

  // ── Public: no token, no Keycloak call ─────────────────────────────────────
  router.get("/public/info", (_req, res) => {
    res.json({ endpoint: "GET /api/public/info", required: null, message: "Anyone can read this", time: new Date().toISOString() });
  });

  // ── User API: resource "user" ──────────────────────────────────────────────
  router.get("/user/notes", can("user", "read"), (req, res) => {
    res.json({ endpoint: "GET /api/user/notes", required: "user:read", caller: caller(bearerToken(req)), decisionMs: res.locals.authz.decisionMs, notes });
  });

  router.post("/user/notes", can("user", "write"), (req, res) => {
    const author = caller(bearerToken(req)) ?? "unknown";
    const note = { id: notes.length + 1, text: String(req.body?.text ?? "New note"), author };
    notes.push(note);
    res.status(201).json({ endpoint: "POST /api/user/notes", required: "user:write", caller: author, decisionMs: res.locals.authz.decisionMs, created: note });
  });

  // ── Admin API: resource "admin" ────────────────────────────────────────────
  router.get("/admin/settings", can("admin", "read"), (req, res) => {
    res.json({ endpoint: "GET /api/admin/settings", required: "admin:read", caller: caller(bearerToken(req)), decisionMs: res.locals.authz.decisionMs, settings });
  });

  router.put("/admin/settings", can("admin", "write"), (req, res) => {
    settings = { ...settings, ...(req.body ?? {}) };
    res.json({ endpoint: "PUT /api/admin/settings", required: "admin:write", caller: caller(bearerToken(req)), decisionMs: res.locals.authz.decisionMs, settings });
  });

  // ── What does Keycloak grant this caller? (drives the UI) ──────────────────
  router.get("/permissions", async (req, res, next) => {
    const token = bearerToken(req);
    if (!token) {
      unauthorized(res, { error: "unauthorized", message: "Missing Authorization: Bearer token" }, false);
      return;
    }
    try {
      const granted = await authz.permissions(token);
      if (granted === "invalid_token") {
        unauthorized(res, { error: "invalid_token", message: "Keycloak rejected the token" }, true);
        return;
      }
      res.json({
        resourceServer: authz.resourceServer,
        caller: caller(token),
        permissions: granted.flatMap((p) => (p.scopes ?? []).map((s) => `${p.rsname}:${s}`)).sort(),
        raw: granted,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
