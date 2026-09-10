"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Search,
  MapPin,
  MapPinOff,
  Navigation,
  Smartphone,
  Users,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { getDailyRoster } from "@/services/attendance.service";
import { listDepartments } from "@/services/employee.service";
import { formatDate, formatDuration, formatTime, getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AttendanceStatus } from "@/types";
import { SelfieViewer } from "@/components/attendance/selfie-viewer";
import { TrackDialog } from "@/components/attendance/track-dialog";
import { WORK_MODE_HINT, WORK_MODE_LABEL } from "@/types";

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

/** Order matters: these read left-to-right as "good → needs attention". */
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

/**
 * Filter options. "Present" is the GROUP, not the literal status — selecting it
 * with a bare `PRESENT` would hide the late arrivals it claims to include.
 */
const FILTER_OPTIONS: { value: string; label: string; indent?: boolean }[] = [
  { value: "", label: "All statuses" },
  { value: PRESENT_GROUP, label: "Present (incl. late)" },
  { value: "PRESENT", label: "On time only", indent: true },
  { value: "LATE", label: "Late", indent: true },
  { value: "HALF_DAY", label: "Half day", indent: true },
  { value: "WORK_FROM_HOME", label: "Work from home", indent: true },
  { value: "ABSENT", label: "Absent" },
  { value: "ON_LEAVE", label: "On leave" },
  { value: "WEEK_OFF", label: "Week off" },
  { value: "HOLIDAY", label: "Holiday" },
];

const toIso = (date: Date) => date.toISOString().slice(0, 10);

function DailyRoster() {
  // Lets the attendance summary chips deep-link straight to a filtered roster,
  // e.g. /attendance/daily?status=ABSENT.
  const searchParams = useSearchParams();

  const [date, setDate] = React.useState(() => toIso(new Date()));
  const [search, setSearch] = React.useState("");
  const [departmentId, setDepartmentId] = React.useState("");
  const [status, setStatus] = React.useState(() => searchParams.get("status") ?? "");

  const { data: departments } = useQuery({
    queryKey: ["departments"],
    queryFn: () => listDepartments(),
    staleTime: 5 * 60_000,
  });

  const { data, isLoading } = useQuery({
    queryKey: ["attendance", "daily", date, departmentId, status],
    queryFn: () =>
      getDailyRoster({
        date,
        departmentId: departmentId || undefined,
        status: status || undefined,
      }),
  });

  // Search filters client-side so typing doesn't refetch the whole roster.
  const rows = React.useMemo(() => {
    if (!data) return [];
    const needle = search.trim().toLowerCase();
    if (!needle) return data.rows;
    return data.rows.filter((row) =>
      [row.employee.fullName, row.employee.employeeCode, row.employee.department?.name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [data, search]);

  const shiftDay = (days: number) => {
    const next = new Date(`${date}T00:00:00.000Z`);
    next.setUTCDate(next.getUTCDate() + days);
    setDate(toIso(next));
  };

  const isToday = date === toIso(new Date());

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-3">
        <Button variant="ghost" size="sm" asChild className="-ml-2">
          <Link href="/attendance">
            <ArrowLeft className="size-3.5" />
            My attendance
          </Link>
        </Button>
      </div>

      <div className="mb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">Team roster</h1>
        <p className="mt-0.5 text-sm text-ink-muted">
          Everyone&apos;s attendance for a single day, with GPS verification.
        </p>
      </div>

      {/* Filters in one row above the table */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" onClick={() => shiftDay(-1)} aria-label="Previous day">
            <ChevronLeft className="size-3.5" />
          </Button>
          <Input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="h-8 w-[10.5rem] text-xs"
            aria-label="Roster date"
          />
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => shiftDay(1)}
            disabled={isToday}
            aria-label="Next day"
          >
            <ChevronRight className="size-3.5" />
          </Button>
          {!isToday && (
            <Button variant="ghost" size="sm" onClick={() => setDate(toIso(new Date()))}>
              Today
            </Button>
          )}
        </div>

        <div className="relative min-w-[11rem] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name or code"
            className="h-8 pl-8 text-xs"
            aria-label="Search roster"
          />
        </div>

        <select
          value={departmentId}
          onChange={(event) => setDepartmentId(event.target.value)}
          aria-label="Filter by department"
          className="h-8 rounded-lg border border-line bg-surface px-2.5 text-xs text-ink-2 outline-none focus-visible:border-brand"
        >
          <option value="">All departments</option>
          {departments?.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>

        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          aria-label="Filter by status"
          className="h-8 rounded-lg border border-line bg-surface px-2.5 text-xs text-ink-2 outline-none focus-visible:border-brand"
        >
          {FILTER_OPTIONS.map((option) => (
            <option key={option.value || "all"} value={option.value}>
              {option.indent ? `  · ${option.label}` : option.label}
            </option>
          ))}
        </select>
      </div>

      {/* Summary chips. The present figure above them is the rollup — late and
          half-day arrivals are inside it and also listed as their own chip. */}
      {data && (
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px]">
          {/* Always the whole day, never the filtered subset. */}
          <span className="text-ink-2">
            <span className="text-[15px] font-semibold text-ink tabular">
              {data.totals.present}
            </span>{" "}
            of {data.totalEmployees} present
          </span>
          {data.totals.late > 0 && (
            <span className="text-[11px] text-ink-muted">
              includes {data.totals.late} late
              {data.totals.halfDay > 0 ? ` · ${data.totals.halfDay} half day` : ""}
            </span>
          )}
          {status && (
            <span className="flex items-center gap-1.5 text-[11px] text-ink-muted">
              · showing {rows.length}
              <button
                type="button"
                onClick={() => setStatus("")}
                className="rounded px-1.5 py-px text-brand-strong hover:underline"
              >
                clear filter
              </button>
            </span>
          )}
        </div>
      )}

      {data && (
        <div className="mb-4 flex flex-wrap gap-2">
          {SUMMARY_ORDER.filter((key) => data.summary[key]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatus(status === key ? "" : key)}
              className={cn(
                "flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition-colors",
                status === key
                  ? "border-brand bg-brand-tint text-brand-deep"
                  : "border-line bg-surface text-ink-2 hover:bg-surface-2",
              )}
            >
              <span className="font-semibold tabular">{data.summary[key]}</span>
              <span className="capitalize">{key.replace(/_/g, " ").toLowerCase()}</span>
            </button>
          ))}
        </div>
      )}

      <Card>
        <CardContent className="px-0 py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Employee</TableHead>
                <TableHead className="hidden lg:table-cell">Department</TableHead>
                <TableHead>Check in</TableHead>
                <TableHead>Check out</TableHead>
                <TableHead className="hidden sm:table-cell">Worked</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden pr-5 xl:table-cell">Verification</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {isLoading &&
                Array.from({ length: 8 }).map((_, index) => (
                  <TableRow key={index} className="hover:bg-transparent">
                    <TableCell colSpan={7} className="pl-5">
                      <Skeleton className="h-9 w-full" />
                    </TableCell>
                  </TableRow>
                ))}

              {!isLoading && rows.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={7} className="py-14 text-center">
                    <span className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
                      <Users className="size-5" />
                    </span>
                    <p className="text-sm font-medium text-ink">No matching employees</p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Try a different date or clear the filters.
                    </p>
                  </TableCell>
                </TableRow>
              )}

              {rows.map((row) => {
                const checkIn = row.attendance?.locations?.find(
                  (l) => l.punchType === "CHECK_IN",
                );
                const selfies = (row.attendance?.locations ?? []).filter((l) => l.selfieUrl);
                /*
                 * Office staff report a trail too, so both tracked modes get the
                 * affordance. Work mode is per-day: someone moved off field work
                 * last week still has a trail for the days they were out, and
                 * the row carries the mode that applied on THIS date.
                 */
                const canTrack =
                  (row.workMode === "FIELD" || row.workMode === "OFFICE") &&
                  Boolean(row.attendance);

                return (
                  <TableRow key={row.employee.id}>
                    <TableCell className="pl-5">
                      <Link
                        href={`/employees/${row.employee.id}`}
                        className="flex items-center gap-2.5 outline-none focus-visible:underline"
                      >
                        <Avatar className="size-8">
                          {row.employee.photoUrl && (
                            <AvatarImage src={row.employee.photoUrl} alt="" />
                          )}
                          <AvatarFallback>{getInitials(row.employee.fullName)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate text-[13px] font-medium text-ink">
                            <span className="truncate">{row.employee.fullName}</span>
                            {/*
                              Every mode is labelled, office included. It used to
                              be hidden as the unremarkable default, which left
                              the reader unable to tell "office" from "the badge
                              did not render" — and made the column useless for
                              scanning who is meant to be where.
                            */}
                            <span
                              className={cn(
                                "shrink-0 rounded px-1 py-px text-[9px] font-semibold uppercase tracking-wide ring-1",
                                row.workMode === "FIELD"
                                  ? "text-info ring-info/30"
                                  : row.workMode === "REMOTE"
                                    ? "text-violet ring-violet/30"
                                    : "text-ink-muted ring-line-strong",
                              )}
                              title={WORK_MODE_HINT[row.workMode]}
                            >
                              {WORK_MODE_LABEL[row.workMode]}
                            </span>
                          </p>
                          <p className="truncate font-mono text-[11px] text-ink-muted">
                            {row.employee.employeeCode}
                          </p>
                        </div>
                      </Link>
                    </TableCell>

                    <TableCell className="hidden text-[13px] lg:table-cell">
                      {row.employee.department?.name ?? "—"}
                    </TableCell>

                    <TableCell className="text-[13px] tabular">
                      {formatTime(row.attendance?.checkInAt)}
                      {row.attendance && row.attendance.lateByMinutes > 0 && (
                        <span className="block text-[11px] text-warning-ink tabular">
                          +{row.attendance.lateByMinutes}m late
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="text-[13px] tabular">
                      {formatTime(row.attendance?.checkOutAt)}
                    </TableCell>

                    <TableCell className="hidden text-[13px] tabular sm:table-cell">
                      {row.attendance && row.attendance.workedMinutes > 0
                        ? formatDuration(row.attendance.workedMinutes)
                        : "—"}
                    </TableCell>

                    <TableCell>
                      <Badge variant={STATUS_VARIANT[row.status]}>
                        {row.status.replace(/_/g, " ").toLowerCase()}
                      </Badge>
                    </TableCell>

                    <TableCell className="hidden pr-5 xl:table-cell">
                      <div className="flex items-center gap-2 text-[11px]">
                        {checkIn ? (
                          <>
                            {/*
                              Distance only means "violation" for office staff. A
                              field rep 9 km away is doing their job, so the same
                              number must not be painted red for them.
                            */}
                            {row.workMode === "FIELD" ? (
                              <span
                                className="flex min-w-0 items-center gap-1 text-info"
                                title={
                                  row.punchLocation?.accuracyMeters
                                    ? `GPS accurate to ~${row.punchLocation.accuracyMeters} m`
                                    : undefined
                                }
                              >
                                <Navigation className="size-3 shrink-0" aria-hidden />
                                <span className="truncate">
                                  {row.punchLocation?.address ??
                                    row.punchLocation?.distanceLabel ??
                                    "in the field"}
                                </span>
                              </span>
                            ) : (
                              <span
                                className={cn(
                                  "flex items-center gap-1",
                                  checkIn.isWithinGeofence ? "text-good-ink" : "text-critical-ink",
                                )}
                              >
                                {checkIn.isWithinGeofence ? (
                                  <MapPin className="size-3" aria-hidden />
                                ) : (
                                  <MapPinOff className="size-3" aria-hidden />
                                )}
                                {checkIn.distanceMeters
                                  ? `${Math.round(Number(checkIn.distanceMeters))}m`
                                  : "no GPS"}
                              </span>
                            )}
                            {selfies.map((location) => (
                              <SelfieViewer
                                key={location.id}
                                location={location}
                                employeeName={row.employee.fullName}
                                date={formatDate(data?.date)}
                              />
                            ))}
                            {checkIn.deviceModel && (
                              <span
                                className="flex items-center gap-1 text-ink-muted"
                                title={checkIn.deviceModel}
                              >
                                <Smartphone className="size-3" aria-hidden />
                              </span>
                            )}
                            {checkIn.isMockLocation && (
                              <Badge variant="critical">Mocked</Badge>
                            )}
                          </>
                        ) : row.attendance?.source === "MANUAL" ? (
                          <Badge variant="outline">Manual entry</Badge>
                        ) : (
                          <span className="text-[11px] text-ink-muted">—</span>
                        )}
  
                        {/*
                          The trail belongs beside the punch it continues from,
                          not on a profile page. Shown for field staff who have an
                          attendance row for this day — including a manual one,
                          where "was anything actually reported?" is exactly the
                          question being asked.
                        */}
                        {canTrack && (
                          <TrackDialog
                            employeeId={row.employee.id}
                            employeeName={row.employee.fullName}
                            date={date}
                            dateLabel={formatDate(data?.date)}
                          />
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * useSearchParams opts the subtree into client rendering during prerender, so
 * Next requires a Suspense boundary above it.
 */
export default function DailyRosterPage() {
  return (
    <React.Suspense fallback={<Skeleton className="h-[520px] rounded-card" />}>
      <DailyRoster />
    </React.Suspense>
  );
}
