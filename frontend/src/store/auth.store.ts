"use client";

import { create } from "zustand";
import { api, apiGet, apiPost, tokenStore } from "@/lib/api";
import type { AuthUser, LoginResponse, Role } from "@/types";

interface AuthState {
  user: AuthUser | null;
  /** True until the first session restore completes — guards against a flash of /login. */
  isLoading: boolean;
  isAuthenticated: boolean;

  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  /** Re-reads the session from the stored token; called once on mount. */
  restore: () => Promise<void>;
  setUser: (user: AuthUser | null) => void;
  hasRole: (...roles: Role[]) => boolean;
  isAdmin: () => boolean;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isLoading: true,
  isAuthenticated: false,

  async login(email, password) {
    const data = await apiPost<LoginResponse>("/auth/login", { email, password });
    tokenStore.set(data.accessToken, data.refreshToken);
    set({ user: data.user, isAuthenticated: true, isLoading: false });
    return data.user;
  },

  async logout() {
    try {
      await api.post("/auth/logout", { refreshToken: tokenStore.getRefresh() });
    } catch {
      // A failed logout call still clears the client session.
    }
    tokenStore.clear();
    set({ user: null, isAuthenticated: false, isLoading: false });
  },

  async restore() {
    if (!tokenStore.getAccess()) {
      set({ user: null, isAuthenticated: false, isLoading: false });
      return;
    }
    try {
      // The axios interceptor transparently refreshes an expired access token.
      const user = await apiGet<AuthUser>("/auth/me");
      set({ user, isAuthenticated: true, isLoading: false });
    } catch {
      tokenStore.clear();
      set({ user: null, isAuthenticated: false, isLoading: false });
    }
  },

  setUser(user) {
    set({ user, isAuthenticated: Boolean(user) });
  },

  hasRole(...roles) {
    const { user } = get();
    return Boolean(user && roles.includes(user.role));
  },

  isAdmin() {
    return get().hasRole("SUPER_ADMIN", "HR_ADMIN");
  },
}));
