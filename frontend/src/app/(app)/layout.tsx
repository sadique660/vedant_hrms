"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { AppHeader } from "@/components/layout/app-header";
import { Sidebar } from "@/components/layout/sidebar";
import { useAuthStore } from "@/store/auth.store";

/**
 * The authenticated app shell: one fixed header, one fixed sidebar, and a
 * single scrolling content column. Pages render only their own content — the
 * header used to be rendered per page, which is why it scrolled away.
 *
 * The auth check here is a UX guard, not the security boundary — the API
 * enforces auth and RBAC on every request. It exists so an unauthenticated
 * visitor sees /login instead of a shell full of failed fetches.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const isLoading = useAuthStore((state) => state.isLoading);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);

  React.useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.replace("/login");
    } else if (user?.mustChangePassword) {
      router.replace("/change-password");
    }
  }, [isLoading, isAuthenticated, user?.mustChangePassword, router]);

  if (isLoading || !isAuthenticated) {
    return (
      <div className="grid min-h-dvh place-items-center bg-plane">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="size-6 animate-spin text-brand-strong" aria-hidden />
          <p className="text-sm text-ink-muted">Loading your workspace…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-plane">
      <AppHeader />

      {/* pt-14 clears the fixed header. */}
      <div className="flex pt-14">
        <Sidebar />

        {/* min-w-0 stops wide tables from forcing the whole page to scroll. */}
        <main className="min-w-0 flex-1 px-3 pb-8 pt-4 sm:px-4">{children}</main>
      </div>
    </div>
  );
}
