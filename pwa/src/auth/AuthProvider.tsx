import { AuthProvider as OidcAuthProvider } from "react-oidc-context";
import type { ReactNode } from "react";

export const AUTHORITY = "http://localhost:8080/realms/demo";
export const CLIENT_ID = "pwa-client";

// Keycloak Account Console. `referrer` + `referrer_uri` make it show a
// "Back to pwa-client" link; referrer_uri must match a valid redirect URI of the client.
export const ACCOUNT_URL =
  `${AUTHORITY}/account/?referrer=${encodeURIComponent(CLIENT_ID)}` +
  `&referrer_uri=${encodeURIComponent(window.location.origin + "/")}`;

const oidcConfig = {
  authority: AUTHORITY,
  client_id: CLIENT_ID,
  redirect_uri: window.location.origin + "/callback",
  post_logout_redirect_uri: window.location.origin,
  // PKCE S256 is the default in oidc-client-ts
  // Scopes are inherited from Keycloak client defaults (profile, email, roles)
};

export function AuthProvider({ children }: { children: ReactNode }) {
  return <OidcAuthProvider {...oidcConfig}>{children}</OidcAuthProvider>;
}
