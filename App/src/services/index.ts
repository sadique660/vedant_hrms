import { apiGet, apiPost, apiPut, api } from '@/lib/api';
import type {
  TodayAttendance,
  LeaveBalanceRow,
  LeaveType,
  LeaveRequest,
  Holiday,
  Notice,
  PayslipSummary,
  Occasion,
} from '@/lib/types';

/* --- Attendance ---------------------------------------------------------- */

export interface PunchPayload {
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  address?: string;
  selfieUrl?: string;
  isMockLocation?: boolean;
  deviceId?: string;
  deviceModel?: string;
  osVersion?: string;
  appVersion?: string;
  isWorkFromHome?: boolean;
  remarks?: string;
}

export const getToday = () => apiGet<TodayAttendance>('/attendance/today');
export const checkIn = (payload: PunchPayload) => apiPost<any>('/attendance/checkin', payload);
export const checkOut = (payload: PunchPayload) => apiPost<any>('/attendance/checkout', payload);

/**
 * Returns { items, summary } - the rows plus the period rollup.
 *
 * `from`/`to` are inclusive YYYY-MM-DD. The summary is computed server-side
 * across the whole range rather than the current page, so a month's totals stay
 * correct however the rows are paginated.
 */
export async function getAttendanceHistory(
  params: { page?: number; limit?: number; from?: string; to?: string } = {},
) {
  const { data } = await api.get('/attendance/history', { params });
  return {
    items: (data.data?.items ?? []) as any[],
    summary: data.data?.summary ?? null,
    meta: data.meta,
  };
}

/* --- Leave ---------------------------------------------------------------- */

export const getLeaveBalance = () => apiGet<LeaveBalanceRow[]>('/leave/balance');

/** Paid leave that accrues monthly and carries forward within the cycle. */
export interface PaidLeaveAllowance {
  month: string;
  perMonth: number;
  accrued: number;
  used: number;
  available: number;
  carriedForward: number;
  cycleStart: string;
  cycleEnd: string;
}

export const getLeaveAllowance = () => apiGet<PaidLeaveAllowance>('/leave/allowance');
export const getLeaveTypes = () => apiGet<LeaveType[]>('/leave/types');

export async function getMyLeave(params: { page?: number; limit?: number; status?: string } = {}) {
  // "mine", not "me" - the API rejects anything else with a 400.
  const { data } = await api.get('/leave', { params: { scope: 'mine', ...params } });
  const payload = data.data;
  // The endpoint is shared with the admin queue, which wraps rows in `items`.
  const items = Array.isArray(payload) ? payload : (payload.items ?? []);
  return { items: items as LeaveRequest[], meta: data.meta };
}

export const previewLeave = (body: {
  /** Omitted when no leave types are enabled; the server uses its own. */
  leaveTypeId?: string;
  startDate: string;
  endDate: string;
  dayPart?: string;
}) => apiPost<any>('/leave/preview', body);

export const applyLeave = (body: {
  /** Omitted when no leave types are enabled; the server uses its own. */
  leaveTypeId?: string;
  startDate: string;
  endDate: string;
  dayPart?: string;
  reason: string;
  contactDuringLeave?: string;
}) => apiPost<LeaveRequest>('/leave', body);

export const cancelLeave = (id: string, cancelReason: string) =>
  apiPut<LeaveRequest>(`/leave/${id}/cancel`, { cancelReason });

/* --- Holidays -------------------------------------------------------------- */

export const getHolidays = (year?: number) =>
  apiGet<Holiday[]>('/holidays', { params: year ? { year } : undefined });

/* --- Notices --------------------------------------------------------------- */

export async function getNotices(params: { page?: number; limit?: number } = {}) {
  const { data } = await api.get('/notices', { params });
  const payload = data.data;
  const items = Array.isArray(payload) ? payload : (payload.items ?? []);
  return { items: items as Notice[], meta: data.meta };
}

export const getNotice = (id: string) => apiGet<Notice>(`/notices/${id}`);
export const markNoticeRead = (id: string) => apiPost<{ unreadCount: number }>(`/notices/${id}/read`);
export const getUnreadCount = () => apiGet<{ count: number }>('/notices/unread-count');

/* --- Payroll --------------------------------------------------------------- */

export async function getMyPayslips(params: { page?: number; limit?: number } = {}) {
  const { data } = await api.get('/payroll/payslips/me', { params });
  const payload = data.data;
  const items = Array.isArray(payload) ? payload : (payload.items ?? []);
  return { items: items as PayslipSummary[], meta: data.meta };
}

export const getPayslip = (id: string) => apiGet<any>(`/payroll/payslips/${id}`);

/* --- Dashboard ------------------------------------------------------------- */

export const getMyDashboard = () => apiGet<any>('/dashboard/me');

/* --- Profile photo --------------------------------------------------------- */

/**
 * Uploads a profile photo for the signed-in employee.
 *
 * The path uses "me" rather than an id: the server resolves it to the caller's
 * own record, so there is no way for this call to change somebody else's photo
 * even if the client is tampered with.
 */
export async function uploadProfilePhoto(uri: string) {
  const form = new FormData();
  form.append('photo', {
    uri,
    name: 'photo.jpg',
    type: 'image/jpeg',
  } as unknown as Blob);

  const { data } = await api.post<{ data: { photoUrl: string } }>('/employees/me/photo', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60000,
  });
  return data.data;
}

export async function removeProfilePhoto() {
  const { data } = await api.delete<{ data: { photoUrl: null } }>('/employees/me/photo');
  return data.data;
}

/* --- Celebrations ---------------------------------------------------------- */

export const getOccasions = (days = 30) =>
  apiGet<Occasion[]>('/dashboard/occasions', { params: { days } });

/** One occurrence of a celebration: this person's birthday, this year. */
export interface Celebration {
  /** Identifies the occurrence, e.g. "birthday:<uuid>:2026". */
  key: string;
  kind: 'BIRTHDAY' | 'WORK_ANNIVERSARY' | 'COMPANY';
  title: string;
  date: string;
  year: number;
  /** 0 means today; null for a celebration that has passed. */
  daysAway: number | null;
  wishCount: number;
  wishedByMe: boolean;
  /** Wishes open on the day and close with it. Reading never closes. */
  canWish: boolean;

  employeeId?: string;
  fullName?: string;
  photoUrl?: string | null;
  designation?: string | null;
  years?: number;

  celebrationId?: string;
  description?: string | null;
  emoji?: string | null;
}

export interface Wish {
  id: string;
  message: string | null;
  emoji: string | null;
  createdAt: string;
  sender: { id: string | null; fullName: string; photoUrl: string | null };
}

export const getCelebrations = (days = 30) =>
  apiGet<Celebration[]>('/celebrations', { params: { days } });

/** Celebrations that have passed and were wished — the history. */
export const getPastCelebrations = (limit = 40) =>
  apiGet<Celebration[]>('/celebrations/past', { params: { limit } });

export const getCelebration = (key: string) =>
  apiGet<Celebration & { wishes: Wish[] }>(`/celebrations/${encodeURIComponent(key)}`);

/** The greetings the server accepts, so the picker cannot offer a rejected one. */
export const getGreetings = () => apiGet<string[]>('/celebrations/greetings');

/**
 * Adds a wish to one celebration.
 *
 * Only valid on the day itself - the server refuses anything else, which is
 * what stops an early tap burning the one wish per person, per occurrence.
 */
export const addWish = (key: string, body: { message?: string; emoji?: string }) =>
  apiPost<{ key: string; wishes: Wish[] }>(
    `/celebrations/${encodeURIComponent(key)}/wishes`,
    body,
  );

/* --- Account --------------------------------------------------------------- */

/**
 * Sets a new password for the signed-in user.
 *
 * The server revokes every session on success - including the one making this
 * call - so the caller must sign in again afterwards rather than carrying on
 * with the token it already holds.
 */
export const changePassword = (payload: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}) => apiPost<null>('/auth/change-password', payload);

/* --- Field tracking --------------------------------------------------------- */

export interface TrackingStatus {
  /** Is this employee tracked at all (field work mode, feature on)? */
  eligible: boolean;
  /** Should the phone be reporting right now (i.e. checked in)? */
  shouldTrack: boolean;
  workMode: 'OFFICE' | 'FIELD' | 'REMOTE';
  intervalSeconds: number;
  retentionDays: number;
  sessionStartedAt: string | null;
}

/**
 * Whether this phone should be sharing its location.
 *
 * Asked of the server rather than worked out locally, so moving someone off
 * field work - or switching tracking off for the whole company - takes effect
 * on the next check without waiting for an app release.
 */
export const getTrackingStatus = () => apiGet<TrackingStatus>('/tracking/me');
