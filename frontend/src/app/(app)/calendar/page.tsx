"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Pencil,
  Trash2,
  PartyPopper,
  Plane,
  Lock,
  TriangleAlert,
} from "lucide-react";
import { HolidayDialog } from "@/components/calendar/holiday-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  deleteHoliday,
  getCalendar,
  listHolidays,
  HOLIDAY_TYPE_LABEL,
  HOLIDAY_TYPE_VARIANT,
  type Holiday,
} from "@/services/holiday.service";
import { getErrorMessage } from "@/lib/api";
import { formatDate, getInitials } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";
import { cn } from "@/lib/utils";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const iso = (date: Date) => date.toISOString().slice(0, 10);

/**
 * The 6×7 grid for a month, padded with the surrounding days so every row is
 * full. All arithmetic is in UTC to match how dates are stored.
 */
function buildGrid(year: number, month: number) {
  const first = new Date(Date.UTC(year, month, 1));
  const startOffset = first.getUTCDay();
  const start = new Date(first);
  start.setUTCDate(start.getUTCDate() - startOffset);

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(date.getUTCDate() + index);
    return {
      date,
      iso: iso(date),
      day: date.getUTCDate(),
      inMonth: date.getUTCMonth() === month,
      weekday: date.getUTCDay(),
    };
  });
}

export default function WorkCalendarPage() {
  const queryClient = useQueryClient();
  const isAdmin = useAuthStore((state) => state.isAdmin());

  const now = new Date();
  const [year, setYear] = React.useState(now.getUTCFullYear());
  const [month, setMonth] = React.useState(now.getUTCMonth());

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Holiday | null>(null);
  const [presetDate, setPresetDate] = React.useState<string | undefined>();

  const grid = React.useMemo(() => buildGrid(year, month), [year, month]);
  const rangeFrom = grid[0].iso;
  const rangeTo = grid[grid.length - 1].iso;

  const { data: calendar, isLoading } = useQuery({
    queryKey: ["calendar", rangeFrom, rangeTo],
    queryFn: () => getCalendar({ from: rangeFrom, to: rangeTo }),
  });

  const { data: yearHolidays } = useQuery({
    queryKey: ["holidays", year],
    queryFn: () => listHolidays({ year }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteHoliday(id),
    onSuccess: (result) => {
      toast.success("Holiday removed", {
        description:
          result.attendanceReverted > 0
            ? `${result.attendanceReverted} attendance record(s) were reverted.`
            : undefined,
      });
      void queryClient.invalidateQueries({ queryKey: ["holidays"] });
      void queryClient.invalidateQueries({ queryKey: ["calendar"] });
    },
    onError: (error) => toast.error(getErrorMessage(error), { duration: 7000 }),
  });

  const holidayByIso = React.useMemo(() => {
    const map = new Map<string, Holiday>();
    calendar?.holidays.forEach((holiday) => map.set(holiday.iso, holiday));
    return map;
  }, [calendar]);

  const weekOffDays = calendar?.weekOffDays ?? [0, 6];
  const todayIso = iso(new Date());

  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(year, month + delta, 1));
    setYear(next.getUTCFullYear());
    setMonth(next.getUTCMonth());
  };

  const openCreate = (date?: string) => {
    setEditing(null);
    setPresetDate(date);
    setDialogOpen(true);
  };

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Work calendar</h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            Holidays, week-offs and approved leave
            {calendar?.office ? ` · ${calendar.office.name}` : ""}
          </p>
        </div>

        {isAdmin && (
          <Button onClick={() => openCreate()}>
            <Plus className="size-4" />
            Add holiday
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_20rem]">
        {/* Month grid */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon-sm" onClick={() => shiftMonth(-1)} aria-label="Previous month">
                <ChevronLeft className="size-3.5" />
              </Button>
              <CardTitle className="min-w-[9.5rem] text-center">
                {MONTHS[month]} {year}
              </CardTitle>
              <Button variant="outline" size="icon-sm" onClick={() => shiftMonth(1)} aria-label="Next month">
                <ChevronRight className="size-3.5" />
              </Button>
            </div>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setYear(now.getUTCFullYear());
                setMonth(now.getUTCMonth());
              }}
            >
              Today
            </Button>
          </CardHeader>

          <CardContent>
            {/* Legend — the grid uses colour, so it must be named. */}
            <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-ink-muted">
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px] bg-brand-tint-strong" aria-hidden />
                Holiday
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px] bg-surface-3" aria-hidden />
                Week off
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px] bg-info" aria-hidden />
                On leave
              </span>
              {isAdmin && <span>· Click any day to add a holiday</span>}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {WEEKDAYS.map((label) => (
                <div
                  key={label}
                  className="pb-1 text-center text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
                >
                  {label}
                </div>
              ))}

              {isLoading
                ? Array.from({ length: 42 }).map((_, index) => (
                    <Skeleton key={index} className="h-[74px] rounded-lg" />
                  ))
                : grid.map((cell) => {
                    const holiday = holidayByIso.get(cell.iso);
                    const leave = calendar?.leaveByDate[cell.iso] ?? [];
                    const isWeekOff = weekOffDays.includes(cell.weekday);
                    const isToday = cell.iso === todayIso;

                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        disabled={!isAdmin}
                        onClick={() => isAdmin && openCreate(cell.iso)}
                        title={
                          holiday
                            ? holiday.name
                            : isAdmin
                              ? `Add a holiday on ${formatDate(cell.date)}`
                              : undefined
                        }
                        className={cn(
                          "flex h-[74px] flex-col rounded-lg border p-1.5 text-left transition-colors",
                          isAdmin && "hover:border-brand cursor-pointer",
                          !isAdmin && "cursor-default",
                          !cell.inMonth && "opacity-40",
                          holiday
                            ? "border-brand/40 bg-brand-tint"
                            : isWeekOff
                              ? "border-line bg-surface-3"
                              : "border-line bg-surface",
                          isToday && "ring-2 ring-brand ring-offset-1 ring-offset-surface",
                        )}
                      >
                        <span
                          className={cn(
                            "text-[11px] font-semibold tabular",
                            isToday ? "text-brand-deep" : "text-ink-2",
                          )}
                        >
                          {cell.day}
                        </span>

                        {holiday && (
                          <span className="mt-0.5 line-clamp-2 text-[10px] font-medium leading-tight text-brand-deep">
                            {holiday.name}
                          </span>
                        )}

                        {leave.length > 0 && (
                          <span className="mt-auto flex items-center gap-1 text-[10px] text-info">
                            <Plane className="size-2.5 shrink-0" aria-hidden />
                            {leave.length} away
                          </span>
                        )}
                      </button>
                    );
                  })}
            </div>
          </CardContent>
        </Card>

        {/* Holiday list for the year */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Holidays in {year}</CardTitle>
              <span className="text-xs text-ink-muted tabular">
                {yearHolidays?.length ?? 0}
              </span>
            </CardHeader>

            <CardContent>
              {!yearHolidays ? (
                <Skeleton className="h-40 w-full" />
              ) : yearHolidays.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-8 text-center">
                  <span className="grid size-10 place-items-center rounded-full bg-surface-3 text-ink-muted">
                    <PartyPopper className="size-5" />
                  </span>
                  <p className="text-sm font-medium text-ink">No holidays set</p>
                  <p className="text-xs text-ink-muted">
                    {isAdmin
                      ? "Add the year's holiday list to get started."
                      : "HR has not published the calendar yet."}
                  </p>
                </div>
              ) : (
                <ul className="space-y-2">
                  {yearHolidays.map((holiday) => (
                    <li
                      key={holiday.id}
                      className={cn(
                        "flex items-start gap-3 rounded-lg border border-line p-2.5",
                        holiday.isPast ? "bg-surface-2 opacity-70" : "bg-surface",
                      )}
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-tint text-[11px] font-semibold text-brand-deep tabular">
                        {new Date(holiday.date).getUTCDate()}
                      </span>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-ink">
                          {holiday.name}
                        </p>
                        <p className="text-[11px] text-ink-muted">
                          {formatDate(holiday.date)}
                          {holiday.weekday ? ` · ${holiday.weekday}` : ""}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <Badge variant={HOLIDAY_TYPE_VARIANT[holiday.type]}>
                            {HOLIDAY_TYPE_LABEL[holiday.type]}
                          </Badge>
                          {holiday.isOptional && <Badge variant="outline">Optional</Badge>}
                        </div>
                      </div>

                      {isAdmin && (
                        <div className="flex shrink-0 gap-0.5">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Edit ${holiday.name}`}
                            onClick={() => {
                              setEditing(holiday);
                              setPresetDate(undefined);
                              setDialogOpen(true);
                            }}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Delete ${holiday.name}`}
                            disabled={remove.isPending}
                            onClick={() => {
                              if (window.confirm(`Remove "${holiday.name}"?`)) {
                                remove.mutate(holiday.id);
                              }
                            }}
                          >
                            <Trash2 className="size-3.5 text-critical-ink" />
                          </Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Who is away this month */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Plane className="size-4 text-ink-muted" aria-hidden />
                {isAdmin ? "Away this month" : "My leave this month"}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {(() => {
                const entries = Object.entries(calendar?.leaveByDate ?? {})
                  .filter(([key]) => key.slice(0, 7) === `${year}-${String(month + 1).padStart(2, "0")}`)
                  .sort(([a], [b]) => a.localeCompare(b));

                if (entries.length === 0) {
                  return (
                    <p className="py-4 text-center text-xs text-ink-muted">
                      Nobody is on approved leave this month.
                    </p>
                  );
                }

                return (
                  <ul className="space-y-2.5">
                    {entries.slice(0, 8).map(([date, people]) => (
                      <li key={date}>
                        <p className="mb-1 text-[11px] font-medium text-ink-muted tabular">
                          {formatDate(date)}
                        </p>
                        <div className="space-y-1.5">
                          {people.map((entry) => (
                            <div
                              key={`${date}-${entry.requestId}`}
                              className="flex items-center gap-2"
                            >
                              <Avatar className="size-6">
                                {entry.employee.photoUrl && (
                                  <AvatarImage src={entry.employee.photoUrl} alt="" />
                                )}
                                <AvatarFallback className="text-[9px]">
                                  {getInitials(entry.employee.fullName)}
                                </AvatarFallback>
                              </Avatar>
                              <span className="min-w-0 flex-1 truncate text-[12px] text-ink">
                                {entry.employee.fullName}
                              </span>
                              <span
                                className="size-2 shrink-0 rounded-[2px]"
                                style={{
                                  background: entry.leaveType.colorHex ?? "var(--ink-muted)",
                                }}
                                aria-hidden
                              />
                              <span className="text-[10px] text-ink-muted">
                                {entry.leaveType.code}
                              </span>
                            </div>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                );
              })()}
            </CardContent>
          </Card>
        </div>
      </div>

      {!isAdmin && (
        <p className="mt-3 flex items-center gap-1.5 text-[11px] text-ink-muted">
          <Lock className="size-3" aria-hidden />
          Only HR can add or change holidays.
        </p>
      )}

      {isAdmin && (
        <p className="mt-3 flex items-start gap-1.5 text-[11px] text-ink-muted">
          <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
          Holidays affect leave day counts and payable days. Dates inside an already-paid
          payroll period cannot be changed.
        </p>
      )}

      <HolidayDialog
        holiday={editing}
        defaultDate={presetDate}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
      />
    </div>
  );
}
