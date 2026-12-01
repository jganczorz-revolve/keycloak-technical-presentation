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

/**
 * Form state keeps every attribute as a list: single-valued fields use the
 * first entry, multi-valued ones (e.g. `institution`) one input per entry.
 * There is always at least one entry, so an empty attribute still shows an input.
 */
function readValues(profile: AccountProfile, name: string): string[] {
  const stored = isTopLevel(name) ? [profile[name] ?? ""] : profile.attributes?.[name] ?? [];
  return stored.length > 0 ? stored : [""];
}

const nonBlank = (values: string[] | undefined) => (values ?? []).filter((v) => v.trim() !== "");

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
  const [values, setValues] = useState<Record<string, string[]>>({});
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
      setValues(Object.fromEntries(attrs.map((a) => [a.name, readValues(p, a.name)])));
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
      const entered = values[attr.name] ?? [];
      if (isTopLevel(attr.name)) updated[attr.name] = entered[0] ?? "";
      // Send every value back: writing only the first would delete the others
      else if (attr.multivalued) updated.attributes![attr.name] = nonBlank(entered);
      else updated.attributes![attr.name] = nonBlank(entered).slice(0, 1);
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

  const setValueAt = (name: string, index: number, text: string) =>
    setValues((v) => {
      const list = [...(v[name] ?? [""])];
      list[index] = text;
      return { ...v, [name]: list };
    });
  const addValue = (name: string) => setValues((v) => ({ ...v, [name]: [...(v[name] ?? []), ""] }));
  // Removing the last entry leaves one empty input rather than none
  const removeValue = (name: string, index: number) =>
    setValues((v) => {
      const list = (v[name] ?? []).filter((_, i) => i !== index);
      return { ...v, [name]: list.length > 0 ? list : [""] };
    });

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
            {(attr.multivalued ? values[attr.name] ?? [""] : [values[attr.name]?.[0] ?? ""]).map((value, index, list) => (
              <View key={index} style={[styles.valueRow, index > 0 && styles.valueRowGap]}>
                <TextInput
                  style={[
                    styles.input,
                    styles.valueInput,
                    attr.readOnly && styles.inputReadOnly,
                    fieldErrors[attr.name] && styles.inputError,
                  ]}
                  value={value}
                  editable={!attr.readOnly && !saving}
                  autoCapitalize={attr.name === "email" || attr.name === "username" ? "none" : "words"}
                  keyboardType={attr.name === "email" ? "email-address" : "default"}
                  accessibilityLabel={attr.multivalued ? `${label(attr.displayName ?? attr.name)} ${index + 1}` : undefined}
                  onChangeText={(text) => setValueAt(attr.name, index, text)}
                />
                {attr.multivalued && !attr.readOnly && (list.length > 1 || value !== "") && (
                  <Pressable
                    style={styles.removeButton}
                    onPress={() => removeValue(attr.name, index)}
                    disabled={saving}
                    accessibilityLabel={`Remove ${value || "empty value"}`}
                    hitSlop={8}
                  >
                    <Text style={styles.removeText}>−</Text>
                  </Pressable>
                )}
              </View>
            ))}
            {attr.multivalued && !attr.readOnly && (
              <Pressable onPress={() => addValue(attr.name)} disabled={saving}>
                <Text style={styles.addLink}>+ Add {label(attr.displayName ?? attr.name)}</Text>
              </Pressable>
            )}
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
  valueRow: { flexDirection: "row", alignItems: "center" },
  valueRowGap: { marginTop: 8 },
  valueInput: { flex: 1 },
  removeButton: { marginLeft: 8, width: 32, height: 32, borderRadius: 16, backgroundColor: "#eee", alignItems: "center", justifyContent: "center" },
  removeText: { fontSize: 20, lineHeight: 22, color: "#555" },
  addLink: { color: "#0066cc", fontSize: 14, marginTop: 8 },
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
