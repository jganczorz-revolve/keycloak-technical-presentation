import "../src/telemetry/tracing";
import { Slot } from "expo-router";
import { AuthProvider } from "../src/auth/useAuth";

export default function RootLayout() {
  return (
    <AuthProvider>
      <Slot />
    </AuthProvider>
  );
}
