import { TOKEN_ENDPOINT } from "./auth";
import type { RecordRef } from "./api";
import { bearer, http, short, type HttpResult } from "./http";

/**
 * The client's side of UMA 2.0.
 *
 *  1. Call the API with the best token we have (the RPT if there is one, else the access token).
 *  2. 401 + `WWW-Authenticate: UMA … ticket="…"`: take the permission ticket to the
 *     authorization server (Keycloak's token endpoint, the `as_uri`):
 *        grant_type=urn:ietf:params:oauth:grant-type:uma-ticket
 *        ticket=<ticket>        [rpt=<current RPT>, so the new RPT keeps the old permissions]
 *        submit_request=false   (Keycloak's default is true: it would file a request right away;
 *                                the demo asks the user first)
 *     → 200 { access_token = RPT }    the owner granted it: retry the API call with the RPT
 *     → 403 not_authorized            not granted (or a request is still pending)
 *  3. "Request access" = the same exchange with submit_request=true → 403 request_submitted.
 *     The owner now sees the request (in the app or Account Console → Resources).
 */

export const UMA_GRANT = "urn:ietf:params:oauth:grant-type:uma-ticket";

export interface LogEntry {
  actor: "client → API" | "client → Keycloak";
  request: string;
  status: number;
  outcome: string;
  detail?: string;
}

export type Outcome<T> =
  | { kind: "ok"; status: number; body: T; via: string }
  | { kind: "denied"; ticket: string; record?: RecordRef }
  | { kind: "error"; status: number; body: unknown };

interface UmaTicketBody {
  error: string;
  ticket: string;
  record?: RecordRef;
  asUri: string;
  required: string;
}

export class UmaClient {
  constructor(
    private readonly accessToken: string,
    private rpt: string | null,
    private readonly onRpt: (rpt: string | null) => void,
    private readonly log: (entry: LogEntry) => void,
  ) {}

  private async api<T>(method: string, path: string, token: string, body?: unknown): Promise<HttpResult<T>> {
    const res = await http<T>(path, {
      method,
      headers: bearer(token, body !== undefined ? { "Content-Type": "application/json" } : {}),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const step = res.headers.get("X-Uma-Step");
    const which = token === this.rpt ? "RPT" : "access token";
    const outcome =
      res.status === 401 && step === "ticket"
        ? "401 UMA: permission ticket"
        : res.status < 300
          ? `${res.status} allowed (${step === "owner" ? "owner" : step === "rpt" ? "RPT permission" : "ok"})`
          : `${res.status}`;
    this.log({ actor: "client → API", request: `${method} ${path} with ${which}`, status: res.status, outcome, detail: step === "ticket" ? res.headers.get("WWW-Authenticate")?.slice(0, 120) + "…" : undefined });
    return res;
  }

  /** Exchanges a permission ticket at the token endpoint. Returns the RPT, or null when denied. */
  async exchange(ticket: string, submitRequest: boolean): Promise<{ rpt: string | null; error?: string }> {
    const form = new URLSearchParams({ grant_type: UMA_GRANT, ticket, submit_request: String(submitRequest) });
    if (this.rpt) form.set("rpt", this.rpt);
    const res = await http<{ access_token?: string; error?: string; error_description?: string }>(TOKEN_ENDPOINT, {
      method: "POST",
      headers: bearer(this.accessToken, { "Content-Type": "application/x-www-form-urlencoded" }),
      body: form,
    });
    const params = `uma-ticket, ticket=${short(ticket, 10)}${this.rpt ? ", rpt=…" : ""}, submit_request=${submitRequest}`;
    if (res.status === 200 && res.body.access_token) {
      this.log({ actor: "client → Keycloak", request: `POST /token (${params})`, status: 200, outcome: "200 RPT issued" });
      this.setRpt(res.body.access_token);
      return { rpt: res.body.access_token };
    }
    const error = res.body?.error_description ?? res.body?.error ?? String(res.status);
    this.log({ actor: "client → Keycloak", request: `POST /token (${params})`, status: res.status, outcome: `${res.status} ${error}` });
    return { rpt: null, error };
  }

  private setRpt(rpt: string | null) {
    this.rpt = rpt;
    this.onRpt(rpt);
  }

  /** Calls a UMA-protected endpoint, doing the ticket → RPT dance when needed. */
  async call<T>(method: string, path: string, body?: unknown): Promise<Outcome<T>> {
    let res = await this.api<T | UmaTicketBody>(method, path, this.rpt ?? this.accessToken, body);

    // An expired RPT: forget it and start again with the access token.
    if (res.status === 401 && this.rpt && (res.body as { error?: string })?.error === "invalid_token") {
      this.setRpt(null);
      res = await this.api<T | UmaTicketBody>(method, path, this.accessToken, body);
    }

    if (res.status === 401 && (res.body as UmaTicketBody)?.error === "uma_ticket") {
      const { ticket, record } = res.body as UmaTicketBody;
      const { rpt } = await this.exchange(ticket, false);
      if (!rpt) return { kind: "denied", ticket, record };
      res = await this.api<T | UmaTicketBody>(method, path, rpt, body);
    }

    if (res.status < 300) return { kind: "ok", status: res.status, body: res.body as T, via: res.headers.get("X-Uma-Step") ?? "" };
    if (res.status === 401 && (res.body as UmaTicketBody)?.error === "uma_ticket") {
      const { ticket, record } = res.body as UmaTicketBody;
      return { kind: "denied", ticket, record };
    }
    return { kind: "error", status: res.status, body: res.body };
  }

  /** "Request access": get a fresh ticket for the scope, then submit it as a request. */
  async requestAccess(method: string, path: string, body?: unknown): Promise<string | undefined> {
    const res = await this.api<UmaTicketBody>(method, path, this.accessToken, body);
    if (res.status !== 401 || res.body?.error !== "uma_ticket") return `unexpected ${res.status}`;
    const { error } = await this.exchange(res.body.ticket, true);
    return error;
  }
}
