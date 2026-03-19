import { useAuth, hasAuthParams } from "react-oidc-context";
import { useEffect } from "react";
import { Home } from "./pages/Home";
import { Profile } from "./pages/Profile";

export function App() {
  const auth = useAuth();

  // Handle the OIDC callback redirect automatically
  useEffect(() => {
    if (
      !hasAuthParams() &&
      !auth.isAuthenticated &&
      !auth.activeNavigator &&
      !auth.isLoading
    ) {
      // Not in a callback, not authenticated — do nothing, Home handles the login button
    }
  }, [auth]);

  const path = window.location.pathname;

  if (path === "/profile") return <Profile />;
  return <Home />;
}
