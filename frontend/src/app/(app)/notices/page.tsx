"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Megaphone,
  Pin,
  AlertTriangle,
  CheckCheck,
  Users,
  Building2,
  UserCheck,
  Clock,
  ChevronLeft,
  ChevronRight,
  Eye,
} from "lucide-react";
import { NoticeComposer } from "@/components/notices/notice-composer";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  listNotices,
  markAllNoticesRead,
  AUDIENCE_LABEL,
  PRIORITY_VARIANT,
  STATUS_VARIANT,
  type NoticeAudience,
} from "@/services/notice.service";
import { getErrorMessage } from "@/lib/api";
import { formatRelative, getInitials, humanizeEnum } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";
import { cn } from "@/lib/utils";

const AUDIENCE_ICON: Record<NoticeAudience, React.ElementType> = {
  EVERYONE: Users,
  DEPARTMENT: Building2,
  SPECIFIC_EMPLOYEES: UserCheck,
};

const PAGE_SIZE = 10;

export default function NoticesPage() {
  const queryClient = useQueryClient();
  const isAdmin = useAuthStore((state) => state.isAdmin());

  const [page, setPage] = React.useState(1);
  const [unreadOnly, setUnreadOnly] = React.useState(false);
  const [status, setStatus] = React.useState("");

  /**
   * Admins land on the management console, not the personal board.
   *
   * The employee view is filtered by the same audience rules as everyone else,
   * so an admin with no employee record (or in a different department) would
   * publish a department notice and watch it disappear. The layout guard blocks
   * rendering until the session is loaded, so `isAdmin` is settled at mount.
   */
  const [adminView, setAdminView] = React.useState(isAdmin);

  const { data, isLoading } = useQuery({
    queryKey: ["notices", { page, unreadOnly, status, adminView }],
    queryFn: () =>
      listNotices({
        page,
        limit: PAGE_SIZE,
        unreadOnly: unreadOnly || undefined,
        status: adminView && status ? status : undefined,
        scope: adminView ? "all" : "mine",
      }),
  });

  const markAll = useMutation({
    mutationFn: markAllNoticesRead,
    onSuccess: (result) => {
      toast.success(`${result.count} notice(s) marked as read`);
      void queryClient.invalidateQueries({ queryKey: ["notices"] });
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const notices = data?.items ?? [];

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Notice board</h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            {adminView
              ? "All notices, including drafts and scheduled."
              : data?.unreadCount
                ? `${data.unreadCount} unread notice${data.unreadCount === 1 ? "" : "s"}.`
                : "You are up to date."}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {!adminView && (data?.unreadCount ?? 0) > 0 && (
            <Button
              variant="outline"
              onClick={() => markAll.mutate()}
              disabled={markAll.isPending}
            >
              <CheckCheck className="size-4" />
              Mark all read
            </Button>
          )}
          {isAdmin && (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setAdminView((value) => !value);
                  setPage(1);
                  setStatus("");
                }}
              >
                {adminView ? "Employee view" : "Manage all"}
              </Button>
              <NoticeComposer />
            </>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {!adminView && (
          <button
            type="button"
            onClick={() => {
              setUnreadOnly((value) => !value);
              setPage(1);
            }}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-xs transition-colors",
              unreadOnly
                ? "border-brand bg-brand-tint text-brand-deep"
                : "border-line bg-surface text-ink-2 hover:bg-surface-2",
            )}
          >
            Unread only
          </button>
        )}

        {adminView &&
          (["", "PUBLISHED", "SCHEDULED", "DRAFT", "ARCHIVED"] as const).map((value) => (
            <button
              key={value || "all"}
              type="button"
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
              className={cn(
                "rounded-lg border px-3 py-1.5 text-xs transition-colors",
                status === value
                  ? "border-brand bg-brand-tint text-brand-deep"
                  : "border-line bg-surface text-ink-2 hover:bg-surface-2",
              )}
            >
              {value ? humanizeEnum(value) : "All"}
            </button>
          ))}
      </div>

      {isLoading && (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-[124px] rounded-card" />
          ))}
        </div>
      )}

      {!isLoading && notices.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
              <Megaphone className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">
              {unreadOnly ? "Nothing unread" : "No notices"}
            </p>
            <p className="max-w-sm text-xs text-ink-muted">
              {unreadOnly
                ? "You have read everything on the board."
                : isAdmin
                  ? "Publish your first notice to keep the team informed."
                  : "Announcements from HR will appear here."}
            </p>
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {notices.map((notice) => {
          const AudienceIcon = AUDIENCE_ICON[notice.audience];

          return (
            <Card
              key={notice.id}
              className={cn(
                "transition-colors",
                !notice.isRead && !adminView && "border-brand/30 bg-brand-tint/20",
              )}
            >
              <CardContent className="pt-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      {notice.isPinned && (
                        <Pin className="size-3.5 shrink-0 text-brand-strong" aria-label="Pinned" />
                      )}
                      <Link
                        href={`/notices/${notice.id}`}
                        className="text-[15px] font-semibold text-ink hover:underline"
                      >
                        {notice.title}
                      </Link>
                      {!notice.isRead && !adminView && (
                        <Badge variant="brand">New</Badge>
                      )}
                    </div>

                    {notice.summary && (
                      <p className="mb-2 line-clamp-2 text-[13px] leading-relaxed text-ink-2">
                        {notice.summary}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <Badge variant={PRIORITY_VARIANT[notice.priority]}>
                        {notice.priority === "URGENT" && (
                          <AlertTriangle className="size-3" aria-hidden />
                        )}
                        {humanizeEnum(notice.priority)}
                      </Badge>

                      {adminView && (
                        <Badge variant={STATUS_VARIANT[notice.status]}>
                          {notice.status === "SCHEDULED" && (
                            <Clock className="size-3" aria-hidden />
                          )}
                          {humanizeEnum(notice.status)}
                        </Badge>
                      )}

                      <span className="flex items-center gap-1 text-[11px] text-ink-muted">
                        <AudienceIcon className="size-3" aria-hidden />
                        {notice.audience === "DEPARTMENT" && notice.department
                          ? notice.department.name
                          : AUDIENCE_LABEL[notice.audience]}
                      </span>

                      {adminView && notice.readCount !== undefined && (
                        <span className="flex items-center gap-1 text-[11px] text-ink-muted">
                          <Eye className="size-3" aria-hidden />
                          {notice.readCount} read
                        </span>
                      )}

                      <span className="text-[11px] text-ink-muted">
                        {notice.status === "SCHEDULED" && notice.publishAt
                          ? `Publishes ${formatRelative(notice.publishAt)}`
                          : formatRelative(notice.publishAt ?? notice.createdAt)}
                      </span>
                    </div>
                  </div>

                  {notice.author && (
                    <div className="hidden shrink-0 items-center gap-2 sm:flex">
                      <Avatar className="size-7">
                        {notice.author.photoUrl && (
                          <AvatarImage src={notice.author.photoUrl} alt="" />
                        )}
                        <AvatarFallback>{getInitials(notice.author.name)}</AvatarFallback>
                      </Avatar>
                      <span className="text-[11px] text-ink-muted">{notice.author.name}</span>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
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
