export type Role = 'SUPER_ADMIN' | 'HR_ADMIN' | 'EMPLOYEE';

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    fullName: string;
    workEmail: string;
    photoUrl: string | null;
    status: string;
    department: { id: string; name: string } | null;
    designation: { id: string; title: string } | null;
  } | null;
}

export type AttendanceStatus =
  | 'PRESENT'
  | 'ABSENT'
  | 'LATE'
  | 'HALF_DAY'
  | 'ON_LEAVE'
  | 'HOLIDAY'
  | 'WEEK_OFF'
  | 'WORK_FROM_HOME';

/**
 * GET /attendance/today.
 *
 * The punch itself is nested under `attendance` and is null before the first
 * check-in of the day - only `workedMinutes` is lifted to the top level,
 * because the server counts elapsed time live while someone is still in.
 */
export interface TodayAttendance {
  date: string;
  attendance: {
    id: string;
    checkInAt: string | null;
    checkOutAt: string | null;
    status: AttendanceStatus;
    lateByMinutes: number;
    workedMinutes: number;
  } | null;
  workedMinutes: number;
  canCheckIn: boolean;
  canCheckOut: boolean;
  isWeekOff: boolean;
  holiday: { id: string; name: string } | null;
  leave: { id: string; type: string; code: string } | null;
  office: {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
    shiftStart: string;
    shiftEnd: string;
    graceMinutes: number;
    timezone: string;
  } | null;
}

export interface LeaveBalanceRow {
  leaveType: { id: string; name: string; code: string; colorHex: string | null; isPaid: boolean };
  allocated: number;
  used: number;
  pending: number;
  available: number;
  year: number;
}

export interface LeaveType {
  id: string;
  name: string;
  code: string;
  colorHex: string | null;
  isPaid: boolean;
  requiresApproval: boolean;
  maxConsecutiveDays: number | null;
}

export interface LeaveRequest {
  id: string;
  startDate: string;
  endDate: string;
  totalDays: number | string;
  dayPart: 'FULL_DAY' | 'FIRST_HALF' | 'SECOND_HALF';
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  reviewNote: string | null;
  createdAt: string;
  leaveType: { id: string; name: string; code: string; colorHex: string | null; isPaid: boolean };
}

export interface Holiday {
  id: string;
  name: string;
  date: string;
  type: string;
  isOptional: boolean;
  description: string | null;
}

export interface Notice {
  id: string;
  title: string;
  /**
   * The dashboard projection returns `summary` only - `content` is fetched by
   * the notices list and the detail endpoint. Both are optional here so one
   * type can describe either shape without lying about what is present.
   */
  content?: string;
  summary: string | null;
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  /** Named publishAt on the server, not publishedAt. */
  publishAt: string | null;
  createdAt: string;
  isRead?: boolean;
  isPinned?: boolean;
}

export interface PayslipSummary {
  id: string;
  /** e.g. "June 2026" - built server-side so month names stay consistent. */
  monthLabel: string;
  netPay: number;
  grossEarnings: number;
  totalDeductions: number;
  payableDays: number | string;
  totalDays: number | string;
  payrollRun: {
    month: number;
    year: number;
    payDate: string | null;
    status: string;
  };
}

/** A birthday or work anniversary, from /dashboard/occasions. */
export interface Occasion {
  id: string;
  fullName: string;
  photoUrl: string | null;
  designation: string | null;
  department: string | null;
  occasion: 'BIRTHDAY' | 'WORK_ANNIVERSARY';
  date: string;
  /** 0 means today. */
  daysAway: number;
  /** Years of service, on a work anniversary only. */
  years?: number;
  /** Whether the signed-in user has already sent a wish this year. */
  wishedByMe: boolean;
}
