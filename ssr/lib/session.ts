import { getIronSession, type IronSession } from "iron-session";
import { cookies } from "next/headers";

export interface SessionData {
  accessToken: string;
  refreshToken: string;
  idToken: string;
  expiresAt: number;
  user: {
    sub: string;
    email: string;
    name: string;
    roles: string[];
  };
}

const sessionSecret = process.env.SESSION_SECRET ?? "demo-session-secret-32-chars-long!!";
const secureCookie = process.env.COOKIE_SECURE === "true";

// Access token cookie — expires with the token
export const accessTokenCookieOptions = {
  cookieName: "access_token",
  password: sessionSecret,
  cookieOptions: {
    secure: secureCookie,
    httpOnly: true,
    sameSite: "lax" as const,
  },
};

// Refresh token cookie — session cookie (no maxAge, cleared on browser close)
export const refreshTokenCookieOptions = {
  cookieName: "refresh_token",
  password: sessionSecret,
  cookieOptions: {
    secure: secureCookie,
    httpOnly: true,
    sameSite: "lax" as const,
  },
};

export async function getSession(): Promise<IronSession<SessionData>> {
  return getIronSession<SessionData>(await cookies(), {
    cookieName: "session",
    password: sessionSecret,
    cookieOptions: {
      secure: secureCookie,
      httpOnly: true,
      sameSite: "lax",
    },
  });
}
