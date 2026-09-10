"use client";

import * as React from "react";
import { ExternalLink, TriangleAlert, CloudUpload, MapPin } from "lucide-react";

import type { LocationPing } from "@/services/tracking.service";
import { formatTime } from "@/lib/format";

/**
 * Every position recorded for the day, in the order they were reported.
 *
 * The map answers "where", this answers "when" — and the two questions come up
 * together the moment anyone asks about a specific visit. A line on a map has
 * no timestamps on it, so without this the only way to check whether somebody
 * was at a customer at eleven was to eyeball the shape of the route.
 *
 * Newest first, because the common reading is "what has happened since I last
 * looked". Every row carries its own time, so the order never has to be
 * inferred.
 */

/** Metres between two positions. */
function metresBetween(a: LocationPing, b: LocationPing): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/**
 * Whether a position sat on the phone before it could be sent.
 *
 * Field work means basements, lifts and dead spots, and the app queues to disk
 * through all of them. A gap in the trail followed by a burst of late arrivals
 * is normal, not suspicious — but only if you can see that it happened.
 */
function queuedMinutes(ping: LocationPing): number {
  const delay = new Date(ping.receivedAt).getTime() - new Date(ping.recordedAt).getTime();
  return Math.round(delay / 60000);
}

const QUEUED_THRESHOLD_MINUTES = 2;

function gapMinutes(from: LocationPing, to: LocationPing): number {
  return Math.round(
    (new Date(to.recordedAt).getTime() - new Date(from.recordedAt).getTime()) / 60000,
  );
}

export function TrailLog({
  trail,
  selectedId,
  onSelect,
  intervalMinutes = 5,
}: {
  trail: LocationPing[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /**
   * The cadence positions are expected at, used only to decide whether a gap is
   * worth pointing out. A missing half hour is the interesting thing on a trail
   * and it is invisible if every row looks the same.
   */
  intervalMinutes?: number;
}) {
  if (trail.length === 0) return null;

  // Newest first for reading; the underlying trail stays chronological so the
  // "moved" figure is always measured against the position that came before.
  const rows = [...trail].reverse();

  return (
    <div className="overflow-hidden rounded-card border border-line">
      <div className="flex items-center justify-between border-b border-line bg-surface-2 px-4 py-2.5">
        <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-muted">
          <MapPin className="size-3" />
          Position log
        </p>
        <p className="text-[11px] text-ink-muted">
          {trail.length} recorded · newest first
        </p>
      </div>

      {/*
        Capped height with its own scroll. A full shift at five-minute intervals
        is around a hundred rows, and letting that push the map and the totals
        off the screen would bury the summary this panel exists to give.
      */}
      <ul className="max-h-[320px] divide-y divide-line overflow-y-auto">
        {rows.map((ping, index) => {
          // rows is reversed, so the chronologically previous position is the
          // NEXT entry in this list.
          const previous = rows[index + 1];
          const moved = previous ? metresBetween(previous, ping) : null;
          const gap = previous ? gapMinutes(previous, ping) : null;
          const queued = queuedMinutes(ping);
          const isSelected = selectedId === ping.id;
          const isLatest = index === 0;

          return (
            <li key={ping.id}>
              {/*
                A gap worth explaining gets its own line rather than a badge on
                the row below it: the missing time belongs between two positions,
                not to either of them.
              */}
              {gap !== null && gap > intervalMinutes * 2.5 ? (
                <div className="flex items-center gap-2 bg-warning-tint/40 px-4 py-1.5">
                  <TriangleAlert className="size-3 shrink-0 text-warning-ink" />
                  <span className="text-[11px] text-warning-ink">
                    {gap} minutes with no position — phone asleep, out of signal, or the app was
                    stopped
                  </span>
                </div>
              ) : null}

              <button
                type="button"
                onClick={() => onSelect(isSelected ? null : ping.id)}
                aria-pressed={isSelected}
                className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                  isSelected ? "bg-brand-tint" : "hover:bg-surface-2"
                }`}
              >
                <div className="w-[68px] shrink-0">
                  <p className="text-[13px] font-medium text-ink tabular">
                    {formatTime(ping.recordedAt)}
                  </p>
                  {isLatest ? (
                    <p className="text-[10px] font-medium uppercase tracking-wider text-good-ink">
                      Latest
                    </p>
                  ) : null}
                </div>

                <div className="min-w-0 flex-1">
                  {/*
                    The address leads when there is one, because "Ranchi Club
                    Road" answers the question and a pair of decimals does not.
                    The coordinates stay underneath rather than being replaced -
                    they are the actual record, and an address is a third
                    party's interpretation of them.
                  */}
                  {ping.address ? (
                    <p className="truncate text-[12.5px] text-ink" title={ping.address}>
                      {ping.address}
                    </p>
                  ) : null}
                  <p
                    className={`truncate font-mono tabular ${
                      ping.address
                        ? "text-[10.5px] text-ink-muted"
                        : "text-[12px] text-ink"
                    }`}
                  >
                    {ping.latitude.toFixed(5)}, {ping.longitude.toFixed(5)}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-ink-muted">
                    {ping.accuracy !== null ? <span>±{Math.round(ping.accuracy)} m</span> : null}

                    {moved !== null ? (
                      <span>{moved === 0 ? "did not move" : `moved ${moved} m`}</span>
                    ) : (
                      <span>first position</span>
                    )}

                    {ping.batteryPercent !== null ? (
                      <span className={ping.batteryPercent < 15 ? "text-warning-ink" : undefined}>
                        {ping.batteryPercent}% battery
                      </span>
                    ) : null}

                    {queued >= QUEUED_THRESHOLD_MINUTES ? (
                      <span className="inline-flex items-center gap-1 text-ink-muted">
                        <CloudUpload className="size-3" />
                        sent {queued} min later
                      </span>
                    ) : null}

                    {ping.isMockLocation ? (
                      <span className="inline-flex items-center gap-1 font-medium text-critical-ink">
                        <TriangleAlert className="size-3" />
                        mock location
                      </span>
                    ) : null}
                  </p>
                </div>

                {/*
                  Opens the exact point somewhere it can be recognised. The
                  coordinates above are precise but meaningless to read; a
                  street name is what settles "was he at the customer".
                */}
                <a
                  href={`https://www.google.com/maps?q=${ping.latitude},${ping.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  title="Open this point in Google Maps"
                  className="shrink-0 rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-brand-strong"
                >
                  <ExternalLink className="size-3.5" />
                </a>
              </button>
            </li>
          );
        })}
      </ul>

      {/*
        Attribution, and only when it is owed.
        
        LocationIQ's free tier permits commercial use on condition of a visible
        link back. Rendering it only when an address is actually present keeps
        the condition tied to the thing that triggers it: an instance with no
        geocoding configured shows coordinates, credits nobody, and owes nobody.
      */}
      {trail.some((p) => p.address) ? (
        <div className="border-t border-line bg-surface-2 px-4 py-1.5 text-right">
          <a
            href="https://locationiq.com"
            target="_blank"
            rel="noreferrer"
            className="text-[10px] text-ink-muted hover:text-brand-strong hover:underline"
          >
            Search by LocationIQ.com
          </a>
        </div>
      ) : null}
    </div>
  );
}
