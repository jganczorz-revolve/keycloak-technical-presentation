import { NextFunction, Request, Response } from "express";
import { bearerToken, unauthorized } from "../auth/bearer";
import { ProtectionApi, RecordScope } from "../auth/ProtectionApi";
import { Caller, TokenIntrospector } from "../auth/TokenIntrospector";
import { HealthRecord, findRecord } from "../store";

/** Needs a valid token (access token or RPT); puts the caller in res.locals.caller. */
export function requireCaller(introspector: TokenIntrospector) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const token = bearerToken(req);
    if (!token) {
      unauthorized(res, { error: "unauthorized", message: "Missing Authorization: Bearer token" }, false);
      return;
    }
    try {
      const caller = await introspector.introspect(token);
      if (!caller) {
        unauthorized(res, { error: "invalid_token", message: "Keycloak reports the token as inactive" }, true);
        return;
      }
      res.locals.caller = caller;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * UMA guard for `/api/records/:id`, used after `requireCaller`.
 *
 *   unknown record                          → 404 (ids are random, so a 404/401 difference reveals little)
 *   caller owns the record                  → next()   (X-Uma-Step: owner)
 *   token is an RPT with resource#scope     → next()   (X-Uma-Step: rpt)
 *   otherwise                               → 401 + permission ticket (X-Uma-Step: ticket)
 *
 *     WWW-Authenticate: UMA realm="uma-api", as_uri="http://localhost:8080/realms/uma", ticket="…"
 *
 * The client exchanges the ticket at the token endpoint (the "as_uri"). Keycloak issues an RPT
 * only if the owner has granted the scope; otherwise it records an access request for the owner.
 *
 * Keycloak does not grant owners access to their own resources (the UMA grant answers
 * not_authorized for them), so the owner check is the app's.
 */
export function umaProtect(protection: ProtectionApi, asUri: string, scope: RecordScope) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const record = findRecord(req.params.id);
    if (!record) {
      res.status(404).json({ error: "not_found", message: `No record ${req.params.id}` });
      return;
    }
    const caller = res.locals.caller as Caller;
    res.locals.record = record;

    if (caller.sub === record.ownerId) {
      res.set("X-Uma-Step", "owner");
      next();
      return;
    }

    if (rptGrants(caller, record, scope)) {
      res.set("X-Uma-Step", "rpt");
      next();
      return;
    }

    try {
      const ticket = await protection.createTicket(record.resourceId, [scope]);
      res
        .status(401)
        .set("X-Uma-Step", "ticket")
        .set("WWW-Authenticate", `UMA realm="uma-api", as_uri="${asUri}", ticket="${ticket}"`)
        .json({
          error: "uma_ticket",
          message: `You need ${scope} on "${record.title}". Exchange the ticket at the token endpoint for an RPT.`,
          required: `${record.resourceId}#${scope}`,
          // Whoever holds the link learns what they are asking for (and from whom), nothing more.
          record: { id: record.id, resourceId: record.resourceId, title: record.title, owner: record.ownerName },
          asUri,
          ticket,
          rpt: caller.permissions !== null,
        });
    } catch (err) {
      next(err);
    }
  };
}

function rptGrants(caller: Caller, record: HealthRecord, scope: RecordScope): boolean {
  return (caller.permissions ?? []).some((p) => p.rsid === record.resourceId && (p.scopes ?? []).includes(scope));
}
