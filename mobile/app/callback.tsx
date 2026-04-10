import * as WebBrowser from "expo-web-browser";
import { Redirect } from "expo-router";

// This route exists solely to receive the OAuth2 redirect from Keycloak.
// expo-web-browser intercepts the callback URL and completes the auth session,
// returning control to promptAsync() in useAuth.tsx.
WebBrowser.maybeCompleteAuthSession();

// Immediately redirect to the home screen — the auth state update
// (from the token exchange in useAuth) will render the authenticated view.
export default function CallbackScreen() {
  return <Redirect href="/" />;
}
