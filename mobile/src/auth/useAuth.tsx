import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import * as AuthSession from "expo-auth-session";
import * as SecureStore from "expo-secure-store";
import { jwtDecode } from "jwt-decode";
import { SpanStatusCode } from "@opentelemetry/api";
import { tracer } from "../telemetry/tracing";
import { AUTH_CONFIG, DISCOVERY } from "./config";

// ─── Types ───────────────────────────────────────────────────────────────────

interface UserInfo {
  sub: string;
  email: string;
  name: string;
  roles: string[];
}

interface AccessTokenPayload {
  sub: string;
  email: string;
  name: string;
  exp: number;
  realm_access?: { roles: string[] };
}

interface AuthState {
  accessToken: string | null;  // React state only — NOT persisted to SecureStore
  refreshToken: string | null; // persisted in SecureStore (offline token, or a regular one if USE_OFFLINE_SESSION=false)
  user: UserInfo | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  error: string | null;
}

/** Value of Keycloak's `kc_action_status` redirect parameter (plus our own failure case). */
export type ActionStatus = "success" | "cancelled" | "error";

interface AuthActions {
  login: () => Promise<void>;
  logout: () => Promise<void>;
  /** Refreshes the access token with the stored refresh token; returns the new access token. */
  refresh: () => Promise<string | null>;
  /**
   * Application Initiated Action: sends the user to Keycloak with `kc_action=<action>`,
   * e.g. "UPDATE_PASSWORD", "CONFIGURE_TOTP", "webauthn-register", "delete_credential:<id>".
   */
  runAction: (action: string) => Promise<ActionStatus>;
}

// ─── SecureStore keys ────────────────────────────────────────────────────────

const STORE = {
  REFRESH_TOKEN: "refresh_token",
} as const;

const SIGNED_OUT: AuthState = {
  accessToken: null,
  refreshToken: null,
  user: null,
  isLoading: false,
  isAuthenticated: false,
  error: null,
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function decodeUser(accessToken: string): UserInfo | null {
  try {
    const payload = jwtDecode<AccessTokenPayload>(accessToken);
    return {
      sub: payload.sub,
      email: payload.email ?? "",
      name: payload.name ?? "",
      roles: payload.realm_access?.roles ?? [],
    };
  } catch {
    return null;
  }
}

async function clearStore(): Promise<void> {
  await SecureStore.deleteItemAsync(STORE.REFRESH_TOKEN);
}

function errorMessage(e: unknown, fallback: string): string {
  return e instanceof Error ? e.message : fallback;
}

// ─── Context ─────────────────────────────────────────────────────────────────

const AuthContext = createContext<(AuthState & AuthActions) | null>(null);

// ─── Provider ────────────────────────────────────────────────────────────────

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({ ...SIGNED_OUT, isLoading: true });

  // expo-auth-session hook: manages PKCE code verifier, code challenge, state param
  const [request, , promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: AUTH_CONFIG.clientId,
      redirectUri: AUTH_CONFIG.redirectUri,
      scopes: [...AUTH_CONFIG.scopes],
      usePKCE: true,
    },
    DISCOVERY
  );

  // ── Code exchange (shared by login and Application Initiated Actions) ──────
  const exchangeAndStore = useCallback(
    async (code: string, codeVerifier: string): Promise<void> => {
      const tokenResult = await AuthSession.exchangeCodeAsync(
        {
          clientId: AUTH_CONFIG.clientId,
          redirectUri: AUTH_CONFIG.redirectUri,
          code,
          scopes: [...AUTH_CONFIG.scopes],
          extraParams: { code_verifier: codeVerifier },
        },
        { tokenEndpoint: DISCOVERY.tokenEndpoint }
      );

      const newRefreshToken = tokenResult.refreshToken ?? null;
      if (newRefreshToken) {
        await SecureStore.setItemAsync(STORE.REFRESH_TOKEN, newRefreshToken);
      }

      const user = decodeUser(tokenResult.accessToken);
      setState({
        accessToken: tokenResult.accessToken,
        refreshToken: newRefreshToken,
        user,
        isLoading: false,
        isAuthenticated: user !== null,
        error: null,
      });
    },
    []
  );

  // ── Token refresh ──────────────────────────────────────────────────────────
  const performRefresh = useCallback(
    async (refreshTokenOverride?: string): Promise<string | null> => {
      const tokenToUse =
        refreshTokenOverride ??
        (await SecureStore.getItemAsync(STORE.REFRESH_TOKEN));

      if (!tokenToUse) {
        await clearStore();
        setState(SIGNED_OUT);
        return null;
      }

      const span = tracer.startSpan("auth.refresh");
      try {
        const result = await AuthSession.refreshAsync(
          { clientId: AUTH_CONFIG.clientId, refreshToken: tokenToUse },
          { tokenEndpoint: DISCOVERY.tokenEndpoint }
        );

        const newRefreshToken = result.refreshToken ?? tokenToUse;
        await SecureStore.setItemAsync(STORE.REFRESH_TOKEN, newRefreshToken);

        const user = decodeUser(result.accessToken);
        setState({
          accessToken: result.accessToken,
          refreshToken: newRefreshToken,
          user,
          isLoading: false,
          isAuthenticated: user !== null,
          error: null,
        });
        span.setStatus({ code: SpanStatusCode.OK });
        return result.accessToken;
      } catch (e) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: errorMessage(e, String(e)) });
        await clearStore();
        setState({ ...SIGNED_OUT, error: "Session expired. Please log in again." });
        return null;
      } finally {
        span.end();
      }
    },
    []
  );

  // ── Restore tokens from SecureStore on app launch ──────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const storedRefreshToken = await SecureStore.getItemAsync(
          STORE.REFRESH_TOKEN
        );
        if (!storedRefreshToken) {
          setState((s) => ({ ...s, isLoading: false }));
          return;
        }
        // Access token is never persisted — always get a fresh one via the stored refresh token
        await performRefresh(storedRefreshToken);
      } catch {
        await clearStore();
        setState(SIGNED_OUT);
      }
    })();
  }, [performRefresh]);

  // ── Login ──────────────────────────────────────────────────────────────────
  const login = useCallback(async (): Promise<void> => {
    setState((s) => ({ ...s, error: null }));
    const span = tracer.startSpan("auth.login");
    try {
      const result = await promptAsync();

      if (result.type !== "success") {
        if (result.type === "error") {
          span.setStatus({ code: SpanStatusCode.ERROR, message: result.error?.message ?? "Login failed" });
          setState((s) => ({
            ...s,
            error: result.error?.message ?? "Login failed",
          }));
        } else {
          span.setStatus({ code: SpanStatusCode.OK });
        }
        return;
      }

      const { code } = result.params;
      if (!code || !request?.codeVerifier) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: "Missing authorization code or PKCE verifier" });
        setState((s) => ({ ...s, error: "Missing authorization code or PKCE verifier" }));
        return;
      }

      await exchangeAndStore(code, request.codeVerifier);
      span.setStatus({ code: SpanStatusCode.OK });
    } catch (e) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: errorMessage(e, "Login failed") });
      setState((s) => ({ ...s, error: errorMessage(e, "Login failed") }));
    } finally {
      span.end();
    }
  }, [request, promptAsync, exchangeAndStore]);

  // ── Application Initiated Actions (AIA) ────────────────────────────────────
  // A normal authorization request plus `kc_action`. The user already has an SSO
  // session in the browser, so Keycloak skips the login form (or asks to
  // re-authenticate if the action needs a recent login), runs the action, then
  // redirects back with a fresh code and `kc_action_status`.
  const runAction = useCallback(
    async (action: string): Promise<ActionStatus> => {
      const span = tracer.startSpan("auth.action", {
        attributes: { kc_action: action.split(":")[0] },
      });
      try {
        const actionRequest = new AuthSession.AuthRequest({
          clientId: AUTH_CONFIG.clientId,
          redirectUri: AUTH_CONFIG.redirectUri,
          scopes: [...AUTH_CONFIG.scopes],
          usePKCE: true,
          extraParams: { kc_action: action },
        });
        const result = await actionRequest.promptAsync(DISCOVERY);

        if (result.type !== "success") {
          // "dismiss"/"cancel": the user closed the browser tab
          const status: ActionStatus = result.type === "error" ? "error" : "cancelled";
          span.setAttribute("kc_action_status", status);
          span.setStatus({ code: status === "error" ? SpanStatusCode.ERROR : SpanStatusCode.OK });
          return status;
        }

        // Keycloak completes the authorization even when the action is cancelled,
        // so there is a code to exchange in every case: tokens now reflect the change.
        const { code, kc_action_status } = result.params;
        if (code && actionRequest.codeVerifier) {
          await exchangeAndStore(code, actionRequest.codeVerifier);
        }

        const status: ActionStatus =
          kc_action_status === "success" || kc_action_status === "cancelled"
            ? kc_action_status
            : "error";
        span.setAttribute("kc_action_status", status);
        span.setStatus({ code: status === "error" ? SpanStatusCode.ERROR : SpanStatusCode.OK });
        return status;
      } catch (e) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: errorMessage(e, "Action failed") });
        return "error";
      } finally {
        span.end();
      }
    },
    [exchangeAndStore]
  );

  // ── Logout ─────────────────────────────────────────────────────────────────
  const logout = useCallback(async (): Promise<void> => {
    const { accessToken: currentAccessToken, refreshToken: currentRefreshToken } = state;

    const span = tracer.startSpan("auth.logout");
    try {
      // Best-effort: kill Keycloak session + revoke offline token in parallel
      await Promise.all([
        // Kill the current Keycloak session via Account REST API
        currentAccessToken
          ? fetch(`${DISCOVERY.accountSessionsEndpoint}?current=true`, {
              method: "DELETE",
              headers: {
                Authorization: `Bearer ${currentAccessToken}`,
                "Content-Type": "application/json",
              },
            })
          : Promise.resolve(),
        // Revoke the refresh token (offline token, or regular one)
        currentRefreshToken
          ? AuthSession.revokeAsync(
              { clientId: AUTH_CONFIG.clientId, token: currentRefreshToken },
              { revocationEndpoint: DISCOVERY.revocationEndpoint }
            )
          : Promise.resolve(),
      ]);
      span.setStatus({ code: SpanStatusCode.OK });
    } catch {
      // Best-effort — still clear local tokens even if server calls fail
      span.setStatus({ code: SpanStatusCode.OK });
    } finally {
      span.end();
    }

    await clearStore();
    setState(SIGNED_OUT);
  }, [state.accessToken, state.refreshToken]);

  return (
    <AuthContext.Provider
      value={{
        ...state,
        login,
        logout,
        refresh: () => performRefresh(),
        runAction,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useAuth(): AuthState & AuthActions {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
