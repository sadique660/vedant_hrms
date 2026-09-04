"use client";

import * as React from "react";
import {
  Users,
  UserPlus,
  UserCheck,
  UserMinus,
  ArrowUpRight,
  ArrowDownRight,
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
}

/**
 * A stat tile is not a chart: the number IS the visualization. The trend arrow
 * pairs with a text note, so direction is never conveyed by color alone.
 */
function StatTile({ icon: Icon, value, label, note, trend, wash, iconClass }: StatTileProps) {
  const TrendIcon = trend === "up" ? ArrowUpRight : trend === "down" ? ArrowDownRight : Circle;

  return (
    <div className="relative overflow-hidden rounded-card border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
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
      </div>
    </div>
  );
}

interface StatCardsProps {
  stats: DashboardStat;
}

export function StatCards({ stats }: StatCardsProps) {
  const tiles = React.useMemo<StatTileProps[]>(
    () => [
      {
        icon: Users,
        value: stats.totalEmployees,
        label: "Total Employees",
        note: `${stats.newEmployeesThisMonth} joined this month`,
        trend: stats.newEmployeesThisMonth > 0 ? "up" : "flat",
        wash: "bg-[#f7d6e0]/60 dark:bg-[#4a2434]/50",
        iconClass: "bg-[#fbe4ec] text-[#a8375c] dark:bg-[#3a1c28] dark:text-[#f0a9c0]",
      },
      {
        icon: UserCheck,
        value: stats.presentToday,
        label: "Present Today",
        note: `${stats.lateToday} late · ${stats.onLeaveToday} on leave`,
        trend: stats.presentToday > 0 ? "up" : "flat",
        wash: "bg-[#cdeedd]/70 dark:bg-[#173829]/60",
        iconClass: "bg-brand-tint text-brand-deep",
      },
      {
        icon: UserPlus,
        value: stats.newEmployeesThisMonth,
        label: "New Employees",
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
        note: `${stats.pendingLeaveRequests} leave requests pending`,
        trend: stats.absentToday > 0 ? "down" : "flat",
        wash: "bg-[#e5e3dd]/70 dark:bg-[#2a2a28]/60",
        iconClass: "bg-surface-3 text-ink-2",
      },
    ],
    [stats],
  );

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((tile) => (
        <StatTile key={tile.label} {...tile} />
      ))}
    </div>
  );
}
