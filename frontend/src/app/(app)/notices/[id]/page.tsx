"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  Pin,
  AlertTriangle,
  Users,
  Building2,
  UserCheck,
  Paperclip,
  Send,
  Archive,
  Eye,
  TriangleAlert,
  CheckCircle2,
  Clock,
  Loader2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import {
  archiveNotice,
  getNotice,
  getReadReceipts,
  markNoticeRead,
  publishNotice,
  AUDIENCE_LABEL,
  PRIORITY_VARIANT,
  STATUS_VARIANT,
  type NoticeAudience,
} from "@/services/notice.service";
import { getErrorMessage } from "@/lib/api";
import { formatDate, formatRelative, getInitials, humanizeEnum } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";

const AUDIENCE_ICON: Record<NoticeAudience, React.ElementType> = {
  EVERYONE: Users,
  DEPARTMENT: Building2,
  SPECIFIC_EMPLOYEES: UserCheck,
};

export default function NoticeDetailPage() {
  const params = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const isAdmin = useAuthStore((state) => state.isAdmin());
  const noticeId = params.id;

  const [showReceipts, setShowReceipts] = React.useState(false);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["notices", noticeId],
    queryFn: () => getNotice(noticeId),
    enabled: Boolean(noticeId),
  });

  const markRead = useMutation({
    mutationFn: () => markNoticeRead(noticeId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notices"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  /**
   * Opening a notice marks it read. Fired once per mount for an unread notice —
   * the mutation itself is idempotent server-side, so a double fire is harmless.
   */
  const markedRef = React.useRef(false);
  React.useEffect(() => {
    if (!data || data.isRead || markedRef.current) return;
    markedRef.current = true;
    markRead.mutate();
  }, [data, markRead]);

  const { data: receipts, isLoading: receiptsLoading } = useQuery({
    queryKey: ["notices", noticeId, "receipts"],
    queryFn: () => getReadReceipts(noticeId),
    enabled: isAdmin && showReceipts,
  });

  const publish = useMutation({
    mutationFn: () => publishNotice(noticeId),
    onSuccess: () => {
      toast.success("Notice published", { description: "The audience has been notified." });
      void queryClient.invalidateQueries({ queryKey: ["notices"] });
    },
    onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
  });

  const archive = useMutation({
    mutationFn: () => archiveNotice(noticeId),
    onSuccess: () => {
      toast.success("Notice archived");
      void queryClient.invalidateQueries({ queryKey: ["notices"] });
    },
    onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
  });

  if (isLoading) {
    return (
      <div className="flex min-h-full flex-col">
        <Skeleton className="h-[420px] rounded-card" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="flex min-h-full flex-col">
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-critical-tint text-critical-ink">
              <TriangleAlert className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">Notice not found</p>
            <p className="max-w-sm text-xs text-ink-muted">
              {getErrorMessage(error)} It may have been archived, or it may not be addressed to
              you.
            </p>
            <Button asChild size="sm" variant="outline" className="mt-1">
              <Link href="/notices">Back to notice board</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const AudienceIcon = AUDIENCE_ICON[data.audience];

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-3">
        <Button variant="ghost" size="sm" asChild className="-ml-2">
          <Link href="/notices">
            <ArrowLeft className="size-3.5" />
            Notice board
          </Link>
        </Button>
      </div>

      <Card className="mb-4">
        <CardContent className="pt-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                {data.isPinned && (
                  <Pin className="size-4 shrink-0 text-brand-strong" aria-label="Pinned" />
                )}
                <h1 className="text-xl font-semibold tracking-tight text-ink">{data.title}</h1>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <Badge variant={PRIORITY_VARIANT[data.priority]}>
                  {data.priority === "URGENT" && <AlertTriangle className="size-3" aria-hidden />}
                  {humanizeEnum(data.priority)}
                </Badge>

                {isAdmin && (
                  <Badge variant={STATUS_VARIANT[data.status]}>
                    {data.status === "SCHEDULED" && <Clock className="size-3" aria-hidden />}
                    {humanizeEnum(data.status)}
                  </Badge>
                )}

                <span className="flex items-center gap-1 text-[11px] text-ink-muted">
                  <AudienceIcon className="size-3" aria-hidden />
                  {data.audience === "DEPARTMENT" && data.department
                    ? data.department.name
                    : AUDIENCE_LABEL[data.audience]}
                  {data.audience === "SPECIFIC_EMPLOYEES" && data.recipientCount
                    ? ` (${data.recipientCount})`
                    : ""}
                </span>

                <span className="text-[11px] text-ink-muted">
                  {data.status === "SCHEDULED" && data.publishAt
                    ? `Publishes ${formatRelative(data.publishAt)}`
                    : `Published ${formatRelative(data.publishAt ?? data.createdAt)}`}
                </span>

                {data.expiresAt && (
                  <span className="text-[11px] text-ink-muted">
                    Expires {formatDate(data.expiresAt)}
                  </span>
                )}
              </div>
            </div>

            {isAdmin && (
              <div className="flex flex-wrap gap-2">
                {(data.status === "DRAFT" || data.status === "SCHEDULED") && (
                  <Button onClick={() => publish.mutate()} disabled={publish.isPending}>
                    {publish.isPending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Send className="size-4" />
                    )}
                    Publish now
                  </Button>
                )}
                {data.status === "PUBLISHED" && (
                  <>
                    <Button variant="outline" onClick={() => setShowReceipts((v) => !v)}>
                      <Eye className="size-4" />
                      {showReceipts ? "Hide" : "Read"} receipts
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => archive.mutate()}
                      disabled={archive.isPending}
                    >
                      <Archive className="size-4" />
                      Archive
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>

          <Separator className="my-4" />

          {data.summary && (
            <p className="mb-4 text-[15px] leading-relaxed text-ink-2">{data.summary}</p>
          )}

          {/* whitespace-pre-wrap: notices are plain text, and paragraph breaks matter. */}
          <div className="whitespace-pre-wrap text-[14px] leading-relaxed text-ink">
            {data.content}
          </div>

          {data.attachmentUrl && (
            <a
              href={data.attachmentUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-2 text-[13px] font-medium text-brand-strong hover:bg-surface-3"
            >
              <Paperclip className="size-3.5" aria-hidden />
              View attachment
            </a>
          )}

          {data.author && (
            <div className="mt-5 flex items-center gap-2.5 border-t border-line pt-4">
              <Avatar className="size-8">
                {data.author.photoUrl && <AvatarImage src={data.author.photoUrl} alt="" />}
                <AvatarFallback>{getInitials(data.author.name)}</AvatarFallback>
              </Avatar>
              <div>
                <p className="text-[13px] font-medium text-ink">{data.author.name}</p>
                <p className="text-[11px] text-ink-muted">
                  {formatDate(data.publishAt ?? data.createdAt)}
                </p>
              </div>

              {data.isRead && (
                <span className="ml-auto flex items-center gap-1 text-[11px] text-good-ink">
                  <CheckCircle2 className="size-3.5" aria-hidden />
                  Read
                </span>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {isAdmin && showReceipts && (
        <Card>
          <CardHeader>
            <CardTitle>Read receipts</CardTitle>
            {receipts && (
              <span className="text-xs text-ink-muted tabular">
                {receipts.readCount} of {receipts.audienceSize} read
              </span>
            )}
          </CardHeader>
          <CardContent>
            {receiptsLoading && <Skeleton className="h-40 w-full" />}

            {receipts && (
              <>
                {/* Single-series progress bar — no legend needed. */}
                <div
                  className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-series-track"
                  role="img"
                  aria-label={`${receipts.readCount} of ${receipts.audienceSize} have read this notice`}
                >
                  <div
                    className="h-full rounded-full bg-series-1"
                    style={{
                      width: `${
                        receipts.audienceSize > 0
                          ? (receipts.readCount / receipts.audienceSize) * 100
                          : 0
                      }%`,
                    }}
                  />
                </div>

                <ul className="space-y-1.5">
                  {receipts.rows.map((row) => (
                    <li
                      key={row.employee.id}
                      className="flex items-center gap-3 rounded-lg px-1 py-1"
                    >
                      <Avatar className="size-7">
                        {row.employee.photoUrl && (
                          <AvatarImage src={row.employee.photoUrl} alt="" />
                        )}
                        <AvatarFallback>{getInitials(row.employee.fullName)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] text-ink">{row.employee.fullName}</p>
                        <p className="truncate text-[11px] text-ink-muted">
                          {row.employee.department ?? "—"}
                        </p>
                      </div>

                      {!row.hasLogin ? (
                        <Badge variant="warning">No login</Badge>
                      ) : row.readAt ? (
                        <span className="flex items-center gap-1 text-[11px] text-good-ink">
                          <CheckCircle2 className="size-3.5" aria-hidden />
                          {formatRelative(row.readAt)}
                        </span>
                      ) : (
                        <span className="text-[11px] text-ink-muted">Unread</span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
