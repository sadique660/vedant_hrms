"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Navigation, RefreshCw, WifiOff, Users, Phone, BatteryMedium, TriangleAlert } from "lucide-react";

import { getLiveBoard, type LiveBoardEntry } from "@/services/tracking.service";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TrailMap } from "@/components/tracking/trail-map";
import { formatTime, getInitials } from "@/lib/format";

const REFETCH_MS = 30_000;

function sinceLabel(iso: string): string {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} hr ago`;
}

/**
 * Everyone in the field right now, on one map.
 *
 * The counterpart to the per-employee trail: that page answers "where is Imran",
 * this one answers "where is everybody", which is the question HR actually
 * starts the morning with.
 *
 * People with no recent position are listed but not plotted. A marker for
 * somebody last heard from two hours ago, sitting on the map among live ones,
 * would be the most misleading thing this page could draw.
 */
export default function LiveTrackingPage() {
  const query = useQuery({
    queryKey: ["tracking", "live"],
    queryFn: getLiveBoard,
    refetchInterval: REFETCH_MS,
  });

  const [selected, setSelected] = React.useState<string | null>(null);

  const employees = query.data?.employees ?? [];
  const live = employees.filter((e) => e.lastPing && !e.isStale);
  const silent = employees.filter((e) => !e.lastPing || e.isStale);

  const points = live
    .filter((e) => (selected ? e.id === selected : true))
    .map((e) => ({
      latitude: e.lastPing!.latitude,
      longitude: e.lastPing!.longitude,
      accuracy: e.lastPing!.accuracy,
      recordedAt: e.lastPing!.recordedAt,
    }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-ink">Field team, live</h1>
          <p className="mt-0.5 text-[13px] text-ink-muted">
            Field staff who are checked in right now. Updates every 30 seconds.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
          <RefreshCw className={`size-3.5 ${query.isFetching ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {query.isLoading ? (
        <Skeleton className="h-[420px] w-full rounded-card" />
      ) : employees.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center">
            <span className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
              <Users className="size-5" />
            </span>
            <p className="text-sm font-medium text-ink">Nobody is out right now</p>
            <p className="mx-auto mt-1 max-w-sm text-xs text-ink-muted">
              This page lists field staff between their check-in and check-out. It fills up as the
              day starts.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <TrailMap points={[]} live={points[0] ?? null} height={420} />

          <div className="space-y-2">
            {live.length > 0 ? (
              <p className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                On the move · {live.length}
              </p>
            ) : null}
            {live.map((e) => (
              <PersonRow
                key={e.id}
                entry={e}
                selected={selected === e.id}
                onSelect={() => setSelected(selected === e.id ? null : e.id)}
              />
            ))}

            {silent.length > 0 ? (
              <p className="pt-2 text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                No signal · {silent.length}
              </p>
            ) : null}
            {silent.map((e) => (
              <PersonRow key={e.id} entry={e} selected={false} onSelect={() => {}} muted />
            ))}
          </div>
        </div>
      )}

      {silent.length > 0 ? (
        <div className="flex items-start gap-2 rounded-card border border-warning/30 bg-warning-tint px-4 py-3">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning-ink" />
          <p className="text-xs text-warning-ink">
            {silent.length} person{silent.length === 1 ? " is" : "s are"} checked in but not
            reporting. Usually the app has been stopped by battery optimisation, or location
            permission is not set to &quot;Allow all the time&quot;.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function PersonRow({
  entry,
  selected,
  onSelect,
  muted,
}: {
  entry: LiveBoardEntry;
  selected: boolean;
  onSelect: () => void;
  muted?: boolean;
}) {
  return (
    <div
      className={`rounded-card border px-3 py-2.5 transition-colors ${
        selected ? "border-brand bg-brand-tint" : "border-line bg-surface hover:border-line-strong"
      }`}
    >
      <div className="flex items-center gap-2.5">
        <Avatar className="size-8">
          {entry.photoUrl && <AvatarImage src={entry.photoUrl} alt="" />}
          <AvatarFallback>{getInitials(entry.fullName)}</AvatarFallback>
        </Avatar>

        <div className="min-w-0 flex-1">
          <Link
            href={`/employees/${entry.id}?tab=location`}
            className="block truncate text-[13px] font-medium text-ink hover:underline"
          >
            {entry.fullName}
          </Link>
          <p className="truncate text-[11px] text-ink-muted">
            {entry.designation ?? entry.employeeCode} · in {formatTime(entry.checkInAt)}
          </p>
        </div>

        {!muted ? (
          <button
            type="button"
            onClick={onSelect}
            className="shrink-0 rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-brand-strong"
            title={selected ? "Show everyone" : "Centre on this person"}
          >
            <Navigation className="size-3.5" />
          </button>
        ) : null}
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-[42px] text-[11px]">
        {entry.lastPing ? (
          <span className={muted ? "text-warning-ink" : "text-good-ink"}>
            {muted ? <WifiOff className="mr-1 inline size-3" /> : null}
            {sinceLabel(entry.lastPing.recordedAt)}
          </span>
        ) : (
          <span className="text-warning-ink">
            <WifiOff className="mr-1 inline size-3" />
            Never reported
          </span>
        )}

        {entry.lastPing?.batteryPercent !== null && entry.lastPing?.batteryPercent !== undefined ? (
          <span
            className={
              entry.lastPing.batteryPercent < 15 ? "text-critical-ink" : "text-ink-muted"
            }
          >
            <BatteryMedium className="mr-0.5 inline size-3" />
            {entry.lastPing.batteryPercent}%
          </span>
        ) : null}

        {entry.phone ? (
          <a href={`tel:${entry.phone}`} className="text-ink-muted hover:text-brand-strong">
            <Phone className="mr-0.5 inline size-3" />
            Call
          </a>
        ) : null}
      </div>
    </div>
  );
}
