import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { keycloakify } from "keycloakify/vite-plugin";

export default defineConfig({
  plugins: [
    react(),
    keycloakify({
      // Name shown in the Keycloak admin console and used in realm settings
      themeName: "revolve",
      // Keycloak 26 Account Console (keycloak-account-ui, PatternFly 5)
      accountThemeImplementation: "Single-Page",
      // Only build the jar for Keycloak 26 (the version in ../Dockerfile)
      keycloakVersionTargets: {
        "22-to-25": false,
        "all-other-versions": "keycloak-theme.jar",
      },
    }),
  ],
});
