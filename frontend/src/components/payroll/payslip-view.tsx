"use client";

import { useQuery } from "@tanstack/react-query";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X, Printer, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { getPayslip } from "@/services/payroll.service";
import { getErrorMessage } from "@/lib/api";
import { formatCurrency, formatDate } from "@/lib/format";

interface PayslipViewProps {
  payslipId: string | null;
  onClose: () => void;
}

function Line({
  label,
  value,
  bold,
  muted,
}: {
  label: string;
  value: string;
  bold?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="flex items-center justify-between py-1 text-[13px]">
      <span className={muted ? "text-ink-muted" : "text-ink-2"}>{label}</span>
      <span className={`tabular ${bold ? "font-semibold text-ink" : "text-ink"}`}>{value}</span>
    </div>
  );
}

/** Full payslip, rendered for screen and print. */
export function PayslipView({ payslipId, onClose }: PayslipViewProps) {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["payslip", payslipId],
    queryFn: () => getPayslip(payslipId as string),
    enabled: Boolean(payslipId),
  });

  const earnings = data?.items.filter((item) => item.type === "EARNING") ?? [];
  const deductions = data?.items.filter((item) => item.type === "DEDUCTION") ?? [];

  /**
   * Sum what is actually listed, rather than showing the API's `grossEarnings`.
   *
   * `grossEarnings` covers only the salary-structure components — overtime,
   * bonus and arrears are tracked separately and added when computing net pay.
   * Since all of them appear in this column, printing `grossEarnings` as the
   * total would show a figure that doesn't equal the lines above it.
   *
   * This total ties out: totalEarnings − totalDeductions === netPay.
   */
  const totalEarnings = earnings.reduce((sum, item) => sum + item.amount, 0);

  return (
    <DialogPrimitive.Root open={Boolean(payslipId)} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] print:hidden" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 max-h-[92dvh] w-[calc(100vw-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card border border-line bg-surface shadow-[var(--shadow-raised)] print:static print:max-h-none print:w-full print:translate-x-0 print:translate-y-0 print:border-0 print:shadow-none">
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4 print:hidden">
            <div>
              <DialogPrimitive.Title className="text-[15px] font-semibold text-ink">
                Payslip
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 text-xs text-ink-muted">
                {data ? `${data.monthLabel} · ${data.payslipNumber ?? ""}` : "Loading…"}
              </DialogPrimitive.Description>
            </div>
            <div className="flex items-center gap-2">
              {data && (
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  <Printer className="size-3.5" />
                  Print
                </Button>
              )}
              <DialogPrimitive.Close className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink">
                <X className="size-4" />
                <span className="sr-only">Close</span>
              </DialogPrimitive.Close>
            </div>
          </div>

          {isLoading && (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-ink-muted">
              <Loader2 className="size-4 animate-spin" />
              Loading payslip…
            </div>
          )}

          {isError && (
            <div className="flex flex-col items-center gap-2 py-16 text-center">
              <span className="grid size-10 place-items-center rounded-full bg-critical-tint text-critical-ink">
                <TriangleAlert className="size-5" />
              </span>
              <p className="text-sm font-medium text-ink">Could not load this payslip</p>
              <p className="max-w-sm text-xs text-ink-muted">{getErrorMessage(error)}</p>
            </div>
          )}

          {data && (
            <div className="px-5 py-5">
              {/* Header */}
              <div className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
                <div>
                  <p className="text-[15px] font-semibold text-ink">
                    Vedant Technologies Pvt. Ltd.
                  </p>
                  <p className="text-xs text-ink-muted">
                    5th Floor, Vedant House, Andheri East, Mumbai 400069
                  </p>
                  <p className="mt-2 text-[13px] font-medium text-ink">
                    Payslip for {data.monthLabel}
                  </p>
                </div>
                <div className="text-right">
                  <Badge variant={data.status === "PAID" ? "good" : "warning"}>
                    {data.status.toLowerCase()}
                  </Badge>
                  <p className="mt-1.5 text-[11px] text-ink-muted">
                    Pay date {formatDate(data.payrollRun.payDate)}
                  </p>
                  {data.payslipNumber && (
                    <p className="font-mono text-[10px] text-ink-muted">{data.payslipNumber}</p>
                  )}
                </div>
              </div>

              {/* Employee */}
              <dl className="mb-5 grid grid-cols-2 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-3">
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-ink-muted">Employee</dt>
                  <dd className="text-ink">
                    {data.employee.firstName} {data.employee.lastName}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-ink-muted">Code</dt>
                  <dd className="font-mono text-ink">{data.employee.employeeCode}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-ink-muted">
                    Designation
                  </dt>
                  <dd className="text-ink">{data.employee.designation?.title ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-ink-muted">
                    Department
                  </dt>
                  <dd className="text-ink">{data.employee.department?.name ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-ink-muted">PAN</dt>
                  <dd className="font-mono text-ink">{data.employee.panNumber ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-ink-muted">Joined</dt>
                  <dd className="text-ink">{formatDate(data.employee.dateOfJoining)}</dd>
                </div>
              </dl>

              {/* Attendance */}
              <div className="mb-5 grid grid-cols-2 gap-3 rounded-lg border border-line bg-surface-2 p-3 text-center sm:grid-cols-4">
                <div>
                  <p className="text-lg font-semibold text-ink tabular">
                    {Number(data.payableDays)}
                  </p>
                  <p className="text-[11px] text-ink-muted">Payable days</p>
                </div>
                <div>
                  <p className="text-lg font-semibold text-ink tabular">{Number(data.totalDays)}</p>
                  <p className="text-[11px] text-ink-muted">Days in month</p>
                </div>
                <div>
                  <p className="text-lg font-semibold text-ink tabular">{data.lateCount}</p>
                  <p className="text-[11px] text-ink-muted">Late arrivals</p>
                </div>
                <div>
                  <p className="text-lg font-semibold text-ink tabular">
                    {Number(data.overtimeHours)}
                  </p>
                  <p className="text-[11px] text-ink-muted">Overtime hours</p>
                </div>
              </div>

              {/* Earnings and deductions */}
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    Earnings
                  </p>
                  <Separator className="mb-1.5" />
                  {earnings.map((item) => (
                    <Line key={item.id} label={item.name} value={formatCurrency(item.amount)} />
                  ))}
                  <Separator className="my-1.5" />
                  <Line label="Total earnings" value={formatCurrency(totalEarnings)} bold />
                </div>

                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    Deductions
                  </p>
                  <Separator className="mb-1.5" />
                  {deductions.length === 0 && (
                    <p className="py-1 text-[13px] text-ink-muted">None</p>
                  )}
                  {deductions.map((item) => (
                    <Line key={item.id} label={item.name} value={formatCurrency(item.amount)} />
                  ))}
                  <Separator className="my-1.5" />
                  <Line
                    label="Total deductions"
                    value={formatCurrency(data.totalDeductions)}
                    bold
                  />
                </div>
              </div>

              {/* Net */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-brand-tint px-4 py-3">
                <span className="text-[13px] font-medium text-brand-deep">Net pay</span>
                <span className="text-xl font-semibold text-brand-deep tabular">
                  {formatCurrency(data.netPay)}
                </span>
              </div>

              {/* Employer contributions — informational, not deducted */}
              {(Number(data.pfEmployer) > 0 || Number(data.esiEmployer) > 0) && (
                <div className="mt-4 rounded-lg border border-line bg-surface-2 p-3">
                  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    Employer contributions (not deducted from your pay)
                  </p>
                  {Number(data.pfEmployer) > 0 && (
                    <Line
                      label="Provident Fund (Employer)"
                      value={formatCurrency(data.pfEmployer)}
                      muted
                    />
                  )}
                  {Number(data.esiEmployer) > 0 && (
                    <Line label="ESI (Employer)" value={formatCurrency(data.esiEmployer)} muted />
                  )}
                </div>
              )}

              {/* Bank */}
              {data.bankAccountNumber && (
                <p className="mt-4 text-[11px] text-ink-muted">
                  Credited to {data.bankName} ••••
                  {data.bankAccountNumber.slice(-4)} ({data.bankIfscCode})
                </p>
              )}

              <p className="mt-4 border-t border-line pt-3 text-[10px] text-ink-muted">
                This is a computer-generated payslip and does not require a signature. TDS shown is
                an estimate based on projected annual income; your final liability is determined at
                year end.
              </p>
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
