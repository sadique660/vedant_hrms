"use client";

import type { TooltipContentProps } from "recharts";

export interface TooltipRow {
  label: string;
  value: string;
  /** Swatch color. Omit for rows that carry no series identity. */
  color?: string;
}

interface ChartTooltipProps {
  title: string;
  rows: TooltipRow[];
}

/**
 * Shared tooltip shell. Values wear text tokens; the swatch alone carries
 * series identity, so the text stays legible against the surface.
 */
export function ChartTooltip({ title, rows }: ChartTooltipProps) {
  return (
    <div className="pointer-events-none rounded-lg border border-line bg-surface px-3 py-2 shadow-[var(--shadow-raised)]">
      <p className="mb-1.5 text-[11px] font-semibold text-ink">{title}</p>
      <ul className="space-y-1">
        {rows.map((row) => (
          <li key={row.label} className="flex items-center gap-2 text-[11px]">
            {row.color && (
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-[2px]"
                style={{ background: row.color }}
              />
            )}
            <span className="text-ink-muted">{row.label}</span>
            <span className="ml-auto pl-3 font-medium text-ink tabular">{row.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Narrow helper so each chart builds its own rows from the hovered datum.
 * Recharts passes the whole row object through `payload[0].payload`.
 */
export function makeTooltip<T>(
  render: (datum: T) => { title: string; rows: TooltipRow[] } | null,
) {
  return function Renderer({
    active,
    payload,
  }: Partial<TooltipContentProps<number, string>>) {
    if (!active || !payload || payload.length === 0) return null;
    const datum = payload[0]?.payload as T | undefined;
    if (!datum) return null;
    const content = render(datum);
    if (!content) return null;
    return <ChartTooltip title={content.title} rows={content.rows} />;
  };
}
