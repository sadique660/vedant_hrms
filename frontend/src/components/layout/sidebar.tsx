"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { deriveNameFromEmail, getInitials, humanizeEnum } from "@/lib/format";
import { visibleSections } from "./nav-items";
import { useAuthStore } from "@/store/auth.store";
import { useAppBadges } from "@/hooks/use-badges";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

interface SidebarProps {
  onNavigate?: () => void;
}

export function SidebarNav({ onNavigate }: SidebarProps) {
  const pathname = usePathname();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);

  // Fetched here rather than passed in: both the desktop rail and the mobile
  // drawer render this component, and neither had anything to pass.
  const badges = useAppBadges();

  const sections = React.useMemo(() => visibleSections(user?.role), [user?.role]);

  /** Longest-prefix match, so /employees/123 keeps "Employees" active. */
  const isActive = React.useCallback(
    (href: string) => pathname === href || pathname.startsWith(`${href}/`),
    [pathname],
  );

  // Admin/service accounts have no employee record, so fall back to the email.
  const displayName = user?.employee?.fullName ?? deriveNameFromEmail(user?.email);
  const subtitle = user?.employee?.designation?.title ?? humanizeEnum(user?.role);

  return (
    <div className="flex h-full flex-col">
      {/* The brand lives in the fixed header; this starts straight at the nav. */}
      <nav className="flex-1 overflow-y-auto px-3 pb-4 pt-4" aria-label="Main navigation">
        {sections.map((section) => (
          <div key={section.title} className="mb-5">
            <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.09em] text-ink-muted">
              {section.title}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = isActive(item.href);
                const count = item.badgeKey ? badges[item.badgeKey] : undefined;

                // Routes with no page render as inert rows rather than links —
                // clicking through to a blank screen looks like a broken app.
                if (item.comingSoon) {
                  return (
                    <li key={item.href}>
                      <span
                        aria-disabled="true"
                        title={`${item.label} is not built yet`}
                        className="flex cursor-not-allowed items-center gap-2.5 rounded-lg border border-transparent px-3 py-2 text-[13px] font-medium text-ink-muted/70"
                      >
                        <item.icon className="size-[17px] shrink-0 text-ink-muted/50" />
                        <span className="truncate">{item.label}</span>
                        <span className="ml-auto rounded-full border border-line px-1.5 py-px text-[9px] uppercase tracking-wide text-ink-muted">
                          Soon
                        </span>
                      </span>
                    </li>
                  );
                }

                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        // Inactive items carry a transparent border of the same
                        // width, so the active one doesn't shift the row.
                        "group flex items-center gap-2.5 rounded-lg border px-3 py-2 text-[13px] font-medium transition-colors",
                        active
                          ? "border-brand bg-brand-tint text-brand-deep"
                          : "border-transparent text-ink-2 hover:bg-surface-3 hover:text-ink",
                      )}
                    >
                      <item.icon
                        className={cn(
                          "size-[17px] shrink-0",
                          active ? "text-brand-strong" : "text-ink-muted group-hover:text-ink-2",
                        )}
                      />
                      <span className="truncate">{item.label}</span>
                      {count !== undefined && count > 0 && (
                        <span className="ml-auto grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand-strong px-1.5 text-[10px] font-semibold text-white tabular">
                          {count > 99 ? "99+" : count}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-line p-3">
        <div className="flex items-center gap-2.5 rounded-lg px-2 py-2">
          <Avatar className="size-8">
            {user?.employee?.photoUrl && (
              <AvatarImage src={user.employee.photoUrl} alt="" />
            )}
            <AvatarFallback>{getInitials(displayName)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-ink">{displayName}</p>
            <p className="truncate text-[11px] text-ink-muted">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-critical"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Fixed desktop rail, pinned below the 56px header so it never scrolls with the
 * content. The mobile drawer renders SidebarNav inside a Sheet instead.
 */
export function Sidebar() {
  return (
    <aside className="hidden w-[236px] shrink-0 lg:block">
      <div className="fixed bottom-0 top-14 w-[236px] overflow-hidden border-r border-line bg-surface">
        <SidebarNav />
      </div>
    </aside>
  );
}
