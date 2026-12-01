import { bearer, http } from "./http";

/**
 * Records API (same origin: nginx / the Vite dev proxy forwards /api to uma-server).
 * GET /api/records lists only my records and the ones I hold a permission ticket for.
 */

/** What a record link + the 401 tell a requesting party: which record, whose. */
export interface RecordRef {
  id: string;
  title?: string;
  owner?: string;
}

export interface RecordSummary extends RecordRef {
  resourceId: string;
  title: string;
  owner: string;
  mine: boolean;
  /** Someone else's record: scopes the owner granted me / I'm still waiting for (my permission tickets). */
  granted?: string[];
  pending?: string[];
}

export interface RecordDetail extends RecordSummary {
  access: "owner" | "rpt";
  entries: string[];
  notes: { by: string; text: string; at: string }[];
  contentAvailable: boolean;
}

export async function listRecords(token: string): Promise<RecordSummary[]> {
  const res = await http<{ records: RecordSummary[] }>("/api/records", { headers: bearer(token) });
  if (res.status !== 200) throw new Error(`GET /api/records → ${res.status}`);
  return res.body.records;
}

export async function createRecord(token: string, title: string, entries: string[]) {
  const res = await http<{ created?: RecordSummary; message?: string }>("/api/records", {
    method: "POST",
    headers: bearer(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ title, entries }),
  });
  if (res.status !== 201) throw new Error(res.body?.message ?? `POST /api/records → ${res.status}`);
  return res.body.created!;
}

export const recordPath = (id: string) => `/api/records/${id}`;
export const notesPath = (id: string) => `/api/records/${id}/notes`;

/** A shareable link to a record; the id is random, so only people the owner gives it to can ask. */
export const recordLink = (id: string) => `${window.location.origin}/?record=${id}`;

/** Accepts a full link (…?record=<id>, …/records/<id>) or a bare id. */
export function parseRecordLink(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  try {
    const url = new URL(t);
    return url.searchParams.get("record") ?? url.pathname.split("/").filter(Boolean).pop() ?? null;
  } catch {
    return /^[\w-]+$/.test(t) ? t : null;
  }
}
