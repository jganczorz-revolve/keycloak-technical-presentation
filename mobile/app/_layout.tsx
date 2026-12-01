import "../src/telemetry/tracing";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AuthProvider } from "../src/auth/useAuth";

// A Stack (not a Slot) keeps the previous screen mounted when the OAuth redirect
// deep link (com.democlient.mobile:///callback) opens the /callback route, so the
// callback can pop back to the screen that started the login / AIA (e.g. Security).
export default function RootLayout() {
  // Headers are hidden, so keep content out of the status bar / notch / home indicator
  // (apps draw edge-to-edge on both iOS and Android).
  const insets = useSafeAreaInsets();
  return (
    <AuthProvider>
      {/* dark icons: the screens use a light background and draw under the status bar */}
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { paddingTop: insets.top, paddingBottom: insets.bottom },
        }}
      >
        <Stack.Screen name="callback" options={{ animation: "none" }} />
      </Stack>
    </AuthProvider>
  );
}
