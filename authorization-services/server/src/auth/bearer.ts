import { Request, Response } from "express";

/** The token from `Authorization: Bearer <token>`, or null when the header is missing or malformed. */
export function bearerToken(req: Request): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "");
  return match ? match[1] : null;
}

/**
 * RFC 6750 401: `WWW-Authenticate: Bearer` (with `error="invalid_token"` when a token was sent but
 * rejected) plus a JSON body for humans.
 */
export function unauthorized(res: Response, body: Record<string, unknown>, tokenSent: boolean) {
  const challenge = tokenSent ? 'Bearer realm="authz-api", error="invalid_token"' : 'Bearer realm="authz-api"';
  res.status(401).set("WWW-Authenticate", challenge).json(body);
}
