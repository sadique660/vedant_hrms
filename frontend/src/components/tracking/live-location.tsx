"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Navigation,
  MapPin,
  Clock,
  BatteryMedium,
  Route,
  TriangleAlert,
  RefreshCw,
  WifiOff,
} from "lucide-react";

import { getEmployeeTrail } from "@/services/tracking.service";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TrailMap } from "@/components/tracking/trail-map";
import { TrailLog } from "@/components/tracking/trail-log";
import { formatTime } from "@/lib/format";

/** How often the panel re-asks while someone is on shift. */
const LIVE_REFETCH_MS = 30_000;

function sinceLabel(iso: string): string {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} hr ago` : `${Math.round(hours / 24)} d ago`;
}

function Stat({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  tone?: "good" | "warn";
}) {
  return (
    <div className="rounded-lg border border-line bg-surface-2 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-ink-muted">
        <Icon className="size-3" />
        {label}
      </p>
      <p
        className={`mt-1 text-[13px] font-medium tabular ${
          tone === "good" ? "text-good-ink" : tone === "warn" ? "text-warning-ink" : "text-ink"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

/**
 * Where a field employee is, and where they have been today.
 *
 * Refetches on a timer while a shift is open and stops once it closes — polling
 * a finished day forever would be a lot of requests to learn nothing.
 *
 * The panel is careful to distinguish three states that look identical on a
 * map but mean very different things: not tracked at all, tracked but nothing
 * received recently, and tracked and current. Presenting a stale position as a
 * live one is the failure mode that would get somebody accused of being
 * somewhere they were not.
 */
export function LiveLocation({
  employeeId,
  date: pinnedDate,
}: {
  employeeId: string;
  /**
   * Pins the panel to one day and hides its own date picker.
   *
   * Used where the caller has already chosen a date — the attendance roster —
   * because a second, independent date control inside the dialog can silently
   * disagree with the day being looked at.
   */
  date?: string;
}) {
  const [ownDate, setOwnDate] = React.useState<string>("");
  const date = pinnedDate ?? ownDate;

  /**
   * The position picked out of the log, if any.
   *
   * Held by id rather than by object so it survives a refetch: the panel polls
   * every thirty seconds while a shift is open, and a selection that reset each
   * time would be unusable on exactly the day people care about.
   */
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  React.useEffect(() => setSelectedId(null), [date, employeeId]);

  const query = useQuery({
    queryKey: ["tracking", employeeId, date || "today"],
    queryFn: () => getEmployeeTrail(employeeId, date || undefined),
    refetchInterval: (q) => (q.state.data?.session?.isOpen ? LIVE_REFETCH_MS : false),
  });

  if (query.isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-[380px] w-full rounded-card" />
        <Skeleton className="h-16 w-full rounded-card" />
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-6 text-sm text-ink-muted">
          <TriangleAlert className="size-4 text-warning-ink" />
          Could not load location history.
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  const data = query.data;

  if (!data.isTrackable) {
    return (
      <Card>
        <CardContent className="py-8 text-center">
          <MapPin className="mx-auto size-7 text-ink-muted" />
          <p className="mt-3 text-sm font-medium text-ink">Not a tracked role</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-ink-muted">
            Location sharing covers office and field staff. This employee&apos;s work mode is{" "}
            <span className="font-medium text-ink">{data.employee.workMode.toLowerCase()}</span>,
            and someone working from home would be reporting their home address all day — a
            different thing entirely from confirming a visit or an office arrival.
          </p>
        </CardContent>
      </Card>
    );
  }

  const live = data.live;
  const isOpen = data.session?.isOpen ?? false;
  const last = live ?? (data.trail.length ? data.trail[data.trail.length - 1] : null);

  /*
   * Picking a row moves the map's marker to that position. The live one is only
   * the default: once somebody is asking "where was he at 11:40" the current
   * position is not the one they want highlighted.
   */
  const selected = selectedId ? (data.trail.find((p) => p.id === selectedId) ?? null) : null;
  const marked = selected ?? (isOpen ? live : null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${
              isOpen && !data.isStale
                ? "bg-good-tint text-good-ink"
                : isOpen
                  ? "bg-warning-tint text-warning-ink"
                  : "bg-surface-3 text-ink-muted"
            }`}
          >
            {isOpen && !data.isStale ? (
              <>
                <span className="relative flex size-1.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-good opacity-75" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-good" />
                </span>
                Live
              </>
            ) : isOpen ? (
              <>
                <WifiOff className="size-3" />
                No signal
              </>
            ) : (
              "Shift closed"
            )}
          </span>

          {data.session?.checkInAt ? (
            <span className="text-xs text-ink-muted">
              On shift since {formatTime(data.session.checkInAt)}
              {data.session.checkOutAt ? ` · out ${formatTime(data.session.checkOutAt)}` : ""}
            </span>
          ) : (
            <span className="text-xs text-ink-muted">Not checked in</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {pinnedDate === undefined ? (
            <input
              type="date"
              value={ownDate}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setOwnDate(e.target.value)}
              className="h-8 rounded-md border border-line bg-surface px-2 text-xs text-ink"
              aria-label="Trail date"
            />
          ) : null}
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
            <RefreshCw className={`size-3.5 ${query.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {isOpen && data.isStale ? (
        <div className="flex items-start gap-2 rounded-card border border-warning/30 bg-warning-tint px-4 py-3">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning-ink" />
          <p className="text-xs text-warning-ink">
            {last
              ? `Nothing received since ${sinceLabel(last.recordedAt)}. The marker shows where they were then, not where they are now.`
              : "This employee is checked in but has sent no positions. Location permission may be denied, or the app may have been stopped by battery settings."}
          </p>
        </div>
      ) : null}

      <TrailMap
        points={data.trail}
        live={marked}
        office={data.employee.office}
        height={380}
      />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat
          icon={Clock}
          label="Last seen"
          value={last ? sinceLabel(last.recordedAt) : "Never"}
          tone={isOpen && data.isStale ? "warn" : undefined}
        />
        <Stat
          icon={Navigation}
          label="Accuracy"
          value={last?.accuracy ? `±${Math.round(last.accuracy)} m` : "Unknown"}
        />
        <Stat
          icon={Route}
          label="Distance today"
          value={
            data.distanceMeters >= 1000
              ? `${(data.distanceMeters / 1000).toFixed(1)} km`
              : `${data.distanceMeters} m`
          }
        />
        <Stat
          icon={BatteryMedium}
          label="Phone battery"
          value={last?.batteryPercent !== null && last?.batteryPercent !== undefined ? `${last.batteryPercent}%` : "Unknown"}
          tone={last?.batteryPercent !== null && last?.batteryPercent !== undefined && last.batteryPercent < 15 ? "warn" : undefined}
        />
      </div>

      {data.trail.some((p) => p.isMockLocation) ? (
        <div className="flex items-start gap-2 rounded-card border border-critical/30 bg-critical-tint px-4 py-3">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-critical-ink" />
          <p className="text-xs text-critical-ink">
            Some positions were reported by a mock-location provider. This trail cannot be treated as
            evidence of where the employee actually was.
          </p>
        </div>
      ) : null}

      <TrailLog trail={data.trail} selectedId={selectedId} onSelect={setSelectedId} />

      <p className="text-[11px] text-ink-muted">
        {data.trail.length} position{data.trail.length === 1 ? "" : "s"} recorded. Location history
        is deleted automatically after {data.retentionDays} days.
      </p>
    </div>
  );
}
