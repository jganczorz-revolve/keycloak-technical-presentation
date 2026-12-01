import { useRouter } from "expo-router";
import { jwtDecode } from "jwt-decode";
import { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useAuth } from "../src/auth/useAuth";
import { MONO } from "../src/ui/fonts";

interface AccessTokenPayload {
  sub: string;
  email: string;
  name: string;
  exp: number;
  scope: string;
  realm_access?: { roles: string[] };
}

function formatExpiry(exp: number): string {
  return new Date(exp * 1000).toLocaleString();
}

export default function ProfileScreen() {
  const { isAuthenticated, accessToken } = useAuth();
  const router = useRouter();
  const [rawVisible, setRawVisible] = useState(false);

  if (!isAuthenticated || !accessToken) {
    return (
      <View style={styles.container}>
        <Text>Not authenticated.</Text>
        <Pressable onPress={() => router.replace("/")}>
          <Text style={styles.link}>Back to Home</Text>
        </Pressable>
      </View>
    );
  }

  const payload = jwtDecode<AccessTokenPayload>(accessToken);
  const roles = payload.realm_access?.roles ?? [];

  const claims: Array<{ label: string; value: string }> = [
    { label: "sub", value: payload.sub },
    { label: "email", value: payload.email ?? "—" },
    { label: "name", value: payload.name ?? "—" },
    { label: "realm roles", value: roles.length ? roles.join(", ") : "—" },
    { label: "scope", value: payload.scope ?? "—" },
    { label: "expires at", value: formatExpiry(payload.exp) },
  ];

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Token Claims</Text>

      <View style={styles.table}>
        {claims.map(({ label, value }) => (
          <View key={label} style={styles.row}>
            <Text style={styles.cellLabel}>{label}</Text>
            <Text style={styles.cellValue}>{value}</Text>
          </View>
        ))}
      </View>

      <Pressable
        style={styles.toggle}
        onPress={() => setRawVisible((v) => !v)}
      >
        <Text style={styles.toggleText}>
          {rawVisible ? "▾ Hide raw token" : "▸ Show raw token"}
        </Text>
      </Pressable>

      {rawVisible && (
        <ScrollView horizontal style={styles.rawContainer}>
          <Text style={styles.rawText}>
            {JSON.stringify(payload, null, 2)}
          </Text>
        </ScrollView>
      )}

      <Pressable onPress={() => router.back()}>
        <Text style={[styles.link, { marginTop: 24 }]}>← Back</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 24,
    paddingTop: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: "bold",
    marginBottom: 20,
  },
  table: {
    borderWidth: 1,
    borderColor: "#ccc",
    borderRadius: 6,
    overflow: "hidden",
    marginBottom: 16,
  },
  row: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
    padding: 10,
  },
  cellLabel: {
    width: 110,
    fontWeight: "600",
    color: "#333",
    fontSize: 13,
  },
  cellValue: {
    flex: 1,
    color: "#555",
    fontSize: 13,
  },
  toggle: {
    marginTop: 4,
    marginBottom: 8,
  },
  toggleText: {
    color: "#0066cc",
    fontSize: 14,
  },
  rawContainer: {
    marginTop: 8,
    backgroundColor: "#f5f5f5",
    borderRadius: 6,
    padding: 12,
  },
  rawText: {
    fontFamily: MONO,
    fontSize: 11,
    color: "#333",
  },
  link: {
    color: "#0066cc",
    fontSize: 15,
    marginTop: 8,
  },
});
