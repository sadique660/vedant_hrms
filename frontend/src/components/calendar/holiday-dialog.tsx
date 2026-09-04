"use client";

import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Loader2, X, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createHoliday,
  updateHoliday,
  type Holiday,
  type HolidayType,
} from "@/services/holiday.service";
import { getErrorMessage } from "@/lib/api";

const selectClass =
  "h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25";

interface HolidayDialogProps {
  /** null = create. */
  holiday: Holiday | null;
  /** Pre-fills the date when opened by clicking a day in the grid. */
  defaultDate?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function HolidayDialog({
  holiday,
  defaultDate,
  open,
  onOpenChange,
}: HolidayDialogProps) {
  const queryClient = useQueryClient();

  const [name, setName] = React.useState("");
  const [date, setDate] = React.useState("");
  const [type, setType] = React.useState<HolidayType>("PUBLIC");
  const [description, setDescription] = React.useState("");
  const [isOptional, setIsOptional] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setName(holiday?.name ?? "");
    setDate(holiday ? holiday.date.slice(0, 10) : (defaultDate ?? ""));
    setType(holiday?.type ?? "PUBLIC");
    setDescription(holiday?.description ?? "");
    setIsOptional(holiday?.isOptional ?? false);
    setError(null);
  }, [open, holiday, defaultDate]);

  const mutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        date,
        type,
        description: description.trim() || undefined,
        isOptional,
      };
      return holiday ? updateHoliday(holiday.id, payload) : createHoliday(payload);
    },
    onSuccess: (result) => {
      const updated = (result as { attendanceUpdated?: number }).attendanceUpdated ?? 0;
      toast.success(holiday ? "Holiday updated" : "Holiday added", {
        description:
          updated > 0
            ? `${updated} attendance record(s) on that date were marked as a holiday.`
            : undefined,
      });
      void queryClient.invalidateQueries({ queryKey: ["holidays"] });
      void queryClient.invalidateQueries({ queryKey: ["calendar"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      onOpenChange(false);
    },
    // The API blocks dates inside a paid payroll period — surface that verbatim.
    onError: (mutationError) => setError(getErrorMessage(mutationError)),
  });

  const isPastDate = date && date < new Date().toISOString().slice(0, 10);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card border border-line bg-surface shadow-[var(--shadow-raised)]">
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <DialogPrimitive.Title className="text-[15px] font-semibold text-ink">
                {holiday ? "Edit holiday" : "Add holiday"}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 text-xs text-ink-muted">
                Holidays are excluded from leave day counts and paid in payroll.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink">
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </div>

          <div className="space-y-4 px-5 py-4">
            <div>
              <label htmlFor="hol-name" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Name <span className="text-critical-ink">*</span>
              </label>
              <Input
                id="hol-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Diwali"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="hol-date" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                  Date <span className="text-critical-ink">*</span>
                </label>
                <Input
                  id="hol-date"
                  type="date"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </div>
              <div>
                <label htmlFor="hol-type" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                  Type
                </label>
                <select
                  id="hol-type"
                  className={selectClass}
                  value={type}
                  onChange={(event) => setType(event.target.value as HolidayType)}
                >
                  <option value="PUBLIC">Public</option>
                  <option value="COMPANY">Company</option>
                  <option value="RESTRICTED">Restricted</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="hol-desc" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Description
              </label>
              <textarea
                id="hol-desc"
                rows={2}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-ink-muted focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
              />
            </div>

            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--brand-strong)]"
                checked={isOptional}
                onChange={(event) => setIsOptional(event.target.checked)}
              />
              <span>
                <span className="block text-[13px] font-medium text-ink">Optional holiday</span>
                <span className="block text-xs text-ink-muted">
                  The office stays open and attendance is unaffected — employees choose whether
                  to take it.
                </span>
              </span>
            </label>

            {isPastDate && !holiday && (
              <p className="flex items-start gap-1.5 rounded-lg border border-line bg-warning-tint px-3 py-2 text-[11px] text-warning-ink">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                This date is in the past. Existing attendance for that day will be re-marked as a
                holiday, which changes payable days. Dates inside an already-paid payroll period
                are rejected.
              </p>
            )}

            {error && (
              <p className="rounded-lg border border-critical/40 bg-critical-tint px-3 py-2 text-xs text-critical-ink">
                {error}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-line px-5 py-4">
            <DialogPrimitive.Close asChild>
              <Button variant="outline">Cancel</Button>
            </DialogPrimitive.Close>
            <Button
              onClick={() => mutation.mutate()}
              disabled={name.trim().length < 2 || !date || mutation.isPending}
            >
              {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
              {holiday ? "Save changes" : "Add holiday"}
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
