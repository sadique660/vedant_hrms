"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarRange, Loader2, IndianRupee, TriangleAlert } from "lucide-react";

import { apiGet, apiPut, getErrorMessage } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface LeaveType {
  id: string;
  code: string;
  name: string;
  isPaid: boolean;
  isActive: boolean;
  annualQuota: number;
  description: string | null;
}

/**
 * Turns individual leave types on and off.
 *
 * These are rows, not settings, so they cannot ride along with the key/value
 * tabs either side of this one — but they belong on the Leave tab, because
 * "which leave can people apply for" and "how many days a month are paid" are
 * the same question asked twice.
 *
 * Disabling hides a type from the apply form without touching anything already
 * recorded against it. Past requests, balances and payslips stay exactly as
 * they were, which is what makes this safe to change your mind about.
 */
export function LeaveTypesPanel() {
  const queryClient = useQueryClient();
  const [pendingId, setPendingId] = React.useState<string | null>(null);

  const query = useQuery({
    queryKey: ["leave-types", "all"],
    queryFn: () => apiGet<LeaveType[]>("/leave/types", { params: { includeInactive: true } }),
  });

  const toggle = useMutation({
    mutationFn: ({
      id,
      isActive,
      confirmCloseLeave,
    }: {
      id: string;
      isActive: boolean;
      confirmCloseLeave?: boolean;
    }) => apiPut(`/leave/types/${id}`, { isActive, confirmCloseLeave }),
    onMutate: ({ id }) => setPendingId(id),
    onSettled: () => setPendingId(null),
    onSuccess: (_data, { isActive }) => {
      void queryClient.invalidateQueries({ queryKey: ["leave-types"] });
      toast.success(isActive ? "Leave type enabled" : "Leave type disabled");
    },
    onError: (error) =>
      toast.error(getErrorMessage(error, "Could not change that leave type"), {
        duration: 8000,
      }),
  });

  if (query.isLoading) return <Skeleton className="h-[280px] rounded-card" />;

  const types = query.data ?? [];
  const enabled = types.filter((t) => t.isActive).length;

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <CalendarRange className="size-4 text-ink-muted" aria-hidden />
            Leave types
          </CardTitle>
          <p className="mt-0.5 text-xs text-ink-muted">
            Only enabled types appear when an employee applies for leave.
          </p>
        </div>
        <span className="shrink-0 text-xs text-ink-muted tabular">
          {enabled} of {types.length} enabled
        </span>
      </CardHeader>

      {/* Stated outright, because the symptom in the app looks like a bug. */}
      {types.length > 0 && enabled === 0 ? (
        <div className="mx-5 mb-3 flex items-start gap-2 rounded-lg border border-line bg-warning-tint px-3 py-2">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning-ink" aria-hidden />
          <p className="text-[11px] leading-relaxed text-warning-ink">
            No leave types are enabled, so nobody can apply for leave. The apply form in the
            app shows no options and its request button stays disabled. Enable at least one to
            reopen leave.
          </p>
        </div>
      ) : null}

      <CardContent className="divide-y divide-line p-0">
        {types.map((type) => (
          <div key={type.id} className="flex items-center gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-[13px] font-medium text-ink">
                <span className="truncate">{type.name}</span>
                <span className="shrink-0 rounded bg-surface-3 px-1.5 py-px font-mono text-[10px] text-ink-muted">
                  {type.code}
                </span>
                {/*
                  Paid here means the type is eligible for the monthly
                  allowance, not that every day of it is free. Once the month's
                  allowance is used, further days are deducted whatever this
                  says — which is worth stating, because the two
                  readings differ by a month's salary.
                */}
                {type.isPaid ? (
                  <span
                    className="inline-flex shrink-0 items-center gap-0.5 rounded bg-good-tint px-1.5 py-px text-[10px] font-medium text-good-ink"
                    title="Counts against the monthly paid allowance below"
                  >
                    <IndianRupee className="size-2.5" aria-hidden />
                    Paid
                  </span>
                ) : (
                  <span className="shrink-0 rounded bg-surface-3 px-1.5 py-px text-[10px] font-medium text-ink-muted">
                    Unpaid
                  </span>
                )}
              </p>
              {type.description ? (
                <p className="mt-0.5 truncate text-[11px] text-ink-muted">{type.description}</p>
              ) : null}
            </div>

            <label className="flex shrink-0 cursor-pointer items-center gap-2">
              <span className="text-[11px] text-ink-muted">
                {type.isActive ? "Enabled" : "Disabled"}
              </span>
              {pendingId === type.id ? (
                <Loader2 className="size-4 animate-spin text-ink-muted" />
              ) : (
                <input
                  type="checkbox"
                  checked={type.isActive}
                  onChange={(e) => {
                    /*
                      Turning off the last one closes leave for the whole
                      company: the apply form has nothing to offer, so the
                      request button can never enable and employees are left
                      staring at a dead screen with no explanation. That is a
                      reasonable thing to want and an unreasonable thing to do
                      by accident, so it asks first.
                    */
                    if (!e.target.checked && enabled === 1) {
                      const confirmed = window.confirm(
                        `${type.name} is the only leave type still enabled. Turning it off ` +
                          `means nobody can apply for leave at all — the apply form in the app ` +
                          `will be empty. Continue?`,
                      );
                      if (!confirmed) return;
                      // The API refuses this without the flag, on purpose.
                      toggle.mutate({
                        id: type.id,
                        isActive: false,
                        confirmCloseLeave: true,
                      });
                      return;
                    }
                    toggle.mutate({ id: type.id, isActive: e.target.checked });
                  }}
                  className="size-4 cursor-pointer accent-brand-strong"
                  aria-label={`${type.isActive ? "Disable" : "Enable"} ${type.name}`}
                />
              )}
            </label>
          </div>
        ))}

        {types.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-ink-muted">
            No leave types have been created yet.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
