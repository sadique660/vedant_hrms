"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowRight,
  CalendarDays,
  Inbox,
  X,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Clock3,
  XCircle,
  Ban,
} from "lucide-react";
import { ApplyLeaveDialog } from "@/components/leave/apply-leave-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  cancelLeave,
  getLeaveBalance,
  listLeaveRequests,
  LEAVE_STATUS_VARIANT,
} from "@/services/leave.service";
import { getErrorMessage } from "@/lib/api";
import { formatDate, humanizeEnum } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";
import type { LeaveStatus } from "@/types";

const STATUS_ICON: Record<LeaveStatus, React.ElementType> = {
  APPROVED: CheckCircle2,
  PENDING: Clock3,
  REJECTED: XCircle,
  CANCELLED: Ban,
};

const PAGE_SIZE = 10;

export default function LeavePage() {
  const queryClient = useQueryClient();
  const isAdmin = useAuthStore((state) => state.isAdmin());
  const [page, setPage] = React.useState(1);
  const [status, setStatus] = React.useState<string>("");

  const user = useAuthStore((state) => state.user);
  // Accounts with no employee record (the standalone HR/super-admin logins)
  // have no balance of their own — that is expected, not a misconfiguration.
  const hasEmployeeRecord = Boolean(user?.employee);

  const { data: balances, isLoading: balancesLoading } = useQuery({
    queryKey: ["leave", "balance"],
    queryFn: () => getLeaveBalance(),
    enabled: hasEmployeeRecord,
  });

  /** The approval queue count, so HR sees waiting work without hunting for it. */
  const { data: queue } = useQuery({
    queryKey: ["leave", "requests", "pending-count"],
    queryFn: () => listLeaveRequests({ scope: "all", status: "PENDING", limit: 1 }),
    enabled: isAdmin,
    refetchInterval: 60_000,
  });

  const pendingForReview = queue?.meta?.total ?? 0;

  const { data, isLoading } = useQuery({
    queryKey: ["leave", "requests", "mine", page, status],
    queryFn: () =>
      listLeaveRequests({
        page,
        limit: PAGE_SIZE,
        status: status || undefined,
        scope: "mine",
      }),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => cancelLeave(id, "Cancelled by employee"),
    onSuccess: () => {
      toast.success("Leave request cancelled");
      void queryClient.invalidateQueries({ queryKey: ["leave"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Leave</h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            Your balance, requests and history for {new Date().getFullYear()}.
          </p>
        </div>

        <div className="flex gap-2">
          {isAdmin && (
            <Button asChild variant={pendingForReview > 0 ? "default" : "outline"}>
              <Link href="/leave/requests">
                <Inbox className="size-4" />
                Approval queue
                {pendingForReview > 0 && (
                  <span className="ml-1 grid h-5 min-w-5 place-items-center rounded-full bg-white/25 px-1.5 text-[11px] font-semibold tabular">
                    {pendingForReview}
                  </span>
                )}
              </Link>
            </Button>
          )}
          {balances && balances.length > 0 && <ApplyLeaveDialog balances={balances} />}
        </div>
      </div>

      {/* Waiting work, surfaced before anything personal. */}
      {isAdmin && pendingForReview > 0 && (
        <Link href="/leave/requests" className="mb-4 block">
          <Card className="border-warning/40 bg-warning-tint transition-colors hover:border-warning">
            <CardContent className="flex flex-wrap items-center gap-3 py-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-warning/20 text-warning-ink">
                <Inbox className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold text-ink">
                  {pendingForReview} leave request{pendingForReview === 1 ? "" : "s"} awaiting
                  your review
                </p>
                <p className="text-xs text-ink-2">
                  {queue?.items[0]
                    ? `Oldest: ${queue.items[0].employee.firstName} ${queue.items[0].employee.lastName} — ${queue.items[0].leaveType.name}`
                    : "Open the approval queue to review them."}
                </p>
              </div>
              <span className="flex items-center gap-1 text-[13px] font-medium text-warning-ink">
                Review
                <ArrowRight className="size-4" aria-hidden />
              </span>
            </CardContent>
          </Card>
        </Link>
      )}

      {/* Balance cards */}
      {balancesLoading ? (
        <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-[136px] rounded-card" />
          ))}
        </div>
      ) : balances && balances.length > 0 ? (
        <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {balances.map((balance) => {
            const entitled = balance.allocated + balance.carriedForward;
            const usedPercent = entitled > 0 ? Math.min(100, (balance.used / entitled) * 100) : 0;

            return (
              <Card key={balance.id}>
                <CardContent className="pt-5">
                  <div className="mb-3 flex items-center gap-2">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-[3px]"
                      style={{ background: balance.leaveType.colorHex ?? "var(--ink-muted)" }}
                    />
                    <p className="min-w-0 truncate text-[13px] font-medium text-ink">
                      {balance.leaveType.name}
                    </p>
                    {!balance.leaveType.isPaid && <Badge variant="warning">Unpaid</Badge>}
                  </div>

                  <p className="text-2xl font-semibold leading-none text-ink tabular">
                    {balance.available}
                  </p>
                  <p className="mt-1 text-[11px] text-ink-muted">
                    of {entitled} available
                    {balance.pending > 0 ? ` · ${balance.pending} on hold` : ""}
                  </p>

                  {/* Usage bar — one series, so no legend is needed. */}
                  <div
                    className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-series-track"
                    role="img"
                    aria-label={`${balance.used} of ${entitled} days used`}
                  >
                    <div
                      className="h-full rounded-full bg-series-1"
                      style={{ width: `${usedPercent}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-ink-muted tabular">
                    {balance.used} used
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : !hasEmployeeRecord ? (
        // Telling HR to "ask HR" is nonsense — this account simply isn't an
        // employee, so it has no personal balance to show.
        <Card className="mb-4">
          <CardContent className="py-8 text-center">
            <p className="text-sm font-medium text-ink">
              This account has no employee record
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-ink-muted">
              {/* Explicit {" "} — JSX drops the space at an expression boundary. */}
              <span className="font-medium text-ink-2">{user?.email}</span>{" "}
              is an administrator login, so it carries no leave balance of its own. Use the
              approval queue to review other people&apos;s requests.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card className="mb-4">
          <CardContent className="py-10 text-center">
            <p className="text-sm font-medium text-ink">No leave allocated yet</p>
            <p className="mt-1 text-xs text-ink-muted">
              Ask HR to set up your leave balances for this year.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Requests — only meaningful for an account that is an employee. */}
      {hasEmployeeRecord && (
      <Card>
        <CardHeader className="flex-wrap gap-2">
          <CardTitle>My requests</CardTitle>
          <div className="flex flex-wrap gap-1.5">
            {(["", "PENDING", "APPROVED", "REJECTED", "CANCELLED"] as const).map((value) => (
              <button
                key={value || "all"}
                type="button"
                onClick={() => {
                  setStatus(value);
                  setPage(1);
                }}
                className={
                  status === value
                    ? "rounded-lg border border-brand bg-brand-tint px-2.5 py-1 text-[11px] font-medium text-brand-deep"
                    : "rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] text-ink-2 hover:bg-surface-2"
                }
              >
                {value ? humanizeEnum(value) : "All"}
                {data?.counts && value && data.counts[value] ? ` (${data.counts[value]})` : ""}
              </button>
            ))}
          </div>
        </CardHeader>

        <CardContent className="px-0 pb-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Type</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead className="text-right">Days</TableHead>
                <TableHead className="hidden md:table-cell">Reason</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-5 text-right">Action</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {isLoading &&
                Array.from({ length: 5 }).map((_, index) => (
                  <TableRow key={index} className="hover:bg-transparent">
                    <TableCell colSpan={6} className="pl-5">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))}

              {!isLoading && data?.items.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={6} className="py-12 text-center">
                    <span className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
                      <CalendarDays className="size-5" />
                    </span>
                    <p className="text-sm font-medium text-ink">No leave requests</p>
                    <p className="mt-1 text-xs text-ink-muted">
                      {status
                        ? `You have no ${status.toLowerCase()} requests.`
                        : "Apply for leave using the button above."}
                    </p>
                  </TableCell>
                </TableRow>
              )}

              {data?.items.map((request) => {
                const StatusIcon = STATUS_ICON[request.status];
                // Employees may withdraw a request that has not yet started.
                const canCancel =
                  ["PENDING", "APPROVED"].includes(request.status) &&
                  request.startDate.slice(0, 10) >= today;

                return (
                  <TableRow key={request.id}>
                    <TableCell className="pl-5">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden
                          className="size-2.5 shrink-0 rounded-[3px]"
                          style={{ background: request.leaveType.colorHex ?? "var(--ink-muted)" }}
                        />
                        <span className="text-[13px] font-medium text-ink">
                          {request.leaveType.name}
                        </span>
                      </div>
                      {request.dayPart !== "FULL_DAY" && (
                        <span className="ml-4.5 block text-[11px] text-ink-muted">
                          {request.dayPart === "FIRST_HALF" ? "First half" : "Second half"}
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="text-[13px] tabular">
                      {formatDate(request.startDate)}
                      {request.startDate !== request.endDate && (
                        <span className="block text-[11px] text-ink-muted">
                          to {formatDate(request.endDate)}
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="text-right text-[13px] font-medium text-ink tabular">
                      {Number(request.totalDays)}
                    </TableCell>

                    <TableCell className="hidden max-w-[16rem] md:table-cell">
                      <p className="truncate text-xs text-ink-2" title={request.reason}>
                        {request.reason}
                      </p>
                      {request.reviewNote && (
                        <p className="truncate text-[11px] text-ink-muted" title={request.reviewNote}>
                          HR: {request.reviewNote}
                        </p>
                      )}
                    </TableCell>

                    <TableCell>
                      <Badge variant={LEAVE_STATUS_VARIANT[request.status]}>
                        <StatusIcon className="size-3" aria-hidden />
                        {humanizeEnum(request.status)}
                      </Badge>
                    </TableCell>

                    <TableCell className="pr-5 text-right">
                      {canCancel ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={cancel.isPending}
                          onClick={() => {
                            if (window.confirm("Withdraw this leave request?")) {
                              cancel.mutate(request.id);
                            }
                          }}
                        >
                          <X className="size-3.5" />
                          Withdraw
                        </Button>
                      ) : (
                        <span className="text-[11px] text-ink-muted">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>

        {data?.meta && data.meta.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-line px-5 py-3">
            <p className="text-xs text-ink-muted tabular">
              Page {data.meta.page} of {data.meta.totalPages} · {data.meta.total} total
            </p>
            <div className="flex gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={!data.meta.hasPreviousPage}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="size-3.5" />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!data.meta.hasNextPage}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>
      )}
    </div>
  );
}
