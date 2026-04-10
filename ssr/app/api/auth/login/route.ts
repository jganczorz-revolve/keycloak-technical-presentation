import { NextRequest, NextResponse } from "next/server";
import { generators } from "openid-client";
import { getOidcClient } from "@/lib/keycloak";
import { getOidcStateSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const client = await getOidcClient();

  const state = generators.state();
  const codeVerifier = generators.codeVerifier();
  const codeChallenge = generators.codeChallenge(codeVerifier);

  // Store state + PKCE verifier (and optional post-login redirect) in temporary oidc_state cookie
  const oidcSession = await getOidcStateSession();
  oidcSession.state = state;
  oidcSession.codeVerifier = codeVerifier;
  oidcSession.next = request.nextUrl.searchParams.get("next") ?? undefined;
  await oidcSession.save();

  const authUrl = client.authorizationUrl({
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });

  return NextResponse.redirect(authUrl);
}
