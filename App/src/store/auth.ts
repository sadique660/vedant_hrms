import { create } from 'zustand';
import {
  api,
  apiGet,
  apiPost,
  tokenStore,
  setAuthFailureHandler,
  isAuthRejection,
} from '@/lib/api';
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
  /** Drops the local session without telling the server. */
  clearSession: () => Promise<void>;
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
    // Cached so the next cold start can render the dashboard without asking
    // the server who this is first.
    await tokenStore.setUser(result.user);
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
   * For when the session is already dead server-side.
   *
   * Changing a password revokes every token the account holds, so calling
   * /auth/logout afterwards only earns a 401 - and against a sleeping free-tier
   * server, a slow one. This drops the local half and nothing else.
   */
  async clearSession() {
    await tokenStore.clear().catch(() => {});
    set({ user: null, isAuthenticated: false });
  },

  /**
   * Restores a session on cold start, from local storage alone.
   *
   * Nothing here waits on the network. Someone who was signed in yesterday sees
   * their dashboard immediately, and the server is asked to confirm it
   * afterwards, in the background.
   *
   * It used to await /auth/me before deciding, which is what produced the
   * login-screen flash: against a free-tier server waking from sleep that call
   * can take tens of seconds, so the splash timeout in the root layout fired
   * first, found `isAuthenticated` still false, and sent a perfectly valid
   * session to the login screen - only to redirect again to the dashboard when
   * the reply finally came back.
   *
   * Every path must clear `isBootstrapping`, which is why the body sits in
   * try/finally. The splash is held until this flag drops; an earlier version
   * let a throw from SecureStore escape here and the app sat on a blank splash
   * forever with no way to reach the login form.
   */
  async bootstrap() {
    try {
      const [token, cached] = await Promise.all([
        tokenStore.getRefresh(),
        tokenStore.getUser<AuthUser>(),
      ]);

      if (!token) {
        set({ isAuthenticated: false, user: null });
        return;
      }

      if (cached) {
        set({ user: cached, isAuthenticated: true });
        // Deliberately not awaited: the app is already usable, and this only
        // corrects it - a changed photo, a new designation, a revoked session.
        void useAuth.getState().refreshUser();
        return;
      }

      /*
       * No cached profile - the first launch after updating, or after a sign
       * out. There is nothing to render a dashboard from, so this one time the
       * server has to be asked.
       */
      try {
        const user = await apiGet<AuthUser>('/auth/me');
        await tokenStore.setUser(user);
        set({ user, isAuthenticated: true });
      } catch (error) {
        if (isAuthRejection(error)) await tokenStore.clear().catch(() => {});
        // Tokens are kept when the server merely could not be reached, so the
        // next launch can try again instead of demanding a password.
        set({ user: null, isAuthenticated: false });
      }
    } catch {
      set({ user: null, isAuthenticated: false });
    } finally {
      set({ isBootstrapping: false });
    }
  },

  /**
   * Re-reads the profile from the server and updates the cache.
   *
   * Only an outright refusal ends the session. A timeout or a dead connection
   * leaves everything as it was: signing someone out because their train went
   * into a tunnel costs them a password to get back to a screen they were
   * already entitled to see.
   */
  async refreshUser() {
    try {
      const user = await apiGet<AuthUser>('/auth/me');
      await tokenStore.setUser(user);
      set({ user });
    } catch (error) {
      if (isAuthRejection(error)) {
        await tokenStore.clear().catch(() => {});
        set({ user: null, isAuthenticated: false });
      }
    }
  },
}));

setAuthFailureHandler(() => {
  useAuth.setState({ user: null, isAuthenticated: false });
});
