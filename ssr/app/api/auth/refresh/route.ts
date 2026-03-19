import { NextRequest, NextResponse } from "next/server";
import { getOidcClient } from "@/lib/keycloak";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const appUrl = process.env.APP_URL ?? "http://localhost:3001";
  const session = await getSession();

  if (!session.refreshToken) {
    return NextResponse.redirect(new URL("/api/auth/login", appUrl));
  }

  try {
    const client = await getOidcClient();
    const tokenSet = await client.refresh(session.refreshToken);

    const payload = JSON.parse(
      Buffer.from(tokenSet.access_token!.split(".")[1], "base64url").toString("utf-8")
    ) as Record<string, unknown>;

    const roles =
      (payload["realm_access"] as { roles?: string[] })?.roles?.filter(
        (r) => !r.startsWith("default-roles") && r !== "offline_access" && r !== "uma_authorization"
      ) ?? [];

    session.accessToken = tokenSet.access_token!;
    session.refreshToken = tokenSet.refresh_token ?? session.refreshToken;
    session.idToken = tokenSet.id_token ?? session.idToken;
    session.expiresAt = tokenSet.expires_at!;
    session.user = {
      sub: payload["sub"] as string,
      email: payload["email"] as string,
      name: (payload["name"] as string) ?? (payload["preferred_username"] as string),
      roles,
    };

    await session.save();

    const next = request.nextUrl.searchParams.get("next") ?? "/";
    return NextResponse.redirect(new URL(next, appUrl));
  } catch {
    session.destroy();
    return NextResponse.redirect(new URL("/api/auth/login", appUrl));
  }
}
