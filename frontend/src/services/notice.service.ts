import { api, apiGet, apiPost, apiPut, apiDelete } from "@/lib/api";
import type { ApiResponse, PaginationMeta, NoticePriority } from "@/types";

export type NoticeAudience = "EVERYONE" | "DEPARTMENT" | "SPECIFIC_EMPLOYEES";
export type NoticeStatus = "DRAFT" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED";

export interface Notice {
  id: string;
  title: string;
  content: string;
  summary: string | null;
  audience: NoticeAudience;
  priority: NoticePriority;
  status: NoticeStatus;
  isPinned: boolean;
  attachmentUrl: string | null;
  publishAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  isRead: boolean;
  readAt: string | null;
  readCount?: number;
  recipientCount?: number;
  department: { id: string; name: string; code: string } | null;
  author: { id: string; email: string; name: string; photoUrl: string | null } | null;
  recipients?: {
    employee: { id: string; employeeCode: string; firstName: string; lastName: string };
  }[];
}

export interface ReadReceipts {
  noticeId: string;
  title: string;
  audienceSize: number;
  readCount: number;
  rows: {
    employee: {
      id: string;
      employeeCode: string;
      fullName: string;
      photoUrl: string | null;
      department: string | null;
    };
    hasLogin: boolean;
    readAt: string | null;
  }[];
}

export async function listNotices(params: {
  page?: number;
  limit?: number;
  status?: string;
  priority?: string;
  search?: string;
  scope?: "mine" | "all";
  unreadOnly?: boolean;
} = {}) {
  const { data } = await api.get<ApiResponse<{ items: Notice[]; unreadCount?: number }>>(
    "/notices",
    { params },
  );
  return { ...data.data, meta: data.meta as PaginationMeta };
}

export function getNotice(id: string) {
  return apiGet<Notice>(`/notices/${id}`);
}

export function getUnreadCount() {
  return apiGet<{ count: number }>("/notices/unread-count");
}

export function markNoticeRead(id: string) {
  return apiPost<{ unreadCount: number }>(`/notices/${id}/read`);
}

export function markAllNoticesRead() {
  return apiPost<{ count: number }>("/notices/mark-all-read");
}

export interface NoticePayload {
  title: string;
  content: string;
  summary?: string;
  audience: NoticeAudience;
  departmentId?: string;
  employeeIds?: string[];
  priority: NoticePriority;
  isPinned?: boolean;
  publishAt?: string;
  expiresAt?: string;
  status: "DRAFT" | "PUBLISHED";
}

export function createNotice(payload: NoticePayload) {
  return apiPost<Notice>("/notices", payload);
}

export function updateNotice(id: string, payload: Partial<NoticePayload>) {
  return apiPut<Notice>(`/notices/${id}`, payload);
}

export function publishNotice(id: string) {
  return apiPut<Notice>(`/notices/${id}/publish`);
}

export function archiveNotice(id: string) {
  return apiPut<Notice>(`/notices/${id}/archive`);
}

export function deleteNotice(id: string) {
  return apiDelete<null>(`/notices/${id}`);
}

export function getReadReceipts(id: string) {
  return apiGet<ReadReceipts>(`/notices/${id}/receipts`);
}

export const PRIORITY_VARIANT: Record<
  NoticePriority,
  "critical" | "warning" | "default" | "info"
> = {
  URGENT: "critical",
  HIGH: "warning",
  NORMAL: "default",
  LOW: "info",
};

export const STATUS_VARIANT: Record<
  NoticeStatus,
  "good" | "warning" | "info" | "default"
> = {
  PUBLISHED: "good",
  SCHEDULED: "info",
  DRAFT: "warning",
  ARCHIVED: "default",
};

export const AUDIENCE_LABEL: Record<NoticeAudience, string> = {
  EVERYONE: "Everyone",
  DEPARTMENT: "Department",
  SPECIFIC_EMPLOYEES: "Selected employees",
};
