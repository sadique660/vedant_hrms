"use client";

import * as React from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { MoreHorizontal, Wallet } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatCurrencyCompact, formatDate, humanizeEnum } from "@/lib/format";
import { makeTooltip } from "./chart-tooltip";
import type { PayRunSummary, PayrollRunStatus } from "@/types";

interface Slice {
  name: string;
  value: number;
  color: string;
}

const PayRunTooltip = makeTooltip<Slice>((datum) => ({
  title: datum.name,
  rows: [{ label: "Amount", value: formatCurrency(datum.value), color: datum.color }],
}));

const STATUS_VARIANT: Record<PayrollRunStatus, "good" | "warning" | "info" | "default"> = {
  PAID: "good",
  APPROVED: "good",
  PENDING_APPROVAL: "warning",
  PROCESSING: "info",
  DRAFT: "default",
  CANCELLED: "default",
};

interface PayRunsCardProps {
  payRun: PayRunSummary | null;
}

/**
 * Part-to-whole with exactly two parts: net pay vs deductions. The pair was
 * validated together (CVD ΔE 9.2 light / 9.4 dark), and both slices are
 * direct-labelled with their amounts, so identity never rests on color.
 */
export function PayRunsCard({ payRun }: PayRunsCardProps) {
  const slices = React.useMemo<Slice[]>(() => {
    if (!payRun) return [];
    return [
      { name: "Net pay", value: payRun.netPay, color: "var(--series-1)" },
      { name: "Deductions", value: payRun.totalDeductions, color: "var(--series-2)" },
    ].filter((slice) => slice.value > 0);
  }, [payRun]);

  if (!payRun) {
    return (
      <Card className="flex h-full flex-col">
        <CardHeader>
          <CardTitle>Pay Runs</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col items-center justify-center gap-2 py-10 text-center">
          <span className="grid size-10 place-items-center rounded-full bg-surface-3 text-ink-muted">
            <Wallet className="size-5" />
          </span>
          <p className="text-sm font-medium text-ink">No payroll run yet</p>
          <p className="max-w-[15rem] text-xs text-ink-muted">
            Generate a payroll cycle to see gross pay, deductions and net payout here.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="flex h-full flex-col">
      <CardHeader>
        <CardTitle>Pay Runs</CardTitle>
        <button
          type="button"
          className="grid size-7 place-items-center rounded-md text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink"
          aria-label="Pay run options"
        >
          <MoreHorizontal className="size-4" />
        </button>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col">
        <dl className="space-y-2.5 text-xs">
          <div>
            <dt className="text-ink-muted">Payment Period</dt>
            <dd className="mt-0.5 text-[13px] font-semibold text-ink">{payRun.periodLabel}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">Pay Day</dt>
            <dd className="mt-0.5 text-[13px] font-semibold text-ink">
              {formatDate(payRun.payDate)}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Total Employees</dt>
            <dd className="mt-0.5 text-[13px] font-semibold text-ink tabular">
              {payRun.totalEmployees}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Status</dt>
            <dd className="mt-1">
              <Badge variant={STATUS_VARIANT[payRun.status] ?? "default"}>
                {humanizeEnum(payRun.status)}
              </Badge>
            </dd>
          </div>
        </dl>

        <div className="relative mt-3 h-[132px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Tooltip content={<PayRunTooltip />} />
              <Pie
                data={slices}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={44}
                outerRadius={62}
                // 2px surface gap between segments.
                paddingAngle={2}
                stroke="var(--chart-surface)"
                strokeWidth={2}
                isAnimationActive={false}
              >
                {slices.map((slice) => (
                  <Cell key={slice.name} fill={slice.color} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>

          {/* Hero figure inside the ring */}
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="text-center">
              <p className="text-[10px] uppercase tracking-wider text-ink-muted">Gross</p>
              <p className="text-[15px] font-semibold leading-tight text-ink">
                {formatCurrencyCompact(payRun.totalPay)}
              </p>
            </div>
          </div>
        </div>

        {/* Legend doubles as the direct-label relief for the sub-3:1 slice. */}
        <ul className="mt-2 space-y-1.5">
          {slices.map((slice) => (
            <li key={slice.name} className="flex items-center gap-2 text-xs">
              <span
                aria-hidden
                className="size-2.5 shrink-0 rounded-[3px]"
                style={{ background: slice.color }}
              />
              <span className="text-ink-2">{slice.name}</span>
              <span className="ml-auto font-semibold text-ink tabular">
                {formatCurrency(slice.value)}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
