import axios, {
  AxiosError,
  type AxiosInstance,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from "axios";
import type { ApiErrorBody, ApiResponse, LoginResponse } from "@/types";

/**
 * The deployed API is the fallback rather than localhost.
 *
 * `NEXT_PUBLIC_*` is inlined at build time, so a deployment that forgets to set
 * it produces a bundle pointing at the visitor's own machine — every request
 * fails with a connection error that looks like the API being down. Defaulting
 * to the real host makes a missing variable harmless instead of baffling.
 */
const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "https://hrms-backend-wam8.onrender.com/api/v1";

const ACCESS_TOKEN_KEY = "vh_access_token";
const REFRESH_TOKEN_KEY = "vh_refresh_token";
/** Non-sensitive marker so proxy.ts can do an optimistic redirect. */
const SESSION_COOKIE = "vh_session";

const isBrowser = () => typeof window !== "undefined";

/* --- Token storage -------------------------------------------------------- */

export const tokenStore = {
  getAccess(): string | null {
    if (!isBrowser()) return null;
    return window.localStorage.getItem(ACCESS_TOKEN_KEY);
  },
  getRefresh(): string | null {
    if (!isBrowser()) return null;
    return window.localStorage.getItem(REFRESH_TOKEN_KEY);
  },
  set(accessToken: string, refreshToken: string) {
    if (!isBrowser()) return;
    window.localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    window.localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    // Carries no credential — only "a session probably exists".
    document.cookie = `${SESSION_COOKIE}=1; path=/; max-age=${60 * 60 * 24 * 7}; samesite=lax`;
  },
  clear() {
    if (!isBrowser()) return;
    window.localStorage.removeItem(ACCESS_TOKEN_KEY);
    window.localStorage.removeItem(REFRESH_TOKEN_KEY);
    document.cookie = `${SESSION_COOKIE}=; path=/; max-age=0; samesite=lax`;
  },
};

/* --- Client --------------------------------------------------------------- */

export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  // Lets the backend set/read its httpOnly refresh cookie.
  withCredentials: true,
  headers: { "Content-Type": "application/json" },
  timeout: 30_000,
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = tokenStore.getAccess();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/**
 * Single-flight refresh. Concurrent 401s share one refresh call and then
 * replay, instead of each firing its own and racing the token rotation.
 */
let refreshPromise: Promise<string> | null = null;

/** Called when refresh definitively fails, so the app can drop to /login. */
let onAuthFailure: (() => void) | null = null;
export function setAuthFailureHandler(handler: () => void) {
  onAuthFailure = handler;
}

async function refreshAccessToken(): Promise<string> {
  const refreshToken = tokenStore.getRefresh();
  if (!refreshToken) throw new Error("No refresh token");

  // A bare axios call — the instance's interceptor would attach the expired
  // access token and recurse on failure.
  const { data } = await axios.post<ApiResponse<LoginResponse>>(
    `${API_BASE_URL}/auth/refresh-token`,
    { refreshToken },
    { withCredentials: true, headers: { "Content-Type": "application/json" } },
  );

  tokenStore.set(data.data.accessToken, data.data.refreshToken);
  return data.data.accessToken;
}

type RetriableConfig = AxiosRequestConfig & { _retried?: boolean };

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiErrorBody>) => {
    const original = error.config as RetriableConfig | undefined;
    const status = error.response?.status;
    const code = error.response?.data?.code;

    const isExpiredToken =
      status === 401 && (code === "TOKEN_EXPIRED" || code === "TOKEN_INVALID" || !code);

    // Never try to refresh a failing refresh/login call.
    const isAuthEndpoint =
      original?.url?.includes("/auth/refresh-token") || original?.url?.includes("/auth/login");

    if (isExpiredToken && original && !original._retried && !isAuthEndpoint) {
      original._retried = true;
      try {
        refreshPromise = refreshPromise ?? refreshAccessToken();
        const token = await refreshPromise;
        original.headers = { ...original.headers, Authorization: `Bearer ${token}` };
        return api(original);
      } catch {
        tokenStore.clear();
        onAuthFailure?.();
        return Promise.reject(error);
      } finally {
        refreshPromise = null;
      }
    }

    // Token was revoked server-side (password change, reuse detection).
    if (status === 401 && (code === "TOKEN_STALE" || code === "REFRESH_REUSED")) {
      tokenStore.clear();
      onAuthFailure?.();
    }

    return Promise.reject(error);
  },
);

/** Pulls a human-readable message out of any axios/network failure. */
export function getErrorMessage(error: unknown, fallback = "Something went wrong"): string {
  if (axios.isAxiosError<ApiErrorBody>(error)) {
    const details = error.response?.data?.details;
    if (details?.length) return details.map((d) => d.message).join(", ");
    if (error.response?.data?.message) return error.response.data.message;
    if (error.code === "ECONNABORTED") return "The request timed out";
    if (!error.response) return "Cannot reach the server. Is the API running?";
  }
  if (error instanceof Error) return error.message;
  return fallback;
}

/**
 * Turns a stored media path into one the browser can load.
 *
 * Uploads are stored site-relative ("/uploads/avatars/x.jpg") so they survive
 * the API moving to a different host. A relative path in an <img src> resolves
 * against the page's own origin, though — which is the web app, not the API —
 * so on a deployment where the two are separate hosts the image 404s and the
 * avatar silently falls back to initials.
 */
export function resolveMediaUrl(stored: string | null | undefined): string | undefined {
  if (!stored) return undefined;
  if (/^https?:\/\//i.test(stored)) return stored;

  const origin = API_BASE_URL.replace(/\/api\/v\d+\/?$/, "");
  return `${origin}${stored.startsWith("/") ? "" : "/"}${stored}`;
}

/** Unwraps the { success, message, data } envelope down to `data`. */
export async function apiGet<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const { data } = await api.get<ApiResponse<T>>(url, config);
  return data.data;
}

export async function apiPost<T>(
  url: string,
  body?: unknown,
  config?: AxiosRequestConfig,
): Promise<T> {
  const { data } = await api.post<ApiResponse<T>>(url, body, config);
  return data.data;
}

/**
 * Multipart POST.
 *
 * The instance defaults to `Content-Type: application/json`; sending FormData
 * under that header produces a body the server cannot parse. Clearing it lets
 * the browser write `multipart/form-data` *with the boundary*, which is the
 * part that cannot be supplied by hand.
 */
export async function apiUpload<T>(
  url: string,
  form: FormData,
  config?: AxiosRequestConfig,
): Promise<T> {
  const { data } = await api.post<ApiResponse<T>>(url, form, {
    ...config,
    headers: { ...config?.headers, "Content-Type": undefined },
    // Uploads travel further than a JSON round-trip on a slow connection.
    timeout: 60_000,
  });
  return data.data;
}

export async function apiPut<T>(
  url: string,
  body?: unknown,
  config?: AxiosRequestConfig,
): Promise<T> {
  const { data } = await api.put<ApiResponse<T>>(url, body, config);
  return data.data;
}

export async function apiDelete<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const { data } = await api.delete<ApiResponse<T>>(url, config);
  return data.data;
}
