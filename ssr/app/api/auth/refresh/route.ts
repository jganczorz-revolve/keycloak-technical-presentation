import { NextRequest, NextResponse } from "next/server";
import { getOidcClient } from "@/lib/keycloak";
import {
  getAccessTokenSession,
  getRefreshTokenSession,
  accessTokenCookieOptions,
} from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const appUrl = process.env.APP_URL ?? "http://localhost:3001";
  const rtSession = await getRefreshTokenSession();

  if (!rtSession.refreshToken) {
    return NextResponse.redirect(new URL("/api/auth/login", appUrl));
  }

  try {
    const client = await getOidcClient();
    const tokenSet = await client.refresh(rtSession.refreshToken);

    const payload = JSON.parse(
      Buffer.from(tokenSet.access_token!.split(".")[1], "base64url").toString("utf-8")
    ) as Record<string, unknown>;

    const roles =
      (payload["realm_access"] as { roles?: string[] })?.roles?.filter(
        (r) => !r.startsWith("default-roles") && r !== "offline_access" && r !== "uma_authorization"
      ) ?? [];

    // Write new access_token cookie — expires with the new token
    const atSession = await getAccessTokenSession();
    atSession.accessToken = tokenSet.access_token!;
    atSession.idToken = tokenSet.id_token ?? atSession.idToken;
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

    // Update refresh_token if Keycloak issued a rotated token
    if (tokenSet.refresh_token) {
      rtSession.refreshToken = tokenSet.refresh_token;
      await rtSession.save();
    }

    const next = request.nextUrl.searchParams.get("next") ?? "/";
    return NextResponse.redirect(new URL(next, appUrl));
  } catch {
    const atSession = await getAccessTokenSession();
    atSession.destroy();
    rtSession.destroy();
    return NextResponse.redirect(new URL("/api/auth/login", appUrl));
  }
}
