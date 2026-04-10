import { getAccessTokenSession } from "@/lib/session";
import Link from "next/link";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

interface KeycloakUser {
  id: string;
  username: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  enabled: boolean;
}

export default async function Users() {
  const session = await getAccessTokenSession();

  if (!session.user) {
    redirect("/api/auth/login");
  }

  // Server-side fetch to Express — auto-instrumentations-node injects W3C
  // traceparent header automatically, producing a connected trace in Jaeger.
  let users: KeycloakUser[] = [];
  let fetchError: string | null = null;

  try {
    const res = await fetch(`${process.env.EXPRESS_URL}/protected/users`, {
      cache: "no-store",
    });
    if (!res.ok) {
      fetchError = `Express returned ${res.status}`;
    } else {
      users = await res.json();
    }
  } catch (e) {
    fetchError = e instanceof Error ? e.message : "Fetch failed";
  }

  return (
    <main>
      <h1>Trace Propagation Demo</h1>
      <p>
        This page fetches realm users from the Express service (Client
        Credentials flow). The outgoing HTTP request carries a W3C{" "}
        <code>traceparent</code> header — check Jaeger for a connected SSR →
        Express trace.
      </p>
      {fetchError ? (
        <p style={{ color: "red" }}>Error: {fetchError}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Username</th>
              <th>Email</th>
              <th>Name</th>
              <th>Enabled</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.username}</td>
                <td>{u.email ?? "—"}</td>
                <td>
                  {[u.firstName, u.lastName].filter(Boolean).join(" ") || "—"}
                </td>
                <td>{u.enabled ? "yes" : "no"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p>
        <Link href="/">Back</Link>
      </p>
    </main>
  );
}
