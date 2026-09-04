"use client";

import { useQuery } from "@tanstack/react-query";
import { listLeaveRequests } from "@/services/leave.service";
import { getUnreadCount } from "@/services/notice.service";
import { useAuthStore } from "@/store/auth.store";

export interface AppBadges {
  /** For HR: requests awaiting review. For an employee: their own pending ones. */
  pendingLeaves: number;
  notifications: number;
}

/**
 * Counts rendered as pills in the sidebar.
 *
 * Polled rather than pushed: a request submitted by someone else must surface
 * without the reviewer reloading the page. 60s is frequent enough for an
 * approval queue and cheap enough to leave running.
 */
export function useAppBadges(): AppBadges {
  const isAdmin = useAuthStore((state) => state.isAdmin());
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  const { data: leave } = useQuery({
    queryKey: ["badges", "leave", isAdmin],
    queryFn: () =>
      listLeaveRequests({
        // Admins count the whole queue; employees only their own.
        scope: isAdmin ? "all" : "mine",
        status: "PENDING",
        limit: 1,
      }),
    enabled: isAuthenticated,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const { data: notices } = useQuery({
    queryKey: ["badges", "notices"],
    queryFn: getUnreadCount,
    enabled: isAuthenticated,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  return {
    // `meta.total` is the count for the filtered query, so it works for both scopes.
    pendingLeaves: leave?.meta?.total ?? 0,
    notifications: notices?.count ?? 0,
  };
}
