import Link from "next/link";

export default function LoggedOut() {
  return (
    <main>
      <h1>Logged out</h1>
      <p><Link href="/api/auth/login">Log in again</Link></p>
    </main>
  );
}
