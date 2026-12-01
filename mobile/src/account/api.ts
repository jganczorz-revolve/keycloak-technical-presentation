// Keycloak Account REST API: the JSON API behind the Account Console.
// Every call uses the user's own access token, so the token needs
// `aud: account` and the `account` client's `view-profile` / `manage-account`
// roles. In this realm those come from the built-in `roles` client scope and
// `default-roles-demo`.
import { useCallback } from "react";
import { ACCOUNT_API } from "../auth/config";
import { useAuth } from "../auth/useAuth";

// ─── Types (the subset of Keycloak's representations used by the app) ─────────

export interface UserProfileAttributeMetadata {
  name: string;
  displayName?: string;
  required: boolean;
  readOnly: boolean;
  multivalued?: boolean;
  group?: string;
  annotations?: Record<string, unknown>;
  validators?: Record<string, Record<string, unknown>>;
}

export interface AccountProfile {
  id?: string;
  username?: string;
  email?: string;
  emailVerified?: boolean;
  firstName?: string;
  lastName?: string;
  attributes?: Record<string, string[]>;
  userProfileMetadata?: { attributes: UserProfileAttributeMetadata[] };
}

export interface CredentialMetadata {
  credential: {
    id: string;
    type: string;
    userLabel?: string;
    createdDate?: number;
  };
  infoMessage?: { key: string; parameters?: string[] };
  warningMessageTitle?: { key: string; parameters?: string[] };
}

/** One authenticator type the user can have (password, otp, webauthn, …). */
export interface CredentialContainer {
  type: string;
  category: string; // "basic-authentication" | "two-factor" | "passwordless" | …
  displayName: string; // message key, e.g. "otp-display-name"
  helptext?: string; // message key, e.g. "otp-help-text"
  iconCssClass?: string;
  /** kc_action that sets up a new credential of this type (e.g. "CONFIGURE_TOTP") */
  createAction?: string;
  /** kc_action that updates the existing credential (e.g. "UPDATE_PASSWORD") */
  updateAction?: string;
  removeable: boolean;
  userCredentialMetadatas: CredentialMetadata[];
}

/** A validation error returned by POST /account/ (400). */
export interface FieldError {
  field?: string;
  errorMessage: string;
  params?: unknown[];
}

export class AccountApiError extends Error {
  constructor(
    public status: number,
    public fieldErrors: FieldError[] = []
  ) {
    super(
      fieldErrors.length
        ? fieldErrors.map((e) => e.errorMessage).join(", ")
        : `Account API request failed (HTTP ${status})`
    );
  }
}

// ─── Low-level fetch ──────────────────────────────────────────────────────────

async function parseErrors(response: Response): Promise<FieldError[]> {
  try {
    const body = await response.json();
    // Keycloak returns either a single error or { errors: [...] }
    if (Array.isArray(body?.errors)) return body.errors;
    if (body?.errorMessage) return [body];
    if (body?.error) return [{ errorMessage: String(body.error) }];
  } catch {
    // empty or non-JSON body
  }
  return [];
}

async function accountFetch(
  path: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Response> {
  return fetch(`${ACCOUNT_API}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers ?? {}),
    },
  });
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Account REST API bound to the current session. On a 401 (access token
 * expired: lifespan is 300 s in this realm) it refreshes once with the offline
 * token and retries.
 */
export function useAccountApi() {
  const { accessToken, refresh } = useAuth();

  const request = useCallback(
    async (path: string, init?: RequestInit): Promise<Response> => {
      if (!accessToken) throw new AccountApiError(401);
      let response = await accountFetch(path, accessToken, init);
      if (response.status === 401) {
        const fresh = await refresh();
        if (!fresh) throw new AccountApiError(401);
        response = await accountFetch(path, fresh, init);
      }
      if (!response.ok) {
        throw new AccountApiError(response.status, await parseErrors(response));
      }
      return response;
    },
    [accessToken, refresh]
  );

  /** GET /account/?userProfileMetadata=true: the profile plus the realm's user profile config. */
  const getProfile = useCallback(async (): Promise<AccountProfile> => {
    const response = await request("/?userProfileMetadata=true");
    return response.json();
  }, [request]);

  /** POST /account/: update the profile. Throws AccountApiError with field errors on 400. */
  const updateProfile = useCallback(
    async (profile: AccountProfile): Promise<void> => {
      // userProfileMetadata is read-only output: don't send it back
      const { userProfileMetadata: _ignored, ...body } = profile;
      await request("/", { method: "POST", body: JSON.stringify(body) });
    },
    [request]
  );

  /** GET /account/credentials: available authenticator types and the user's credentials. */
  const getCredentials = useCallback(async (): Promise<CredentialContainer[]> => {
    const response = await request("/credentials");
    return response.json();
  }, [request]);

  return { getProfile, updateProfile, getCredentials };
}

// ─── Labels ───────────────────────────────────────────────────────────────────

// The API returns message keys (resolved by the Account Console's i18n bundle).
// English labels for the keys Keycloak 26 uses; anything else is humanised.
const MESSAGES: Record<string, string> = {
  "password-display-name": "Password",
  "password-help-text": "Sign in by entering your password.",
  "otp-display-name": "Authenticator application",
  "otp-help-text": "Enter a verification code from an authenticator app.",
  "webauthn-display-name": "Security key",
  "webauthn-help-text": "Use your security key or passkey as a second factor.",
  "webauthn-passwordless-display-name": "Passkey",
  "webauthn-passwordless-help-text": "Use your passkey to sign in without a password.",
  "recovery-authn-codes-display-name": "Recovery codes",
  "recovery-authn-codes-help-text": "One-time codes you can use if you lose your second factor.",
  "basic-authentication": "Basic authentication",
  "two-factor": "Two-factor authentication",
  "passwordless": "Passwordless",
  // Validation errors returned by POST /account/
  "error-user-attribute-required": "This field is required.",
  "error-invalid-email": "Invalid email address.",
  "error-invalid-length": "Invalid length.",
  "error-person-name-invalid-character": "Contains invalid characters.",
  "error-username-invalid-character": "Contains invalid characters.",
  "error-invalid-value": "Invalid value.",
  // User profile attribute labels
  username: "Username",
  email: "Email",
  firstName: "First name",
  lastName: "Last name",
};

/** Turns a Keycloak message key (optionally wrapped as `${key}`) into an English label. */
export function label(key: string | undefined): string {
  if (!key) return "";
  const bare = key.replace(/^\$\{(.*)\}$/, "$1");
  if (MESSAGES[bare]) return MESSAGES[bare];
  const words = bare
    .replace(/-(display-name|help-text)$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[-_.]/g, " ")
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
