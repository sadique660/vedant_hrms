"use client";

import Link from "next/link";
import { Megaphone, Pin, AlertTriangle, ArrowRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatRelative } from "@/lib/format";
import type { NoticePriority, NoticeSummary } from "@/types";

const PRIORITY_VARIANT: Record<NoticePriority, "critical" | "warning" | "default" | "info"> = {
  URGENT: "critical",
  HIGH: "warning",
  NORMAL: "default",
  LOW: "info",
};

interface NoticesCardProps {
  notices: NoticeSummary[];
}

export function NoticesCard({ notices }: NoticesCardProps) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader>
        <CardTitle>Notice Board</CardTitle>
        <Link
          href="/notices"
          className="flex items-center gap-1 text-xs font-medium text-brand-strong hover:underline"
        >
          View all <ArrowRight className="size-3" />
        </Link>
      </CardHeader>

      <CardContent className="flex-1">
        {notices.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-8 text-center">
            <span className="grid size-10 place-items-center rounded-full bg-surface-3 text-ink-muted">
              <Megaphone className="size-5" />
            </span>
            <p className="text-sm font-medium text-ink">No notices published</p>
            <p className="text-xs text-ink-muted">New announcements will appear here.</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {notices.slice(0, 4).map((notice) => (
              <li key={notice.id}>
                <Link
                  href={`/notices/${notice.id}`}
                  className="block rounded-lg border border-line bg-surface-2 p-3 transition-colors hover:border-line-strong hover:bg-surface-3"
                >
                  <div className="mb-1 flex items-start gap-2">
                    {notice.isPinned && (
                      <Pin className="mt-0.5 size-3 shrink-0 text-brand-strong" aria-label="Pinned" />
                    )}
                    <p className="min-w-0 flex-1 text-[13px] font-medium leading-snug text-ink">
                      {notice.title}
                    </p>
                    {!notice.isRead && (
                      <span
                        className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand-strong"
                        aria-label="Unread"
                      />
                    )}
                  </div>

                  {notice.summary && (
                    <p className="mb-2 line-clamp-2 text-[11px] leading-relaxed text-ink-muted">
                      {notice.summary}
                    </p>
                  )}

                  <div className="flex items-center gap-2">
                    <Badge variant={PRIORITY_VARIANT[notice.priority]}>
                      {notice.priority === "URGENT" && (
                        <AlertTriangle className="size-3" aria-hidden />
                      )}
                      {notice.priority.charAt(0) + notice.priority.slice(1).toLowerCase()}
                    </Badge>
                    <span className="text-[11px] text-ink-muted">
                      {formatRelative(notice.publishAt ?? notice.createdAt)}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
