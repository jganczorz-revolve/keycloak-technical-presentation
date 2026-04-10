import { NextResponse } from "next/server";
import { getOidcClient } from "@/lib/keycloak";
import { getAccessTokenSession, getRefreshTokenSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const atSession = await getAccessTokenSession();
  const idToken = atSession.idToken;

  atSession.destroy();

  const rtSession = await getRefreshTokenSession();
  rtSession.destroy();

  const client = await getOidcClient();
  const endSessionUrl = client.endSessionUrl({
    id_token_hint: idToken,
    post_logout_redirect_uri: `${process.env.APP_URL ?? "http://localhost:3001"}/`,
  });

  return NextResponse.redirect(endSessionUrl);
}
