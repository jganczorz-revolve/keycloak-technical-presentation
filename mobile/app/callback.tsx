import * as WebBrowser from "expo-web-browser";
import { useRouter } from "expo-router";
import { useEffect } from "react";

// This route exists solely to receive the OAuth2 redirect from Keycloak.
// expo-web-browser intercepts the callback URL and completes the auth session,
// returning control to promptAsync() in useAuth.tsx.
WebBrowser.maybeCompleteAuthSession();

// expo-router also navigates here for the deep link. Pop straight back to the
// screen that started the flow (Home for login, Security for an AIA) so it keeps
// its state, e.g. the kc_action_status banner. Cold start: go Home.
export default function CallbackScreen() {
  const router = useRouter();
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [router]);
  return null;
}
