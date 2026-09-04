"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Wallet,
  Play,
  Loader2,
  TriangleAlert,
  FileText,
  Download,
  ChevronRight,
  CheckCircle2,
} from "lucide-react";
import { PayslipView } from "@/components/payroll/payslip-view";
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
import {
  generatePayroll,
  listMyPayslips,
  listPayrollRuns,
  previewPayroll,
  RUN_STATUS_VARIANT,
} from "@/services/payroll.service";
import { getErrorMessage } from "@/lib/api";
import { formatCurrency, formatCurrencyCompact, formatDate, humanizeEnum } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/* --- Employee view --------------------------------------------------------- */

function MyPayslips() {
  const [payslipId, setPayslipId] = React.useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["payroll", "payslips", "me"],
    queryFn: () => listMyPayslips({ limit: 24 }),
  });

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">My payslips</h1>
        <p className="mt-0.5 text-sm text-ink-muted">
          Payslips appear here once payroll has been processed and released.
        </p>
      </div>

      <Card>
        <CardContent className="px-0 py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Period</TableHead>
                <TableHead className="hidden sm:table-cell">Pay date</TableHead>
                <TableHead className="text-right">Gross</TableHead>
                <TableHead className="hidden text-right md:table-cell">Deductions</TableHead>
                <TableHead className="text-right">Net pay</TableHead>
                <TableHead className="pr-5 text-right">Payslip</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {isLoading &&
                Array.from({ length: 4 }).map((_, index) => (
                  <TableRow key={index} className="hover:bg-transparent">
                    <TableCell colSpan={6} className="pl-5">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))}

              {!isLoading && data?.items.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={6} className="py-14 text-center">
                    <span className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
                      <Wallet className="size-5" />
                    </span>
                    <p className="text-sm font-medium text-ink">No payslips yet</p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Your first payslip will appear after the next payroll run is released.
                    </p>
                  </TableCell>
                </TableRow>
              )}

              {data?.items.map((slip) => (
                <TableRow key={slip.id}>
                  <TableCell className="pl-5 text-[13px] font-medium text-ink">
                    {slip.monthLabel}
                  </TableCell>
                  <TableCell className="hidden text-xs tabular sm:table-cell">
                    {formatDate(slip.payrollRun.payDate)}
                  </TableCell>
                  <TableCell className="text-right text-[13px] tabular">
                    {formatCurrency(slip.grossEarnings)}
                  </TableCell>
                  <TableCell className="hidden text-right text-[13px] tabular md:table-cell">
                    {formatCurrency(slip.totalDeductions)}
                  </TableCell>
                  <TableCell className="text-right text-[13px] font-semibold text-ink tabular">
                    {formatCurrency(slip.netPay)}
                  </TableCell>
                  <TableCell className="pr-5 text-right">
                    <Button size="sm" variant="outline" onClick={() => setPayslipId(slip.id)}>
                      <FileText className="size-3.5" />
                      View
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <PayslipView payslipId={payslipId} onClose={() => setPayslipId(null)} />
    </div>
  );
}

/* --- Admin view ------------------------------------------------------------ */

function GenerateCard() {
  const queryClient = useQueryClient();
  const now = new Date();
  // Default to last month — the usual cycle is run after the month closes.
  const defaultMonth = now.getMonth() === 0 ? 12 : now.getMonth();
  const defaultYear = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();

  const [month, setMonth] = React.useState(defaultMonth);
  const [year, setYear] = React.useState(defaultYear);

  const preview = useMutation({
    mutationFn: () => previewPayroll({ month, year }),
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const generate = useMutation({
    mutationFn: () => generatePayroll({ month, year }),
    onSuccess: (result) => {
      toast.success(`Payroll generated for ${MONTHS[month - 1]} ${year}`, {
        description: `${result.run.totalEmployees} payslip(s) awaiting approval.`,
      });
      void queryClient.invalidateQueries({ queryKey: ["payroll"] });
      preview.reset();
    },
    onError: (error) => toast.error(getErrorMessage(error, "Could not generate payroll")),
  });

  const data = preview.data;

  return (
    <Card className="mb-4">
      <CardHeader>
        <div>
          <CardTitle>Run payroll</CardTitle>
          <p className="mt-0.5 text-xs text-ink-muted">
            Preview first — nothing is written until you generate.
          </p>
        </div>
      </CardHeader>

      <CardContent>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="month" className="mb-1.5 block text-[13px] font-medium text-ink-2">
              Month
            </label>
            <select
              id="month"
              value={month}
              onChange={(event) => {
                setMonth(Number(event.target.value));
                preview.reset();
              }}
              className="h-9 rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-brand"
            >
              {MONTHS.map((label, index) => (
                <option key={label} value={index + 1}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="year" className="mb-1.5 block text-[13px] font-medium text-ink-2">
              Year
            </label>
            <select
              id="year"
              value={year}
              onChange={(event) => {
                setYear(Number(event.target.value));
                preview.reset();
              }}
              className="h-9 rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-brand"
            >
              {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>

          <Button variant="outline" onClick={() => preview.mutate()} disabled={preview.isPending}>
            {preview.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            Preview
          </Button>

          {data && (
            <Button onClick={() => generate.mutate()} disabled={generate.isPending}>
              {generate.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Play className="size-4" />
              )}
              Generate {data.totals.totalEmployees} payslip(s)
            </Button>
          )}
        </div>

        {data && (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-surface-2 p-3 lg:grid-cols-4">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-ink-muted">Employees</p>
                <p className="text-lg font-semibold text-ink tabular">
                  {data.totals.totalEmployees}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-ink-muted">Gross</p>
                <p className="text-lg font-semibold text-ink tabular">
                  {formatCurrencyCompact(data.totals.totalGross)}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-ink-muted">Deductions</p>
                <p className="text-lg font-semibold text-ink tabular">
                  {formatCurrencyCompact(data.totals.totalDeductions)}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-ink-muted">Net payout</p>
                <p className="text-lg font-semibold text-brand-deep tabular">
                  {formatCurrencyCompact(data.totals.totalNetPay)}
                </p>
              </div>
            </div>

            {data.excluded.length > 0 && (
              <div className="rounded-lg border border-critical/40 bg-critical-tint p-3">
                <p className="flex items-center gap-1.5 text-[13px] font-medium text-critical-ink">
                  <TriangleAlert className="size-4" aria-hidden />
                  {data.excluded.length} employee(s) excluded
                </p>
                <ul className="mt-1.5 space-y-0.5">
                  {data.excluded.map((item) => (
                    <li key={item.employeeCode} className="text-[11px] text-critical-ink">
                      {item.employeeCode} — {item.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {data.warnings.length > 0 && (
              <div className="rounded-lg border border-line bg-warning-tint p-3">
                <p className="flex items-center gap-1.5 text-[13px] font-medium text-warning-ink">
                  <TriangleAlert className="size-4" aria-hidden />
                  {data.warnings.length} warning(s)
                </p>
                <ul className="mt-1.5 max-h-32 space-y-0.5 overflow-y-auto">
                  {data.warnings.map((item, index) => (
                    <li key={`${item.employeeCode}-${index}`} className="text-[11px] text-warning-ink">
                      {item.employeeCode} — {item.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function PayrollRuns() {
  const { data, isLoading } = useQuery({
    queryKey: ["payroll", "runs"],
    queryFn: () => listPayrollRuns({ limit: 24 }),
  });

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">Payroll</h1>
        <p className="mt-0.5 text-sm text-ink-muted">
          Generate, approve and release monthly payroll.
        </p>
      </div>

      <GenerateCard />

      <Card>
        <CardHeader>
          <CardTitle>Payroll runs</CardTitle>
        </CardHeader>

        <CardContent className="px-0 pb-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Period</TableHead>
                <TableHead className="hidden sm:table-cell">Pay date</TableHead>
                <TableHead className="text-right">Employees</TableHead>
                <TableHead className="hidden text-right md:table-cell">Gross</TableHead>
                <TableHead className="text-right">Net payout</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-5 text-right">Open</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {isLoading &&
                Array.from({ length: 4 }).map((_, index) => (
                  <TableRow key={index} className="hover:bg-transparent">
                    <TableCell colSpan={7} className="pl-5">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))}

              {!isLoading && data?.items.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={7} className="py-14 text-center">
                    <span className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
                      <Wallet className="size-5" />
                    </span>
                    <p className="text-sm font-medium text-ink">No payroll runs yet</p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Preview and generate a cycle above.
                    </p>
                  </TableCell>
                </TableRow>
              )}

              {data?.items.map((run) => (
                <TableRow key={run.id}>
                  <TableCell className="pl-5 text-[13px] font-medium text-ink">
                    {run.monthLabel}
                  </TableCell>
                  <TableCell className="hidden text-xs tabular sm:table-cell">
                    {formatDate(run.payDate)}
                  </TableCell>
                  <TableCell className="text-right text-[13px] tabular">
                    {run.payslipCount}
                  </TableCell>
                  <TableCell className="hidden text-right text-[13px] tabular md:table-cell">
                    {formatCurrencyCompact(run.totalGross)}
                  </TableCell>
                  <TableCell className="text-right text-[13px] font-semibold text-ink tabular">
                    {formatCurrencyCompact(run.totalNetPay)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={RUN_STATUS_VARIANT[run.status]}>
                      {run.status === "PAID" && <CheckCircle2 className="size-3" aria-hidden />}
                      {humanizeEnum(run.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="pr-5 text-right">
                    <Button size="sm" variant="ghost" asChild>
                      <Link href={`/payroll/${run.id}`}>
                        Open
                        <ChevronRight className="size-3.5" />
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

export default function PayrollPage() {
  const isAdmin = useAuthStore((state) => state.isAdmin());
  return isAdmin ? <PayrollRuns /> : <MyPayslips />;
}
