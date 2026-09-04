"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarCheck,
  Clock,
  TrendingUp,
  AlertTriangle,
  Users,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Smartphone,
} from "lucide-react";
import { PunchCard } from "@/components/attendance/punch-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getDailyRoster, getHistory } from "@/services/attendance.service";
import { formatDate, formatDuration, formatTime } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";
import type { AttendanceStatus } from "@/types";

const STATUS_VARIANT: Record<
  AttendanceStatus,
  "good" | "warning" | "critical" | "info" | "default"
> = {
  PRESENT: "good",
  WORK_FROM_HOME: "info",
  LATE: "warning",
  HALF_DAY: "warning",
  ABSENT: "critical",
  ON_LEAVE: "info",
  HOLIDAY: "default",
  WEEK_OFF: "default",
};

/** Reads left-to-right as "fine → needs attention". */
const SUMMARY_ORDER: AttendanceStatus[] = [
  "PRESENT",
  "LATE",
  "WORK_FROM_HOME",
  "HALF_DAY",
  "ON_LEAVE",
  "ABSENT",
  "WEEK_OFF",
  "HOLIDAY",
];

/** Mirrors PRESENT_STATUSES on the server — everyone who actually turned up. */
const PRESENT_GROUP = "PRESENT,LATE,HALF_DAY,WORK_FROM_HOME";

/** Status swatches. Every chip also carries its label, never colour alone. */
const STATUS_DOT: Record<AttendanceStatus, string> = {
  PRESENT: "var(--good)",
  LATE: "var(--warning)",
  WORK_FROM_HOME: "var(--info)",
  HALF_DAY: "var(--warning)",
  ON_LEAVE: "var(--info)",
  ABSENT: "var(--critical)",
  WEEK_OFF: "var(--ink-muted)",
  HOLIDAY: "var(--ink-muted)",
};

function StatTile({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <Card>
      <CardContent className="pt-5">
        <span className="mb-3 grid size-8 place-items-center rounded-full bg-surface-3 text-ink-2">
          <Icon className="size-4" aria-hidden />
        </span>
        <p className="text-2xl font-semibold leading-none text-ink tabular">{value}</p>
        <p className="mt-1.5 text-[13px] text-ink-2">{label}</p>
        {sub && <p className="mt-0.5 text-[11px] text-ink-muted">{sub}</p>}
      </CardContent>
    </Card>
  );
}

const PAGE_SIZE = 15;

export default function AttendancePage() {
  const isAdmin = useAuthStore((state) => state.isAdmin());
  const user = useAuthStore((state) => state.user);
  const [page, setPage] = React.useState(1);

  // Administrator logins carry no employee record, so they have no attendance
  // of their own — the personal sections simply do not apply to them.
  const hasEmployeeRecord = Boolean(user?.employee);

  const { data, isLoading } = useQuery({
    queryKey: ["attendance", "history", page],
    queryFn: () => getHistory({ page, limit: PAGE_SIZE }),
    enabled: hasEmployeeRecord,
  });

  /** Today's org-wide attendance, so HR sees the team without navigating away. */
  const { data: roster } = useQuery({
    queryKey: ["attendance", "daily", "summary"],
    queryFn: () => getDailyRoster({}),
    enabled: isAdmin,
    refetchInterval: 60_000,
  });

  const summary = data?.summary;

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Attendance</h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            Check in and out with GPS verification, and review your history.
          </p>
        </div>

        {isAdmin && (
          <Button asChild variant="outline">
            <Link href="/attendance/daily">
              <Users className="size-4" />
              Team roster
            </Link>
          </Button>
        )}
      </div>

      {/* Team attendance first for HR — it is why they opened this page. */}
      {isAdmin && roster && (
        <Card className="mb-4">
          <CardHeader>
            <div>
              <CardTitle>Team attendance today</CardTitle>
              <p className="mt-0.5 text-xs text-ink-muted">
                {formatDate(roster.date)} · {roster.totalEmployees} employees
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/attendance/daily">
                Open roster
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>

          <CardContent>
            {/* Present is the headline: a late arrival still turned up, so it is
                counted here AND called out below, not shown instead of present. */}
            <div className="flex flex-wrap items-stretch gap-3">
              <Link
                href={`/attendance/daily?status=${PRESENT_GROUP}`}
                className="rounded-lg border border-good/30 bg-good-tint px-4 py-3 transition-colors hover:border-good"
              >
                <p className="text-2xl font-semibold leading-none text-good-ink tabular">
                  {roster.totals.present}
                  <span className="ml-1 text-sm font-normal text-ink-muted">
                    / {roster.totalEmployees}
                  </span>
                </p>
                <p className="mt-1 text-[13px] font-medium text-ink-2">Present today</p>
                {(roster.totals.late > 0 ||
                  roster.totals.halfDay > 0 ||
                  roster.totals.workFromHome > 0) && (
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    {[
                      roster.totals.late > 0 ? `${roster.totals.late} late` : null,
                      roster.totals.halfDay > 0 ? `${roster.totals.halfDay} half day` : null,
                      roster.totals.workFromHome > 0
                        ? `${roster.totals.workFromHome} from home`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </Link>

              <div className="flex flex-wrap gap-2">
                {SUMMARY_ORDER.filter((key) => roster.summary[key]).map((key) => (
                  <Link
                    key={key}
                    href={`/attendance/daily?status=${key}`}
                    className="flex h-fit items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs transition-colors hover:border-line-strong hover:bg-surface-3"
                  >
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-[3px]"
                      style={{ background: STATUS_DOT[key] }}
                    />
                    <span className="text-[15px] font-semibold text-ink tabular">
                      {roster.summary[key]}
                    </span>
                    <span className="capitalize text-ink-2">
                      {key.replace(/_/g, " ").toLowerCase()}
                    </span>
                  </Link>
                ))}
              </div>
            </div>

            {Object.keys(roster.summary).length === 0 && (
              <p className="py-3 text-xs text-ink-muted">
                No attendance recorded yet today.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Personal punch card — only for accounts that are actually employees. */}
      {hasEmployeeRecord ? (
        <div className="mb-4">
          <PunchCard />
        </div>
      ) : (
        <Card className="mb-4">
          <CardContent className="py-8 text-center">
            <p className="text-sm font-medium text-ink">
              This account has no employee record
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-ink-muted">
              <span className="font-medium text-ink-2">{user?.email}</span>{" "}
              is an administrator login, so it has no attendance of its own. Use the team
              roster to review and correct everyone else&apos;s.
            </p>
          </CardContent>
        </Card>
      )}

      {hasEmployeeRecord && summary && (
        <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatTile
            icon={CalendarCheck}
            label="Days present"
            value={String(summary.present)}
            sub={`${summary.absent} absent · ${summary.halfDay} half day`}
          />
          <StatTile
            icon={Clock}
            label="Hours worked"
            value={`${Math.round(summary.totalWorkedMinutes / 60)}h`}
            sub={`${formatDate(summary.from)} – ${formatDate(summary.to)}`}
          />
          <StatTile
            icon={AlertTriangle}
            label="Late arrivals"
            value={String(summary.late)}
            sub={`${summary.totalLateMinutes} minutes total`}
          />
          <StatTile
            icon={TrendingUp}
            label="Overtime"
            value={formatDuration(summary.totalOvertimeMinutes)}
            sub={`${summary.weekOff} week-offs · ${summary.holiday} holidays`}
          />
        </div>
      )}

      {hasEmployeeRecord && (
      <Card>
        <CardHeader>
          <CardTitle>Attendance history</CardTitle>
          {data?.meta && (
            <p className="text-xs text-ink-muted tabular">
              {data.meta.total} record{data.meta.total === 1 ? "" : "s"}
            </p>
          )}
        </CardHeader>

        <CardContent className="px-0 pb-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Date</TableHead>
                <TableHead>Check in</TableHead>
                <TableHead>Check out</TableHead>
                <TableHead className="hidden sm:table-cell">Worked</TableHead>
                <TableHead className="hidden lg:table-cell">Late / OT</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden pr-5 xl:table-cell">Verified</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {isLoading &&
                Array.from({ length: 6 }).map((_, index) => (
                  <TableRow key={index} className="hover:bg-transparent">
                    <TableCell colSpan={7} className="pl-5">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))}

              {!isLoading && data?.items.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={7} className="py-12 text-center text-sm text-ink-muted">
                    No attendance recorded in this period.
                  </TableCell>
                </TableRow>
              )}

              {data?.items.map((row) => {
                const checkInPunch = row.locations?.find((l) => l.punchType === "CHECK_IN");

                return (
                  <TableRow key={row.id}>
                    <TableCell className="pl-5">
                      <span className="text-[13px] font-medium text-ink tabular">
                        {formatDate(row.date)}
                      </span>
                      <span className="block text-[11px] text-ink-muted">
                        {new Date(row.date).toLocaleDateString("en-IN", { weekday: "short" })}
                      </span>
                    </TableCell>

                    <TableCell className="text-[13px] tabular">
                      {formatTime(row.checkInAt)}
                    </TableCell>

                    <TableCell className="text-[13px] tabular">
                      {formatTime(row.checkOutAt)}
                    </TableCell>

                    <TableCell className="hidden text-[13px] tabular sm:table-cell">
                      {row.workedMinutes > 0 ? formatDuration(row.workedMinutes) : "—"}
                    </TableCell>

                    <TableCell className="hidden text-xs lg:table-cell">
                      {row.lateByMinutes > 0 && (
                        <span className="text-warning-ink tabular">
                          +{row.lateByMinutes}m late
                        </span>
                      )}
                      {row.lateByMinutes > 0 && row.overtimeMinutes > 0 && " · "}
                      {row.overtimeMinutes > 0 && (
                        <span className="text-info tabular">
                          {formatDuration(row.overtimeMinutes)} OT
                        </span>
                      )}
                      {row.lateByMinutes === 0 && row.overtimeMinutes === 0 && (
                        <span className="text-ink-muted">—</span>
                      )}
                    </TableCell>

                    <TableCell>
                      <Badge variant={STATUS_VARIANT[row.status]}>
                        {row.status.replace(/_/g, " ").toLowerCase()}
                      </Badge>
                    </TableCell>

                    <TableCell className="hidden pr-5 xl:table-cell">
                      <div className="flex items-center gap-2 text-[11px] text-ink-muted">
                        {checkInPunch?.isWithinGeofence && (
                          <span className="flex items-center gap-1" title="Inside office geofence">
                            <MapPin className="size-3" aria-hidden />
                            {checkInPunch.distanceMeters
                              ? `${Math.round(Number(checkInPunch.distanceMeters))}m`
                              : "GPS"}
                          </span>
                        )}
                        {checkInPunch?.deviceId && (
                          <span title={checkInPunch.deviceModel ?? checkInPunch.deviceId}>
                            <Smartphone className="size-3" aria-hidden />
                          </span>
                        )}
                        {row.source === "MANUAL" && <Badge variant="outline">Manual</Badge>}
                        {!checkInPunch && row.source !== "MANUAL" && "—"}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>

        {data?.meta && data.meta.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-line px-5 py-3">
            <p className="text-xs text-ink-muted tabular">
              Page {data.meta.page} of {data.meta.totalPages}
            </p>
            <div className="flex gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={!data.meta.hasPreviousPage}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="size-3.5" />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!data.meta.hasNextPage}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>
      )}
    </div>
  );
}
