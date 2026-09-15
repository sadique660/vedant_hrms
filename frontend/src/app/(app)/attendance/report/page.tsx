"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CalendarRange,
  ChevronDown,
  ChevronRight,
  Download,
  Loader2,
  TriangleAlert,
} from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api, apiGet, getErrorMessage } from "@/lib/api";
import { listDepartments } from "@/services/employee.service";
import { formatDate, humanizeEnum } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

interface ReportRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  department: string | null;
  designation: string | null;
  workMode: string;
  present: number;
  late: number;
  halfDay: number;
  workFromHome: number;
  onLeave: number;
  absent: number;
  holiday: number;
  weekOff: number;
  daysWorked: number;
  recordedDays: number;
  unrecordedDays: number;
  payableDays: number;
  workedHours: number;
  overtimeHours: number;
  lateMinutes: number;
}

interface MonthlyReport {
  monthLabel: string;
  daysInMonth: number;
  employees: ReportRow[];
  totals: {
    employees: number;
    daysWorked: number;
    absent: number;
    onLeave: number;
    payableDays: number;
    workedHours: number;
  };
}

interface DayRow {
  date: string;
  status: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  workedHours: number;
  overtimeHours: number;
  lateByMinutes: number;
  payableDayValue: number;
  remarks: string | null;
}

const STATUS_VARIANT: Record<string, "good" | "warning" | "critical" | "default"> = {
  PRESENT: "good",
  WORK_FROM_HOME: "good",
  LATE: "warning",
  HALF_DAY: "warning",
  ON_LEAVE: "default",
  HOLIDAY: "default",
  WEEK_OFF: "default",
  ABSENT: "critical",
};

/** The day-by-day detail behind one name, fetched only when opened. */
function EmployeeDays({
  employeeId,
  year,
  month,
}: {
  employeeId: string;
  year: number;
  month: number;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ["attendance-report", employeeId, year, month],
    queryFn: () =>
      apiGet<{ days: DayRow[] }>(`/attendance/report/${employeeId}`, {
        params: { year, month },
      }),
  });

  if (isLoading) return <Skeleton className="h-24 rounded-lg" />;

  const days = data?.days ?? [];
  if (days.length === 0) {
    return (
      <p className="py-3 text-xs text-ink-muted">
        Nothing was recorded for this employee in {MONTHS[month - 1]}.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Date</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Hours</TableHead>
            <TableHead className="text-right">Overtime</TableHead>
            <TableHead className="text-right">Late</TableHead>
            <TableHead className="text-right">Payable</TableHead>
            <TableHead>Remarks</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {days.map((day) => (
            <TableRow key={day.date}>
              <TableCell className="whitespace-nowrap text-[12px]">
                {formatDate(day.date)}
              </TableCell>
              <TableCell>
                <Badge variant={STATUS_VARIANT[day.status] ?? "default"}>
                  {humanizeEnum(day.status)}
                </Badge>
              </TableCell>
              <TableCell className="text-right tabular text-[12px]">{day.workedHours}</TableCell>
              <TableCell className="text-right tabular text-[12px]">{day.overtimeHours}</TableCell>
              <TableCell className="text-right tabular text-[12px]">
                {day.lateByMinutes ? `${day.lateByMinutes}m` : "—"}
              </TableCell>
              <TableCell className="text-right tabular text-[12px]">{day.payableDayValue}</TableCell>
              <TableCell className="max-w-[22rem] truncate text-[12px] text-ink-muted">
                {day.remarks || "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export default function AttendanceReportPage() {
  const isAdmin = useAuthStore((state) => state.isAdmin());
  const now = new Date();

  const [year, setYear] = React.useState(now.getFullYear());
  const [month, setMonth] = React.useState(now.getMonth() + 1);
  const [departmentId, setDepartmentId] = React.useState("");
  const [open, setOpen] = React.useState<string | null>(null);
  const [downloading, setDownloading] = React.useState(false);

  const { data: departments } = useQuery({
    queryKey: ["departments"],
    queryFn: () => listDepartments(),
    staleTime: 5 * 60_000,
    enabled: isAdmin,
  });

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["attendance-report", year, month, departmentId],
    queryFn: () =>
      apiGet<MonthlyReport>("/attendance/report", {
        params: { year, month, departmentId: departmentId || undefined },
      }),
    enabled: isAdmin,
  });

  /**
   * Fetched with the session's token and handed over as a blob.
   *
   * A plain link cannot carry the Authorization header, so the download would
   * arrive as a 401 saved to disk — a file that looks like a report until
   * someone opens it.
   */
  const download = async () => {
    setDownloading(true);
    try {
      const response = await api.get("/attendance/report/export/xlsx", {
        params: { year, month, departmentId: departmentId || undefined },
        responseType: "blob",
      });

      const url = URL.createObjectURL(response.data as Blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `attendance-${MONTHS[month - 1].toLowerCase()}-${year}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success("Report downloaded");
    } catch (downloadError) {
      toast.error(getErrorMessage(downloadError, "Could not build the report"));
    } finally {
      setDownloading(false);
    }
  };

  if (!isAdmin) {
    return (
      <Card>
        <CardContent className="py-14 text-center">
          <p className="text-sm font-semibold text-ink">Attendance reports are for HR</p>
          <p className="mt-1 text-xs text-ink-muted">
            Your own attendance is on the Attendance page.
          </p>
        </CardContent>
      </Card>
    );
  }

  const rows = data?.employees ?? [];
  const selectClass =
    "h-9 rounded-lg border border-line bg-surface px-3 text-sm text-ink-2 outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25";

  return (
    <div className="flex min-h-full flex-col">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Attendance report</h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            A month at a time, one row per employee. Open a row for the day-by-day detail.
          </p>
        </div>

        <Button onClick={download} disabled={downloading || rows.length === 0}>
          {downloading ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          Download Excel
        </Button>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-[13px] text-ink-muted">
          <CalendarRange className="size-4" aria-hidden />
          Month
        </span>

        <select
          value={month}
          onChange={(event) => setMonth(Number(event.target.value))}
          aria-label="Month"
          className={selectClass}
        >
          {MONTHS.map((name, index) => (
            <option key={name} value={index + 1}>
              {name}
            </option>
          ))}
        </select>

        <select
          value={year}
          onChange={(event) => setYear(Number(event.target.value))}
          aria-label="Year"
          className={selectClass}
        >
          {/* A few years either side: enough for a correction, not a time machine. */}
          {Array.from({ length: 6 }, (_unused, index) => now.getFullYear() - 4 + index).map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>

        <select
          value={departmentId}
          onChange={(event) => setDepartmentId(event.target.value)}
          aria-label="Filter by department"
          className={selectClass}
        >
          <option value="">All departments</option>
          {(departments ?? []).map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
      </div>

      {isError ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-critical-tint text-critical-ink">
              <TriangleAlert className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">Could not load the report</p>
            <p className="max-w-sm text-xs text-ink-muted">{getErrorMessage(error)}</p>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <Skeleton className="h-[420px] rounded-card" />
      ) : (
        <>
          <Card className="mb-4">
            <CardContent className="grid grid-cols-2 gap-4 py-4 sm:grid-cols-5">
              {[
                { label: "Employees", value: data?.totals.employees ?? 0 },
                { label: "Days worked", value: data?.totals.daysWorked ?? 0 },
                { label: "Absences", value: data?.totals.absent ?? 0 },
                { label: "On leave", value: data?.totals.onLeave ?? 0 },
                { label: "Payable days", value: data?.totals.payableDays ?? 0 },
              ].map((tile) => (
                <div key={tile.label}>
                  <p className="text-[11px] uppercase tracking-wider text-ink-muted">{tile.label}</p>
                  <p className="mt-0.5 text-lg font-semibold tabular text-ink">{tile.value}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8" />
                    <TableHead>Employee</TableHead>
                    <TableHead className="hidden lg:table-cell">Department</TableHead>
                    <TableHead className="text-right">Present</TableHead>
                    <TableHead className="text-right">Late</TableHead>
                    <TableHead className="text-right">Half</TableHead>
                    <TableHead className="text-right">Leave</TableHead>
                    <TableHead className="text-right">Absent</TableHead>
                    <TableHead className="text-right">Not recorded</TableHead>
                    <TableHead className="text-right">Payable</TableHead>
                    <TableHead className="text-right">Hours</TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {rows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={11} className="py-10 text-center text-sm text-ink-muted">
                        No employees to report on for {data?.monthLabel}.
                      </TableCell>
                    </TableRow>
                  )}

                  {rows.map((row) => {
                    const expanded = open === row.employeeId;
                    return (
                      <React.Fragment key={row.employeeId}>
                        <TableRow
                          className="cursor-pointer hover:bg-surface-2"
                          onClick={() => setOpen(expanded ? null : row.employeeId)}
                        >
                          <TableCell>
                            {expanded ? (
                              <ChevronDown className="size-4 text-ink-muted" aria-hidden />
                            ) : (
                              <ChevronRight className="size-4 text-ink-muted" aria-hidden />
                            )}
                          </TableCell>
                          <TableCell>
                            <p className="text-[13px] font-medium text-ink">{row.fullName}</p>
                            <p className="font-mono text-[11px] text-ink-muted">{row.employeeCode}</p>
                          </TableCell>
                          <TableCell className="hidden text-[12px] text-ink-2 lg:table-cell">
                            {row.department ?? "—"}
                          </TableCell>
                          <TableCell className="text-right tabular">{row.present}</TableCell>
                          <TableCell className="text-right tabular">{row.late}</TableCell>
                          <TableCell className="text-right tabular">{row.halfDay}</TableCell>
                          <TableCell className="text-right tabular">{row.onLeave}</TableCell>
                          <TableCell className="text-right tabular">{row.absent}</TableCell>
                          {/*
                            Days nobody marked are shown as their own number.
                            Counting them as absences would turn a gap in
                            record-keeping into an accusation against the person.
                          */}
                          <TableCell className="text-right tabular text-ink-muted">
                            {row.unrecordedDays}
                          </TableCell>
                          <TableCell className="text-right tabular font-medium">
                            {row.payableDays}
                          </TableCell>
                          <TableCell className="text-right tabular">{row.workedHours}</TableCell>
                        </TableRow>

                        {expanded && (
                          <TableRow>
                            <TableCell colSpan={11} className="bg-surface-2 p-4">
                              <EmployeeDays
                                employeeId={row.employeeId}
                                year={year}
                                month={month}
                              />
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
