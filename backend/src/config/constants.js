'use strict';

const ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  HR_ADMIN: 'HR_ADMIN',
  EMPLOYEE: 'EMPLOYEE',
};

/** Higher rank = more authority. Used by the `atLeast` guard. */
const ROLE_RANK = {
  [ROLES.EMPLOYEE]: 1,
  [ROLES.HR_ADMIN]: 2,
  [ROLES.SUPER_ADMIN]: 3,
};

/**
 * How an employee's attendance is verified. Kept here so the API, the roster
 * and the employee form all describe the modes the same way.
 */
const WORK_MODES = {
  OFFICE: {
    value: 'OFFICE',
    label: 'Office',
    description: 'Must check in from inside the office geofence.',
  },
  FIELD: {
    value: 'FIELD',
    label: 'Field',
    description:
      'Sales and service staff. Checks in from anywhere; location, accuracy and selfie are recorded instead.',
  },
  REMOTE: {
    value: 'REMOTE',
    label: 'Remote',
    description: 'Works from home. Location is stamped but never enforced.',
  },
};

const WORK_MODE_VALUES = Object.keys(WORK_MODES);

const ATTENDANCE_STATUS = {
  PRESENT: 'PRESENT',
  ABSENT: 'ABSENT',
  LATE: 'LATE',
  HALF_DAY: 'HALF_DAY',
  ON_LEAVE: 'ON_LEAVE',
  HOLIDAY: 'HOLIDAY',
  WEEK_OFF: 'WEEK_OFF',
  WORK_FROM_HOME: 'WORK_FROM_HOME',
};

/**
 * Statuses that mean the employee actually turned up.
 *
 * LATE and HALF_DAY are stored separately because payroll needs them — late
 * arrivals drive the late-deduction rule and half days are worth 0.5 payable
 * days — but for any *headcount* ("how many are in today?") they are present.
 * Someone who arrived late still attended.
 *
 * Use this everywhere a present count is produced, so the dashboard, the roster
 * and attendance history can never disagree about the same day.
 *
 * NOTE: payroll deliberately does NOT use this. `payroll.calculator` counts
 * half days on their own line at 0.5, so folding them in here would pay them
 * twice.
 */
const PRESENT_STATUSES = ['PRESENT', 'LATE', 'HALF_DAY', 'WORK_FROM_HOME'];

/** Rolls a { STATUS: count } map into the buckets every summary displays. */
function summariseStatusCounts(counts = {}) {
  const get = (key) => counts[key] || 0;
  const present = PRESENT_STATUSES.reduce((sum, status) => sum + get(status), 0);

  return {
    present,
    // Reported alongside `present`, not instead of it — a late arrival is
    // included above and called out here.
    late: get('LATE'),
    halfDay: get('HALF_DAY'),
    workFromHome: get('WORK_FROM_HOME'),
    onTime: get('PRESENT'),
    absent: get('ABSENT'),
    onLeave: get('ON_LEAVE'),
    weekOff: get('WEEK_OFF'),
    holiday: get('HOLIDAY'),
  };
}

const LEAVE_STATUS = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
};

const PAYROLL_RUN_STATUS = {
  DRAFT: 'DRAFT',
  PROCESSING: 'PROCESSING',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  PAID: 'PAID',
  CANCELLED: 'CANCELLED',
};

/**
 * Statutory defaults for India, FY 2025-26. Overridable per deployment through
 * the `settings` table — these are only the fallbacks.
 */
const STATUTORY = {
  /// PF is 12% of basic, on a wage ceiling of ₹15,000/month.
  PF_EMPLOYEE_RATE: 0.12,
  PF_EMPLOYER_RATE: 0.12,
  PF_WAGE_CEILING: 15000,
  /// ESI applies only below a ₹21,000/month gross threshold.
  ESI_EMPLOYEE_RATE: 0.0075,
  ESI_EMPLOYER_RATE: 0.0325,
  ESI_GROSS_CEILING: 21000,
  /// Professional tax is state-specific; this is the common Maharashtra slab.
  PT_MONTHLY_DEFAULT: 200,
  PT_EXEMPTION_BELOW_GROSS: 7500,
  /// Overtime is paid at 2x the ordinary hourly rate under the Factories Act.
  OVERTIME_MULTIPLIER: 2,
  STANDARD_WORK_HOURS_PER_DAY: 8,
};

/** Fields never written to audit_logs, even when they change. */
const AUDIT_REDACTED_FIELDS = [
  'password',
  'passwordHash',
  'confirmPassword',
  'currentPassword',
  'newPassword',
  'token',
  'accessToken',
  'refreshToken',
  'resetToken',
  'tokenHash',
  'accountNumber',
  'aadhaarNumber',
  'panNumber',
];

const SETTING_KEYS = {
  COMPANY_NAME: 'company.name',
  COMPANY_LOGO: 'company.logo_url',
  COMPANY_EMAIL: 'company.email',
  COMPANY_PHONE: 'company.phone',
  COMPANY_ADDRESS: 'company.address',
  FISCAL_YEAR_START_MONTH: 'company.fiscal_year_start_month',
  EMPLOYEE_CODE_PREFIX: 'employee.code_prefix',
  ATTENDANCE_REQUIRE_SELFIE: 'attendance.require_selfie',
  ATTENDANCE_REQUIRE_GEOFENCE: 'attendance.require_geofence',
  ATTENDANCE_ALLOW_MOCK_LOCATION: 'attendance.allow_mock_location',
  ATTENDANCE_LATE_GRACE_MINUTES: 'attendance.late_grace_minutes',
  ATTENDANCE_FIELD_MAX_ACCURACY: 'attendance.field_max_accuracy_meters',
  TRACKING_ENABLED: 'tracking.enabled',
  TRACKING_PING_INTERVAL: 'tracking.ping_interval_seconds',
  TRACKING_RETENTION_DAYS: 'tracking.retention_days',
  TRACKING_STALE_AFTER_MINUTES: 'tracking.stale_after_minutes',
  LEAVE_PAID_DAYS_PER_MONTH: 'leave.paid_days_per_month',
  PAYROLL_LATE_DEDUCTION_ENABLED: 'payroll.late_deduction_enabled',
  PAYROLL_LATE_COUNT_PER_DAY_CUT: 'payroll.late_count_per_day_cut',
  PAYROLL_OVERTIME_ENABLED: 'payroll.overtime_enabled',
  PAYROLL_PT_AMOUNT: 'payroll.professional_tax_amount',
  NOTIFY_BIRTHDAY_EMAIL: 'notification.birthday_email',
  NOTIFY_LEAVE_EMAIL: 'notification.leave_email',
};

module.exports = {
  ROLES,
  ROLE_RANK,
  WORK_MODES,
  WORK_MODE_VALUES,
  ATTENDANCE_STATUS,
  PRESENT_STATUSES,
  summariseStatusCounts,
  LEAVE_STATUS,
  PAYROLL_RUN_STATUS,
  STATUTORY,
  AUDIT_REDACTED_FIELDS,
  SETTING_KEYS,
};
