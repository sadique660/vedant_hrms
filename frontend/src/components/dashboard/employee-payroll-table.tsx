"use client";

import * as React from "react";
import { Search, SlidersHorizontal, CheckCircle2, Clock3, FileText, PauseCircle } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate, getInitials } from "@/lib/format";
import type { EmployeePayrollRow, PayslipStatus } from "@/types";

/** Status pairs a reserved color with an icon AND a label — never color alone. */
const STATUS_META: Record<
  PayslipStatus,
  { label: string; variant: "good" | "warning" | "default" | "info"; icon: typeof CheckCircle2 }
> = {
  PAID: { label: "Paid", variant: "good", icon: CheckCircle2 },
  GENERATED: { label: "Pending", variant: "warning", icon: Clock3 },
  DRAFT: { label: "Draft", variant: "default", icon: FileText },
  ON_HOLD: { label: "On hold", variant: "info", icon: PauseCircle },
};

interface EmployeePayrollTableProps {
  rows: EmployeePayrollRow[];
}

export function EmployeePayrollTable({ rows }: EmployeePayrollTableProps) {
  const [query, setQuery] = React.useState("");

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) =>
      [row.fullName, row.email, row.position, row.department, row.employeeCode]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [rows, query]);

  return (
    <Card>
      <CardHeader className="flex-wrap gap-3">
        <CardTitle>Employee Details &amp; Payroll</CardTitle>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search"
              className="h-8 w-36 pl-8 text-xs sm:w-48"
              aria-label="Search employees"
            />
          </div>
          <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
            <SlidersHorizontal className="size-3.5" />
            Filter
          </Button>
        </div>
      </CardHeader>

      <CardContent className="px-0 pb-0">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-12 pl-5">No</TableHead>
              <TableHead>Employee Name</TableHead>
              <TableHead className="hidden md:table-cell">Email</TableHead>
              <TableHead>Position</TableHead>
              <TableHead className="text-right">Salary</TableHead>
              <TableHead>Payment Status</TableHead>
              <TableHead className="hidden pr-5 lg:table-cell">Transfer Schedule</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {filtered.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={7} className="py-10 text-center text-sm text-ink-muted">
                  {rows.length === 0
                    ? "No employees yet."
                    : `No employees match “${query}”.`}
                </TableCell>
              </TableRow>
            )}

            {filtered.map((row, index) => {
              const status = STATUS_META[row.paymentStatus] ?? STATUS_META.DRAFT;
              const StatusIcon = status.icon;

              return (
                <TableRow key={row.id}>
                  <TableCell className="pl-5 text-xs text-ink-muted tabular">
                    {String(index + 1).padStart(2, "0")}
                  </TableCell>

                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <Avatar className="size-7">
                        {row.photoUrl && <AvatarImage src={row.photoUrl} alt="" />}
                        <AvatarFallback>{getInitials(row.fullName)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium text-ink">{row.fullName}</p>
                        <p className="truncate text-[11px] text-ink-muted md:hidden">{row.email}</p>
                      </div>
                    </div>
                  </TableCell>

                  <TableCell className="hidden max-w-[15rem] truncate text-xs md:table-cell">
                    {row.email}
                  </TableCell>

                  <TableCell>
                    <span className="text-[13px] text-ink-2">{row.position}</span>
                    <span className="block text-[11px] text-ink-muted">{row.department}</span>
                  </TableCell>

                  <TableCell className="text-right text-[13px] font-medium text-ink tabular">
                    {formatCurrency(row.salary)}
                  </TableCell>

                  <TableCell>
                    <Badge variant={status.variant}>
                      <StatusIcon className="size-3" aria-hidden />
                      {status.label}
                    </Badge>
                  </TableCell>

                  <TableCell className="hidden pr-5 text-xs tabular lg:table-cell">
                    {row.transferSchedule ? formatDate(row.transferSchedule) : "—"}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
