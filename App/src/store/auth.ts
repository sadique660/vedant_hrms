import { create } from 'zustand';
import { api, apiGet, apiPost, tokenStore, setAuthFailureHandler } from '@/lib/api';
import type { AuthUser } from '@/lib/types';

interface LoginResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}

interface AuthState {
  user: AuthUser | null;
  /** True until the stored session has been checked, so the UI can hold. */
  isBootstrapping: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  bootstrap: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

export const useAuth = create<AuthState>((set) => ({
  user: null,
  isBootstrapping: true,
  isAuthenticated: false,

  async login(email, password) {
    const result = await apiPost<LoginResponse>('/auth/login', { email, password });
    await tokenStore.set(result.accessToken, result.refreshToken);
    set({ user: result.user, isAuthenticated: true });
    return result.user;
  },

  async logout() {
    const refreshToken = await tokenStore.getRefresh();
    // Best effort: a failed revoke must not strand the user in a signed-in
    // shell they cannot leave.
    try {
      await api.post('/auth/logout', { refreshToken });
    } catch {
      // ignored
    }
    await tokenStore.clear();
    set({ user: null, isAuthenticated: false });
  },

  /**
   * Restores a session on cold start. The stored access token is usually
   * expired by now - that is fine, the interceptor refreshes it on this very
   * call, which is why /auth/me is used rather than trusting cached state.
   *
   * Every path must clear `isBootstrapping`, which is why the whole body sits
   * in try/finally. The splash screen is held up until this flag drops; an
   * earlier version let a throw from SecureStore escape here, and the app sat
   * on a blank splash forever with no way to reach the login form.
   */
  async bootstrap() {
    try {
      const token = await tokenStore.getRefresh();
      if (!token) {
        set({ isAuthenticated: false, user: null });
        return;
      }

      try {
        const user = await apiGet<AuthUser>('/auth/me');
        set({ user, isAuthenticated: true });
      } catch {
        // A dead or rejected token just means "show the login screen"; the
        // server being unreachable is handled there, where it can be seen.
        await tokenStore.clear().catch(() => {});
        set({ user: null, isAuthenticated: false });
      }
    } catch {
      set({ user: null, isAuthenticated: false });
    } finally {
      set({ isBootstrapping: false });
    }
  },

  async refreshUser() {
    try {
      const user = await apiGet<AuthUser>('/auth/me');
      set({ user });
    } catch {
      // leave the existing user in place
    }
  },
}));

setAuthFailureHandler(() => {
  useAuth.setState({ user: null, isAuthenticated: false });
});
