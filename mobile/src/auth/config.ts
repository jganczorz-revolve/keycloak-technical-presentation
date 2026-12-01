import Constants from "expo-constants";
import { makeRedirectUri } from "expo-auth-session";

// Keycloak is reached at plain localhost: the iOS simulator shares the Mac's network, and
// Android (emulator or USB device) forwards it with `adb reverse tcp:8080 tcp:8080`,
// so the app uses plain localhost. Two reasons:
//   1. Token issuer and endpoints match what Keycloak advertises (http://localhost:8080).
//   2. localhost is a secure context, which the browser requires before it allows
//      WebAuthn / passkey registration (an address like 10.0.2.2 over http isn't one).
const KEYCLOAK_URL = "http://localhost:8080";
export const REALM_URL = `${KEYCLOAK_URL}/realms/demo`;
const REALM_BASE = `${REALM_URL}/protocol/openid-connect`;

// Keycloak Account REST API (JSON). Used by the Profile and Security screens.
export const ACCOUNT_API = `${REALM_URL}/account`;

// USE_OFFLINE_SESSION env variable (see app.config.ts and README), default true.
//   true  → request `offline_access`: long-lived offline token, "always logged in" on the device.
//           Keycloak turns the fresh SSO session into an offline session, so there is no
//           browser SSO session left for AIA / Account Console / other apps.
//   false → plain login: the online SSO session stays alive and is reused by AIA, the
//           Account Console and other apps (and passkeys make re-login quick).
//
// app.config.ts copies USE_OFFLINE_SESSION into EXPO_PUBLIC_USE_OFFLINE_SESSION, which Metro
// inlines at bundle time, so restarting Metro is enough (no native rebuild). The `extra`
// value is a fallback: it's embedded at native build time and can be stale.
const fromEnv = process.env.EXPO_PUBLIC_USE_OFFLINE_SESSION;
export const USE_OFFLINE_SESSION: boolean =
  fromEnv !== undefined
    ? fromEnv !== "false"
    : ((Constants.expoConfig?.extra?.useOfflineSession as boolean | undefined) ?? true);

export const AUTH_CONFIG = {
  clientId: "mobile-client",
  // expo-auth-session constructs the redirect URI from the app scheme.
  // This produces "com.democlient.mobile:///callback" (triple-slash for custom schemes).
  redirectUri: makeRedirectUri({ scheme: "com.democlient.mobile", path: "callback" }),
  scopes: USE_OFFLINE_SESSION ? ["openid", "offline_access"] : ["openid"],
} as const;

// Static discovery document: no network round trip at startup, and the endpoints
// stay visible here for the presentation.
export const DISCOVERY = {
  authorizationEndpoint: `${REALM_BASE}/auth`,
  tokenEndpoint: `${REALM_BASE}/token`,
  revocationEndpoint: `${REALM_BASE}/revoke`,
  endSessionEndpoint: `${REALM_BASE}/logout`,
  accountSessionsEndpoint: `${ACCOUNT_API}/sessions`,
} as const;
