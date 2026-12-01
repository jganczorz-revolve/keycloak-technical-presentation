export interface Endpoint {
  id: string;
  group: "Public" | "User" | "Admin";
  method: "GET" | "POST" | "PUT";
  path: string;
  /** Keycloak permission the server asks for (resource:scope), null = public. */
  required: string | null;
  body?: unknown;
}

export const ENDPOINTS: Endpoint[] = [
  { id: "public", group: "Public", method: "GET", path: "/api/public/info", required: null },
  { id: "user-read", group: "User", method: "GET", path: "/api/user/notes", required: "user:read" },
  { id: "user-write", group: "User", method: "POST", path: "/api/user/notes", required: "user:write", body: { text: "Hello from the SPA" } },
  { id: "admin-read", group: "Admin", method: "GET", path: "/api/admin/settings", required: "admin:read" },
  { id: "admin-write", group: "Admin", method: "PUT", path: "/api/admin/settings", required: "admin:write", body: { maxUploadMb: 20 } },
];

export const ALL_PERMISSIONS = ["user:read", "user:write", "admin:read", "admin:write"];

export interface CallResult {
  status: number;
  ms: number;
  decisionMs?: string | null;
  body: unknown;
}

/** Calls the resource server (same origin: nginx / the Vite dev proxy forwards /api). */
export async function call(endpoint: Endpoint, token?: string): Promise<CallResult> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (endpoint.body !== undefined) headers["Content-Type"] = "application/json";

  const started = performance.now();
  const res = await fetch(endpoint.path, {
    method: endpoint.method,
    headers,
    body: endpoint.body !== undefined ? JSON.stringify(endpoint.body) : undefined,
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, ms: Math.round(performance.now() - started), decisionMs: res.headers.get("X-Authz-Decision-Ms"), body };
}

export async function fetchPermissions(token: string): Promise<string[]> {
  const res = await fetch("/api/permissions", { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`GET /api/permissions → ${res.status}`);
  return ((await res.json()) as { permissions: string[] }).permissions;
}
