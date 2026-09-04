"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { MoreHorizontal } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { makeTooltip } from "./chart-tooltip";
import type { ServiceLengthBucket } from "@/types";

/**
 * Tenure is an ORDERED measure, so the buckets take a single-hue ramp that
 * darkens with seniority — not one categorical hue per bar, which would imply
 * the buckets are unrelated categories. Validated as an ordinal ramp: monotone
 * lightness, ≥0.06 ΔL between steps, light end clearing 2:1 on the surface.
 */
const RAMP = ["var(--ramp-1)", "var(--ramp-2)", "var(--ramp-3)", "var(--ramp-4)", "var(--ramp-5)"];

const ServiceTooltip = makeTooltip<ServiceLengthBucket & { color: string }>((datum) => ({
  title: datum.label,
  rows: [
    {
      label: "Employees",
      value: `${datum.count}`,
      color: datum.color,
    },
  ],
}));

interface ServiceLengthChartProps {
  data: ServiceLengthBucket[];
}

export function ServiceLengthChart({ data }: ServiceLengthChartProps) {
  const withColor = React.useMemo(
    () => data.map((bucket, index) => ({ ...bucket, color: RAMP[index % RAMP.length] })),
    [data],
  );

  const total = React.useMemo(
    () => data.reduce((sum, bucket) => sum + bucket.count, 0),
    [data],
  );

  return (
    <Card className="flex h-full flex-col">
      <CardHeader>
        <div>
          <CardTitle>Length of Service</CardTitle>
          <p className="mt-0.5 text-xs text-ink-muted">{total} active employees by tenure</p>
        </div>
        <button
          type="button"
          className="grid size-7 place-items-center rounded-md text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink"
          aria-label="Length of service options"
        >
          <MoreHorizontal className="size-4" />
        </button>
      </CardHeader>

      <CardContent className="flex-1">
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={withColor}
              margin={{ top: 18, right: 4, bottom: 0, left: 0 }}
              barCategoryGap="26%"
            >
              <CartesianGrid vertical={false} stroke="var(--grid)" strokeWidth={1} />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
                dy={6}
              />
              <YAxis
                allowDecimals={false}
                axisLine={false}
                tickLine={false}
                tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
                width={34}
              />
              <Tooltip
                content={<ServiceTooltip />}
                cursor={{ fill: "var(--surface-3)", radius: 6 }}
              />
              <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={34} isAnimationActive={false}>
                {withColor.map((bucket) => (
                  <Cell key={bucket.label} fill={bucket.color} />
                ))}
                <LabelList
                  dataKey="count"
                  position="top"
                  offset={7}
                  formatter={(value) => (Number(value) > 0 ? String(value) : "")}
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
