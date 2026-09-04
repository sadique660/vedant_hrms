"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronDown, RefreshCw, TriangleAlert } from "lucide-react";
import { StatCards } from "@/components/dashboard/stat-cards";
import { AttendanceChart } from "@/components/dashboard/attendance-chart";
import { PayRunsCard } from "@/components/dashboard/pay-runs-card";
import { ServiceLengthChart } from "@/components/dashboard/service-length-chart";
import { EmployeePayrollTable } from "@/components/dashboard/employee-payroll-table";
import { OccasionsCard } from "@/components/dashboard/occasions-card";
import { NoticesCard } from "@/components/dashboard/notices-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet, getErrorMessage } from "@/lib/api";
import { deriveNameFromEmail, formatDateRange, formatDayLong, greetingForNow } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";
import type { AdminDashboard } from "@/types";

/** The date-range control sits in one row above the charts, per the design. */
function DateRangeControl() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);

  return (
    <button
      type="button"
      className="flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink-2 transition-colors hover:bg-surface-2"
    >
      <CalendarDays className="size-3.5 text-ink-muted" />
      <span className="hidden sm:inline">{formatDateRange(start, now)}</span>
      <span className="sm:hidden">This month</span>
      <ChevronDown className="size-3.5 text-ink-muted" />
    </button>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-[168px] rounded-card" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Skeleton className="h-[330px] rounded-card" />
        <Skeleton className="h-[330px] rounded-card" />
        <Skeleton className="h-[330px] rounded-card" />
      </div>
      <Skeleton className="h-[420px] rounded-card" />
    </div>
  );
}

export function AdminDashboard() {
  const user = useAuthStore((state) => state.user);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["dashboard", "admin"],
    queryFn: () => apiGet<AdminDashboard>("/dashboard/admin"),
  });

  const firstName = user?.employee?.firstName ?? deriveNameFromEmail(user?.email);

  return (
    <div className="flex min-h-full flex-col">

      {/* The date range moved out of the old per-page header and now sits with
          the content it filters. */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">
            Welcome, {firstName} <span aria-hidden>👋</span>
          </h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            {greetingForNow()} · {formatDayLong()}
          </p>
        </div>
        <DateRangeControl />
      </div>

      {isLoading && <DashboardSkeleton />}

      {isError && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-critical-tint text-critical-ink">
              <TriangleAlert className="size-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">Could not load the dashboard</p>
              <p className="mt-1 max-w-sm text-xs text-ink-muted">{getErrorMessage(error)}</p>
            </div>
            <Button onClick={() => void refetch()} size="sm" className="mt-1">
              <RefreshCw className="size-3.5" />
              Try again
            </Button>
          </CardContent>
        </Card>
      )}

      {data && (
        <div className={isFetching ? "space-y-4 opacity-70 transition-opacity" : "space-y-4"}>
          <StatCards stats={data.stats} />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <AttendanceChart data={data.attendanceTrend} />
            <PayRunsCard payRun={data.payRun} />
            <ServiceLengthChart data={data.serviceLength} />
          </div>

          <EmployeePayrollTable rows={data.employeePayroll} />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <OccasionsCard entries={data.birthdays} />
            <NoticesCard notices={data.notices} />
          </div>
        </div>
      )}
    </div>
  );
}
