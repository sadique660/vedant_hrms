/** Shared API types. These mirror the Prisma enums on the backend. */

export type Role = "SUPER_ADMIN" | "HR_ADMIN" | "EMPLOYEE";

export type EmployeeStatus =
  | "ACTIVE"
  | "PROBATION"
  | "NOTICE_PERIOD"
  | "RESIGNED"
  | "TERMINATED"
  | "ON_LEAVE";

export type AttendanceStatus =
  | "PRESENT"
  | "ABSENT"
  | "LATE"
  | "HALF_DAY"
  | "ON_LEAVE"
  | "HOLIDAY"
  | "WEEK_OFF"
  | "WORK_FROM_HOME";

export type LeaveStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

export type PayslipStatus = "DRAFT" | "GENERATED" | "PAID" | "ON_HOLD";

export type PayrollRunStatus =
  | "DRAFT"
  | "PROCESSING"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "PAID"
  | "CANCELLED";

export type NoticePriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

/** Every backend response uses this envelope. */
export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  meta?: PaginationMeta;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface ApiErrorBody {
  success: false;
  message: string;
  code?: string;
  details?: { field: string; message: string; code: string }[];
}

export interface DepartmentRef {
  id: string;
  name: string;
  code: string;
}

export interface DesignationRef {
  id: string;
  title: string;
  code: string;
}

export interface EmployeeSummary {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  fullName: string;
  workEmail: string;
  photoUrl: string | null;
  status: EmployeeStatus;
  department: DepartmentRef | null;
  designation: DesignationRef | null;
}

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  employee: EmployeeSummary | null;
}

export interface LoginResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

/* --- Org structure -------------------------------------------------------- */

export interface Department {
  id: string;
  name: string;
  code: string;
  description: string | null;
  isActive: boolean;
  head: {
    id: string;
    employeeCode: string;
    fullName: string;
    photoUrl: string | null;
    designation: string | null;
  } | null;
  employeeCount?: number;
  designationCount?: number;
}

export interface Designation {
  id: string;
  title: string;
  code: string;
  level: number;
  description: string | null;
  isActive: boolean;
  department: DepartmentRef | null;
  employeeCount?: number;
}

/* --- Employee ------------------------------------------------------------- */

export type Gender = "MALE" | "FEMALE" | "OTHER";
export type MaritalStatus = "SINGLE" | "MARRIED" | "DIVORCED" | "WIDOWED";
export type EmploymentType =
  | "FULL_TIME"
  | "PART_TIME"
  | "CONTRACT"
  | "INTERN"
  | "CONSULTANT";

/**
 * How an employee's attendance is verified.
 *   OFFICE - must check in inside the office geofence
 *   FIELD  - sales/service staff; checks in from anywhere, location recorded
 *   REMOTE - works from home; location stamped, never enforced
 */
export type WorkMode = "OFFICE" | "FIELD" | "REMOTE";

export const WORK_MODE_LABEL: Record<WorkMode, string> = {
  OFFICE: "Office",
  FIELD: "Field",
  REMOTE: "Remote",
};

export const WORK_MODE_HINT: Record<WorkMode, string> = {
  OFFICE: "Must check in from inside the office radius.",
  FIELD: "Checks in from anywhere. Location, GPS accuracy and selfie are recorded instead of a fence.",
  REMOTE: "Works from home. Location is stamped but never checked.",
};

export interface EmployeeListItem {
  id: string;
  employeeCode: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  fullName: string;
  workEmail: string;
  phone: string | null;
  photoUrl: string | null;
  status: EmployeeStatus;
  employmentType: EmploymentType;
  workMode: WorkMode;
  dateOfJoining: string;
  dateOfBirth: string | null;
  deletedAt: string | null;
  tenureYears: number;
  hasLogin: boolean;
  department: DepartmentRef | null;
  designation: DesignationRef | null;
  officeLocation: { id: string; name: string; code: string } | null;
}

export interface BankDetail {
  id: string;
  accountHolderName: string;
  bankName: string;
  branchName: string | null;
  accountNumber: string;
  ifscCode: string;
  accountType: string | null;
  isPrimary: boolean;
  isVerified: boolean;
}

export interface Education {
  id: string;
  degree: string;
  specialization: string | null;
  institution: string;
  board: string | null;
  startYear: number | null;
  endYear: number | null;
  gradeOrCgpa: string | null;
}

export interface Experience {
  id: string;
  companyName: string;
  jobTitle: string;
  location: string | null;
  startDate: string;
  endDate: string | null;
  isCurrent: boolean;
  lastCtc: string | null;
  description: string | null;
}

export interface EmergencyContact {
  id: string;
  name: string;
  relationship: string;
  phone: string;
  alternatePhone: string | null;
  email: string | null;
  address: string | null;
  isPrimary: boolean;
}

export interface EmployeeDocument {
  id: string;
  type: string;
  title: string;
  fileUrl: string;
  fileName: string | null;
  documentNumber: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  isVerified: boolean;
  notes: string | null;
}

export interface SalaryStructureItem {
  id: string;
  monthlyAmount: string;
  annualAmount: string;
  component: { name: string; code: string; type: string; displayOrder: number };
}

export interface SalaryStructure {
  id: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  annualCtc: string;
  monthlyGross: string;
  basicSalary: string;
  pfApplicable: boolean;
  esiApplicable: boolean;
  ptApplicable: boolean;
  tdsApplicable: boolean;
  /** Per-employee rates. Null means the company default is used. */
  pfPercent: string | null;
  ptAmount: string | null;
  tdsPercent: string | null;
  revisionReason: string | null;
  isActive: boolean;
  items: SalaryStructureItem[];
}

export interface EmployeeProfile extends EmployeeListItem {
  /** The profile endpoint returns shift times; the list projection does not. */
  officeLocation: {
    id: string;
    name: string;
    code: string;
    city: string | null;
    shiftStart: string;
    shiftEnd: string;
  } | null;

  personalEmail: string | null;
  alternatePhone: string | null;
  gender: Gender | null;
  maritalStatus: MaritalStatus | null;
  bloodGroup: string | null;
  nationality: string | null;
  panNumber: string | null;
  aadhaarNumber: string | null;
  uanNumber: string | null;
  pfNumber: string | null;
  esiNumber: string | null;
  currentAddressLine1: string | null;
  currentCity: string | null;
  currentState: string | null;
  currentCountry: string | null;
  currentPostalCode: string | null;
  permanentAddressLine1: string | null;
  permanentCity: string | null;
  permanentState: string | null;
  confirmationDate: string | null;
  probationMonths: number;
  resignationDate: string | null;
  lastWorkingDay: string | null;
  exitReason: string | null;

  bankDetails: BankDetail[];
  educations: Education[];
  experiences: Experience[];
  emergencyContacts: EmergencyContact[];
  documents: EmployeeDocument[];
  salaryStructures?: SalaryStructure[];

  login: {
    id: string;
    email: string;
    role: Role;
    isActive: boolean;
    lastLoginAt: string | null;
    mustChangePassword: boolean;
  } | null;
}

export interface LeaveBalanceRow {
  id: string;
  year: number;
  allocated: number;
  carriedForward: number;
  used: number;
  pending: number;
  available: number;
  leaveType: {
    id: string;
    name: string;
    code: string;
    colorHex: string | null;
    isPaid: boolean;
  };
}

/* --- Attendance ----------------------------------------------------------- */

export type PunchType = "CHECK_IN" | "CHECK_OUT";

export interface AttendanceLocation {
  id: string;
  punchType: PunchType;
  capturedAt: string;
  latitude: string;
  longitude: string;
  accuracy: string | null;
  distanceMeters: string | null;
  isWithinGeofence: boolean;
  address: string | null;
  selfieUrl: string | null;
  deviceId: string | null;
  deviceModel: string | null;
  ipAddress: string | null;
  isMockLocation: boolean;
}

export interface AttendanceRecord {
  id: string;
  date: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  status: AttendanceStatus;
  source: "MOBILE_GPS" | "WEB" | "BIOMETRIC" | "MANUAL";
  workedMinutes: number;
  lateByMinutes: number;
  earlyByMinutes: number;
  overtimeMinutes: number;
  payableDayValue: string;
  isRegularized: boolean;
  remarks: string | null;
  locations?: AttendanceLocation[];
}

export interface OfficeGeofence {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  shiftStart: string;
  shiftEnd: string;
  graceMinutes: number;
  timezone: string;
}

export interface TodayAttendance {
  date: string;
  attendance: AttendanceRecord | null;
  workedMinutes: number;
  canCheckIn: boolean;
  canCheckOut: boolean;
  isWeekOff: boolean;
  holiday: { id: string; name: string; date: string } | null;
  leave: { id: string; type: string; code: string } | null;
  office: OfficeGeofence | null;
}

export interface AttendanceSummary {
  from: string;
  to: string;
  totalWorkedMinutes: number;
  totalOvertimeMinutes: number;
  totalLateMinutes: number;
  present: number;
  absent: number;
  late: number;
  halfDay: number;
  onLeave: number;
  holiday: number;
  weekOff: number;
}

export interface AttendanceHistory {
  items: AttendanceRecord[];
  summary: AttendanceSummary;
}

/** Where a field punch happened. Null unless the day was worked in FIELD mode. */
export interface PunchLocation {
  address: string | null;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  distanceMeters: number | null;
  /** Pre-formatted, e.g. "9.4 km". Null when there is no base office. */
  distanceLabel: string | null;
  hasSelfie: boolean;
}

export interface DailyRosterRow {
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    photoUrl: string | null;
    department: DepartmentRef | null;
    designation: string | null;
    workMode: WorkMode;
  };
  attendance: AttendanceRecord | null;
  /** The mode that applied on this date, not necessarily the current one. */
  workMode: WorkMode;
  punchLocation: PunchLocation | null;
  status: AttendanceStatus;
}

/** Rolled-up buckets. `present` includes late and half-day arrivals. */
export interface AttendanceTotals {
  present: number;
  late: number;
  halfDay: number;
  workFromHome: number;
  onTime: number;
  absent: number;
  onLeave: number;
  weekOff: number;
  holiday: number;
}

export interface DailyRoster {
  date: string;
  rows: DailyRosterRow[];
  /** Rows after filtering — what the table renders. */
  total: number;
  /** Headcount for the day, regardless of any active filter. */
  totalEmployees: number;
  /** Raw per-status counts, always unfiltered. */
  summary: Partial<Record<AttendanceStatus, number>>;
  totals: AttendanceTotals;
}

export interface RegularizationRequest {
  id: string;
  requestedCheckIn: string | null;
  requestedCheckOut: string | null;
  requestedStatus: AttendanceStatus | null;
  reason: string;
  status: LeaveStatus;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  attendance: {
    date: string;
    checkInAt: string | null;
    checkOutAt: string | null;
    status: AttendanceStatus;
  };
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    photoUrl: string | null;
  };
}

/** Rejection codes the API returns when a punch is refused. */
export type PunchRejectionCode =
  | "GPS_UNAVAILABLE"
  | "GPS_INVALID"
  | "MOCK_LOCATION"
  | "OUTSIDE_GEOFENCE"
  | "NO_OFFICE_ASSIGNED"
  | "SELFIE_REQUIRED"
  | "ALREADY_CHECKED_IN"
  | "NOT_CHECKED_IN"
  | "ALREADY_CHECKED_OUT"
  | "ON_APPROVED_LEAVE"
  | "INACTIVE_EMPLOYEE";

/* --- Dashboard ----------------------------------------------------------- */

export interface DashboardStat {
  totalEmployees: number;
  presentToday: number;
  absentToday: number;
  lateToday: number;
  onLeaveToday: number;
  newEmployeesThisMonth: number;
  resignedThisMonth: number;
  pendingLeaveRequests: number;
  birthdaysToday: number;
  jobApplicants: number;
}

export interface AttendanceTrendPoint {
  /** Short weekday label, e.g. "Mon". */
  label: string;
  date: string;
  presentPercent: number;
  present: number;
  total: number;
}

export interface PayRunSummary {
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  payDate: string;
  totalEmployees: number;
  totalPay: number;
  totalDeductions: number;
  netPay: number;
  status: PayrollRunStatus;
}

export interface ServiceLengthBucket {
  /** Ordered tenure bucket, e.g. "< 1 yr". */
  label: string;
  count: number;
}

export interface EmployeePayrollRow {
  id: string;
  employeeCode: string;
  fullName: string;
  photoUrl: string | null;
  email: string;
  position: string;
  department: string;
  salary: number;
  paymentStatus: PayslipStatus;
  transferSchedule: string | null;
}

export interface BirthdayEntry {
  id: string;
  fullName: string;
  photoUrl: string | null;
  designation: string | null;
  department: string | null;
  date: string;
  occasion: "BIRTHDAY" | "WORK_ANNIVERSARY";
  years?: number;
}

export interface NoticeSummary {
  id: string;
  title: string;
  summary: string | null;
  priority: NoticePriority;
  isPinned: boolean;
  publishAt: string | null;
  createdAt: string;
  isRead: boolean;
}

export interface AdminDashboard {
  stats: DashboardStat;
  attendanceTrend: AttendanceTrendPoint[];
  payRun: PayRunSummary | null;
  serviceLength: ServiceLengthBucket[];
  employeePayroll: EmployeePayrollRow[];
  birthdays: BirthdayEntry[];
  notices: NoticeSummary[];
}
