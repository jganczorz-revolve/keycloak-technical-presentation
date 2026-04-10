import { makeRedirectUri } from "expo-auth-session";
import { Platform } from "react-native";

// Android emulator routes 10.0.2.2 → host machine's localhost.
// Keycloak's OIDC discovery returns localhost-based URLs, which the emulator
// cannot reach — so we build the discovery object manually using the correct host.
const KEYCLOAK_HOST = Platform.OS === "android" ? "10.0.2.2" : "localhost";
const REALM_URL = `http://${KEYCLOAK_HOST}:8080/realms/demo`;
const REALM_BASE = `${REALM_URL}/protocol/openid-connect`;

export const AUTH_CONFIG = {
  clientId: "mobile-client",
  // expo-auth-session constructs the redirect URI from the app scheme.
  // This produces "com.democlient.mobile:///callback" (triple-slash for custom schemes).
  redirectUri: makeRedirectUri({ scheme: "com.democlient.mobile", path: "callback" }),
  scopes: ["openid", "offline_access"],
} as const;

// Manual discovery document — avoids issuer mismatch between Keycloak's
// advertised localhost URLs and the 10.0.2.2 address needed by the emulator.
export const DISCOVERY = {
  authorizationEndpoint: `${REALM_BASE}/auth`,
  tokenEndpoint: `${REALM_BASE}/token`,
  revocationEndpoint: `${REALM_BASE}/revoke`,
  endSessionEndpoint: `${REALM_BASE}/logout`,
  accountSessionsEndpoint: `${REALM_URL}/account/sessions`,
} as const;
