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
  refreshToken: string | null; // persisted in SecureStore (offline token)
  user: UserInfo | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  error: string | null;
}

interface AuthActions {
  login: () => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

// ─── SecureStore keys ────────────────────────────────────────────────────────

const STORE = {
  REFRESH_TOKEN: "refresh_token",
} as const;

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

// ─── Context ─────────────────────────────────────────────────────────────────

const AuthContext = createContext<(AuthState & AuthActions) | null>(null);

// ─── Provider ────────────────────────────────────────────────────────────────

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    accessToken: null,
    refreshToken: null,
    user: null,
    isLoading: true,
    isAuthenticated: false,
    error: null,
  });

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
        // Access token is never persisted — always get a fresh one via offline refresh
        await performRefresh(storedRefreshToken);
      } catch {
        await clearStore();
        setState({
          accessToken: null,
          refreshToken: null,
          user: null,
          isLoading: false,
          isAuthenticated: false,
          error: null,
        });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Token refresh ──────────────────────────────────────────────────────────
  const performRefresh = useCallback(
    async (refreshTokenOverride?: string): Promise<void> => {
      const tokenToUse =
        refreshTokenOverride ??
        (await SecureStore.getItemAsync(STORE.REFRESH_TOKEN));

      if (!tokenToUse) {
        await clearStore();
        setState({
          accessToken: null,
          refreshToken: null,
          user: null,
          isLoading: false,
          isAuthenticated: false,
          error: null,
        });
        return;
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
      } catch (e) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: e instanceof Error ? e.message : String(e) });
        await clearStore();
        setState({
          accessToken: null,
          refreshToken: null,
          user: null,
          isLoading: false,
          isAuthenticated: false,
          error: "Session expired. Please log in again.",
        });
      } finally {
        span.end();
      }
    },
    []
  );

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

      const tokenResult = await AuthSession.exchangeCodeAsync(
        {
          clientId: AUTH_CONFIG.clientId,
          redirectUri: AUTH_CONFIG.redirectUri,
          code,
          scopes: [...AUTH_CONFIG.scopes],
          extraParams: { code_verifier: request.codeVerifier },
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
      span.setStatus({ code: SpanStatusCode.OK });
    } catch (e) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: e instanceof Error ? e.message : "Login failed" });
      setState((s) => ({
        ...s,
        error: e instanceof Error ? e.message : "Login failed",
      }));
    } finally {
      span.end();
    }
  }, [request, promptAsync]);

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
        // Revoke the offline refresh token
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
    setState({
      accessToken: null,
      refreshToken: null,
      user: null,
      isLoading: false,
      isAuthenticated: false,
      error: null,
    });
  }, [state.accessToken, state.refreshToken]);

  return (
    <AuthContext.Provider
      value={{
        ...state,
        login,
        logout,
        refresh: performRefresh,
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
