import { getAccessTokenSession } from "@/lib/session";
import Link from "next/link";
import { redirect } from "next/navigation";

export default async function Profile() {
  const session = await getAccessTokenSession();

  if (!session.user) {
    redirect("/api/auth/login");
  }

  const expiresAt = session.expiresAt
    ? new Date(session.expiresAt * 1000).toLocaleTimeString()
    : "unknown";

  // Decode full access token payload for display
  let claims: Record<string, unknown> = {};
  try {
    claims = JSON.parse(
      Buffer.from(session.accessToken.split(".")[1], "base64url").toString("utf-8")
    );
  } catch {
    // ignore
  }

  return (
    <main>
      <h1>Token Claims</h1>
      <table>
        <tbody>
          <tr><td><strong>sub</strong></td><td>{session.user.sub}</td></tr>
          <tr><td><strong>email</strong></td><td>{session.user.email}</td></tr>
          <tr><td><strong>name</strong></td><td>{session.user.name}</td></tr>
          <tr><td><strong>roles</strong></td><td>{session.user.roles.join(", ") || "—"}</td></tr>
          <tr><td><strong>expires at</strong></td><td>{expiresAt}</td></tr>
        </tbody>
      </table>
      <details style={{ marginTop: "1rem" }}>
        <summary>Raw access token payload</summary>
        <pre style={{ fontSize: "0.8rem", overflowX: "auto" }}>
          {JSON.stringify(claims, null, 2)}
        </pre>
      </details>
      <p><Link href="/">Back</Link></p>
    </main>
  );
}
