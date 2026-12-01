import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { type CredentialContainer, label, useAccountApi } from "../src/account/api";
import { type ActionStatus, useAuth } from "../src/auth/useAuth";
import { MONO } from "../src/ui/fonts";

// Order in which authenticator categories are shown
const CATEGORY_ORDER = ["basic-authentication", "two-factor", "passwordless"];

function groupByCategory(containers: CredentialContainer[]): [string, CredentialContainer[]][] {
  const groups = new Map<string, CredentialContainer[]>();
  for (const c of containers) {
    groups.set(c.category, [...(groups.get(c.category) ?? []), c]);
  }
  const rank = (cat: string) => {
    const i = CATEGORY_ORDER.indexOf(cat);
    return i === -1 ? CATEGORY_ORDER.length : i;
  };
  return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b));
}

const STATUS_TEXT: Record<ActionStatus, string> = {
  success: "completed",
  cancelled: "cancelled",
  error: "failed",
};

/**
 * Security screen.
 *
 * - Account actions: Application Initiated Actions (AIA), i.e. an authorization
 *   request with `kc_action=<required action>`.
 * - Authenticators: built from GET /account/credentials, so it shows whatever
 *   Keycloak offers (password, OTP, WebAuthn, passkeys, recovery codes…). Each
 *   type says which kc_action creates or updates it; removal uses the
 *   parameterised `delete_credential:<credentialId>` action.
 */
export default function SecurityScreen() {
  const router = useRouter();
  const { isAuthenticated, runAction } = useAuth();
  const { getCredentials, getProfile } = useAccountApi();

  const [containers, setContainers] = useState<CredentialContainer[] | null>(null);
  const [emailVerified, setEmailVerified] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ status: ActionStatus | "load-error"; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [credentials, profile] = await Promise.all([getCredentials(), getProfile()]);
      setContainers(credentials);
      setEmailVerified(profile.emailVerified ?? null);
    } catch (e) {
      setBanner({ status: "load-error", text: e instanceof Error ? e.message : "Failed to load" });
    } finally {
      setLoading(false);
    }
  }, [getCredentials, getProfile]);

  useEffect(() => {
    if (isAuthenticated) void load();
    // load once on mount (and after each action / pull-to-refresh)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  const start = async (action: string, description: string) => {
    setBusyAction(action);
    setBanner(null);
    const status = await runAction(action);
    setBusyAction(null);
    setBanner({ status, text: `${description}: ${STATUS_TEXT[status]} (kc_action_status=${status})` });
    await load();
  };

  const confirmRemove = (credentialId: string, name: string) => {
    Alert.alert(
      `Remove ${name}?`,
      "Keycloak will ask you to confirm (and may ask you to sign in again).",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => void start(`delete_credential:${credentialId}`, `Remove ${name}`),
        },
      ]
    );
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

  const busy = busyAction !== null;

  const ActionButton = ({
    action,
    title,
    description = title,
    variant = "primary",
  }: {
    action: string;
    title: string;
    description?: string;
    variant?: "primary" | "secondary" | "danger";
  }) => (
    <Pressable
      style={[styles.button, styles[variant], busy && styles.buttonDisabled]}
      disabled={busy}
      onPress={() => void start(action, description)}
    >
      <Text style={[styles.buttonText, variant !== "primary" && styles.buttonTextAlt]}>
        {busyAction === action ? "Waiting for Keycloak…" : title}
      </Text>
    </Pressable>
  );

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={loading && containers !== null} onRefresh={load} />}
    >
      <Text style={styles.title}>Security</Text>

      {banner && (
        <View
          style={[
            styles.banner,
            banner.status === "success" ? styles.bannerOk : banner.status === "cancelled" ? styles.bannerInfo : styles.bannerError,
          ]}
        >
          <Text style={styles.bannerText}>{banner.text}</Text>
        </View>
      )}

      {/* ── Application Initiated Actions ─────────────────────────────── */}
      <Text style={styles.section}>Account actions</Text>
      <Text style={styles.hint}>Authorization request with kc_action=…</Text>
      <ActionButton action="UPDATE_PASSWORD" title="Update password" />
      <ActionButton action="UPDATE_PROFILE" title="Update profile" variant="secondary" />
      {emailVerified === false && (
        <ActionButton action="VERIFY_EMAIL" title="Verify email" variant="secondary" />
      )}

      {/* ── Authenticators (GET /account/credentials) ─────────────────── */}
      <Text style={[styles.section, { marginTop: 28 }]}>Authenticators</Text>
      <Text style={styles.hint}>GET {"{realm}"}/account/credentials</Text>

      {loading && !containers ? (
        <ActivityIndicator style={{ marginTop: 24 }} />
      ) : (
        groupByCategory(containers ?? []).map(([category, items]) => (
          <View key={category}>
            <Text style={styles.category}>{label(category)}</Text>
            {items.map((c) => {
              const name = label(c.displayName);
              const credentials = c.userCredentialMetadatas ?? [];
              return (
                <View key={c.type} style={styles.card}>
                  <Text style={styles.cardTitle}>{name}</Text>
                  {c.helptext && <Text style={styles.cardHelp}>{label(c.helptext)}</Text>}

                  {credentials.length === 0 ? (
                    <Text style={styles.empty}>Not set up</Text>
                  ) : (
                    credentials.map(({ credential }) => (
                      <View key={credential.id} style={styles.credentialRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.credentialLabel}>{credential.userLabel || name}</Text>
                          {credential.createdDate && (
                            <Text style={styles.credentialMeta}>
                              Created {new Date(credential.createdDate).toLocaleString()}
                            </Text>
                          )}
                        </View>
                        {c.removeable && (
                          <Pressable
                            disabled={busy}
                            onPress={() => confirmRemove(credential.id, credential.userLabel || name)}
                          >
                            <Text style={[styles.removeText, busy && styles.buttonDisabled]}>Remove</Text>
                          </Pressable>
                        )}
                      </View>
                    ))
                  )}

                  <View style={styles.cardActions}>
                    {c.createAction && (
                      <ActionButton
                        action={c.createAction}
                        title={credentials.length ? `Add another (${c.createAction})` : `Set up (${c.createAction})`}
                        description={`Set up ${name}`}
                        variant={credentials.length ? "secondary" : "primary"}
                      />
                    )}
                    {c.updateAction && credentials.length > 0 && (
                      <ActionButton
                        action={c.updateAction}
                        title={`Update (${c.updateAction})`}
                        description={`Update ${name}`}
                        variant="secondary"
                      />
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        ))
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
  title: { fontSize: 22, fontWeight: "bold", marginBottom: 16 },
  section: { fontSize: 17, fontWeight: "700", color: "#222" },
  hint: { fontSize: 12, color: "#777", marginTop: 2, marginBottom: 10, fontFamily: MONO },
  category: { fontSize: 13, fontWeight: "600", color: "#555", textTransform: "uppercase", marginTop: 16, marginBottom: 8 },
  card: { borderWidth: 1, borderColor: "#ddd", borderRadius: 8, padding: 14, marginBottom: 12 },
  cardTitle: { fontSize: 15, fontWeight: "600", color: "#222" },
  cardHelp: { fontSize: 13, color: "#666", marginTop: 2 },
  empty: { fontSize: 13, color: "#999", fontStyle: "italic", marginTop: 10 },
  credentialRow: { flexDirection: "row", alignItems: "center", borderTopWidth: 1, borderTopColor: "#eee", paddingTop: 10, marginTop: 10 },
  credentialLabel: { fontSize: 14, color: "#333" },
  credentialMeta: { fontSize: 12, color: "#888", marginTop: 2 },
  removeText: { color: "#cc0000", fontSize: 14, fontWeight: "600", paddingLeft: 12 },
  cardActions: { marginTop: 4 },
  button: { paddingVertical: 11, paddingHorizontal: 16, borderRadius: 6, alignItems: "center", marginTop: 8 },
  primary: { backgroundColor: "#0066cc" },
  secondary: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#0066cc" },
  danger: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#cc0000" },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: "#fff", fontSize: 15 },
  buttonTextAlt: { color: "#0066cc" },
  banner: { padding: 12, borderRadius: 6, marginBottom: 16 },
  bannerOk: { backgroundColor: "#e3f4e6" },
  bannerInfo: { backgroundColor: "#eef3fb" },
  bannerError: { backgroundColor: "#fde4e4" },
  bannerText: { fontSize: 14, color: "#222" },
  link: { color: "#0066cc", fontSize: 15, marginTop: 8 },
});
