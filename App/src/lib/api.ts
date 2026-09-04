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

/**
 * Works out where the API lives, for whatever this build is running on.
 *
 * A phone cannot reach "localhost" - that resolves to the phone itself - so the
 * address has to be the development machine's on the same Wi-Fi. An emulator is
 * the opposite case: it has its own private network and reaches its host only
 * through the fixed alias 10.0.2.2, so the LAN address is the wrong answer
 * there even though it is right on a real handset.
 *
 * Rather than make someone remember to edit .env between the two, the host is
 * rewritten when we are demonstrably not on real hardware.
 */
function resolveBaseUrl(): string {
  const explicit = process.env.EXPO_PUBLIC_API_URL;

  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants.expoGoConfig as { debuggerHost?: string } | undefined)?.debuggerHost;
  const metroHost = hostUri?.split(':')[0];

  const base =
    explicit?.replace(/\/$/, '') ??
    (metroHost ? `http://${metroHost}:5000/api/v1` : 'http://192.168.29.148:5000/api/v1');

  // Device.isDevice is false on an emulator or simulator.
  if (!Device.isDevice) {
    return base.replace(/\/\/[^:/]+/, `//${EMULATOR_HOST}`);
  }

  return base;
}

export const API_BASE_URL = resolveBaseUrl();

const ACCESS_KEY = 'vh_access_token';
const REFRESH_KEY = 'vh_refresh_token';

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
  async clear() {
    await SecureStore.deleteItemAsync(ACCESS_KEY);
    await SecureStore.deleteItemAsync(REFRESH_KEY);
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

export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 20000,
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

/** Turns any axios/network failure into something worth showing a person. */
export function getErrorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (axios.isAxiosError<ApiErrorBody>(error)) {
    const details = error.response?.data?.details;
    if (details?.length) return details.map((d) => d.message).join(', ');
    if (error.response?.data?.message) return error.response.data.message;
    if (error.code === 'ECONNABORTED') return 'The request timed out.';
    if (!error.response) {
      return `Cannot reach the server at ${API_BASE_URL}. Check that you are on the same Wi-Fi as the server.`;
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
