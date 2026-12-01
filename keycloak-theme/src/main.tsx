import { createRoot } from "react-dom/client";
import { StrictMode } from "react";
import { KcPage } from "./kc.gen";

// `npm run dev` has no Keycloak behind it: render a mocked login page instead.
// Choose the page with a query string, e.g. http://localhost:5173/?page=register.ftl
async function main() {
  if (import.meta.env.DEV && !window.kcContext) {
    const { getKcContextMock } = await import("./login/mocks");
    const pageId = new URLSearchParams(window.location.search).get("page") ?? "login.ftl";
    window.kcContext = getKcContextMock({
      pageId: pageId as Parameters<typeof getKcContextMock>[0]["pageId"],
      overrides: {},
    });
  }

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      {!window.kcContext ? (
        <h1>No Keycloak Context</h1>
      ) : (
        <KcPage kcContext={window.kcContext} />
      )}
    </StrictMode>
  );
}

void main();
