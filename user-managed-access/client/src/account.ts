import { AUTHORITY } from "./auth";
import { bearer, http } from "./http";

/**
 * Keycloak Account REST API: the owner manages sharing with their OWN access token, exactly like
 * the Account Console's "Resources" page does. Keycloak checks that the caller owns the resource
 * (Bob changing Alice's record → 400 invalid_resource), so the resource server is not involved.
 *
 *   GET /realms/uma/account/resources/{id}/permissions             who has which scopes
 *   GET /realms/uma/account/resources/{id}/permissions/requests    pending requests
 *   PUT /realms/uma/account/resources/{id}/permissions             [{ username, scopes }] = the
 *        full set of scopes that user should have: add = approve/share, remove = deny/revoke
 *
 * (The requester-side endpoints `shared-with-me` and `pending-requests` exist too, but
 * `pending-requests` throws a NullPointerException in Keycloak 26.5.6 once the caller has a pending
 * ticket, so the app reads the requester's view from uma-server's GET /api/access instead.)
 *
 * `Accept: application/json` is required, otherwise Keycloak serves the Account Console HTML.
 */

const BASE = `${AUTHORITY}/account/resources`;

export interface UserPermission {
  username: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  scopes: string[];
}

async function get<T>(token: string, path: string): Promise<T> {
  const res = await http<T>(`${BASE}${path}`, { headers: bearer(token, { Accept: "application/json" }) });
  if (res.status !== 200) throw new Error(`GET /account/resources${path} → ${res.status}`);
  return res.body;
}

export const account = {
  permissions: (token: string, resourceId: string) => get<UserPermission[]>(token, `/${resourceId}/permissions`),
  requests: (token: string, resourceId: string) => get<UserPermission[]>(token, `/${resourceId}/permissions/requests`),

  /** Sets the scopes `username` has on the resource (adds approve, missing ones deny/revoke). */
  async setScopes(token: string, resourceId: string, username: string, scopes: string[]) {
    const res = await http(`${BASE}/${resourceId}/permissions`, {
      method: "PUT",
      headers: bearer(token, { Accept: "application/json", "Content-Type": "application/json" }),
      body: JSON.stringify([{ username, scopes }]),
    });
    if (res.status !== 204) throw new Error(`PUT …/permissions → ${res.status} ${JSON.stringify(res.body)}`);
  },
};

export const ACCOUNT_CONSOLE = `${AUTHORITY}/account/resources?referrer=uma-client&referrer_uri=${encodeURIComponent(window.location.origin + "/")}`;
