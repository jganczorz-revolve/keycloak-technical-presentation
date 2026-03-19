import { useAuth } from "react-oidc-context";

export function Profile() {
  const auth = useAuth();

  if (!auth.isAuthenticated) {
    return <p>Not authenticated. <a href="/">Go home</a></p>;
  }

  const profile = auth.user!.profile;
  const token = auth.user!.access_token;

  // Decode access token payload to show claims
  let claims: Record<string, unknown> = {};
  try {
    claims = JSON.parse(atob(token.split(".")[1]));
  } catch {
    // ignore
  }

  const realmRoles = (claims["realm_access"] as { roles?: string[] })?.roles ?? [];
  const expiresAt = auth.user!.expires_at
    ? new Date(auth.user!.expires_at * 1000).toLocaleTimeString()
    : "unknown";

  return (
    <div>
      <h1>Token Claims</h1>
      <table>
        <tbody>
          <tr><td><strong>sub</strong></td><td>{profile.sub}</td></tr>
          <tr><td><strong>email</strong></td><td>{profile.email}</td></tr>
          <tr><td><strong>name</strong></td><td>{profile.name}</td></tr>
          <tr><td><strong>realm roles</strong></td><td>{realmRoles.join(", ") || "—"}</td></tr>
          <tr><td><strong>expires at</strong></td><td>{expiresAt}</td></tr>
        </tbody>
      </table>
      <details style={{ marginTop: "1rem" }}>
        <summary>Raw access token payload</summary>
        <pre style={{ fontSize: "0.8rem", overflowX: "auto" }}>
          {JSON.stringify(claims, null, 2)}
        </pre>
      </details>
      <p><a href="/">Back</a></p>
    </div>
  );
}
