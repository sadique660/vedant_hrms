"use client";

import * as React from "react";
import Link from "next/link";
import {
  Users,
  UserPlus,
  UserCheck,
  UserMinus,
  ArrowUpRight,
  ArrowDownRight,
  ArrowRight,
  Circle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatNumber } from "@/lib/format";
import type { DashboardStat } from "@/types";

type Trend = "up" | "down" | "flat";

interface StatTileProps {
  icon: LucideIcon;
  value: number;
  label: string;
  note: string;
  trend: Trend;
  /** Soft wash behind the icon — decorative only, never the data encoding. */
  wash: string;
  iconClass: string;
  /** Where the number came from, so the tile can be opened and checked. */
  href: string;
  /** Read out instead of the number alone, which says nothing on its own. */
  hint: string;
}

/**
 * A stat tile is not a chart: the number IS the visualization. The trend arrow
 * pairs with a text note, so direction is never conveyed by color alone.
 */
function StatTile({
  icon: Icon,
  value,
  label,
  note,
  trend,
  wash,
  iconClass,
  href,
  hint,
}: StatTileProps) {
  const TrendIcon = trend === "up" ? ArrowUpRight : trend === "down" ? ArrowDownRight : Circle;

  return (
    /*
      A link, not a div with a click handler: the number is a summary of a list
      that exists, so opening it should behave like any other link — middle
      click, open in a new tab, reachable by keyboard.
    */
    <Link
      href={href}
      aria-label={hint}
      className="group relative block overflow-hidden rounded-card border border-line bg-surface p-5 shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-brand hover:shadow-[var(--shadow-raised)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
    >
      {/* Decorative corner wash, matching the reference design */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute -left-10 -top-16 size-40 rounded-full opacity-70 blur-2xl",
          wash,
        )}
      />

      <div className="relative">
        <span
          className={cn(
            "mb-6 grid size-9 place-items-center rounded-full",
            iconClass,
          )}
        >
          <Icon className="size-[18px]" aria-hidden />
        </span>

        <p className="text-[32px] font-semibold leading-none tracking-tight text-ink">
          {formatNumber(value)}
        </p>
        <p className="mt-1.5 text-[13px] font-medium text-ink-2">{label}</p>

        <p
          className={cn(
            "mt-3 flex items-center gap-1 text-[11px]",
            trend === "up" && "text-good-ink",
            trend === "down" && "text-critical-ink",
            trend === "flat" && "text-ink-muted",
          )}
        >
          <TrendIcon className={cn("size-3 shrink-0", trend === "flat" && "size-2")} aria-hidden />
          <span className="truncate">{note}</span>
        </p>

        {/* Appears on hover: says the tile goes somewhere without shouting it. */}
        <ArrowRight
          aria-hidden
          className="absolute right-0 top-1 size-4 text-ink-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        />
      </div>
    </Link>
  );
}

interface StatCardsProps {
  stats: DashboardStat;
}

/** Statuses that count as "in today", matching the attendance screens. */
const PRESENT_GROUP = "PRESENT,LATE,HALF_DAY,WORK_FROM_HOME";

/** First and last day of the current month, for the new-joiners filter. */
function monthRange() {
  const now = new Date();
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  return {
    from: iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))),
    to: iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0))),
  };
}

export function StatCards({ stats }: StatCardsProps) {
  const tiles = React.useMemo<StatTileProps[]>(() => {
    const month = monthRange();

    return [
      {
        icon: Users,
        value: stats.totalEmployees,
        label: "Total Employees",
        href: "/employees",
        hint: `Total Employees: ${stats.totalEmployees}. Opens the employee list.`,
        note: `${stats.newEmployeesThisMonth} joined this month`,
        trend: stats.newEmployeesThisMonth > 0 ? "up" : "flat",
        wash: "bg-[#f7d6e0]/60 dark:bg-[#4a2434]/50",
        iconClass: "bg-[#fbe4ec] text-[#a8375c] dark:bg-[#3a1c28] dark:text-[#f0a9c0]",
      },
      {
        icon: UserCheck,
        value: stats.presentToday,
        label: "Present Today",
        href: `/attendance/daily?status=${PRESENT_GROUP}`,
        hint: `Present Today: ${stats.presentToday}. Opens today’s attendance for everyone who is in.`,
        note: `${stats.lateToday} late · ${stats.onLeaveToday} on leave`,
        trend: stats.presentToday > 0 ? "up" : "flat",
        wash: "bg-[#cdeedd]/70 dark:bg-[#173829]/60",
        iconClass: "bg-brand-tint text-brand-deep",
      },
      {
        icon: UserPlus,
        value: stats.newEmployeesThisMonth,
        label: "New Employees",
        href: `/employees?joinedFrom=${month.from}&joinedTo=${month.to}`,
        hint: `New Employees: ${stats.newEmployeesThisMonth}. Opens the people who joined this month.`,
        note:
          stats.newEmployeesThisMonth > 0
            ? "Team growing this month"
            : "No new joiners this month",
        trend: stats.newEmployeesThisMonth > 0 ? "up" : "flat",
        wash: "bg-[#d5e6fb]/70 dark:bg-[#14263a]/60",
        iconClass: "bg-info-tint text-info",
      },
      {
        icon: UserMinus,
        value: stats.absentToday,
        label: "Absent Today",
        href: "/attendance/daily?status=ABSENT",
        hint: `Absent Today: ${stats.absentToday}. Opens today’s attendance for everyone marked absent.`,
        note: `${stats.pendingLeaveRequests} leave requests pending`,
        trend: stats.absentToday > 0 ? "down" : "flat",
        wash: "bg-[#e5e3dd]/70 dark:bg-[#2a2a28]/60",
        iconClass: "bg-surface-3 text-ink-2",
      },
    ];
  }, [stats]);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((tile) => (
        <StatTile key={tile.label} {...tile} />
      ))}
    </div>
  );
}
