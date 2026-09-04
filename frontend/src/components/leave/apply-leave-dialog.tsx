"use client";

import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { CalendarPlus, Loader2, X, Info, TriangleAlert, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  applyLeave,
  listLeaveTypes,
  previewLeave,
  type LeaveBalanceRow,
} from "@/services/leave.service";
import { getErrorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const schema = z
  .object({
    leaveTypeId: z.string().min(1, "Choose a leave type"),
    startDate: z.string().min(1, "Choose a start date"),
    endDate: z.string().min(1, "Choose an end date"),
    dayPart: z.enum(["FULL_DAY", "FIRST_HALF", "SECOND_HALF"]),
    reason: z
      .string()
      .trim()
      .min(10, "Give at least 10 characters of context")
      .max(1000),
    contactDuringLeave: z.string().trim().max(24).optional().or(z.literal("")),
  })
  .refine((data) => data.endDate >= data.startDate, {
    message: "End date cannot be before the start date",
    path: ["endDate"],
  })
  .refine(
    (data) => data.dayPart === "FULL_DAY" || data.startDate === data.endDate,
    { message: "A half day must start and end on the same date", path: ["dayPart"] },
  );

type FormValues = z.infer<typeof schema>;

const selectClass =
  "h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25 disabled:opacity-50";

interface ApplyLeaveDialogProps {
  balances: LeaveBalanceRow[];
}

export function ApplyLeaveDialog({ balances }: ApplyLeaveDialogProps) {
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);

  const { data: leaveTypes } = useQuery({
    queryKey: ["leave", "types"],
    queryFn: listLeaveTypes,
    staleTime: 5 * 60_000,
  });

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      leaveTypeId: "",
      startDate: "",
      endDate: "",
      dayPart: "FULL_DAY",
      reason: "",
      contactDuringLeave: "",
    },
  });

  const leaveTypeId = watch("leaveTypeId");
  const startDate = watch("startDate");
  const endDate = watch("endDate");
  const dayPart = watch("dayPart");

  const selectedType = leaveTypes?.find((type) => type.id === leaveTypeId);
  const selectedBalance = balances.find((row) => row.leaveType.id === leaveTypeId);

  /**
   * Server-side preview of what the request will actually cost. The client
   * cannot compute this — it depends on the office's week-off days and the
   * holiday calendar.
   */
  const { data: preview, isFetching: previewing } = useQuery({
    queryKey: ["leave", "preview", leaveTypeId, startDate, endDate, dayPart],
    queryFn: () => previewLeave({ leaveTypeId, startDate, endDate, dayPart }),
    enabled: Boolean(leaveTypeId && startDate && endDate && endDate >= startDate),
    staleTime: 0,
  });

  const mutation = useMutation({
    mutationFn: applyLeave,
    onSuccess: () => {
      toast.success("Leave request submitted", {
        description: "HR has been notified and will review it shortly.",
      });
      void queryClient.invalidateQueries({ queryKey: ["leave"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      setOpen(false);
      reset();
    },
    onError: (error) => toast.error(getErrorMessage(error, "Could not submit your request")),
  });

  const onSubmit = (values: FormValues) =>
    mutation.mutate({
      leaveTypeId: values.leaveTypeId,
      startDate: values.startDate,
      endDate: values.endDate,
      dayPart: values.dayPart,
      reason: values.reason,
      contactDuringLeave: values.contactDuringLeave || undefined,
    });

  const today = new Date().toISOString().slice(0, 10);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <Button>
          <CalendarPlus className="size-4" />
          Apply for leave
        </Button>
      </DialogPrimitive.Trigger>

      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card border border-line bg-surface shadow-[var(--shadow-raised)]"
        >
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <DialogPrimitive.Title className="text-[15px] font-semibold text-ink">
                Apply for leave
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 text-xs text-ink-muted">
                Week-offs and holidays inside the range are not deducted.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink">
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 px-5 py-4" noValidate>
            <div>
              <label htmlFor="leaveTypeId" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Leave type <span className="text-critical-ink">*</span>
              </label>
              <select id="leaveTypeId" className={selectClass} {...register("leaveTypeId")}>
                <option value="">Select a type…</option>
                {balances.map((row) => (
                  <option key={row.leaveType.id} value={row.leaveType.id}>
                    {row.leaveType.name} — {row.available} day(s) available
                  </option>
                ))}
              </select>
              {errors.leaveTypeId && (
                <p className="mt-1 text-xs text-critical-ink">{errors.leaveTypeId.message}</p>
              )}

              {selectedType && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {!selectedType.isPaid && <Badge variant="warning">Unpaid</Badge>}
                  {selectedType.minNoticeDays > 0 && (
                    <Badge variant="outline">{selectedType.minNoticeDays} days notice</Badge>
                  )}
                  {selectedType.maxConsecutiveDays && (
                    <Badge variant="outline">max {selectedType.maxConsecutiveDays} days</Badge>
                  )}
                  {selectedType.requiresDocument && (
                    <Badge variant="outline">document required over 2 days</Badge>
                  )}
                </div>
              )}
              {selectedType?.description && (
                <p className="mt-1.5 text-[11px] text-ink-muted">{selectedType.description}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="startDate" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                  From <span className="text-critical-ink">*</span>
                </label>
                <Input id="startDate" type="date" min={today} {...register("startDate")} />
                {errors.startDate && (
                  <p className="mt-1 text-xs text-critical-ink">{errors.startDate.message}</p>
                )}
              </div>
              <div>
                <label htmlFor="endDate" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                  To <span className="text-critical-ink">*</span>
                </label>
                <Input id="endDate" type="date" min={startDate || today} {...register("endDate")} />
                {errors.endDate && (
                  <p className="mt-1 text-xs text-critical-ink">{errors.endDate.message}</p>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="dayPart" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Duration
              </label>
              <select
                id="dayPart"
                className={selectClass}
                disabled={selectedType ? !selectedType.allowHalfDay : false}
                {...register("dayPart")}
              >
                <option value="FULL_DAY">Full day</option>
                <option value="FIRST_HALF">First half (morning)</option>
                <option value="SECOND_HALF">Second half (afternoon)</option>
              </select>
              {selectedType && !selectedType.allowHalfDay && (
                <p className="mt-1 text-[11px] text-ink-muted">
                  {selectedType.name} cannot be taken as a half day.
                </p>
              )}
              {errors.dayPart && (
                <p className="mt-1 text-xs text-critical-ink">{errors.dayPart.message}</p>
              )}
            </div>

            {/* Live cost preview */}
            {leaveTypeId && startDate && endDate && (
              <div
                className={cn(
                  "rounded-lg border p-3",
                  preview && !preview.sufficient
                    ? "border-critical/40 bg-critical-tint"
                    : "border-line bg-surface-2",
                )}
              >
                {previewing ? (
                  <p className="flex items-center gap-1.5 text-xs text-ink-muted">
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    Calculating…
                  </p>
                ) : preview ? (
                  <>
                    <div className="flex items-center gap-2 text-[13px]">
                      {preview.sufficient ? (
                        <CheckCircle2 className="size-4 shrink-0 text-good-ink" aria-hidden />
                      ) : (
                        <TriangleAlert className="size-4 shrink-0 text-critical-ink" aria-hidden />
                      )}
                      <span className="font-medium text-ink">
                        This request costs {preview.totalDays} day
                        {preview.totalDays === 1 ? "" : "s"}
                      </span>
                      <span className="ml-auto text-xs text-ink-muted tabular">
                        {preview.available} available
                      </span>
                    </div>

                    {!preview.sufficient && (
                      <p className="mt-1.5 text-xs text-critical-ink">
                        That is more than your available balance.
                      </p>
                    )}

                    {preview.breakdown.some((day) => !day.counted) && (
                      <ul className="mt-2 space-y-0.5 border-t border-line pt-2">
                        {preview.breakdown
                          .filter((day) => !day.counted)
                          .map((day) => (
                            <li
                              key={day.date}
                              className="flex items-center gap-1.5 text-[11px] text-ink-muted"
                            >
                              <Info className="size-3 shrink-0" aria-hidden />
                              {formatDate(day.date)} not deducted — {day.reason}
                            </li>
                          ))}
                      </ul>
                    )}
                  </>
                ) : null}
              </div>
            )}

            <div>
              <label htmlFor="reason" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Reason <span className="text-critical-ink">*</span>
              </label>
              <textarea
                id="reason"
                rows={3}
                placeholder="Give your manager enough context to decide."
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-ink-muted focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
                {...register("reason")}
              />
              {errors.reason && (
                <p className="mt-1 text-xs text-critical-ink">{errors.reason.message}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="contactDuringLeave"
                className="mb-1.5 block text-[13px] font-medium text-ink-2"
              >
                Contact number while away
              </label>
              <Input
                id="contactDuringLeave"
                placeholder="+91 98200 00000"
                {...register("contactDuringLeave")}
              />
            </div>

            <div className="flex justify-end gap-2 border-t border-line pt-4">
              <DialogPrimitive.Close asChild>
                <Button type="button" variant="outline">
                  Cancel
                </Button>
              </DialogPrimitive.Close>
              <Button
                type="submit"
                disabled={mutation.isPending || (preview ? !preview.sufficient : false)}
              >
                {mutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Submitting…
                  </>
                ) : (
                  "Submit request"
                )}
              </Button>
            </div>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
