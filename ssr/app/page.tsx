import { getAccessTokenSession } from "@/lib/session";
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
            <Link href="/api/auth/logout" prefetch={false}>
              Log out
            </Link>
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
