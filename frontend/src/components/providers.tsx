"use client";

import * as React from "react";
import { ThemeProvider } from "next-themes";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { useRouter } from "next/navigation";
import { setAuthFailureHandler } from "@/lib/api";
import { useAuthStore } from "@/store/auth.store";

/** Restores the session once on mount and routes to /login if refresh fails. */
function AuthBootstrap({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const restore = useAuthStore((state) => state.restore);
  const setUser = useAuthStore((state) => state.setUser);

  React.useEffect(() => {
    setAuthFailureHandler(() => {
      setUser(null);
      router.replace("/login");
    });
    void restore();
  }, [restore, setUser, router]);

  return <>{children}</>;
}

export function Providers({ children }: { children: React.ReactNode }) {
  // Created once per browser session — a module-level client would be shared
  // across users during SSR.
  const [queryClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60_000,
            refetchOnWindowFocus: false,
            // 401s are handled by the axios interceptor; retrying them is noise.
            retry: 1,
          },
        },
      }),
  );

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={queryClient}>
        <AuthBootstrap>{children}</AuthBootstrap>
        <Toaster
          position="top-right"
          toastOptions={{
            style: {
              background: "var(--surface)",
              color: "var(--ink)",
              border: "1px solid var(--line)",
            },
          }}
        />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
