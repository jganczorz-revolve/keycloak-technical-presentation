import { Router } from "express";
import { KeycloakError } from "../auth/keycloak";
import { ProtectionApi } from "../auth/ProtectionApi";
import { Caller, TokenIntrospector } from "../auth/TokenIntrospector";
import { requireCaller, umaProtect } from "../middleware/umaProtect";
import { HealthRecord, allRecords, createRecord } from "../store";

function summary(record: HealthRecord, caller: Caller) {
  return {
    id: record.id,
    resourceId: record.resourceId,
    title: record.title,
    owner: record.ownerName,
    mine: record.ownerId === caller.sub,
  };
}

export function createApiRouter(protection: ProtectionApi, introspector: TokenIntrospector, asUri: string) {
  const router = Router();
  const authenticated = requireCaller(introspector);

  // ── The records I may know about ─────────────────────────────────────────────────────────
  // The server holds a PAT and could list every resource on uma-api, so this endpoint must
  // filter: my own records, plus records I have a permission ticket for (granted = shared with
  // me, not granted = my pending request). Anything else stays invisible; to ask for a record,
  // its owner gives me a link (GET /api/records/:id answers 401 + ticket to whoever holds it).
  //
  // Keycloak's Account REST API has /account/resources/shared-with-me and /pending-requests for the
  // requester's view, but in 26.5.6 pending-requests fails with a NullPointerException once the
  // caller has a pending ticket. The Protection API query returns the same tickets, filtered to
  // the caller's own id.
  router.get("/records", authenticated, async (_req, res, next) => {
    const caller = res.locals.caller as Caller;
    try {
      const tickets = await protection.ticketsOfRequester(caller.sub);
      const access: Record<string, { granted: string[]; pending: string[] }> = {};
      for (const t of tickets) {
        const entry = (access[t.resource] ??= { granted: [], pending: [] });
        if (t.scopeName) (t.granted ? entry.granted : entry.pending).push(t.scopeName);
      }
      const records = allRecords()
        .filter((r) => r.ownerId === caller.sub || access[r.resourceId])
        .map((r) => ({ ...summary(r, caller), ...(r.ownerId === caller.sub ? {} : access[r.resourceId]) }));
      res.json({ caller: caller.email, records });
    } catch (err) {
      next(err);
    }
  });

  // ── A new record, owned by the caller (Carol after registering) ─────────────────────────
  router.post("/records", authenticated, async (req, res, next) => {
    const caller = res.locals.caller as Caller;
    const title = String(req.body?.title ?? "").trim();
    const entries = (Array.isArray(req.body?.entries) ? req.body.entries : []).map(String).filter(Boolean);
    if (!title) {
      res.status(400).json({ error: "invalid_request", message: "title is required" });
      return;
    }
    try {
      const record = await createRecord(protection, { id: caller.sub, name: caller.email ?? caller.username ?? caller.sub }, title, entries);
      res.status(201).json({ created: summary(record, caller), keycloakResource: record.resourceId });
    } catch (err) {
      if (err instanceof KeycloakError && err.status === 409) {
        res.status(409).json({ error: "conflict", message: `You already have a record called "${title}"` });
        return;
      }
      next(err);
    }
  });

  // ── Reading and writing a record: UMA-protected ─────────────────────────────────────────
  router.get("/records/:id", authenticated, umaProtect(protection, asUri, "read"), (_req, res) => {
    const caller = res.locals.caller as Caller;
    const record = res.locals.record as HealthRecord;
    res.json({
      access: res.get("X-Uma-Step"),
      ...summary(record, caller),
      entries: record.entries,
      notes: record.notes,
      contentAvailable: record.contentAvailable,
    });
  });

  router.post("/records/:id/notes", authenticated, umaProtect(protection, asUri, "write"), (req, res) => {
    const caller = res.locals.caller as Caller;
    const record = res.locals.record as HealthRecord;
    const note = { by: caller.email ?? caller.sub, text: String(req.body?.text ?? "").trim() || "(empty note)", at: new Date().toISOString() };
    record.notes.push(note);
    res.status(201).json({ access: res.get("X-Uma-Step"), record: record.id, added: note });
  });

  return router;
}
