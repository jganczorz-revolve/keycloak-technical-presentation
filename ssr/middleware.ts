import { NextResponse, type NextRequest } from "next/server";
import { getIronSession } from "iron-session";
import type { SessionData } from "./lib/session";

const sessionSecret = process.env.SESSION_SECRET ?? "demo-session-secret-32-chars-long!!";

export async function middleware(request: NextRequest) {
  // Allow auth routes through without session check
  if (request.nextUrl.pathname.startsWith("/api/auth")) {
    return NextResponse.next();
  }

  const appUrl = process.env.APP_URL ?? "http://localhost:3001";
  const response = NextResponse.next();
  const session = await getIronSession<SessionData>(request, response, {
    cookieName: "session",
    password: sessionSecret,
  });

  if (!session.accessToken) {
    return NextResponse.redirect(new URL("/api/auth/login", appUrl));
  }

  // Check token expiry — redirect to refresh if expired
  if (session.expiresAt && Date.now() / 1000 > session.expiresAt) {
    if (session.refreshToken) {
      return NextResponse.redirect(
        new URL(`/api/auth/refresh?next=${encodeURIComponent(request.nextUrl.pathname)}`, appUrl)
      );
    }
    return NextResponse.redirect(new URL("/api/auth/login", appUrl));
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/auth).*)",
  ],
};
