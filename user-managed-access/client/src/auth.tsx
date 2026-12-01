import { AuthProvider as OidcAuthProvider } from "react-oidc-context";
import type { ReactNode } from "react";

// Same login as the PWA (Authorization Code + PKCE, public client), in the `uma` realm.
export const AUTHORITY = "http://localhost:8080/realms/uma";
export const CLIENT_ID = "uma-client";
export const TOKEN_ENDPOINT = `${AUTHORITY}/protocol/openid-connect/token`;

const oidcConfig = {
  authority: AUTHORITY,
  client_id: CLIENT_ID,
  redirect_uri: window.location.origin + "/callback",
  post_logout_redirect_uri: window.location.origin,
  // PKCE S256 is the default in oidc-client-ts.
  // Drop ?code=…&state=… from the address bar once the callback is handled.
  onSigninCallback: () => window.history.replaceState({}, document.title, "/"),
};

export function AuthProvider({ children }: { children: ReactNode }) {
  return <OidcAuthProvider {...oidcConfig}>{children}</OidcAuthProvider>;
}
