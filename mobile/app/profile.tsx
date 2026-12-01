import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  AccountApiError,
  type AccountProfile,
  type UserProfileAttributeMetadata,
  label,
  useAccountApi,
} from "../src/account/api";
import { useAuth } from "../src/auth/useAuth";
import { MONO } from "../src/ui/fonts";

// Attributes Keycloak exposes as top-level fields; everything else lives in `attributes`.
const TOP_LEVEL = ["username", "email", "firstName", "lastName"] as const;
type TopLevel = (typeof TOP_LEVEL)[number];
const isTopLevel = (name: string): name is TopLevel =>
  (TOP_LEVEL as readonly string[]).includes(name);

function readValue(profile: AccountProfile, name: string): string {
  if (isTopLevel(name)) return profile[name] ?? "";
  return profile.attributes?.[name]?.[0] ?? "";
}

/**
 * Profile screen: reads and updates the user's profile through the Account
 * REST API. The form is built from `userProfileMetadata`, Keycloak's user
 * profile configuration, so labels and required/read-only flags come from
 * the realm rather than being hard-coded.
 */
export default function ProfileScreen() {
  const router = useRouter();
  const { isAuthenticated, refresh } = useAuth();
  const { getProfile, updateProfile } = useAccountApi();

  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = await getProfile();
      setProfile(p);
      const attrs = p.userProfileMetadata?.attributes ?? [];
      setValues(Object.fromEntries(attrs.map((a) => [a.name, readValue(p, a.name)])));
      setFieldErrors({});
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Failed to load profile" });
    } finally {
      setLoading(false);
    }
  }, [getProfile]);

  useEffect(() => {
    if (isAuthenticated) void load();
    // load once on mount; pull-to-refresh reloads explicitly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  const save = async () => {
    if (!profile) return;
    setSaving(true);
    setMessage(null);
    setFieldErrors({});

    const attrs = profile.userProfileMetadata?.attributes ?? [];
    const updated: AccountProfile = { ...profile, attributes: { ...(profile.attributes ?? {}) } };
    for (const attr of attrs) {
      if (attr.readOnly) continue;
      const value = values[attr.name] ?? "";
      if (isTopLevel(attr.name)) updated[attr.name] = value;
      else updated.attributes![attr.name] = value ? [value] : [];
    }

    try {
      await updateProfile(updated);
      setMessage({ kind: "ok", text: "Profile saved." });
      // New tokens carry the updated name/email claims (shown on Home and Token Claims)
      await refresh();
      await load();
    } catch (e) {
      if (e instanceof AccountApiError && e.fieldErrors.some((f) => f.field)) {
        setFieldErrors(
          Object.fromEntries(
            e.fieldErrors.filter((f) => f.field).map((f) => [f.field!, label(f.errorMessage)])
          )
        );
        setMessage({ kind: "error", text: "Please fix the highlighted fields." });
      } else {
        setMessage({ kind: "error", text: e instanceof Error ? e.message : "Failed to save profile" });
      }
    } finally {
      setSaving(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <View style={styles.centered}>
        <Text>Not authenticated.</Text>
        <Pressable onPress={() => router.replace("/")}>
          <Text style={styles.link}>Back to Home</Text>
        </Pressable>
      </View>
    );
  }

  const attributes: UserProfileAttributeMetadata[] = profile?.userProfileMetadata?.attributes ?? [];

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={loading && profile !== null} onRefresh={load} />}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title}>Profile</Text>
      <Text style={styles.subtitle}>GET / POST {"{realm}"}/account/ (Account REST API)</Text>

      {message && (
        <View style={[styles.banner, message.kind === "ok" ? styles.bannerOk : styles.bannerError]}>
          <Text style={styles.bannerText}>{message.text}</Text>
        </View>
      )}

      {loading && !profile ? (
        <ActivityIndicator style={{ marginTop: 32 }} />
      ) : (
        attributes.map((attr) => (
          <View key={attr.name} style={styles.field}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>
                {label(attr.displayName ?? attr.name)}
                {attr.required && <Text style={styles.required}> *</Text>}
              </Text>
              {attr.name === "email" && profile && (
                <Text style={[styles.badge, profile.emailVerified ? styles.badgeOk : styles.badgeWarn]}>
                  {profile.emailVerified ? "verified" : "not verified"}
                </Text>
              )}
            </View>
            <TextInput
              style={[styles.input, attr.readOnly && styles.inputReadOnly, fieldErrors[attr.name] && styles.inputError]}
              value={values[attr.name] ?? ""}
              editable={!attr.readOnly && !saving}
              autoCapitalize={attr.name === "email" || attr.name === "username" ? "none" : "words"}
              keyboardType={attr.name === "email" ? "email-address" : "default"}
              onChangeText={(text) => setValues((v) => ({ ...v, [attr.name]: text }))}
            />
            {fieldErrors[attr.name] && <Text style={styles.errorText}>{fieldErrors[attr.name]}</Text>}
          </View>
        ))
      )}

      {profile && (
        <Pressable style={[styles.button, saving && styles.buttonDisabled]} onPress={save} disabled={saving}>
          <Text style={styles.buttonText}>{saving ? "Saving…" : "Save"}</Text>
        </Pressable>
      )}

      <Pressable onPress={() => router.back()}>
        <Text style={[styles.link, { marginTop: 24 }]}>← Back</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, paddingTop: 16 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  title: { fontSize: 22, fontWeight: "bold" },
  subtitle: { fontSize: 12, color: "#777", marginTop: 4, marginBottom: 20, fontFamily: MONO },
  field: { marginBottom: 16 },
  labelRow: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  label: { fontSize: 14, fontWeight: "600", color: "#333" },
  required: { color: "#cc0000" },
  badge: { marginLeft: 8, fontSize: 11, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, overflow: "hidden" },
  badgeOk: { backgroundColor: "#e3f4e6", color: "#1e7b34" },
  badgeWarn: { backgroundColor: "#fdf0d5", color: "#8a5a00" },
  input: { borderWidth: 1, borderColor: "#ccc", borderRadius: 6, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: "#222" },
  inputReadOnly: { backgroundColor: "#f2f2f2", color: "#777" },
  inputError: { borderColor: "#cc0000" },
  errorText: { color: "#cc0000", fontSize: 12, marginTop: 4 },
  banner: { padding: 12, borderRadius: 6, marginBottom: 16 },
  bannerOk: { backgroundColor: "#e3f4e6" },
  bannerError: { backgroundColor: "#fde4e4" },
  bannerText: { fontSize: 14, color: "#222" },
  button: { backgroundColor: "#0066cc", paddingVertical: 12, borderRadius: 6, alignItems: "center", marginTop: 8 },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: "#fff", fontSize: 16 },
  link: { color: "#0066cc", fontSize: 15, marginTop: 8 },
});
