import { NextResponse } from "next/server";
import { getOidcClient } from "@/lib/keycloak";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  const idToken = session.idToken;

  session.destroy();

  const client = await getOidcClient();
  const endSessionUrl = client.endSessionUrl({
    id_token_hint: idToken,
    post_logout_redirect_uri: `${process.env.APP_URL ?? "http://localhost:3001"}/`,
  });

  return NextResponse.redirect(endSessionUrl);
}
