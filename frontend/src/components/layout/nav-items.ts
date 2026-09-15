import {
  LayoutDashboard,
  Clock,
  Bell,
  Wallet,
  CalendarCheck,
  Navigation,
  ListChecks,
  Building2,
  Network,
  Users,
  UserPlus,
  BarChart3,
  TrendingUp,
  IndianRupee,
  CalendarDays,
  FileSpreadsheet,
  PartyPopper,
  ShieldCheck,
  FolderClosed,
  Settings,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/types";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Roles allowed to see the item. Omitted = everyone. */
  roles?: Role[];
  /** Rendered as a count pill on the right. */
  badgeKey?: "notifications" | "pendingLeaves";
  /**
   * No page exists for this route yet. Rendered as a non-clickable item with a
   * "Soon" tag — a link that navigates to a blank screen is worse than one that
   * says it isn't ready.
   */
  comingSoon?: boolean;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

const ADMIN: Role[] = ["SUPER_ADMIN", "HR_ADMIN"];

export const NAV_SECTIONS: NavSection[] = [
  {
    title: "Main Menu",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { label: "Attendance", href: "/attendance", icon: CalendarCheck },
      { label: "Field team", href: "/attendance/live", icon: Navigation, roles: ADMIN },
      { label: "Attendance report", href: "/attendance/report", icon: FileSpreadsheet, roles: ADMIN },
      { label: "Leave", href: "/leave", icon: ListChecks, badgeKey: "pendingLeaves" },
      { label: "Payroll", href: "/payroll", icon: Wallet },
      { label: "Notices", href: "/notices", icon: Bell, badgeKey: "notifications" },
      { label: "Timesheet", href: "/attendance/timesheet", icon: Clock, comingSoon: true },
    ],
  },
  {
    title: "Management",
    items: [
      { label: "Employees", href: "/employees", icon: Users, roles: ADMIN },
      { label: "Departments", href: "/departments", icon: Building2, roles: ADMIN },
      { label: "Designations", href: "/designations", icon: Network, roles: ADMIN },
      { label: "Job Applicants", href: "/applicants", icon: UserPlus, roles: ADMIN },
    ],
  },
  {
    title: "Reports",
    items: [
      { label: "Analytics", href: "/reports/analytics", icon: BarChart3, roles: ADMIN, comingSoon: true },
      { label: "Performance", href: "/reports/performance", icon: TrendingUp, roles: ADMIN, comingSoon: true },
      { label: "Finance", href: "/reports/finance", icon: IndianRupee, roles: ADMIN, comingSoon: true },
    ],
  },
  {
    title: "Support Tool",
    items: [
      { label: "Work Calendar", href: "/calendar", icon: CalendarDays },
      { label: "Celebrations", href: "/celebrations", icon: PartyPopper, roles: ADMIN },
      { label: "Files", href: "/files", icon: FolderClosed, comingSoon: true },
      { label: "Security", href: "/security", icon: ShieldCheck, roles: ADMIN, comingSoon: true },
      { label: "Settings", href: "/settings", icon: Settings, roles: ADMIN },
    ],
  },
];

/** Drops sections whose items are all hidden for this role. */
export function visibleSections(role: Role | undefined): NavSection[] {
  if (!role) return [];
  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => !item.roles || item.roles.includes(role)),
  })).filter((section) => section.items.length > 0);
}
