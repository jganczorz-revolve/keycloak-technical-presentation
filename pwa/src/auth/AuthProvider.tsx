import { AuthProvider as OidcAuthProvider } from "react-oidc-context";
import type { ReactNode } from "react";

const oidcConfig = {
  authority: "http://localhost:8080/realms/demo",
  client_id: "pwa-client",
  redirect_uri: window.location.origin + "/callback",
  post_logout_redirect_uri: window.location.origin,
  // PKCE S256 is the default in oidc-client-ts
  // Scopes are inherited from Keycloak client defaults (profile, email, roles)
};

export function AuthProvider({ children }: { children: ReactNode }) {
  return <OidcAuthProvider {...oidcConfig}>{children}</OidcAuthProvider>;
}
