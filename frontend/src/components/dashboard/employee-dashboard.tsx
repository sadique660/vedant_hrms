"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  Wallet,
  PartyPopper,
  Cake,
  ArrowRight,
  TriangleAlert,
  RefreshCw,
  Clock,
} from "lucide-react";
import { PunchCard } from "@/components/attendance/punch-card";
import { NoticesCard } from "@/components/dashboard/notices-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { apiGet, getErrorMessage } from "@/lib/api";
import { formatCurrency, formatDate, formatDateShort, getInitials, greetingForNow } from "@/lib/format";
import type { NoticeSummary, BirthdayEntry } from "@/types";

interface EmployeeDashboardData {
  employee: {
    id: string;
    fullName: string;
    employeeCode: string;
    photoUrl: string | null;
    department: { name: string } | null;
    designation: { title: string } | null;
  };
  leaveBalances: {
    id: string;
    leaveType: { id: string; name: string; code: string; colorHex: string | null };
    allocated: number;
    carriedForward: number;
    used: number;
    pending: number;
    available: number;
  }[];
  holidays: { id: string; name: string; date: string; type: string; isOptional: boolean }[];
  notices: NoticeSummary[];
  occasions: BirthdayEntry[];
  payslip: {
    id: string;
    netPay: number;
    grossEarnings: number;
    totalDeductions: number;
    status: string;
    payslipNumber: string | null;
    payrollRun: { month: number; year: number; payDate: string };
  } | null;
  pendingLeaveRequests: number;
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function EmployeeDashboard() {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["dashboard", "me"],
    queryFn: () => apiGet<EmployeeDashboardData>("/dashboard/me"),
  });

  if (isLoading) {
    return (
      <div className="flex min-h-full flex-col">
        <Skeleton className="mb-4 h-[232px] rounded-card" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Skeleton className="h-[260px] rounded-card" />
          <Skeleton className="h-[260px] rounded-card" />
          <Skeleton className="h-[260px] rounded-card" />
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="flex min-h-full flex-col">
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-critical-tint text-critical-ink">
              <TriangleAlert className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">Could not load your dashboard</p>
            <p className="max-w-sm text-xs text-ink-muted">{getErrorMessage(error)}</p>
            <Button size="sm" onClick={() => void refetch()} className="mt-1">
              <RefreshCw className="size-3.5" />
              Try again
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const firstName = data.employee.fullName.split(" ")[0];

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-4 flex items-center gap-3">
        <Avatar className="size-11 ring-1 ring-line">
          {data.employee.photoUrl && <AvatarImage src={data.employee.photoUrl} alt="" />}
          <AvatarFallback>{getInitials(data.employee.fullName)}</AvatarFallback>
        </Avatar>
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">
            Welcome, {firstName} <span aria-hidden>👋</span>
          </h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            {greetingForNow()} · {data.employee.designation?.title ?? "—"}
            {data.employee.department ? ` · ${data.employee.department.name}` : ""}
          </p>
        </div>
      </div>

      <div className="mb-4">
        <PunchCard />
      </div>

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Leave balance */}
        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarDays className="size-4 text-ink-muted" aria-hidden />
              Leave balance
            </CardTitle>
            <Link
              href="/leave"
              className="flex items-center gap-1 text-xs font-medium text-brand-strong hover:underline"
            >
              Apply <ArrowRight className="size-3" />
            </Link>
          </CardHeader>
          <CardContent className="flex-1">
            {data.leaveBalances.length === 0 ? (
              <p className="py-4 text-xs text-ink-muted">No leave types allocated yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {data.leaveBalances.slice(0, 5).map((balance) => (
                  <li key={balance.id} className="flex items-center gap-2.5">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-[3px]"
                      style={{ background: balance.leaveType.colorHex ?? "var(--ink-muted)" }}
                    />
                    <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">
                      {balance.leaveType.name}
                    </span>
                    <span className="text-[13px] font-semibold text-ink tabular">
                      {balance.available}
                    </span>
                    {balance.pending > 0 && (
                      <Badge variant="warning">{balance.pending} pending</Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Latest payslip */}
        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Wallet className="size-4 text-ink-muted" aria-hidden />
              Latest payslip
            </CardTitle>
          </CardHeader>
          <CardContent className="flex-1">
            {data.payslip ? (
              <>
                <p className="text-[11px] uppercase tracking-wider text-ink-muted">Net pay</p>
                <p className="mt-0.5 text-2xl font-semibold leading-none text-ink">
                  {formatCurrency(data.payslip.netPay)}
                </p>
                <p className="mt-1.5 text-xs text-ink-muted">
                  {MONTHS[data.payslip.payrollRun.month - 1]} {data.payslip.payrollRun.year} · paid{" "}
                  {formatDate(data.payslip.payrollRun.payDate)}
                </p>

                <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3 text-xs">
                  <div>
                    <dt className="text-ink-muted">Gross</dt>
                    <dd className="font-medium text-ink tabular">
                      {formatCurrency(data.payslip.grossEarnings)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Deductions</dt>
                    <dd className="font-medium text-ink tabular">
                      {formatCurrency(data.payslip.totalDeductions)}
                    </dd>
                  </div>
                </dl>

                <Badge
                  variant={data.payslip.status === "PAID" ? "good" : "warning"}
                  className="mt-3"
                >
                  {data.payslip.status.toLowerCase()}
                </Badge>
              </>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 py-6 text-center">
                <span className="grid size-10 place-items-center rounded-full bg-surface-3 text-ink-muted">
                  <Wallet className="size-5" />
                </span>
                <p className="text-sm font-medium text-ink">No payslip yet</p>
                <p className="text-xs text-ink-muted">
                  Your first payslip will appear after the next payroll run.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Upcoming holidays */}
        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <PartyPopper className="size-4 text-ink-muted" aria-hidden />
              Upcoming holidays
            </CardTitle>
          </CardHeader>
          <CardContent className="flex-1">
            {data.holidays.length === 0 ? (
              <p className="py-4 text-xs text-ink-muted">No holidays scheduled.</p>
            ) : (
              <ul className="space-y-2.5">
                {data.holidays.map((holiday) => (
                  <li key={holiday.id} className="flex items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-3 text-[11px] font-semibold text-ink-2 tabular">
                      {new Date(holiday.date).getUTCDate()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-ink">{holiday.name}</p>
                      <p className="text-[11px] text-ink-muted">
                        {formatDate(holiday.date)}
                        {holiday.isOptional ? " · optional" : ""}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <NoticesCard notices={data.notices} />

        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Cake className="size-4 text-ink-muted" aria-hidden />
              Birthdays &amp; anniversaries
            </CardTitle>
            <span className="text-xs text-ink-muted">Next 7 days</span>
          </CardHeader>
          <CardContent className="flex-1">
            {data.occasions.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 py-8 text-center">
                <span className="grid size-10 place-items-center rounded-full bg-surface-3 text-ink-muted">
                  <Clock className="size-5" />
                </span>
                <p className="text-sm font-medium text-ink">Nothing coming up</p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {data.occasions.slice(0, 6).map((entry) => (
                  <li
                    key={`${entry.id}-${entry.occasion}`}
                    className="flex items-center gap-3"
                  >
                    <Avatar className="size-8">
                      {entry.photoUrl && <AvatarImage src={entry.photoUrl} alt="" />}
                      <AvatarFallback>{getInitials(entry.fullName)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-ink">
                        {entry.fullName}
                      </p>
                      <p className="truncate text-[11px] text-ink-muted">
                        {entry.occasion === "BIRTHDAY"
                          ? "Birthday"
                          : `${entry.years} year${entry.years === 1 ? "" : "s"} at VedantHR`}
                      </p>
                    </div>
                    <Badge variant="default">{formatDateShort(entry.date)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
