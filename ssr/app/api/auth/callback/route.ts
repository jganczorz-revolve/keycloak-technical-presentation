import { NextRequest, NextResponse } from "next/server";
import { getOidcClient } from "@/lib/keycloak";
import {
  getOidcStateSession,
  getAccessTokenSession,
  getRefreshTokenSession,
  accessTokenCookieOptions,
} from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const client = await getOidcClient();

  // Read PKCE state from temporary oidc_state cookie
  const oidcSession = await getOidcStateSession();
  const savedState = oidcSession.state;
  const codeVerifier = oidcSession.codeVerifier;
  const next = oidcSession.next ?? "/";

  const params = client.callbackParams(request.url);

  const tokenSet = await client.callback(
    `${process.env.APP_URL ?? "http://localhost:3001"}/api/auth/callback`,
    params,
    { state: savedState, code_verifier: codeVerifier },
  );

  // Decode access token for user info
  const payload = JSON.parse(
    Buffer.from(tokenSet.access_token!.split(".")[1], "base64url").toString("utf-8")
  ) as Record<string, unknown>;

  const roles =
    (payload["realm_access"] as { roles?: string[] })?.roles?.filter(
      (r) => !r.startsWith("default-roles") && r !== "offline_access" && r !== "uma_authorization"
    ) ?? [];

  // Write access_token cookie — expires with the token
  const atSession = await getAccessTokenSession();
  atSession.accessToken = tokenSet.access_token!;
  atSession.idToken = tokenSet.id_token!;
  atSession.expiresAt = tokenSet.expires_at!;
  atSession.user = {
    sub: payload["sub"] as string,
    email: payload["email"] as string,
    name: (payload["name"] as string) ?? (payload["preferred_username"] as string),
    roles,
  };
  atSession.updateConfig({
    ...accessTokenCookieOptions,
    cookieOptions: {
      ...accessTokenCookieOptions.cookieOptions,
      maxAge: tokenSet.expires_in ?? 300,
    },
  });
  await atSession.save();

  // Write refresh_token cookie — session cookie (cleared on browser close)
  const rtSession = await getRefreshTokenSession();
  rtSession.refreshToken = tokenSet.refresh_token!;
  await rtSession.save();

  // Destroy the temporary oidc_state cookie
  oidcSession.destroy();

  const appUrl = process.env.APP_URL ?? "http://localhost:3001";
  return NextResponse.redirect(new URL(next, appUrl));
}
