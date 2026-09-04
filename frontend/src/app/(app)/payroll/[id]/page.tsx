"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  Banknote,
  Loader2,
  FileText,
  Download,
  TriangleAlert,
  Ban,
  Lock,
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
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  approvePayroll,
  cancelPayroll,
  getBankTransferSheet,
  getPayrollRun,
  markPayrollPaid,
  RUN_STATUS_VARIANT,
} from "@/services/payroll.service";
import { getErrorMessage } from "@/lib/api";
import { formatCurrency, formatDate, getInitials, humanizeEnum } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";

export default function PayrollRunPage() {
  const params = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const isAdmin = useAuthStore((state) => state.isAdmin());
  const [payslipId, setPayslipId] = React.useState<string | null>(null);

  const runId = params.id;

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["payroll", "run", runId],
    queryFn: () => getPayrollRun(runId),
    enabled: Boolean(runId) && isAdmin,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["payroll"] });
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const approve = useMutation({
    mutationFn: () => approvePayroll(runId),
    onSuccess: () => {
      toast.success("Payroll approved", { description: "You can now release it to employees." });
      invalidate();
    },
    onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
  });

  const markPaid = useMutation({
    mutationFn: () => markPayrollPaid(runId),
    onSuccess: () => {
      toast.success("Payroll released", {
        description: "Payslips are now visible to employees and cannot be changed.",
      });
      invalidate();
    },
    onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
  });

  const cancel = useMutation({
    mutationFn: (reason: string) => cancelPayroll(runId, reason),
    onSuccess: () => {
      toast.success("Payroll run cancelled");
      invalidate();
    },
    onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
  });

  /** Downloads the bank transfer sheet as CSV. */
  const downloadSheet = useMutation({
    mutationFn: () => getBankTransferSheet(runId),
    onSuccess: (sheet) => {
      const header = "Employee Code,Beneficiary Name,Account Number,IFSC,Bank,Amount";
      const lines = sheet.rows.map((row) =>
        [
          row.employeeCode,
          `"${row.beneficiaryName}"`,
          row.accountNumber ?? "",
          row.ifscCode ?? "",
          `"${row.bankName ?? ""}"`,
          row.amount,
        ].join(","),
      );
      const csv = [header, ...lines].join("\n");

      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `bank-transfer-${sheet.monthLabel.replace(/\s+/g, "-").toLowerCase()}.csv`;
      link.click();
      URL.revokeObjectURL(url);

      if (sheet.missingBankDetails.length > 0) {
        toast.warning(
          `${sheet.missingBankDetails.length} employee(s) have no bank account and will not be paid.`,
        );
      } else {
        toast.success("Transfer sheet downloaded");
      }
    },
    onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
  });

  if (!isAdmin) {
    return (
      <div className="flex min-h-full flex-col">
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
              <Lock className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">Not available</p>
            <p className="max-w-sm text-xs text-ink-muted">
              Payroll runs are restricted to HR. Your own payslips are on the payroll page.
            </p>
            <Button asChild size="sm" variant="outline" className="mt-1">
              <Link href="/payroll">My payslips</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex min-h-full flex-col">
        <Skeleton className="mb-4 h-[180px] rounded-card" />
        <Skeleton className="h-[420px] rounded-card" />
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
            <p className="text-sm font-semibold text-ink">Could not load this run</p>
            <p className="max-w-sm text-xs text-ink-muted">{getErrorMessage(error)}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isFinal = data.status === "PAID" || data.status === "CANCELLED";

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-3">
        <Button variant="ghost" size="sm" asChild className="-ml-2">
          <Link href="/payroll">
            <ArrowLeft className="size-3.5" />
            All payroll runs
          </Link>
        </Button>
      </div>

      <Card className="mb-4">
        <CardContent className="pt-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight text-ink">
                  {data.monthLabel}
                </h1>
                <Badge variant={RUN_STATUS_VARIANT[data.status]}>
                  {humanizeEnum(data.status)}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-ink-muted">
                {formatDate(data.periodStart)} – {formatDate(data.periodEnd)} · pay date{" "}
                {formatDate(data.payDate)}
              </p>
              {data.approvedBy && (
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  Approved by {data.approvedBy.email} on {formatDate(data.approvedAt)}
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {data.status === "PENDING_APPROVAL" && (
                <Button onClick={() => approve.mutate()} disabled={approve.isPending}>
                  {approve.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Check className="size-4" />
                  )}
                  Approve
                </Button>
              )}

              {data.status === "APPROVED" && (
                <>
                  <Button
                    variant="outline"
                    onClick={() => downloadSheet.mutate()}
                    disabled={downloadSheet.isPending}
                  >
                    <Download className="size-4" />
                    Transfer sheet
                  </Button>
                  <Button
                    onClick={() => {
                      if (
                        window.confirm(
                          "Release this payroll? Payslips become visible to employees and the " +
                            "run can never be changed again.",
                        )
                      ) {
                        markPaid.mutate();
                      }
                    }}
                    disabled={markPaid.isPending}
                  >
                    {markPaid.isPending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Banknote className="size-4" />
                    )}
                    Mark paid &amp; release
                  </Button>
                </>
              )}

              {data.status === "PAID" && (
                <Button
                  variant="outline"
                  onClick={() => downloadSheet.mutate()}
                  disabled={downloadSheet.isPending}
                >
                  <Download className="size-4" />
                  Transfer sheet
                </Button>
              )}

              {!isFinal && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    const reason = window.prompt("Why are you cancelling this run?");
                    if (reason !== null) cancel.mutate(reason);
                  }}
                  disabled={cancel.isPending}
                >
                  <Ban className="size-4" />
                  Cancel run
                </Button>
              )}
            </div>
          </div>

          {data.status === "PAID" && (
            <p className="mt-4 flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-2 text-[11px] text-ink-muted">
              <Lock className="size-3.5 shrink-0" aria-hidden />
              This run is final. Payslips have been released and can no longer be regenerated.
            </p>
          )}

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4 lg:grid-cols-4">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-ink-muted">Employees</p>
              <p className="text-lg font-semibold text-ink tabular">{data.payslips.length}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-ink-muted">Gross</p>
              <p className="text-lg font-semibold text-ink tabular">
                {formatCurrency(data.totalGross)}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-ink-muted">Deductions</p>
              <p className="text-lg font-semibold text-ink tabular">
                {formatCurrency(data.totalDeductions)}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-ink-muted">Net payout</p>
              <p className="text-lg font-semibold text-brand-deep tabular">
                {formatCurrency(data.totalNetPay)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Payslips</CardTitle>
        </CardHeader>

        <CardContent className="px-0 pb-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Employee</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Payable days</TableHead>
                <TableHead className="hidden text-right xl:table-cell">Late / OT</TableHead>
                <TableHead className="text-right">Gross</TableHead>
                <TableHead className="hidden text-right md:table-cell">Deductions</TableHead>
                <TableHead className="text-right">Net pay</TableHead>
                <TableHead className="pr-5 text-right">Payslip</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {data.payslips.map((slip) => (
                <TableRow key={slip.id}>
                  <TableCell className="pl-5">
                    <div className="flex items-center gap-2.5">
                      <Avatar className="size-8">
                        {slip.employee.photoUrl && (
                          <AvatarImage src={slip.employee.photoUrl} alt="" />
                        )}
                        <AvatarFallback>{getInitials(slip.fullName)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium text-ink">
                          {slip.fullName}
                        </p>
                        <p className="truncate font-mono text-[11px] text-ink-muted">
                          {slip.employee.employeeCode}
                        </p>
                      </div>
                    </div>
                  </TableCell>

                  <TableCell className="hidden text-right text-[13px] tabular lg:table-cell">
                    {Number(slip.payableDays)}
                    <span className="text-ink-muted"> / {Number(slip.totalDays)}</span>
                  </TableCell>

                  <TableCell className="hidden text-right text-xs tabular xl:table-cell">
                    {slip.lateCount > 0 && (
                      <span className="text-warning-ink">{slip.lateCount} late</span>
                    )}
                    {slip.lateCount > 0 && Number(slip.overtimeHours) > 0 && " · "}
                    {Number(slip.overtimeHours) > 0 && (
                      <span className="text-info">{Number(slip.overtimeHours)}h OT</span>
                    )}
                    {slip.lateCount === 0 && Number(slip.overtimeHours) === 0 && (
                      <span className="text-ink-muted">—</span>
                    )}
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
                    <Button size="sm" variant="ghost" onClick={() => setPayslipId(slip.id)}>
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
