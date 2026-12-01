/**
 * Back-channel calls to Keycloak.
 *
 * The server reaches Keycloak at http://keycloak:8080, but every token in this demo was issued
 * for the browser-facing URL (http://localhost:8080). Keycloak rejects a token whose `iss` differs
 * from the URL it was called on, so each call says which host it means with a `Forwarded` header
 * (KC_PROXY_HEADERS=forwarded), the same as in Phase 13 and 14.
 */

export class KeycloakError extends Error {
  constructor(message: string, readonly status: number, readonly body: unknown) {
    super(message);
  }
}

export interface KeycloakConfig {
  /** Keycloak as the server reaches it: http://keycloak:8080 */
  internalUrl: string;
  /** Keycloak as the browser reaches it, the issuer in every token: http://localhost:8080 */
  publicUrl: string;
  realm: string;
  /** The resource server client: uma-api */
  clientId: string;
  clientSecret: string;
}

export function realmUrl(cfg: KeycloakConfig, which: "internal" | "public" = "internal") {
  return `${which === "internal" ? cfg.internalUrl : cfg.publicUrl}/realms/${cfg.realm}`;
}

export function forwardedHeader(cfg: KeycloakConfig): string {
  const url = new URL(cfg.publicUrl);
  return `host=${url.host};proto=${url.protocol.replace(":", "")}`;
}

export function basicAuth(cfg: KeycloakConfig): string {
  return `Basic ${Buffer.from(`${encodeURIComponent(cfg.clientId)}:${encodeURIComponent(cfg.clientSecret)}`).toString("base64")}`;
}

/** fetch() against Keycloak with the Forwarded header; returns status + parsed body. */
export async function kcFetch(cfg: KeycloakConfig, url: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Forwarded", forwardedHeader(cfg));
  headers.set("Accept", "application/json");
  const response = await fetch(url, { ...init, headers });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // keep the raw text for error messages
  }
  return { status: response.status, body };
}
