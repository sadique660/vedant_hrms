import { apiGet, apiPost, apiPut, apiDelete } from "@/lib/api";

export type HolidayType = "PUBLIC" | "RESTRICTED" | "COMPANY" | "WEEK_OFF";

export interface Holiday {
  id: string;
  name: string;
  date: string;
  type: HolidayType;
  year: number;
  description: string | null;
  isPaid: boolean;
  isOptional: boolean;
  officeLocationId: string | null;
  officeLocation: { id: string; name: string; code?: string } | null;
  /** Added by the API for list views. */
  isPast?: boolean;
  weekday?: string;
}

export interface CalendarLeaveEntry {
  requestId: string;
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    photoUrl: string | null;
    department: string | null;
  };
  leaveType: { name: string; code: string; colorHex: string | null };
  dayPart: string;
}

export interface CalendarData {
  from: string;
  to: string;
  holidays: (Holiday & { iso: string })[];
  /** Keyed by YYYY-MM-DD. */
  leaveByDate: Record<string, CalendarLeaveEntry[]>;
  /** 0 = Sunday … 6 = Saturday. */
  weekOffDays: number[];
  office: { id: string; name: string; shiftStart: string; shiftEnd: string } | null;
}

export function listHolidays(params: { year?: number; from?: string; to?: string } = {}) {
  return apiGet<Holiday[]>("/holidays", { params });
}

export function getCalendar(params: { from: string; to: string; departmentId?: string }) {
  return apiGet<CalendarData>("/holidays/calendar", { params });
}

export interface HolidayPayload {
  name: string;
  date: string;
  type?: HolidayType;
  description?: string;
  isPaid?: boolean;
  isOptional?: boolean;
  officeLocationId?: string;
}

export function createHoliday(payload: HolidayPayload) {
  return apiPost<Holiday & { attendanceUpdated?: number }>("/holidays", payload);
}

export function updateHoliday(id: string, payload: Partial<HolidayPayload>) {
  return apiPut<Holiday>(`/holidays/${id}`, payload);
}

export function deleteHoliday(id: string) {
  return apiDelete<{ attendanceReverted: number }>(`/holidays/${id}`);
}

export function bulkCreateHolidays(payload: {
  holidays: { name: string; date: string; type?: HolidayType; isOptional?: boolean }[];
  replaceExisting?: boolean;
}) {
  return apiPost<{
    created: { id: string; name: string; date: string }[];
    skipped: { name: string; date: string; reason: string }[];
    blocked: { name: string; date: string; reason: string }[];
  }>("/holidays/bulk", payload);
}

export const HOLIDAY_TYPE_VARIANT: Record<
  HolidayType,
  "brand" | "info" | "warning" | "default"
> = {
  PUBLIC: "brand",
  COMPANY: "info",
  RESTRICTED: "warning",
  WEEK_OFF: "default",
};

export const HOLIDAY_TYPE_LABEL: Record<HolidayType, string> = {
  PUBLIC: "Public",
  COMPANY: "Company",
  RESTRICTED: "Restricted",
  WEEK_OFF: "Week off",
};
