import { useAuth } from "react-oidc-context";
import { ACCOUNT_URL } from "../auth/AuthProvider";

export function Home() {
  const auth = useAuth();

  if (auth.isLoading) return <p>Loading...</p>;

  if (auth.error) return <p>Error: {auth.error.message}</p>;

  if (!auth.isAuthenticated) {
    return (
      <div>
        <h1>OAuth2 Demo — PWA</h1>
        <p>Authorization Code + PKCE flow (public client)</p>
        <button onClick={() => void auth.signinRedirect()}>Log in</button>
      </div>
    );
  }

  return (
    <div>
      <h1>Welcome, {auth.user?.profile.email}</h1>
      <p>
        <a href="/profile">View token claims</a>
      </p>
      <p>
        <a href={ACCOUNT_URL}>Manage account</a> (Keycloak Account Console)
      </p>
      <button onClick={() => void auth.signoutRedirect()}>Log out</button>
    </div>
  );
}
