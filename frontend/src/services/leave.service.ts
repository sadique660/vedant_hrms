import { api, apiGet, apiPost, apiPut } from "@/lib/api";
import type { ApiResponse, PaginationMeta, LeaveStatus, AttendanceStatus } from "@/types";

export interface LeaveType {
  id: string;
  name: string;
  code: string;
  annualQuota: string;
  accrualType: "MONTHLY" | "YEARLY" | "NONE";
  isPaid: boolean;
  allowHalfDay: boolean;
  requiresDocument: boolean;
  minNoticeDays: number;
  maxConsecutiveDays: number | null;
  applicableGender: "MALE" | "FEMALE" | "OTHER" | null;
  minServiceMonths: number;
  excludeHolidays: boolean;
  colorHex: string | null;
  isActive: boolean;
  description: string | null;
}

export interface LeaveBalanceRow {
  id: string;
  year: number;
  leaveType: Pick<
    LeaveType,
    | "id"
    | "name"
    | "code"
    | "colorHex"
    | "isPaid"
    | "allowHalfDay"
    | "requiresDocument"
    | "minNoticeDays"
    | "maxConsecutiveDays"
    | "description"
  >;
  allocated: number;
  carriedForward: number;
  used: number;
  pending: number;
  encashed: number;
  lapsed: number;
  available: number;
}

export interface LeaveRequest {
  id: string;
  startDate: string;
  endDate: string;
  dayPart: "FULL_DAY" | "FIRST_HALF" | "SECOND_HALF";
  totalDays: string;
  reason: string;
  contactDuringLeave: string | null;
  attachmentUrl: string | null;
  status: LeaveStatus;
  reviewedAt: string | null;
  reviewNote: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  leaveType: { id: string; name: string; code: string; colorHex: string | null; isPaid: boolean };
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    fullName: string;
    lastName: string;
    photoUrl: string | null;
    department: { id: string; name: string } | null;
    designation: { title: string } | null;
  };
  reviewer: { id: string; email: string } | null;
}

export interface LeavePreview {
  totalDays: number;
  breakdown: { date: string; counted: boolean; reason: string | null }[];
  available: number;
  sufficient: boolean;
}

export function listLeaveTypes() {
  return apiGet<LeaveType[]>("/leave/types");
}

export function getLeaveBalance(params: { year?: number; employeeId?: string } = {}) {
  return apiGet<LeaveBalanceRow[]>("/leave/balance", { params });
}

export async function listLeaveRequests(params: {
  page?: number;
  limit?: number;
  status?: string;
  leaveTypeId?: string;
  departmentId?: string;
  scope?: "mine" | "all";
}) {
  const { data } = await api.get<
    ApiResponse<{ items: LeaveRequest[]; counts: Partial<Record<LeaveStatus, number>> }>
  >("/leave", { params });
  return { ...data.data, meta: data.meta as PaginationMeta };
}

export function previewLeave(payload: {
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  dayPart?: string;
}) {
  return apiPost<LeavePreview>("/leave/preview", payload);
}

export function applyLeave(payload: {
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  dayPart?: string;
  reason: string;
  contactDuringLeave?: string;
  attachmentUrl?: string;
}) {
  return apiPost<LeaveRequest>("/leave", payload);
}

export function approveLeave(id: string, reviewNote?: string) {
  return apiPut<LeaveRequest>(`/leave/${id}/approve`, { reviewNote });
}

export function rejectLeave(id: string, reviewNote: string) {
  return apiPut<LeaveRequest>(`/leave/${id}/reject`, { reviewNote });
}

export function cancelLeave(id: string, cancelReason?: string) {
  return apiPut<LeaveRequest>(`/leave/${id}/cancel`, { cancelReason });
}

export interface LeaveCalendar {
  from: string;
  to: string;
  requests: LeaveRequest[];
  holidays: { id: string; name: string; date: string; type: string }[];
}

export function getLeaveCalendar(params: {
  from: string;
  to: string;
  departmentId?: string;
}) {
  return apiGet<LeaveCalendar>("/leave/calendar", { params });
}

/** Status → badge variant, paired with a label so colour is never alone. */
export const LEAVE_STATUS_VARIANT: Record<
  LeaveStatus,
  "good" | "warning" | "critical" | "default"
> = {
  APPROVED: "good",
  PENDING: "warning",
  REJECTED: "critical",
  CANCELLED: "default",
};

export const ATTENDANCE_ON_LEAVE: AttendanceStatus = "ON_LEAVE";
