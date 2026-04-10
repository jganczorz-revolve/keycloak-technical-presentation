import { getIronSession, type IronSession, type SessionOptions } from "iron-session";
import { cookies } from "next/headers";

export interface AccessTokenData {
  accessToken: string;
  idToken: string;
  expiresAt: number;
  user: {
    sub: string;
    email: string;
    name: string;
    roles: string[];
  };
}

export interface RefreshTokenData {
  refreshToken: string;
}

export interface OidcStateData {
  state: string;
  codeVerifier: string;
  next?: string;
}

const sessionSecret = process.env.SESSION_SECRET ?? "demo-session-secret-32-chars-long!!";
const secureCookie = process.env.COOKIE_SECURE === "true";

// Access token cookie — expires with the token (maxAge set dynamically via updateConfig)
export const accessTokenCookieOptions: SessionOptions = {
  cookieName: "access_token",
  password: sessionSecret,
  cookieOptions: {
    secure: secureCookie,
    httpOnly: true,
    sameSite: "lax",
    maxAge: undefined,
  },
};

// Refresh token cookie — session cookie (no maxAge, cleared on browser close)
export const refreshTokenCookieOptions: SessionOptions = {
  cookieName: "refresh_token",
  password: sessionSecret,
  cookieOptions: {
    secure: secureCookie,
    httpOnly: true,
    sameSite: "lax",
    maxAge: undefined,
  },
};

// Temporary PKCE handshake cookie — deleted after callback
export const oidcStateCookieOptions: SessionOptions = {
  cookieName: "oidc_state",
  password: sessionSecret,
  cookieOptions: {
    secure: secureCookie,
    httpOnly: true,
    sameSite: "lax",
    maxAge: undefined,
  },
};

export async function getAccessTokenSession(): Promise<IronSession<AccessTokenData>> {
  return getIronSession<AccessTokenData>(await cookies(), accessTokenCookieOptions);
}

export async function getRefreshTokenSession(): Promise<IronSession<RefreshTokenData>> {
  return getIronSession<RefreshTokenData>(await cookies(), refreshTokenCookieOptions);
}

export async function getOidcStateSession(): Promise<IronSession<OidcStateData>> {
  return getIronSession<OidcStateData>(await cookies(), oidcStateCookieOptions);
}
