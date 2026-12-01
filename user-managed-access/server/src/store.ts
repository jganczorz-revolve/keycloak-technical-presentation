import { randomUUID } from "node:crypto";
import { KeycloakResource, ProtectionApi } from "./auth/ProtectionApi";

/**
 * Health records. The record's content lives here, in the app (in memory, for the demo). Keycloak
 * holds only the resource that represents it: name, owner, scopes and who it is shared with.
 */
export interface HealthRecord {
  id: string;
  /** Keycloak resource id (`_id` from the Protection API) */
  resourceId: string;
  ownerId: string;
  ownerName: string;
  title: string;
  entries: string[];
  notes: { by: string; text: string; at: string }[];
  /** false when the record was rebuilt from Keycloak after a restart and its content is gone */
  contentAvailable: boolean;
}

const records = new Map<string, HealthRecord>();

// Fictional demo data, owned by the users from realms/uma-realm.json. Ids are random-looking like
// the ones createRecord() makes: a record link is what an owner hands out, so it must not be guessable.
const SEED = [
  {
    id: "3f9c1a7e",
    owner: "alice@demo.com",
    title: "Blood test results 2026",
    entries: ["Haemoglobin 13.8 g/dL (normal)", "LDL cholesterol 3.1 mmol/L (borderline)", "Fasting glucose 5.2 mmol/L (normal)"],
  },
  {
    id: "b72d4e19",
    owner: "alice@demo.com",
    title: "Vaccination record",
    entries: ["Tetanus booster, March 2024", "Influenza, October 2026", "Hepatitis B, course complete"],
  },
  {
    id: "e5a0c83d",
    owner: "bob@demo.com",
    title: "Bob's allergy list",
    entries: ["Penicillin: skin rash", "Birch pollen: seasonal"],
  },
];

export function allRecords(): HealthRecord[] {
  return [...records.values()];
}

export function findRecord(id: string): HealthRecord | undefined {
  return records.get(id);
}

function recordIdFromUri(resource: KeycloakResource): string | undefined {
  return resource.uris?.map((u) => /^\/api\/records\/([^/]+)$/.exec(u)?.[1]).find(Boolean);
}

/**
 * Brings the store in line with Keycloak at startup:
 *  - the seeded records are registered in Keycloak if they aren't yet (idempotent);
 *  - records created later (Carol's) survive in Keycloak across a server restart, but their
 *    content was in memory, so they come back as titles only.
 */
export async function syncWithKeycloak(protection: ProtectionApi) {
  const existing = await protection.listResources();
  const byRecordId = new Map(existing.map((r) => [recordIdFromUri(r), r]));

  for (const seed of SEED) {
    const resource =
      byRecordId.get(seed.id) ??
      existing.find((r) => r.name === seed.title && r.owner.name === seed.owner) ??
      (await protection.createResource({ name: seed.title, displayName: seed.title, owner: seed.owner, uri: `/api/records/${seed.id}` }));
    records.set(seed.id, {
      id: seed.id,
      resourceId: resource._id,
      ownerId: resource.owner.id,
      ownerName: resource.owner.name ?? seed.owner,
      title: seed.title,
      entries: seed.entries,
      notes: [],
      contentAvailable: true,
    });
  }

  for (const resource of existing) {
    const id = recordIdFromUri(resource);
    const claimedBySeed = allRecords().some((r) => r.resourceId === resource._id);
    if (!id || records.has(id) || claimedBySeed) continue;
    records.set(id, {
      id,
      resourceId: resource._id,
      ownerId: resource.owner.id,
      ownerName: resource.owner.name ?? resource.owner.id,
      title: resource.displayName ?? resource.name,
      entries: [],
      notes: [],
      contentAvailable: false,
    });
  }
}

/** A new record owned by the caller: the content goes in the store, the resource in Keycloak. */
export async function createRecord(
  protection: ProtectionApi,
  owner: { id: string; name: string },
  title: string,
  entries: string[],
): Promise<HealthRecord> {
  const id = randomUUID().slice(0, 8);
  const resource = await protection.createResource({ name: title, displayName: title, owner: owner.id, uri: `/api/records/${id}` });
  const record: HealthRecord = {
    id,
    resourceId: resource._id,
    ownerId: owner.id,
    ownerName: owner.name,
    title,
    entries,
    notes: [],
    contentAvailable: true,
  };
  records.set(id, record);
  return record;
}
