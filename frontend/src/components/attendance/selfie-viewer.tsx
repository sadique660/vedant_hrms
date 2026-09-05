"use client";

import * as React from "react";
import Image from "next/image";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X, MapPin, MapPinOff, Smartphone, Clock, Navigation, TriangleAlert } from "lucide-react";

import { resolveMediaUrl } from "@/lib/api";
import { formatTime } from "@/lib/format";
import type { AttendanceLocation } from "@/types";

/**
 * The selfie taken at a punch, with the rest of what was captured at the same
 * moment.
 *
 * Shown together deliberately: a face on its own proves someone took a photo,
 * not that they were at work. Time, distance and device are what make it
 * evidence, so the viewer never shows the photo without them.
 */
export function SelfieViewer({
  location,
  employeeName,
  date,
}: {
  location: AttendanceLocation;
  employeeName: string;
  date?: string;
}) {
  const src = resolveMediaUrl(location.selfieUrl);
  if (!src) return null;

  const distance =
    location.distanceMeters === null ? null : Math.round(Number(location.distanceMeters));

  return (
    <DialogPrimitive.Root>
      <DialogPrimitive.Trigger asChild>
        <button
          type="button"
          title={`Selfie at ${formatTime(location.capturedAt)}`}
          className="relative size-7 shrink-0 overflow-hidden rounded-md border border-line transition-colors hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {/* unoptimized: the API host is not in next.config's image domains,
              and proxying employee photos through the Next server would put
              personal data in its image cache. */}
          <Image src={src} alt="" fill sizes="28px" className="object-cover" unoptimized />
        </button>
      </DialogPrimitive.Trigger>

      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-card border border-line bg-surface shadow-[var(--shadow-raised)]">
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <DialogPrimitive.Title className="text-[15px] font-semibold text-ink">
                {employeeName}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 text-xs text-ink-muted">
                {location.punchType === "CHECK_IN" ? "Check in" : "Check out"}
                {date ? ` · ${date}` : ""} · {formatTime(location.capturedAt)}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink">
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </div>

          <div className="relative aspect-square w-full bg-surface-3">
            <Image src={src} alt={`Selfie taken by ${employeeName}`} fill sizes="448px" className="object-cover" unoptimized />
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-5 py-4">
            <div>
              <dt className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                <Clock className="size-3" aria-hidden />
                Captured
              </dt>
              <dd className="mt-0.5 text-[13px] text-ink tabular">
                {formatTime(location.capturedAt)}
              </dd>
            </div>

            <div>
              <dt className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                {location.isWithinGeofence ? (
                  <MapPin className="size-3" aria-hidden />
                ) : (
                  <MapPinOff className="size-3" aria-hidden />
                )}
                Location
              </dt>
              <dd
                className={`mt-0.5 text-[13px] tabular ${
                  location.isWithinGeofence ? "text-good-ink" : "text-ink"
                }`}
              >
                {distance === null
                  ? "Not recorded"
                  : location.isWithinGeofence
                    ? `Inside · ${distance} m`
                    : `${distance} m away`}
              </dd>
            </div>

            {location.address ? (
              <div className="col-span-2">
                <dt className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  <Navigation className="size-3" aria-hidden />
                  Address
                </dt>
                <dd className="mt-0.5 text-[13px] text-ink">{location.address}</dd>
              </div>
            ) : null}

            {location.deviceModel ? (
              <div className="col-span-2">
                <dt className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  <Smartphone className="size-3" aria-hidden />
                  Device
                </dt>
                <dd className="mt-0.5 text-[13px] text-ink">{location.deviceModel}</dd>
              </div>
            ) : null}
          </dl>

          {location.isMockLocation ? (
            <div className="flex items-start gap-2 border-t border-line bg-critical-tint px-5 py-3">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-critical-ink" aria-hidden />
              <p className="text-xs text-critical-ink">
                This device reported a mock location provider when the punch was made.
              </p>
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
