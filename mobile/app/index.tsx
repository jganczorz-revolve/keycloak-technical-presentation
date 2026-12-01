import { useRouter } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../src/auth/useAuth";
import { USE_OFFLINE_SESSION } from "../src/auth/config";

export default function HomeScreen() {
  const { isLoading, isAuthenticated, user, error, login, logout } = useAuth();
  const router = useRouter();

  if (isLoading) {
    return (
      <View style={styles.container}>
        <Text>Loading...</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.container}>
        <Text style={styles.error}>Error: {error}</Text>
        <Pressable style={styles.button} onPress={login}>
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  if (!isAuthenticated) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>OAuth2 Demo — Mobile</Text>
        <Text style={styles.subtitle}>
          Authorization Code + PKCE (public client,{" "}
          {USE_OFFLINE_SESSION ? "offline token" : "SSO session"})
        </Text>
        <Pressable style={styles.button} onPress={login}>
          <Text style={styles.buttonText}>Log in</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Welcome, {user?.email}</Text>
      <Pressable
        style={styles.button}
        onPress={() => router.push("/profile")}
      >
        <Text style={styles.buttonText}>Profile</Text>
      </Pressable>
      <Pressable
        style={styles.button}
        onPress={() => router.push("/security")}
      >
        <Text style={styles.buttonText}>Security</Text>
      </Pressable>
      <Pressable
        style={styles.button}
        onPress={() => router.push("/claims")}
      >
        <Text style={styles.buttonText}>Token Claims</Text>
      </Pressable>
      <Pressable style={[styles.button, styles.buttonSecondary]} onPress={logout}>
        <Text style={styles.buttonText}>Log out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  title: {
    fontSize: 22,
    fontWeight: "bold",
    marginBottom: 8,
    textAlign: "center",
  },
  subtitle: {
    fontSize: 14,
    color: "#555",
    marginBottom: 32,
    textAlign: "center",
  },
  button: {
    backgroundColor: "#0066cc",
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 6,
    marginTop: 12,
    minWidth: 180,
    alignItems: "center",
  },
  buttonSecondary: {
    backgroundColor: "#666",
  },
  buttonText: {
    color: "#fff",
    fontSize: 16,
  },
  error: {
    color: "#cc0000",
    marginBottom: 16,
    textAlign: "center",
  },
});
