"use client";

import * as React from "react";
import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { MoreHorizontal } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { makeTooltip } from "./chart-tooltip";
import type { AttendanceTrendPoint } from "@/types";

const AttendanceTooltip = makeTooltip<AttendanceTrendPoint>((datum) => ({
  title: datum.label,
  rows:
    datum.total === 0
      ? [{ label: "Non-working day", value: "—" }]
      : [
          { label: "Attendance", value: `${datum.presentPercent}%`, color: "var(--series-1)" },
          { label: "Present", value: `${datum.present} of ${datum.total}` },
        ],
}));

interface AttendanceChartProps {
  data: AttendanceTrendPoint[];
}

/**
 * Attendance rate per day. ONE series — the muted track behind each bar is the
 * remainder to 100%, chrome rather than data, so no legend is needed (the
 * title names the measure).
 *
 * --series-1 sits at 2.82:1 against the light surface, below the 3:1 line, so
 * the relief rule applies: every bar carries a visible value label.
 */
export function AttendanceChart({ data }: AttendanceChartProps) {
  const average = React.useMemo(() => {
    const working = data.filter((point) => point.total > 0);
    if (working.length === 0) return 0;
    return Math.round(
      working.reduce((sum, point) => sum + point.presentPercent, 0) / working.length,
    );
  }, [data]);

  return (
    <Card className="flex h-full flex-col">
      <CardHeader>
        <div>
          <CardTitle>Attendance Report</CardTitle>
          <p className="mt-0.5 text-xs text-ink-muted">
            Last 7 days · {average}% average
          </p>
        </div>
        {/* The card summarises a week; this opens the month behind it. */}
        <Link
          href="/attendance/report"
          className="grid size-7 place-items-center rounded-md text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          aria-label="Open the full attendance report"
          title="Full report"
        >
          <MoreHorizontal className="size-4" />
        </Link>
      </CardHeader>

      <CardContent className="flex-1">
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {/* left margin stays at 0: a negative one pushes the "100%" tick
                outside the SVG viewport and clips it. */}
            <BarChart data={data} margin={{ top: 18, right: 4, bottom: 0, left: 0 }} barCategoryGap="28%">
              <CartesianGrid
                vertical={false}
                stroke="var(--grid)"
                strokeDasharray="0"
                strokeWidth={1}
              />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
                dy={6}
              />
              <YAxis
                domain={[0, 100]}
                ticks={[0, 30, 60, 100]}
                tickFormatter={(value: number) => `${value}%`}
                axisLine={false}
                tickLine={false}
                tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
                width={40}
              />
              <Tooltip
                content={<AttendanceTooltip />}
                cursor={{ fill: "var(--surface-3)", radius: 6 }}
              />
              <Bar
                dataKey="presentPercent"
                name="Attendance"
                fill="var(--series-1)"
                radius={[4, 4, 0, 0]}
                maxBarSize={26}
                // Track to 100% — chrome, not a second series.
                background={{ fill: "var(--series-track)", radius: 4 }}
                isAnimationActive={false}
              >
                <LabelList
                  dataKey="presentPercent"
                  position="top"
                  offset={7}
                  formatter={(value) => (Number(value) > 0 ? `${value}%` : "")}
                  fill="var(--ink-2)"
                  fontSize={10}
                  fontWeight={600}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
