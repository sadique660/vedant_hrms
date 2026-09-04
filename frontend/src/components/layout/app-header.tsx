"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Bell, Menu, Moon, Search, Sun, LogOut, User, Settings } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SidebarNav } from "./sidebar";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuthStore } from "@/store/auth.store";
import { useAppBadges } from "@/hooks/use-badges";
import { deriveNameFromEmail, getInitials, humanizeEnum } from "@/lib/format";

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);

  // The server can't know the resolved theme; render a stable icon until mount.
  React.useEffect(() => setMounted(true), []);
  const isDark = resolvedTheme === "dark";

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      className="grid size-9 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink"
      aria-label={
        mounted ? (isDark ? "Switch to light theme" : "Switch to dark theme") : "Toggle theme"
      }
    >
      {mounted && isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}

/**
 * The single application header. Fixed to the viewport, full width, rendered
 * once by the (app) layout — never per page.
 */
export function AppHeader() {
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = React.useState(false);

  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const badges = useAppBadges();

  const displayName = user?.employee?.fullName ?? deriveNameFromEmail(user?.email);
  const unread = badges.notifications;

  return (
    <header className="fixed inset-x-0 top-0 z-40 h-14 border-b border-line bg-surface/85 backdrop-blur-md">
      <div className="flex h-full items-center gap-3 px-3 sm:px-4">
        {/* Brand — sized to the sidebar rail so the two columns line up */}
        <div className="flex items-center gap-2 lg:w-[236px] lg:shrink-0">
          <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetTrigger asChild>
              <button
                type="button"
                className="grid size-9 shrink-0 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-surface-3 lg:hidden"
                aria-label="Open navigation"
              >
                <Menu className="size-4" />
              </button>
            </SheetTrigger>
            <SheetContent side="left" className="p-0">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <SidebarNav onNavigate={() => setDrawerOpen(false)} />
            </SheetContent>
          </Sheet>

          <Link
            href="/dashboard"
            className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand"
            aria-label="Vedant Asset Partners — home"
          >
            <Logo height={30} priority />
          </Link>
        </div>

        {/* Search sits where the page title used to — the sidebar already shows
            which section you are in, so the title was redundant. */}
        <div className="relative min-w-0 flex-1 lg:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <Input
            type="search"
            placeholder="Search employees, notices, payslips…"
            className="h-9 rounded-lg bg-surface-2 pl-9"
            aria-label="Search"
          />
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <ThemeToggle />

          <Link
            href="/notices"
            className="relative grid size-9 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink"
            aria-label={`Notices${unread > 0 ? `, ${unread} unread` : ""}`}
          >
            <Bell className="size-4" />
            {unread > 0 && (
              <span className="absolute right-1 top-1 grid h-[16px] min-w-[16px] place-items-center rounded-full bg-critical px-1 text-[9px] font-semibold text-white tabular">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </Link>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="ml-1 rounded-full outline-none ring-offset-2 ring-offset-surface focus-visible:ring-2 focus-visible:ring-brand"
                aria-label="Account menu"
              >
                <Avatar className="size-8 ring-1 ring-line">
                  {user?.employee?.photoUrl && (
                    <AvatarImage src={user.employee.photoUrl} alt="" />
                  )}
                  <AvatarFallback>{getInitials(displayName)}</AvatarFallback>
                </Avatar>
              </button>
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>
                <span className="block truncate text-[13px] font-medium normal-case tracking-normal text-ink">
                  {displayName}
                </span>
                <span className="block truncate text-[11px] font-normal normal-case tracking-normal text-ink-muted">
                  {user ? humanizeEnum(user.role) : ""}
                </span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => router.push("/profile")}>
                <User className="size-4" /> My profile
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => router.push("/settings")}>
                <Settings className="size-4" /> Settings
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => void logout()}
                className="text-critical-ink focus:text-critical-ink"
              >
                <LogOut className="size-4" /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
