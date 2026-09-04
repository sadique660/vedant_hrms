"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  X,
  Inbox,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Paperclip,
  Phone,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  approveLeave,
  listLeaveRequests,
  rejectLeave,
  LEAVE_STATUS_VARIANT,
} from "@/services/leave.service";
import { listDepartments } from "@/services/employee.service";
import { getErrorMessage } from "@/lib/api";
import { formatDate, formatRelative, getInitials, humanizeEnum } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";

const PAGE_SIZE = 10;

export default function LeaveRequestsPage() {
  const queryClient = useQueryClient();
  const isAdmin = useAuthStore((state) => state.isAdmin());

  const [status, setStatus] = React.useState("PENDING");
  const [departmentId, setDepartmentId] = React.useState("");
  const [page, setPage] = React.useState(1);
  /** Rejection needs a note, so the row expands into a small form. */
  const [rejecting, setRejecting] = React.useState<string | null>(null);
  const [rejectNote, setRejectNote] = React.useState("");

  const { data: departments } = useQuery({
    queryKey: ["departments"],
    queryFn: () => listDepartments(),
    staleTime: 5 * 60_000,
    enabled: isAdmin,
  });

  const { data, isLoading } = useQuery({
    queryKey: ["leave", "requests", "all", status, departmentId, page],
    queryFn: () =>
      listLeaveRequests({
        scope: "all",
        page,
        limit: PAGE_SIZE,
        status: status || undefined,
        departmentId: departmentId || undefined,
      }),
    enabled: isAdmin,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["leave"] });
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const approve = useMutation({
    mutationFn: (id: string) => approveLeave(id),
    onSuccess: () => {
      toast.success("Leave approved", { description: "The employee has been notified." });
      invalidate();
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const reject = useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) => rejectLeave(id, note),
    onSuccess: () => {
      toast.success("Leave rejected", { description: "The employee has been notified." });
      setRejecting(null);
      setRejectNote("");
      invalidate();
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  if (!isAdmin) {
    return (
      <div className="flex min-h-full flex-col">
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
              <Inbox className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">Not available</p>
            <p className="max-w-sm text-xs text-ink-muted">
              The approval queue is restricted to HR.
            </p>
            <Button asChild size="sm" variant="outline" className="mt-1">
              <Link href="/leave">My leave</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-3">
        <Button variant="ghost" size="sm" asChild className="-ml-2">
          <Link href="/leave">
            <ArrowLeft className="size-3.5" />
            My leave
          </Link>
        </Button>
      </div>

      <div className="mb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">Leave approval queue</h1>
        <p className="mt-0.5 text-sm text-ink-muted">
          {data?.counts?.PENDING
            ? `${data.counts.PENDING} request${data.counts.PENDING === 1 ? "" : "s"} awaiting review.`
            : "Nothing awaiting review."}
        </p>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(["PENDING", "APPROVED", "REJECTED", "CANCELLED", ""] as const).map((value) => (
          <button
            key={value || "all"}
            type="button"
            onClick={() => {
              setStatus(value);
              setPage(1);
            }}
            className={
              status === value
                ? "rounded-lg border border-brand bg-brand-tint px-3 py-1.5 text-xs font-medium text-brand-deep"
                : "rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink-2 hover:bg-surface-2"
            }
          >
            {value ? humanizeEnum(value) : "All"}
            {data?.counts && value && data.counts[value] ? ` (${data.counts[value]})` : ""}
          </button>
        ))}

        <select
          value={departmentId}
          onChange={(event) => {
            setDepartmentId(event.target.value);
            setPage(1);
          }}
          aria-label="Filter by department"
          className="h-8 rounded-lg border border-line bg-surface px-2.5 text-xs text-ink-2 outline-none focus-visible:border-brand"
        >
          <option value="">All departments</option>
          {departments?.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
      </div>

      {isLoading && (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-[132px] rounded-card" />
          ))}
        </div>
      )}

      {!isLoading && data?.items.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-good-tint text-good-ink">
              <Check className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">Queue is clear</p>
            <p className="max-w-sm text-xs text-ink-muted">
              No {status ? status.toLowerCase() : ""} leave requests
              {departmentId ? " in this department" : ""}.
            </p>
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {data?.items.map((request) => (
          <Card key={request.id}>
            <CardHeader className="flex-wrap items-start gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar className="size-10">
                  {request.employee.photoUrl && (
                    <AvatarImage src={request.employee.photoUrl} alt="" />
                  )}
                  <AvatarFallback>
                    {getInitials(`${request.employee.firstName} ${request.employee.lastName}`)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <Link
                    href={`/employees/${request.employee.id}`}
                    className="text-[15px] font-semibold text-ink hover:underline"
                  >
                    {request.employee.firstName} {request.employee.lastName}
                  </Link>
                  <p className="truncate text-xs text-ink-muted">
                    {request.employee.employeeCode}
                    {request.employee.designation ? ` · ${request.employee.designation.title}` : ""}
                    {request.employee.department ? ` · ${request.employee.department.name}` : ""}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Badge variant={LEAVE_STATUS_VARIANT[request.status]}>
                  {humanizeEnum(request.status)}
                </Badge>
                <span className="text-[11px] text-ink-muted">
                  {formatRelative(request.createdAt)}
                </span>
              </div>
            </CardHeader>

            <CardContent>
              <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-line bg-surface-2 px-3 py-2.5">
                <span className="flex items-center gap-2 text-[13px]">
                  <span
                    aria-hidden
                    className="size-2.5 shrink-0 rounded-[3px]"
                    style={{ background: request.leaveType.colorHex ?? "var(--ink-muted)" }}
                  />
                  <span className="font-medium text-ink">{request.leaveType.name}</span>
                  {!request.leaveType.isPaid && <Badge variant="warning">Unpaid</Badge>}
                </span>

                <span className="text-[13px] text-ink-2 tabular">
                  {formatDate(request.startDate)}
                  {request.startDate !== request.endDate && ` – ${formatDate(request.endDate)}`}
                </span>

                <span className="text-[13px] font-semibold text-ink tabular">
                  {Number(request.totalDays)} day{Number(request.totalDays) === 1 ? "" : "s"}
                </span>

                {request.dayPart !== "FULL_DAY" && (
                  <Badge variant="outline">
                    {request.dayPart === "FIRST_HALF" ? "First half" : "Second half"}
                  </Badge>
                )}

                {request.contactDuringLeave && (
                  <span className="flex items-center gap-1 text-[11px] text-ink-muted">
                    <Phone className="size-3" aria-hidden />
                    {request.contactDuringLeave}
                  </span>
                )}

                {request.attachmentUrl && (
                  <a
                    href={request.attachmentUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 text-[11px] font-medium text-brand-strong hover:underline"
                  >
                    <Paperclip className="size-3" aria-hidden />
                    Attachment
                  </a>
                )}
              </div>

              <p className="text-[13px] leading-relaxed text-ink-2">{request.reason}</p>

              {request.reviewNote && (
                <p className="mt-2 rounded-lg bg-surface-2 px-3 py-2 text-xs text-ink-muted">
                  <span className="font-medium text-ink-2">HR note:</span> {request.reviewNote}
                </p>
              )}

              {request.status === "PENDING" && (
                <div className="mt-4 border-t border-line pt-3">
                  {rejecting === request.id ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="min-w-[14rem] flex-1">
                        <label
                          htmlFor={`note-${request.id}`}
                          className="mb-1.5 block text-[11px] font-medium text-ink-2"
                        >
                          Reason for rejection <span className="text-critical-ink">*</span>
                        </label>
                        <Input
                          id={`note-${request.id}`}
                          value={rejectNote}
                          onChange={(event) => setRejectNote(event.target.value)}
                          placeholder="The employee will see this."
                          autoFocus
                        />
                      </div>
                      <Button
                        variant="destructive"
                        disabled={rejectNote.trim().length < 5 || reject.isPending}
                        onClick={() => reject.mutate({ id: request.id, note: rejectNote.trim() })}
                      >
                        {reject.isPending ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <X className="size-4" />
                        )}
                        Confirm rejection
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setRejecting(null);
                          setRejectNote("");
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={approve.isPending}
                        onClick={() => approve.mutate(request.id)}
                      >
                        {approve.isPending ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <Check className="size-4" />
                        )}
                        Approve
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          setRejecting(request.id);
                          setRejectNote("");
                        }}
                      >
                        <X className="size-4" />
                        Reject
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {data?.meta && data.meta.totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between">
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
    </div>
  );
}
