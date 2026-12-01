import { Issuer, custom, type Client } from "openid-client";

// Server-side URL for token exchange (internal Docker network)
const internalUrl = process.env.KEYCLOAK_INTERNAL_URL ?? "http://keycloak:8080";
// Public URL used in browser redirects and as the expected issuer in JWT
const publicUrl = process.env.KEYCLOAK_PUBLIC_URL ?? "http://localhost:8080";
const realm = process.env.KEYCLOAK_REALM ?? "demo";
const clientId = process.env.KEYCLOAK_CLIENT_ID ?? "ssr-client";
const clientSecret = process.env.KEYCLOAK_CLIENT_SECRET ?? "ssr-client-secret";

export const ISSUER_URL = `${publicUrl}/realms/${realm}`;

// Keycloak Account Console (browser-facing, so it uses the public URL).
// `referrer` + `referrer_uri` make it show a "Back to ssr-client" link;
// referrer_uri must match a valid redirect URI of the client.
export const ACCOUNT_URL =
  `${ISSUER_URL}/account/?referrer=${encodeURIComponent(clientId)}` +
  `&referrer_uri=${encodeURIComponent(`${process.env.APP_URL ?? "http://localhost:3001"}/`)}`;

let _client: Client | null = null;

export async function getOidcClient(): Promise<Client> {
  if (_client) return _client;

  // Discover using internal URL so the server can reach Keycloak inside Docker,
  // then rewrite all metadata URLs to the public URL so browser redirects work.
  const issuer = await Issuer.discover(`${internalUrl}/realms/${realm}`);

  const rewrite = (url: string | undefined) =>
    url?.replace(`${internalUrl}/realms/${realm}`, `${publicUrl}/realms/${realm}`);

  const patchedIssuer = new Issuer({
    issuer: rewrite(issuer.metadata.issuer)!,
    authorization_endpoint: rewrite(issuer.metadata.authorization_endpoint),
    token_endpoint: issuer.metadata.token_endpoint, // server-to-server: keep internal
    userinfo_endpoint: issuer.metadata.userinfo_endpoint, // server-to-server: keep internal
    end_session_endpoint: rewrite(issuer.metadata.end_session_endpoint),
    jwks_uri: issuer.metadata.jwks_uri, // server-to-server: keep internal
  });

  _client = new patchedIssuer.Client({
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uris: [`${process.env.APP_URL ?? "http://localhost:3001"}/api/auth/callback`],
    response_types: ["code"],
  });

  // Back-channel calls (code exchange, refresh) go to the internal URL, so Keycloak would
  // compute the issuer as http://keycloak:8080/... and reject refresh tokens issued to the
  // browser-facing http://localhost:8080/... ("Invalid token issuer"). A Forwarded header
  // (honoured because Keycloak runs with KC_PROXY_HEADERS=forwarded) makes Keycloak resolve
  // the public issuer for these requests too. Discovery above deliberately runs without it,
  // so token/jwks endpoints stay internal.
  if (internalUrl !== publicUrl) {
    const pub = new URL(publicUrl);
    const forwarded = `host=${pub.host};proto=${pub.protocol.replace(":", "")}`;
    _client[custom.http_options] = (_url, options) => ({
      ...options,
      headers: { ...(options.headers as Record<string, string> | undefined), Forwarded: forwarded },
    });
  }

  return _client;
}
