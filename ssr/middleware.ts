import { NextResponse, type NextRequest } from "next/server";
import { getIronSession } from "iron-session";
import type { AccessTokenData, RefreshTokenData } from "./lib/session";
import { accessTokenCookieOptions, refreshTokenCookieOptions } from "./lib/session";

export async function middleware(request: NextRequest) {
  // Allow auth routes through without session check
  if (request.nextUrl.pathname.startsWith("/api/auth")) {
    return NextResponse.next();
  }

  const appUrl = process.env.APP_URL ?? "http://localhost:3001";
  const response = NextResponse.next();

  const atSession = await getIronSession<AccessTokenData>(
    request,
    response,
    accessTokenCookieOptions,
  );

  // No access token — check if refresh is possible
  if (!atSession.accessToken) {
    const rtSession = await getIronSession<RefreshTokenData>(
      request,
      response,
      refreshTokenCookieOptions,
    );
    if (rtSession.refreshToken) {
      return NextResponse.redirect(
        new URL(`/api/auth/refresh?next=${encodeURIComponent(request.nextUrl.pathname)}`, appUrl),
      );
    }
    return NextResponse.redirect(new URL("/api/auth/login", appUrl));
  }

  const rtSession = await getIronSession<RefreshTokenData>(
    request,
    response,
    refreshTokenCookieOptions,
  );

  // No refresh token (session cookie was cleared on browser close) — must re-login
  if (!rtSession.refreshToken) {
    return NextResponse.redirect(
      new URL(`/api/auth/login?next=${encodeURIComponent(request.nextUrl.pathname)}`, appUrl),
    );
  }

  // Access token expired — refresh it
  if (atSession.expiresAt && Date.now() / 1000 > atSession.expiresAt) {
    return NextResponse.redirect(
      new URL(`/api/auth/refresh?next=${encodeURIComponent(request.nextUrl.pathname)}`, appUrl),
    );
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/auth).*)",
  ],
};
