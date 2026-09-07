import axios, {
  AxiosError,
  type AxiosInstance,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import * as Device from 'expo-device';

/** The Android emulator's fixed alias for the machine hosting it. */
const EMULATOR_HOST = '10.0.2.2';

/** The default when nothing is configured: the deployed API. */
const FALLBACK_API_URL = 'https://hrms-backend-wam8.onrender.com/api/v1';

/**
 * Hosts that mean "the machine running this app", and therefore need rewriting
 * inside an emulator. Anything else - a real domain - is left alone.
 */
function isDeveloperHost(host: string): boolean {
  if (host === 'localhost' || host === '127.0.0.1') return true;
  // RFC1918 private ranges: 10.x, 192.168.x, and 172.16-31.x
  if (/^10\./.test(host) || /^192\.168\./.test(host)) return true;
  return /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}

/**
 * Works out where the API lives, for whatever this build is running on.
 *
 * Pointed at a deployed server this is simply the configured URL. It only gets
 * interesting when the API is running on a development machine, because
 * "localhost" means something different everywhere: on a handset it is the
 * handset, and an emulator reaches its host only through the fixed alias
 * 10.0.2.2.
 *
 * That rewrite is deliberately limited to loopback and private-range addresses.
 * An earlier version rewrote the host unconditionally whenever it was not real
 * hardware, which silently turned a perfectly good "https://api.example.com"
 * into "https://10.0.2.2" the moment the app ran in an emulator.
 */
function resolveBaseUrl(): string {
  const explicit = process.env.EXPO_PUBLIC_API_URL;

  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants.expoGoConfig as { debuggerHost?: string } | undefined)?.debuggerHost;
  const metroHost = hostUri?.split(':')[0];

  const base =
    explicit?.replace(/\/$/, '') ??
    (metroHost ? `http://${metroHost}:5000/api/v1` : FALLBACK_API_URL);

  // Device.isDevice is false on an emulator or simulator.
  if (!Device.isDevice) {
    const host = base.replace(/^https?:\/\//, '').split(/[:/]/)[0];
    if (isDeveloperHost(host)) {
      return base.replace(/\/\/[^:/]+/, `//${EMULATOR_HOST}`);
    }
  }

  return base;
}

export const API_BASE_URL = resolveBaseUrl();

/**
 * True when the API is a developer machine rather than a deployed server.
 *
 * Read from the resolved URL, so an emulator talking to its host counts as
 * local even though the address it ends up using is 10.0.2.2.
 */
export const IS_LOCAL_API = isDeveloperHost(
  API_BASE_URL.replace(/^https?:\/\//, '').split(/[:/]/)[0],
);

const ACCESS_KEY = 'vh_access_token';
const REFRESH_KEY = 'vh_refresh_token';
const USER_KEY = 'vh_user';

/**
 * Android's SecureStore starts warning, then failing, on large values. A
 * profile is a few hundred bytes, so this only ever trips on something
 * unexpected - and when it does, not caching is the safe outcome.
 */
const MAX_CACHED_USER_BYTES = 1800;

/**
 * Tokens live in the OS keystore, not AsyncStorage. A refresh token is a
 * long-lived credential; on a rooted or backed-up device plain storage is
 * readable, and SecureStore is the only reason the "stay signed in" behaviour
 * is safe to offer at all.
 */
export const tokenStore = {
  async getAccess() {
    return SecureStore.getItemAsync(ACCESS_KEY);
  },
  async getRefresh() {
    return SecureStore.getItemAsync(REFRESH_KEY);
  },
  async set(accessToken: string, refreshToken: string) {
    await SecureStore.setItemAsync(ACCESS_KEY, accessToken);
    await SecureStore.setItemAsync(REFRESH_KEY, refreshToken);
  },

  /**
   * The last known profile, kept beside the tokens.
   *
   * This is what lets a returning user land on their dashboard rather than
   * watching the login screen while the server is asked who they are. It is a
   * cache, never the authority - the session is only as real as the refresh
   * token stored with it, and the server still gets the final say the moment
   * the app can reach it.
   */
  async getUser<T>(): Promise<T | null> {
    const raw = await SecureStore.getItemAsync(USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  },
  async setUser(user: unknown) {
    if (!user) {
      await SecureStore.deleteItemAsync(USER_KEY);
      return;
    }
    const raw = JSON.stringify(user);
    if (raw.length > MAX_CACHED_USER_BYTES) return;
    await SecureStore.setItemAsync(USER_KEY, raw);
  },

  async clear() {
    await SecureStore.deleteItemAsync(ACCESS_KEY);
    await SecureStore.deleteItemAsync(REFRESH_KEY);
    await SecureStore.deleteItemAsync(USER_KEY);
  },
};

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  meta?: unknown;
}

interface ApiErrorBody {
  success: false;
  message: string;
  code?: string;
  details?: { field: string; message: string }[];
}

/**
 * A deployed instance on a free tier sleeps when idle and takes the better part
 * of a minute to wake, so the first request of the day is slow through no fault
 * of the network. Twenty seconds is plenty against a server on the same desk
 * and guarantees a spurious timeout against a cold one.
 */
const REQUEST_TIMEOUT_MS = IS_LOCAL_API ? 20_000 : 60_000;

export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: REQUEST_TIMEOUT_MS,
});

api.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  const token = await tokenStore.getAccess();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/** Concurrent 401s share one refresh instead of racing the token rotation. */
let refreshPromise: Promise<string> | null = null;

let onAuthFailure: (() => void) | null = null;
export function setAuthFailureHandler(handler: () => void) {
  onAuthFailure = handler;
}

async function refreshAccessToken(): Promise<string> {
  const refreshToken = await tokenStore.getRefresh();
  if (!refreshToken) throw new Error('No refresh token');

  // A bare axios call: the instance interceptor would attach the dead access
  // token and recurse straight back into this handler.
  const { data } = await axios.post<ApiResponse<{ accessToken: string; refreshToken: string }>>(
    `${API_BASE_URL}/auth/refresh-token`,
    { refreshToken },
    { headers: { 'Content-Type': 'application/json' }, timeout: 20000 },
  );

  await tokenStore.set(data.data.accessToken, data.data.refreshToken);
  return data.data.accessToken;
}

type RetriableConfig = AxiosRequestConfig & { _retried?: boolean };

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiErrorBody>) => {
    const original = error.config as RetriableConfig | undefined;
    const status = error.response?.status;
    const code = error.response?.data?.code;

    const expired =
      status === 401 && (code === 'TOKEN_EXPIRED' || code === 'TOKEN_INVALID' || !code);
    const isAuthCall =
      original?.url?.includes('/auth/refresh-token') || original?.url?.includes('/auth/login');

    if (expired && original && !original._retried && !isAuthCall) {
      original._retried = true;
      try {
        refreshPromise = refreshPromise ?? refreshAccessToken();
        const token = await refreshPromise;
        original.headers = { ...original.headers, Authorization: `Bearer ${token}` };
        return api(original);
      } catch {
        await tokenStore.clear();
        onAuthFailure?.();
        return Promise.reject(error);
      } finally {
        refreshPromise = null;
      }
    }

    // Revoked server-side: password change, or refresh-token reuse detected.
    if (status === 401 && (code === 'TOKEN_STALE' || code === 'REFRESH_REUSED')) {
      await tokenStore.clear();
      onAuthFailure?.();
    }

    return Promise.reject(error);
  },
);

/**
 * Whether a failure means "this session is over" rather than "that did not
 * work right now".
 *
 * The distinction matters on startup: a request that times out against a
 * sleeping server must never sign someone out, because getting back in costs
 * them a password they may not have to hand. Only the server actually refusing
 * them ends a session.
 *
 * A 403 asking for a password change is explicitly not a rejection - that user
 * is signed in, and the app has a screen for exactly this.
 */
export function isAuthRejection(error: unknown): boolean {
  if (!axios.isAxiosError<ApiErrorBody>(error)) return false;
  const status = error.response?.status;
  if (status === 401) return true;
  return status === 403 && error.response?.data?.code !== 'PASSWORD_CHANGE_REQUIRED';
}

/** Turns any axios/network failure into something worth showing a person. */
export function getErrorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (axios.isAxiosError<ApiErrorBody>(error)) {
    const details = error.response?.data?.details;
    if (details?.length) return details.map((d) => d.message).join(', ');
    if (error.response?.data?.message) return error.response.data.message;
    if (error.code === 'ECONNABORTED') {
      return IS_LOCAL_API
        ? 'The request timed out.'
        : 'The server took too long to respond. It may be waking up - try again in a moment.';
    }
    if (!error.response) {
      // The remedy is different depending on where the API lives, and telling
      // someone to check their Wi-Fi when the server is in a data centre just
      // sends them looking in the wrong place.
      return IS_LOCAL_API
        ? `Cannot reach the server at ${API_BASE_URL}. Check that you are on the same Wi-Fi as the server.`
        : 'Cannot reach the server. Check your internet connection and try again.';
    }
  }
  if (error instanceof Error) return error.message;
  return fallback;
}

export async function apiGet<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const { data } = await api.get<ApiResponse<T>>(url, config);
  return data.data;
}

export async function apiPost<T>(url: string, body?: unknown, config?: AxiosRequestConfig): Promise<T> {
  const { data } = await api.post<ApiResponse<T>>(url, body, config);
  return data.data;
}

export async function apiPut<T>(url: string, body?: unknown, config?: AxiosRequestConfig): Promise<T> {
  const { data } = await api.put<ApiResponse<T>>(url, body, config);
  return data.data;
}

/**
 * Turns a stored media path into something an <Image> can load.
 *
 * The API stores uploads site-relative ("/uploads/avatars/x.jpg") so the files
 * survive the server moving to a real domain. Resolving them here, against the
 * origin this app already talks to, means the phone and the emulator each get a
 * URL that works for them without the server having to know which is asking.
 */
export function resolveMediaUrl(stored: string | null | undefined): string | null {
  if (!stored) return null;
  if (/^https?:\/\//i.test(stored)) return stored;

  const origin = API_BASE_URL.replace(/\/api\/v\d+\/?$/, '');
  return `${origin}${stored.startsWith('/') ? '' : '/'}${stored}`;
}
