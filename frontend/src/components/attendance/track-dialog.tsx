"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Navigation, X } from "lucide-react";

import { LiveLocation } from "@/components/tracking/live-location";

/**
 * The live trail for one field employee, opened from the attendance roster.
 *
 * This sits next to the selfie for a reason: the roster row is already the
 * place where a punch is judged — who marked it, from where, at what time — and
 * "where did they go afterwards" is the same question asked about the same
 * shift. Making HR leave the day they are looking at, open a profile and find a
 * tab was a detour through a screen that answers a different question.
 *
 * The panel is pinned to the roster's date, so an old day opens as that day's
 * trail rather than as today's.
 *
 * Rendered lazily: the trail is only fetched once the dialog is actually
 * opened, so a roster of twenty field staff does not fire twenty requests for
 * maps nobody asked to see.
 */
export function TrackDialog({
  employeeId,
  employeeName,
  date,
  dateLabel,
}: {
  employeeId: string;
  employeeName: string;
  /** ISO day (yyyy-mm-dd) the roster is showing. */
  date: string;
  /** The same day, formatted for a human. */
  dateLabel?: string;
}) {
  const [open, setOpen] = React.useState(false);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <button
          type="button"
          title={`See where ${employeeName} went on this shift`}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-brand/25 bg-brand-tint px-2 py-0.5 text-[11px] font-medium text-brand-deep transition-colors hover:bg-brand-tint-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <Navigation className="size-3" aria-hidden />
          Track
        </button>
      </DialogPrimitive.Trigger>

      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100vh-3rem)] w-[calc(100vw-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-card border border-line bg-surface shadow-[var(--shadow-raised)]">
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <DialogPrimitive.Title className="text-[15px] font-semibold text-ink">
                {employeeName}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 text-xs text-ink-muted">
                Location trail{dateLabel ? ` · ${dateLabel}` : ""}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink">
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </div>

          <div className="overflow-y-auto px-5 py-4">
            {open ? <LiveLocation employeeId={employeeId} date={date} /> : null}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
