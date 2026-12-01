import { getAccessTokenSession } from "@/lib/session";
import { ACCOUNT_URL } from "@/lib/keycloak";
import Link from "next/link";

export default async function Home() {
  const session = await getAccessTokenSession();

  return (
    <main>
      <h1>OAuth2 Demo — SSR</h1>
      <p>Authorization Code flow (confidential client, server-side session)</p>
      {session.user ? (
        <>
          <p>Welcome, {session.user.email}</p>
          <p>
            <Link href="/profile">View token claims</Link>
          </p>
          <p>
            <Link href="/users">Trace propagation demo (SSR → Express)</Link>
          </p>
          <p>
            {/* External Keycloak page, so a plain <a> rather than next/link */}
            <a href={ACCOUNT_URL}>Manage account</a> (Keycloak Account Console)
          </p>
          <p>
            {/* Plain <a>: a <Link> first fetches the route as an RSC request (which already
                runs the logout and drops the id_token), then navigates again without
                id_token_hint, so Keycloak shows a "Do you want to log out?" page. */}
            <a href="/api/auth/logout">Log out</a>
          </p>
        </>
      ) : (
        <p>
          <Link href="/api/auth/login" prefetch={false}>
            Log in
          </Link>
        </p>
      )}
    </main>
  );
}
