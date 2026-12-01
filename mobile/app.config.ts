import { ConfigContext, ExpoConfig } from "expo/config";

// USE_OFFLINE_SESSION → EXPO_PUBLIC_USE_OFFLINE_SESSION: Metro inlines EXPO_PUBLIC_* env
// variables into the JS bundle, so the app picks the value up on the next Metro start
// (see src/auth/config.ts). The Expo CLI evaluates this file before starting Metro.
if (process.env.USE_OFFLINE_SESSION !== undefined) {
  process.env.EXPO_PUBLIC_USE_OFFLINE_SESSION = process.env.USE_OFFLINE_SESSION;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const base: ExpoConfig = {
    ...config,
    name: "OAuth2 Demo — Mobile",
    slug: "mobile",
    version: "1.0.0",
    scheme: "com.democlient.mobile",
    platforms: ["android", "ios"],
    android: {
      package: "com.democlient.mobile",
      // Not in @expo/config-types but valid at runtime — allows plain HTTP to Keycloak/Jaeger on localhost (via adb reverse)
      ...({ usesCleartextTraffic: true } as object),
    },
    ios: {
      bundleIdentifier: "com.democlient.mobile",
      infoPlist: {
        // App Transport Security: allow plain HTTP to localhost (Keycloak/Jaeger).
        // The iOS simulator shares the Mac's network, so localhost needs no forwarding.
        NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
      },
    },
    plugins: ["expo-router", "expo-secure-store", "expo-asset"],
    extra: {
      // USE_OFFLINE_SESSION (default "true"): request `offline_access` at login.
      //   true  → offline token: the device stays logged in until the token is revoked,
      //           but Keycloak converts the fresh SSO session into an offline session,
      //           so the browser has no SSO session to reuse (AIA asks to log in again).
      //   false → no `offline_access`: the online SSO session is kept, so Application
      //           Initiated Actions, the Account Console and other apps reuse it. The
      //           refresh token then expires with the SSO session (realm idle/max timeouts).
      // Fallback only: embedded at native build time. The app reads the bundle-time
      // EXPO_PUBLIC_USE_OFFLINE_SESSION copy (see top of this file).
      useOfflineSession: process.env.USE_OFFLINE_SESSION !== "false",
    },
    experiments: {
      typedRoutes: true,
    },
  };

  return base;
};
