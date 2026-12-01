import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `npm run dev` serves on the same origin Keycloak redirects to (authz-client: http://localhost:3003/*)
// and proxies the API, like nginx does in Docker, so the SPA never needs CORS.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3003,
    strictPort: true,
    proxy: { "/api": "http://localhost:3004" },
  },
});
