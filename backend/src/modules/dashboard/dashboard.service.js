'use strict';

const { prisma } = require('../../config/prisma');
const { fullName } = require('../../utils/name');
const storageService = require('../../services/storage.service');
const { summariseStatusCounts } = require('../../config/constants');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const notificationService = require('../../services/notification.service');
const leaveService = require('../leave/leave.service');
const {
  today,
  toDateOnly,
  dayjs,
  eachDateBetween,
  startOfMonth,
  endOfMonth,
  yearsSince,
} = require('../../utils/datetime');

/** Tenure buckets, in display order. `max` is exclusive; null = open-ended. */
const SERVICE_BUCKETS = [
  { label: '< 1 yr', min: 0, max: 1 },
  { label: '1-3 yr', min: 1, max: 4 },
  { label: '4-5 yr', min: 4, max: 6 },
  { label: '6-9 yr', min: 6, max: 10 },
  { label: '10 yr+', min: 10, max: null },
];

const ACTIVE_EMPLOYEE_WHERE = {
  deletedAt: null,
  status: { in: ['ACTIVE', 'PROBATION', 'NOTICE_PERIOD', 'ON_LEAVE'] },
};

/* --- Headline counters ---------------------------------------------------- */

async function getStats() {
  const now = today();
  const monthStart = startOfMonth(now.getUTCFullYear(), now.getUTCMonth() + 1);
  const monthEnd = endOfMonth(now.getUTCFullYear(), now.getUTCMonth() + 1);

  const [
    totalEmployees,
    attendanceToday,
    newThisMonth,
    resignedThisMonth,
    pendingLeaveRequests,
    activeApplicants,
    allDobs,
  ] = await Promise.all([
    prisma.employee.count({ where: ACTIVE_EMPLOYEE_WHERE }),
    prisma.attendance.groupBy({
      by: ['status'],
      where: { date: now },
      _count: { _all: true },
    }),
    prisma.employee.count({
      where: { deletedAt: null, dateOfJoining: { gte: monthStart, lte: monthEnd } },
    }),
    prisma.employee.count({
      where: { deletedAt: null, resignationDate: { gte: monthStart, lte: monthEnd } },
    }),
    prisma.leaveRequest.count({ where: { status: 'PENDING' } }),
    // Candidates still in play — hired, rejected and withdrawn are done with.
    prisma.jobApplication.count({
      where: { status: { notIn: ['HIRED', 'REJECTED', 'WITHDRAWN'] } },
    }),
    // Postgres can't index on (month, day) of a date, so the birthday check is
    // done in JS over the id+dob projection rather than with a raw extract().
    prisma.employee.findMany({
      where: { ...ACTIVE_EMPLOYEE_WHERE, dateOfBirth: { not: null } },
      select: { dateOfBirth: true },
    }),
  ]);

  const byStatus = Object.fromEntries(
    attendanceToday.map((row) => [row.status, row._count._all])
  );

  // Shared rollup, so the dashboard and the roster can never disagree.
  const totals = summariseStatusCounts(byStatus);

  /**
   * Absences are DERIVED, not counted from rows.
   *
   * An employee who never checked in has no attendance row at all until the
   * auto-absent cron writes one overnight. Counting `status = ABSENT` therefore
   * reports zero absentees for most of the working day, while the team roster —
   * which iterates employees rather than rows — correctly reports them.
   * Deriving from headcount makes the two agree at any hour.
   */
  const accountedFor =
    totals.present + totals.onLeave + totals.weekOff + totals.holiday;
  const absentToday = Math.max(0, totalEmployees - accountedFor);

  const birthdaysToday = allDobs.filter((employee) => {
    const dob = dayjs(employee.dateOfBirth).utc();
    return dob.month() === dayjs(now).utc().month() && dob.date() === dayjs(now).utc().date();
  }).length;

  return {
    totalEmployees,
    // Includes late and half-day arrivals — they turned up.
    presentToday: totals.present,
    absentToday,
    lateToday: totals.late,
    onLeaveToday: totals.onLeave,
    newEmployeesThisMonth: newThisMonth,
    resignedThisMonth,
    pendingLeaveRequests,
    birthdaysToday,
    jobApplicants: activeApplicants,
  };
}

/* --- Attendance trend ----------------------------------------------------- */

/**
 * Attendance rate per day over the trailing `days` window. Percentages are of
 * the headcount that was *expected* that day, so week-offs and holidays don't
 * drag the line down.
 */
async function getAttendanceTrend(days = 7) {
  const end = today();
  const start = toDateOnly(dayjs(end).subtract(days - 1, 'day').toDate());

  const rows = await prisma.attendance.groupBy({
    by: ['date', 'status'],
    where: { date: { gte: start, lte: end } },
    _count: { _all: true },
  });

  const byDate = new Map();
  for (const row of rows) {
    const key = dayjs(row.date).utc().format('YYYY-MM-DD');
    if (!byDate.has(key)) byDate.set(key, {});
    byDate.get(key)[row.status] = row._count._all;
  }

  return eachDateBetween(start, end).map((date) => {
    const key = dayjs(date).utc().format('YYYY-MM-DD');
    const counts = byDate.get(key) || {};

    const totals = summariseStatusCounts(counts);
    const present = totals.present;

    // Week-offs and holidays are excluded from the denominator entirely.
    const expected = present + totals.absent + totals.onLeave;

    return {
      label: dayjs(date).utc().format('ddd'),
      date: key,
      present,
      total: expected,
      presentPercent: expected > 0 ? Math.round((present / expected) * 100) : 0,
    };
  });
}

/* --- Pay run -------------------------------------------------------------- */

/** The most recent payroll run, whatever its status. */
async function getLatestPayRun() {
  const run = await prisma.payrollRun.findFirst({
    orderBy: [{ year: 'desc' }, { month: 'desc' }],
  });
  if (!run) return null;

  return {
    id: run.id,
    periodLabel: dayjs(run.periodStart).utc().format('D MMM') +
      ' - ' +
      dayjs(run.periodEnd).utc().format('D MMM'),
    periodStart: run.periodStart,
    periodEnd: run.periodEnd,
    payDate: run.payDate,
    totalEmployees: run.totalEmployees,
    totalPay: Number(run.totalGross),
    totalDeductions: Number(run.totalDeductions),
    netPay: Number(run.totalNetPay),
    status: run.status,
  };
}

/* --- Length of service ---------------------------------------------------- */

async function getServiceLength() {
  const employees = await prisma.employee.findMany({
    where: ACTIVE_EMPLOYEE_WHERE,
    select: { dateOfJoining: true },
  });

  return SERVICE_BUCKETS.map((bucket) => ({
    label: bucket.label,
    count: employees.filter((employee) => {
      const years = yearsSince(employee.dateOfJoining);
      return years >= bucket.min && (bucket.max === null || years < bucket.max);
    }).length,
  }));
}

/* --- Employee payroll table ----------------------------------------------- */

/**
 * The dashboard table: each active employee with their current monthly salary
 * and the status of their most recent payslip.
 */
async function getEmployeePayroll({ limit = 10, search } = {}) {
  const where = {
    ...ACTIVE_EMPLOYEE_WHERE,
    ...(search
      ? {
          OR: [
            { firstName: { contains: search, mode: 'insensitive' } },
            { lastName: { contains: search, mode: 'insensitive' } },
            { workEmail: { contains: search, mode: 'insensitive' } },
            { employeeCode: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const employees = await prisma.employee.findMany({
    where,
    take: limit,
    orderBy: { employeeCode: 'asc' },
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      workEmail: true,
      photoUrl: true,
      designation: { select: { title: true } },
      department: { select: { name: true } },
      salaryStructures: {
        where: { isActive: true },
        orderBy: { effectiveFrom: 'desc' },
        take: 1,
        select: { monthlyGross: true, annualCtc: true },
      },
      payslips: {
        orderBy: [{ payrollRun: { year: 'desc' } }, { payrollRun: { month: 'desc' } }],
        take: 1,
        select: {
          status: true,
          netPay: true,
          payrollRun: { select: { payDate: true, status: true } },
        },
      },
    },
  });

  return employees.map((employee) => {
    const salary = employee.salaryStructures[0];
    const payslip = employee.payslips[0];

    return {
      id: employee.id,
      employeeCode: employee.employeeCode,
      fullName: fullName(employee),
      photoUrl: storageService.mediaUrl(employee.photoUrl),
      email: employee.workEmail,
      position: employee.designation ? employee.designation.title : '—',
      department: employee.department ? employee.department.name : '—',
      salary: salary ? Number(salary.monthlyGross) : 0,
      paymentStatus: payslip ? payslip.status : 'DRAFT',
      transferSchedule: payslip ? payslip.payrollRun.payDate : null,
    };
  });
}

/* --- Birthdays & anniversaries -------------------------------------------- */

/** Birthdays and work anniversaries in the next `days` days, today included. */
/**
 * Upcoming birthdays and work anniversaries.
 *
 * `viewerUserId` is optional: when given, each entry says whether this viewer
 * has already sent a wish this year, so the UI can show "Wished" instead of
 * offering a button that would be rejected by the unique constraint.
 */
async function getUpcomingOccasions(days = 7, viewerUserId = null) {
  const now = dayjs(today()).utc();

  const employees = await prisma.employee.findMany({
    where: ACTIVE_EMPLOYEE_WHERE,
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      photoUrl: true,
      dateOfBirth: true,
      dateOfJoining: true,
      designation: { select: { title: true } },
      department: { select: { name: true } },
    },
  });

  const entries = [];

  /** Days until the next occurrence of this month/day, ignoring the year. */
  const daysUntil = (source) => {
    const d = dayjs(source).utc();
    let next = now.month(d.month()).date(d.date());
    if (next.isBefore(now, 'day')) next = next.add(1, 'year');
    return next.diff(now, 'day');
  };

  for (const employee of employees) {
    const base = {
      id: employee.id,
      fullName: fullName(employee),
      photoUrl: storageService.mediaUrl(employee.photoUrl),
      designation: employee.designation ? employee.designation.title : null,
      department: employee.department ? employee.department.name : null,
    };

    if (employee.dateOfBirth) {
      const offset = daysUntil(employee.dateOfBirth);
      if (offset <= days) {
        entries.push({
          ...base,
          occasion: 'BIRTHDAY',
          date: now.add(offset, 'day').format('YYYY-MM-DD'),
          daysAway: offset,
        });
      }
    }

    const offset = daysUntil(employee.dateOfJoining);
    const years = now.add(offset, 'day').year() - dayjs(employee.dateOfJoining).utc().year();
    // Skip the joining date itself — that's not an anniversary.
    if (offset <= days && years > 0) {
      entries.push({
        ...base,
        occasion: 'WORK_ANNIVERSARY',
        date: now.add(offset, 'day').format('YYYY-MM-DD'),
        daysAway: offset,
        years,
      });
    }
  }

  entries.sort((a, b) => a.daysAway - b.daysAway);

  // Which of these has the viewer already wished, this year?
  const todaysEntries = entries.filter((entry) => entry.daysAway === 0);
  if (viewerUserId && todaysEntries.length > 0) {
    const year = now.year();
    const wishes = await prisma.birthdayWish.findMany({
      where: {
        senderId: viewerUserId,
        year,
        recipientId: { in: todaysEntries.map((entry) => entry.id) },
      },
      select: { recipientId: true, occasion: true },
    });

    const sent = new Set(wishes.map((w) => `${w.recipientId}:${w.occasion}`));
    for (const entry of entries) {
      entry.wishedByMe = sent.has(`${entry.id}:${entry.occasion}`);
    }
  } else {
    for (const entry of entries) entry.wishedByMe = false;
  }

  return entries;
}

/**
 * Records one person wishing another, and tells the recipient.
 *
 * Only for occasions happening today. Wishing someone a fortnight early is a
 * mistake rather than an intention, and allowing it would burn the one wish the
 * unique constraint permits per year.
 */
async function sendWish({ recipientId, senderUserId, occasion = 'BIRTHDAY', message }, req) {
  const recipient = await prisma.employee.findFirst({
    where: { id: recipientId, deletedAt: null },
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      dateOfBirth: true,
      dateOfJoining: true,
      user: { select: { id: true } },
    },
  });
  if (!recipient) throw ApiError.notFound('Employee not found');

  const now = dayjs(today()).utc();
  const source = occasion === 'BIRTHDAY' ? recipient.dateOfBirth : recipient.dateOfJoining;
  if (!source) throw ApiError.badRequest('That date is not recorded for this employee.');

  const occasionDate = dayjs(source).utc();
  const isToday = occasionDate.month() === now.month() && occasionDate.date() === now.date();
  if (!isToday) {
    throw ApiError.badRequest(
      occasion === 'BIRTHDAY'
        ? 'It is not their birthday today.'
        : 'Their work anniversary is not today.'
    );
  }

  const year = now.year();

  /**
   * upsert, not create: the unique constraint on
   * (recipient, sender, occasion, year) exists to stop duplicates, and a second
   * tap should quietly succeed rather than raise a conflict at someone trying
   * to be nice.
   */
  const wish = await prisma.birthdayWish.upsert({
    where: {
      recipientId_senderId_occasion_year: {
        recipientId,
        senderId: senderUserId,
        occasion,
        year,
      },
    },
    update: message ? { message } : {},
    create: { recipientId, senderId: senderUserId, occasion, year, message: message || null },
  });

  // Best effort: the wish is recorded either way.
  if (recipient.user) {
    const sender = await prisma.user.findUnique({
      where: { id: senderUserId },
      select: { employee: { select: { firstName: true,
          middleName: true, lastName: true } }, email: true },
    });
    const senderName = sender && sender.employee
      ? fullName(sender.employee)
      : sender
        ? sender.email
        : 'A colleague';

    await notificationService
      .notify({
        userId: recipient.user.id,
        type: 'SYSTEM',
        title: occasion === 'BIRTHDAY' ? 'Happy birthday!' : 'Happy work anniversary!',
        message: message
          ? `${senderName}: ${message}`
          : `${senderName} sent you their best wishes.`,
      })
      .catch((error) => logger.warn(`Wish notification failed :: ${error.message}`));
  }

  return { id: wish.id, recipientId, occasion, year, wishedByMe: true };
}

/* --- Notices -------------------------------------------------------------- */

async function getRecentNotices(userId, limit = 5) {
  const notices = await prisma.notice.findMany({
    where: {
      status: 'PUBLISHED',
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
    orderBy: [{ isPinned: 'desc' }, { publishAt: 'desc' }, { createdAt: 'desc' }],
    take: limit,
    select: {
      id: true,
      title: true,
      summary: true,
      priority: true,
      isPinned: true,
      publishAt: true,
      createdAt: true,
      reads: { where: { userId }, select: { id: true }, take: 1 },
    },
  });

  return notices.map(({ reads, ...notice }) => ({ ...notice, isRead: reads.length > 0 }));
}

/* --- Employee dashboard --------------------------------------------------- */

/** Holidays from today onward, for the "upcoming holidays" card. */
/**
 * The rest of this calendar year, and no further.
 *
 * The holiday calendar runs January to December, so next year's list — often
 * published early — is not "upcoming" yet. Counting it made the dashboard
 * disagree with the calendar screen, which shows one year at a time, and put
 * dates eighteen months away under a heading that means "soon".
 */
function upcomingHolidayWhere(officeLocationId) {
  const from = today();
  const endOfYear = new Date(Date.UTC(from.getUTCFullYear() + 1, 0, 1));

  return {
    date: { gte: from, lt: endOfYear },
    OR: [{ officeLocationId }, { officeLocationId: null }],
  };
}

async function getUpcomingHolidays(officeLocationId, limit = 5) {
  return prisma.holiday.findMany({
    where: upcomingHolidayWhere(officeLocationId),
    orderBy: { date: 'asc' },
    take: limit,
    select: { id: true, name: true, date: true, type: true, isOptional: true },
  });
}

/**
 * How many holidays are actually still to come.
 *
 * The list above is capped so the card stays short, and the count was being
 * taken from its length — so a tile meant to say "how many holidays are left"
 * said "how many fit on the card", which stuck at the cap and disagreed with
 * both the list under it and the calendar behind it.
 */
async function countUpcomingHolidays(officeLocationId) {
  return prisma.holiday.count({ where: upcomingHolidayWhere(officeLocationId) });
}

/** The employee's most recent payslip, for the salary card. */
async function getLatestPayslip(employeeId) {
  const payslip = await prisma.payslip.findFirst({
    where: { employeeId, status: { in: ['GENERATED', 'PAID'] } },
    orderBy: [{ payrollRun: { year: 'desc' } }, { payrollRun: { month: 'desc' } }],
    select: {
      id: true,
      netPay: true,
      grossEarnings: true,
      totalDeductions: true,
      status: true,
      payslipNumber: true,
      payrollRun: { select: { month: true, year: true, payDate: true } },
    },
  });

  if (!payslip) return null;

  return {
    ...payslip,
    netPay: Number(payslip.netPay),
    grossEarnings: Number(payslip.grossEarnings),
    totalDeductions: Number(payslip.totalDeductions),
  };
}

/**
 * The employee-facing dashboard. Deliberately separate from the admin one:
 * an employee must never receive org-wide counts, and hitting /dashboard/admin
 * as an EMPLOYEE correctly 403s.
 */
async function getEmployeeDashboard(userId, employeeId) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      employeeCode: true,
      photoUrl: true,
      officeLocationId: true,
      department: { select: { name: true } },
      designation: { select: { title: true } },
    },
  });

  if (!employee) return null;

  const year = new Date().getUTCFullYear();

  const [leaveBalances, holidays, upcomingHolidayCount, notices, occasions, payslip, pendingLeaves, paidLeave] =
    await Promise.all([
      prisma.leaveBalance.findMany({
        // Disabled types are hidden here for the same reason as on the leave
        // screen: a balance for leave nobody can apply for is an offer the
        // apply form then refuses.
        /*
         * The internal type is excluded as well as disabled ones.
         *
         * It carries no quota, so its card read "Leave -1" the moment someone
         * took a day: allocated 0 minus one day used. There is nothing useful
         * to show there — what an employee can actually take is the paid
         * balance above it.
         */
        where: { employeeId, year, leaveType: { isActive: true, code: { not: 'LV' } } },
        include: {
          leaveType: { select: { id: true, name: true, code: true, colorHex: true } },
        },
        orderBy: { leaveType: { name: 'asc' } },
      }),
      getUpcomingHolidays(employee.officeLocationId),
      countUpcomingHolidays(employee.officeLocationId),
      getRecentNotices(userId, 4),
      getUpcomingOccasions(7, userId),
      getLatestPayslip(employeeId),
      prisma.leaveRequest.count({ where: { employeeId, status: 'PENDING' } }),
      leaveService.getPaidLeaveAllowance(employeeId),
    ]);

  return {
    employee: {
      ...employee,
      fullName: fullName(employee),
    },
    leaveBalances: leaveBalances.map((balance) => {
      const allocated = Number(balance.allocated);
      const carriedForward = Number(balance.carriedForward);
      const used = Number(balance.used);
      const pending = Number(balance.pending);
      return {
        id: balance.id,
        leaveType: balance.leaveType,
        allocated,
        carriedForward,
        used,
        pending,
        available: allocated + carriedForward - used - pending,
      };
    }),
    /*
     * What the employee can actually take without losing pay.
     *
     * The per-type quotas above are an annual entitlement; this is the paid
     * balance that accrues monthly and carries forward, and it is the number
     * the home screen leads with — summing the quotas instead would promise
     * 27 days to someone entitled to two.
     */
    paidLeave,
    holidays,
    /** Total still to come — `holidays` is only the first few. */
    upcomingHolidayCount,
    notices,
    occasions,
    payslip,
    pendingLeaveRequests: pendingLeaves,
  };
}

/* --- Composite ------------------------------------------------------------ */

/** One round trip for the whole admin dashboard. */
async function getAdminDashboard(userId) {
  const [stats, attendanceTrend, payRun, serviceLength, employeePayroll, birthdays, notices] =
    await Promise.all([
      getStats(),
      getAttendanceTrend(7),
      getLatestPayRun(),
      getServiceLength(),
      getEmployeePayroll({ limit: 10 }),
      getUpcomingOccasions(7, userId),
      getRecentNotices(userId, 5),
    ]);

  return { stats, attendanceTrend, payRun, serviceLength, employeePayroll, birthdays, notices };
}

module.exports = {
  sendWish,
  getStats,
  getAttendanceTrend,
  getLatestPayRun,
  getServiceLength,
  getEmployeePayroll,
  getUpcomingOccasions,
  getRecentNotices,
  getUpcomingHolidays,
  getLatestPayslip,
  getEmployeeDashboard,
  getAdminDashboard,
  SERVICE_BUCKETS,
};
