import { NextRequest, NextResponse } from "next/server";
import { getOidcClient } from "@/lib/keycloak";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const client = await getOidcClient();
  const session = await getSession();

  // @ts-expect-error — temporary PKCE fields
  const savedState: string = session.oidcState;
  // @ts-expect-error
  const codeVerifier: string = session.codeVerifier;

  const params = client.callbackParams(request.url);

  // Pass ISSUER_URL explicitly — JWT iss is the public URL but we discovered via internal URL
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

  session.accessToken = tokenSet.access_token!;
  session.refreshToken = tokenSet.refresh_token!;
  session.idToken = tokenSet.id_token!;
  session.expiresAt = tokenSet.expires_at!;
  session.user = {
    sub: payload["sub"] as string,
    email: payload["email"] as string,
    name: (payload["name"] as string) ?? (payload["preferred_username"] as string),
    roles,
  };

  // Clear temporary PKCE fields
  // @ts-expect-error
  session.oidcState = undefined;
  // @ts-expect-error
  session.codeVerifier = undefined;

  await session.save();

  const appUrl = process.env.APP_URL ?? "http://localhost:3001";
  return NextResponse.redirect(new URL("/", appUrl));
}
