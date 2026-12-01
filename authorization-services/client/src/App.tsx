import { useEffect, useState } from "react";
import { useAuth } from "react-oidc-context";
import { ALL_PERMISSIONS, ENDPOINTS, call, fetchPermissions, type CallResult, type Endpoint } from "./api";

const TEST_USERS = [
  { email: "viewer@demo.com", role: "viewer", grants: "user:read" },
  { email: "editor@demo.com", role: "editor", grants: "user:read, user:write" },
  { email: "support@demo.com", role: "support", grants: "user:read, user:write, admin:read" },
  { email: "admin@demo.com", role: "administrator", grants: "admin:read, admin:write" },
];

const BUILT_IN_ROLES = /^(default-roles-|offline_access$|uma_authorization$)/;

function realmRoles(accessToken: string): string[] {
  try {
    const claims = JSON.parse(atob(accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return ((claims.realm_access?.roles ?? []) as string[]).filter((r) => !BUILT_IN_ROLES.test(r));
  } catch {
    return [];
  }
}

function StatusBadge({ result }: { result?: CallResult | "pending" }) {
  if (!result) return <span className="badge idle">not called</span>;
  if (result === "pending") return <span className="badge idle">…</span>;
  const kind = result.status < 300 ? "ok" : result.status === 403 ? "denied" : result.status === 401 ? "unauth" : "error";
  const label = { ok: "allowed", denied: "forbidden", unauth: "unauthorized", error: "error" }[kind];
  return (
    <span className={`badge ${kind}`}>
      {result.status} {label}
    </span>
  );
}

export function App() {
  const auth = useAuth();
  const token = auth.user?.access_token;
  const [results, setResults] = useState<Record<string, CallResult | "pending">>({});
  const [granted, setGranted] = useState<string[] | null>(null);
  const [grantError, setGrantError] = useState<string | null>(null);

  useEffect(() => {
    setResults({});
    setGranted(null);
    setGrantError(null);
    if (!token) return;
    fetchPermissions(token).then(setGranted, (e: Error) => setGrantError(e.message));
  }, [token]);

  async function run(endpoint: Endpoint) {
    setResults((r) => ({ ...r, [endpoint.id]: "pending" }));
    const result = await call(endpoint, token).catch((e: Error) => ({ status: 0, ms: 0, body: e.message }));
    setResults((r) => ({ ...r, [endpoint.id]: result }));
  }

  async function runAll() {
    for (const e of ENDPOINTS) await run(e);
  }

  if (auth.isLoading) return <p className="page">Loading…</p>;

  return (
    <>
      <header className="bar">
        <div className="brand">
          <strong>Authorization Services</strong> <span>realm authz · resource server authz-api</span>
        </div>
        {auth.isAuthenticated ? (
          <div className="who">
            <span data-testid="user-email">{auth.user?.profile.email}</span>
            <button className="ghost" onClick={() => void auth.signoutRedirect({ id_token_hint: auth.user?.id_token })}>
              Log out
            </button>
          </div>
        ) : (
          <button className="primary" onClick={() => void auth.signinRedirect()}>
            Log in
          </button>
        )}
      </header>

      <main className="page">
        {auth.error && <p className="error">Error: {auth.error.message}</p>}

        {auth.isAuthenticated && token ? (
          <section className="card identity">
            <div>
              <h2>Roles in the access token</h2>
              <p className="hint">Realm roles: who you are. The server never reads them.</p>
              <div className="chips">
                {realmRoles(token).map((r) => (
                  <span key={r} className="chip role">
                    {r}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <h2>Permissions granted by Keycloak</h2>
              <p className="hint">
                <code>GET /api/permissions</code> → UMA grant, <code>response_mode=permissions</code>. Not in the token.
              </p>
              <div className="chips" data-testid="granted">
                {grantError && <span className="error">{grantError}</span>}
                {granted === null && !grantError && <span className="hint">asking Keycloak…</span>}
                {granted &&
                  ALL_PERMISSIONS.map((p) => (
                    <span key={p} className={`chip ${granted.includes(p) ? "granted" : "missing"}`}>
                      {granted.includes(p) ? "✓" : "✕"} {p}
                    </span>
                  ))}
              </div>
            </div>
          </section>
        ) : (
          <section className="card">
            <h2>Log in as one of the test users</h2>
            <p className="hint">
              Password <code>password</code>. Each user has one realm role; Keycloak policies turn the role into permissions.
            </p>
            <table className="users">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Realm role</th>
                  <th>Keycloak grants</th>
                </tr>
              </thead>
              <tbody>
                {TEST_USERS.map((u) => (
                  <tr key={u.email}>
                    <td>
                      <code>{u.email}</code>
                    </td>
                    <td>{u.role}</td>
                    <td>{u.grants}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <section className="card">
          <div className="card-head">
            <div>
              <h2>Endpoints</h2>
              <p className="hint">
                The server asks Keycloak for <code>resource#scope</code> on every protected call (<code>response_mode=decision</code>).
              </p>
            </div>
            <button className="primary" onClick={() => void runAll()} data-testid="call-all">
              Call all
            </button>
          </div>
          <table className="endpoints">
            <thead>
              <tr>
                <th>Endpoint</th>
                <th>Requires</th>
                <th></th>
                <th>Result</th>
                <th>Response</th>
              </tr>
            </thead>
            <tbody>
              {ENDPOINTS.map((e) => {
                const r = results[e.id];
                return (
                  <tr key={e.id} data-testid={`row-${e.id}`}>
                    <td>
                      <span className={`group ${e.group.toLowerCase()}`}>{e.group}</span>
                      <code className="method">{e.method}</code> <code>{e.path}</code>
                    </td>
                    <td>{e.required ? <code>{e.required}</code> : <span className="hint">nothing</span>}</td>
                    <td>
                      <button className="small" onClick={() => void run(e)}>
                        Call
                      </button>
                    </td>
                    <td className="result">
                      <StatusBadge result={r} />
                      {r && r !== "pending" && (
                        <div className="timing">
                          {r.ms} ms{r.decisionMs ? ` · Keycloak decision ${r.decisionMs} ms` : ""}
                        </div>
                      )}
                    </td>
                    <td>{r && r !== "pending" && <pre>{JSON.stringify(r.body, null, 2)}</pre>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </main>
    </>
  );
}
