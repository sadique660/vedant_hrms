'use strict';

const { prisma } = require('../../config/prisma');
const { fullName } = require('../../utils/name');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const settingsService = require('../../services/settings.service');
const { getPagination } = require('../../utils/pagination');
const {
  today,
  toDateOnly,
  dayjs,
  eachDateBetween,
  monthsSince,
} = require('../../utils/datetime');
const auditService = require('../../services/audit.service');
const mailService = require('../../services/mail.service');
const notificationService = require('../../services/notification.service');

const fmt = (date) => dayjs(date).utc().format('DD MMM YYYY');

/* --- Working-day calculation ---------------------------------------------- */

/**
 * Counts the days a request actually consumes.
 *
 * When the leave type excludes holidays, week-offs and company holidays inside
 * the range are not deducted — a Fri-to-Mon request over a weekend costs 2 days,
 * not 4. Types with excludeHolidays=false (maternity, for instance) count every
 * calendar day, which is how statutory leave works.
 */
async function calculateLeaveDays({ startDate, endDate, dayPart, leaveType, officeLocationId }) {
  if (dayPart !== 'FULL_DAY') return { totalDays: 0.5, breakdown: [] };

  const dates = eachDateBetween(startDate, endDate);

  if (!leaveType.excludeHolidays) {
    return {
      totalDays: dates.length,
      breakdown: dates.map((date) => ({ date, counted: true, reason: null })),
    };
  }

  const office = officeLocationId
    ? await prisma.officeLocation.findUnique({ where: { id: officeLocationId } })
    : null;
  const weekOffDays = office && office.weekOffDays ? office.weekOffDays : [0, 6];

  const holidays = await prisma.holiday.findMany({
    where: {
      date: { gte: startDate, lte: endDate },
      OR: [{ officeLocationId: officeLocationId || null }, { officeLocationId: null }],
    },
    select: { date: true, name: true },
  });

  const holidayByIso = new Map(
    holidays.map((holiday) => [dayjs(holiday.date).utc().format('YYYY-MM-DD'), holiday.name])
  );

  const breakdown = dates.map((date) => {
    const iso = dayjs(date).utc().format('YYYY-MM-DD');
    const holidayName = holidayByIso.get(iso);
    if (holidayName) return { date, counted: false, reason: `Holiday: ${holidayName}` };
    if (weekOffDays.includes(date.getUTCDay())) return { date, counted: false, reason: 'Week off' };
    return { date, counted: true, reason: null };
  });

  return { totalDays: breakdown.filter((day) => day.counted).length, breakdown };
}

/* --- Balance -------------------------------------------------------------- */

/**
 * Available = allocated + carriedForward − used − pending.
 *
 * `pending` is the hold placed when a request is submitted. Without it an
 * employee could submit ten overlapping requests that each individually fit the
 * balance and have them all approved.
 */
function availableFrom(balance) {
  if (!balance) return 0;
  return (
    Number(balance.allocated) +
    Number(balance.carriedForward) -
    Number(balance.used) -
    Number(balance.pending)
  );
}

async function getBalances(employeeId, year = new Date().getUTCFullYear()) {
  /**
   * Balances for disabled types are hidden, not deleted.
   *
   * Turning a type off in Settings has to reach the employee's phone, and this
   * is the screen it shows on — a balance card for leave nobody can apply for
   * is an offer the apply form then refuses. The rows stay in the table, so
   * re-enabling a type brings its balance back with the year's usage intact.
   *
   * Leave already taken is unaffected: request history reads its own type
   * relation and still names the type, so disabling one never rewrites what
   * an employee was given.
   */
  const balances = await prisma.leaveBalance.findMany({
    /*
     * The internal type is excluded as well as disabled ones: it has no quota
     * to report, so a card for it would read "0 of 0 left" and mean nothing.
     */
    where: { employeeId, year, leaveType: { isActive: true, code: { not: 'LV' } } },
    include: {
      leaveType: {
        select: {
          id: true,
          name: true,
          code: true,
          colorHex: true,
          isPaid: true,
          allowHalfDay: true,
          requiresDocument: true,
          minNoticeDays: true,
          maxConsecutiveDays: true,
          description: true,
        },
      },
    },
    orderBy: { leaveType: { name: 'asc' } },
  });

  return balances.map((balance) => ({
    id: balance.id,
    year: balance.year,
    leaveType: balance.leaveType,
    allocated: Number(balance.allocated),
    carriedForward: Number(balance.carriedForward),
    used: Number(balance.used),
    pending: Number(balance.pending),
    encashed: Number(balance.encashed),
    lapsed: Number(balance.lapsed),
    available: availableFrom(balance),
  }));
}

/**
 * The single type every request is filed under.
 *
 * The organisation runs no leave scheme — an employee asks for days off and the
 * monthly allowance decides which are paid — but a request row still needs a
 * type to point at. This is it: never shown, never chosen, and deliberately
 * found by a fixed id so renaming or disabling things in settings cannot detach
 * it.
 */
const DEFAULT_LEAVE_TYPE_ID = 'd7f3a1c2-5b64-4e89-a0d1-3c8f2e7b6a45';

async function defaultLeaveType(client = prisma) {
  const type = await client.leaveType.findUnique({ where: { id: DEFAULT_LEAVE_TYPE_ID } });
  if (type) return type;

  // Fall back to the code in case the row was recreated by hand.
  const byCode = await client.leaveType.findUnique({ where: { code: 'LV' } });
  if (byCode) return byCode;

  throw ApiError.badRequest(
    'Leave is not configured on this server. The default leave type is missing.'
  );
}

/* --- Eligibility ---------------------------------------------------------- */

/** Every rule a request must satisfy, checked before any write happens. */
async function assertEligible({ employee, leaveType, startDate, endDate, totalDays, dayPart, attachmentUrl }) {
  if (!leaveType.isActive) {
    throw ApiError.badRequest(`${leaveType.name} is no longer available.`);
  }

  if (leaveType.applicableGender && leaveType.applicableGender !== employee.gender) {
    throw ApiError.badRequest(
      `${leaveType.name} is only available to ${leaveType.applicableGender.toLowerCase()} employees.`
    );
  }

  if (leaveType.minServiceMonths > 0) {
    const served = monthsSince(employee.dateOfJoining);
    if (served < leaveType.minServiceMonths) {
      throw ApiError.badRequest(
        `${leaveType.name} requires ${leaveType.minServiceMonths} months of service. ` +
          `You have completed ${served}.`
      );
    }
  }

  if (dayPart !== 'FULL_DAY' && !leaveType.allowHalfDay) {
    throw ApiError.badRequest(`${leaveType.name} cannot be taken as a half day.`);
  }

  if (totalDays <= 0) {
    throw ApiError.badRequest(
      'The selected range contains no working days — it falls entirely on holidays or week-offs.'
    );
  }

  if (leaveType.maxConsecutiveDays && totalDays > leaveType.maxConsecutiveDays) {
    throw ApiError.badRequest(
      `${leaveType.name} allows at most ${leaveType.maxConsecutiveDays} consecutive days. ` +
        `You requested ${totalDays}.`
    );
  }

  if (leaveType.requiresDocument && !attachmentUrl && totalDays > 2) {
    throw ApiError.badRequest(
      `${leaveType.name} beyond 2 days requires a supporting document.`
    );
  }

  // Notice period is measured from today to the start date.
  if (leaveType.minNoticeDays > 0) {
    const noticeGiven = dayjs(startDate).utc().diff(dayjs(today()).utc(), 'day');
    if (noticeGiven < leaveType.minNoticeDays) {
      throw ApiError.badRequest(
        `${leaveType.name} needs ${leaveType.minNoticeDays} day(s) of notice. ` +
          `This request gives ${Math.max(0, noticeGiven)}.`
      );
    }
  }

  // Overlap against anything already pending or approved.
  const overlapping = await prisma.leaveRequest.findFirst({
    where: {
      employeeId: employee.id,
      status: { in: ['PENDING', 'APPROVED'] },
      startDate: { lte: endDate },
      endDate: { gte: startDate },
    },
    include: { leaveType: { select: { name: true } } },
  });

  if (overlapping) {
    throw ApiError.conflict(
      `This overlaps an existing ${overlapping.leaveType.name} request ` +
        `(${fmt(overlapping.startDate)} – ${fmt(overlapping.endDate)}, ${overlapping.status.toLowerCase()}).`
    );
  }
}

/* --- Apply ---------------------------------------------------------------- */

async function apply(employeeId, payload, req) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: {
      id: true,
      firstName: true,
          middleName: true,
      lastName: true,
      workEmail: true,
      gender: true,
      dateOfJoining: true,
      officeLocationId: true,
      status: true,
    },
  });

  if (!employee) throw ApiError.notFound('Employee not found');
  if (['RESIGNED', 'TERMINATED'].includes(employee.status)) {
    throw ApiError.forbidden('Leave cannot be applied for an inactive employee.');
  }

  /*
   * A type is no longer something the employee picks.
   *
   * One is still accepted, so an older client keeps working, but leaving it out
   * is the ordinary case now and resolves to the single internal type.
   */
  const leaveType = payload.leaveTypeId
    ? await prisma.leaveType.findUnique({ where: { id: payload.leaveTypeId } })
    : await defaultLeaveType();
  if (!leaveType) throw ApiError.notFound('Leave type not found');

  const { totalDays, breakdown } = await calculateLeaveDays({
    startDate: payload.startDate,
    endDate: payload.endDate,
    dayPart: payload.dayPart,
    leaveType,
    officeLocationId: employee.officeLocationId,
  });

  await assertEligible({
    employee,
    leaveType,
    startDate: payload.startDate,
    endDate: payload.endDate,
    totalDays,
    dayPart: payload.dayPart,
    attachmentUrl: payload.attachmentUrl,
  });

  const year = payload.startDate.getUTCFullYear();

  /**
   * The balance check and the hold happen in one transaction. Two concurrent
   * requests would otherwise both read the same `available` and both pass.
   */
  const request = await prisma.$transaction(async (tx) => {
    let balance = await tx.leaveBalance.findUnique({
      where: {
        employeeId_leaveTypeId_year: { employeeId, leaveTypeId: leaveType.id, year },
      },
    });

    // Types with no quota (comp off, LOP) have no balance row until first use.
    if (!balance) {
      balance = await tx.leaveBalance.create({
        data: { employeeId, leaveTypeId: leaveType.id, year, allocated: 0 },
      });
    }

    const available = availableFrom(balance);
    const allowedOverdraft = Number(leaveType.maxNegativeBalance);

    if (totalDays > available + allowedOverdraft) {
      throw ApiError.badRequest(
        `Insufficient ${leaveType.name} balance. Available: ${available} day(s), ` +
          `requested: ${totalDays}.` +
          (allowedOverdraft > 0 ? ` Overdraft allowed: ${allowedOverdraft}.` : '')
      );
    }

    // Hold the days so a second request can't spend them.
    await tx.leaveBalance.update({
      where: { id: balance.id },
      data: { pending: { increment: totalDays } },
    });

    return tx.leaveRequest.create({
      data: {
        employeeId,
        leaveTypeId: leaveType.id,
        startDate: payload.startDate,
        endDate: payload.endDate,
        dayPart: payload.dayPart,
        totalDays,
        reason: payload.reason,
        contactDuringLeave: payload.contactDuringLeave,
        attachmentUrl: payload.attachmentUrl,
        status: 'PENDING',
      },
      include: { leaveType: { select: { name: true, code: true, colorHex: true } } },
    });
  });

  await notificationService.notifyAdmins({
    type: 'LEAVE_REQUEST',
    title: 'New leave request',
    message:
      `${employee.firstName} ${employee.lastName} requested ${totalDays} day(s) of ` +
      `${leaveType.name} (${fmt(payload.startDate)} – ${fmt(payload.endDate)}).`,
    actionUrl: '/leave/requests',
    entityType: 'LeaveRequest',
    entityId: request.id,
  });

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'LeaveRequest',
    entityId: request.id,
    description:
      `Applied for ${totalDays} day(s) of ${leaveType.name} ` +
      `(${fmt(payload.startDate)} – ${fmt(payload.endDate)})`,
    newValues: { leaveType: leaveType.code, totalDays, status: 'PENDING' },
  });

  return { ...request, breakdown };
}

/* --- Review --------------------------------------------------------------- */

/**
 * Which of these leave days the company actually pays for.
 *
 * The allowance is per calendar month, not per request and not per leave type:
 * an employee gets a set number of paid days a month, and anything past that is
 * deducted however it was labelled. Days already charged earlier in the same
 * month count against it, so a second request starts from what is left rather
 * than from the full allowance.
 *
 * Returns the set of dates to pay for; everything else in `chargedDates` is
 * unpaid.
 */
/** Month number since year 0, so month arithmetic never wraps badly. */
function monthIndex(date) {
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

/**
 * The window unused paid leave carries across.
 *
 * Paid days accumulate month by month and are spendable later in the same
 * cycle, but they do not roll on forever - the cycle is the company's financial
 * year, so whatever is unused lapses at its end rather than building into a
 * liability no budget planned for. With the default April start that means
 * days earned from April are still available in March and gone on 1 April.
 */
function paidLeaveCycle(when, startMonth) {
  const configured = Number(startMonth);
  const month = Number.isFinite(configured) && configured >= 1 && configured <= 12
    ? configured - 1
    : 0;

  const year = when.getUTCFullYear();
  const start = new Date(Date.UTC(when.getUTCMonth() >= month ? year : year - 1, month, 1));
  const end = new Date(Date.UTC(start.getUTCFullYear() + 1, month, 1));
  return { start, end };
}

/** Paid days earned by the end of `when`'s month, for someone who joined then. */
function accruedBy(when, cycleStart, employee, perMonth) {
  const monthStart = (date) =>
    date ? new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)) : null;

  /*
   * Accrual starts the month an employee is BOTH employed and on this system.
   *
   * Joining date alone is wrong for anyone added to HRMS after they started:
   * their earlier leave was already handled off-system, so counting from their
   * joining date would hand a five-year veteran a year of back-dated days the
   * moment they were entered. Record creation alone is wrong the other way, for
   * someone entered before their first day. The later of the two is right in
   * both directions, and for a normal new hire the two are the same month.
   */
  const candidates = [monthStart(employee?.createdAt), monthStart(employee?.dateOfJoining)]
    .filter(Boolean);

  const startedOn = candidates.length
    ? candidates.reduce((latest, date) => (date > latest ? date : latest))
    : cycleStart;

  // Nor does anyone accrue for months before the cycle opened.
  const from = startedOn > cycleStart ? startedOn : cycleStart;
  const months = monthIndex(when) - monthIndex(from) + 1;
  return months > 0 ? months * perMonth : 0;
}

/**
 * Which attendance rows count as allowance already spent.
 *
 * HALF_DAY is written by two unrelated things. Leave approval writes it for a
 * half-day leave, and check-out writes it for someone who came in and left
 * before a full day was up. Only the first is leave, but the status alone
 * cannot tell them apart, so an employee who left early once was billed half a
 * day of leave they never asked for.
 *
 * The punch is what separates them: a day taken as leave has nobody clocking
 * in on it, and leave approval refuses to write over a day that does. So the
 * allowance is spent on days the company paid for and the employee did not
 * work, which is what the allowance is for.
 *
 * (A half-day leave taken on a morning that is then worked in the afternoon
 * would fall outside this, but that day cannot be recorded today either - the
 * approval skips any date already carrying a punch. Recording it properly
 * needs the attendance row to name the leave request it came from.)
 */
const SPENT_STATUSES = ['ON_LEAVE', 'HALF_DAY'];

function spentOnLeaveWhere(employeeId, cycle) {
  return {
    employeeId,
    date: { gte: cycle.start, lt: cycle.end },
    status: { in: SPENT_STATUSES },
    checkInAt: null,
  };
}

/** The two settings the paid-leave rules are built from. */
async function paidLeaveConfig() {
  const config = await settingsService.getMany({
    'leave.paid_days_per_month': 1,
    'company.fiscal_year_start_month': 4,
  });

  const configured = Number(config['leave.paid_days_per_month']);
  return {
    // Zero is a valid policy - no paid leave at all. A missing or negative
    // value must not read as unlimited.
    perMonth: Number.isFinite(configured) && configured > 0 ? configured : 0,
    cycleStartMonth: Number(config['company.fiscal_year_start_month']),
  };
}

/**
 * Which of these leave days the company actually pays for.
 *
 * Paid days accrue monthly and accumulate: an employee who did not take their
 * August day has two available in September. What is spendable on any given
 * date is everything earned up to that date's month, minus everything already
 * charged in the same cycle - so a request is measured against a running
 * balance rather than against the month it happens to fall in.
 *
 * Returns the set of dates to pay for; everything else in `chargedDates` is
 * unpaid.
 */
async function resolvePaidDates(tx, { employeeId, chargedDates, leaveType }) {
  // An unpaid type is unpaid however much balance is left.
  if (!leaveType.isPaid) return new Set();

  const { perMonth, cycleStartMonth } = await paidLeaveConfig();
  if (perMonth <= 0) return new Set();

  const employee = await tx.employee.findUnique({
    where: { id: employeeId },
    select: { dateOfJoining: true, createdAt: true },
  });

  const paid = new Set();
  /** Running total per cycle, so a request spanning two draws on each. */
  const spentByCycle = new Map();

  for (const date of [...chargedDates].sort((a, b) => a - b)) {
    const cycle = paidLeaveCycle(date, cycleStartMonth);
    const key = cycle.start.toISOString();

    if (!spentByCycle.has(key)) {
      /*
       * Read from attendance, not from leave requests. payableDayValue lives
       * there and payroll sums it from there, so counting anything else could
       * let the balance and the payslip disagree.
       */
      const already = await tx.attendance.aggregate({
        where: spentOnLeaveWhere(employeeId, cycle),
        _sum: { payableDayValue: true },
      });
      spentByCycle.set(key, Number(already._sum.payableDayValue ?? 0));
    }

    const spent = spentByCycle.get(key);
    if (spent < accruedBy(date, cycle.start, employee, perMonth)) {
      paid.add(date.getTime());
      spentByCycle.set(key, spent + 1);
    }
  }

  return paid;
}

/**
 * The paid-leave balance an employee can actually spend right now.
 *
 * Read-only counterpart to resolvePaidDates, counting the same thing from the
 * same place: payableDayValue on attendance, which is what payroll sums.
 * Deriving this from leave requests instead would let the number an employee is
 * shown drift away from the one their payslip is built from.
 *
 * "used" is reported raw rather than capped, so a cycle that somehow overspent
 * shows what actually happened instead of a tidy figure.
 */
async function getPaidLeaveAllowance(employeeId, when = new Date(), client = prisma) {
  const { perMonth, cycleStartMonth } = await paidLeaveConfig();
  const cycle = paidLeaveCycle(when, cycleStartMonth);

  const employee = await client.employee.findUnique({
    where: { id: employeeId },
    select: { dateOfJoining: true, createdAt: true },
  });

  const accrued = perMonth > 0
    ? accruedBy(when, cycle.start, employee, perMonth)
    : 0;

  const already = await client.attendance.aggregate({
    where: spentOnLeaveWhere(employeeId, cycle),
    _sum: { payableDayValue: true },
  });

  const used = Number(already._sum.payableDayValue ?? 0);
  const available = Math.max(accrued - used, 0);

  return {
    month: `${when.getUTCFullYear()}-${String(when.getUTCMonth() + 1).padStart(2, '0')}`,
    perMonth,
    accrued,
    used,
    available,
    /** Everything beyond this month's own day, i.e. what rolled in. */
    carriedForward: Math.max(available - perMonth, 0),
    cycleStart: cycle.start.toISOString().slice(0, 10),
    cycleEnd: new Date(cycle.end.getTime() - 86400000).toISOString().slice(0, 10),
  };
}

/**
 * Approve or reject. Both release the pending hold; approval also converts it
 * into `used` and writes ON_LEAVE attendance rows for the covered dates.
 */
async function review(id, { approve, reviewNote }, req) {
  const request = await prisma.leaveRequest.findUnique({
    where: { id },
    include: {
      leaveType: true,
      employee: {
        select: {
          id: true,
          firstName: true,
          middleName: true,
          lastName: true,
          workEmail: true,
          officeLocationId: true,
          user: { select: { id: true } },
        },
      },
    },
  });

  if (!request) throw ApiError.notFound('Leave request not found');
  if (request.status !== 'PENDING') {
    throw ApiError.badRequest(
      `This request was already ${request.status.toLowerCase()} and cannot be reviewed again.`
    );
  }

  const year = request.startDate.getUTCFullYear();
  const days = Number(request.totalDays);

  const updated = await prisma.$transaction(async (tx) => {
    // Re-read inside the transaction: two admins could click Approve at once.
    const current = await tx.leaveRequest.findUnique({ where: { id }, select: { status: true } });
    if (!current || current.status !== 'PENDING') {
      throw ApiError.conflict('This request was reviewed by someone else a moment ago.');
    }

    const balance = await tx.leaveBalance.findUnique({
      where: {
        employeeId_leaveTypeId_year: {
          employeeId: request.employeeId,
          leaveTypeId: request.leaveTypeId,
          year,
        },
      },
    });

    if (balance) {
      await tx.leaveBalance.update({
        where: { id: balance.id },
        data: approve
          ? // Hold becomes a real deduction.
            { pending: { decrement: days }, used: { increment: days } }
          : // Rejected: release the hold, nothing consumed.
            { pending: { decrement: days } },
      });
    }

    const row = await tx.leaveRequest.update({
      where: { id },
      data: {
        status: approve ? 'APPROVED' : 'REJECTED',
        reviewerId: req.user.id,
        reviewedAt: new Date(),
        reviewNote,
        balanceAppliedAt: approve ? new Date() : null,
      },
      include: { leaveType: { select: { name: true, code: true } } },
    });

    // Approved leave shows up on the attendance roster.
    if (approve) {
      /**
       * Only the days the leave actually CHARGED for are marked ON_LEAVE.
       *
       * A Fri–Mon request over a weekend costs 2 days, so only Friday and
       * Monday become ON_LEAVE; the weekend stays a week-off. Marking the
       * whole calendar range would misreport the roster and — for an unpaid
       * type — set payableDayValue = 0 on week-offs and holidays, docking pay
       * for days nobody was expected to work.
       */
      const { breakdown } = await calculateLeaveDays({
        startDate: request.startDate,
        endDate: request.endDate,
        dayPart: request.dayPart,
        leaveType: request.leaveType,
        officeLocationId: request.employee.officeLocationId,
      });

      const chargedDates =
        request.dayPart === 'FULL_DAY'
          ? breakdown.filter((day) => day.counted).map((day) => day.date)
          : // A half day is always a single date.
            [request.startDate];

      // Half-day leave means half the day is still worked.
      const isHalfDay = request.dayPart !== 'FULL_DAY';
      const status = isHalfDay ? 'HALF_DAY' : 'ON_LEAVE';

      /*
       * This used to be `leaveType.isPaid ? 1 : 0`, so a paid type was paid
       * without limit and the monthly allowance existed only in the handbook.
       * It is applied per day now: the first N days of a month are paid and
       * the rest are deducted, whatever type they were booked under.
       */
      const paidDates = await resolvePaidDates(tx, {
        employeeId: request.employeeId,
        chargedDates,
        leaveType: request.leaveType,
      });

      for (const date of chargedDates) {
        const isPaidDay = paidDates.has(date.getTime());
        const payableDayValue = isPaidDay ? (isHalfDay ? 0.5 : 1) : 0;
        const existing = await tx.attendance.findUnique({
          where: { employeeId_date: { employeeId: request.employeeId, date } },
        });

        // Never overwrite a day the employee actually worked.
        if (existing && existing.checkInAt) continue;

        await tx.attendance.upsert({
          where: { employeeId_date: { employeeId: request.employeeId, date } },
          create: {
            employeeId: request.employeeId,
            date,
            status,
            source: 'MANUAL',
            payableDayValue,
            officeLocationId: request.employee.officeLocationId,
            remarks: `${request.leaveType.name} (approved)${isPaidDay ? '' : ' - unpaid, monthly allowance used'}`,
          },
          update: {
            status,
            payableDayValue,
            remarks: `${request.leaveType.name} (approved)${isPaidDay ? '' : ' - unpaid, monthly allowance used'}`,
          },
        });
      }
    }

    return row;
  });

  // --- Notify ------------------------------------------------------------
  if (request.employee.user) {
    await notificationService.notify({
      userId: request.employee.user.id,
      type: approve ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED',
      title: `Leave ${approve ? 'approved' : 'rejected'}`,
      message:
        `Your ${request.leaveType.name} request for ${fmt(request.startDate)} – ` +
        `${fmt(request.endDate)} was ${approve ? 'approved' : 'rejected'}.` +
        (reviewNote ? ` Note: ${reviewNote}` : ''),
      actionUrl: '/leave',
      entityType: 'LeaveRequest',
      entityId: id,
    });
  }

  mailService
    .sendLeaveStatus({
      to: request.employee.workEmail,
      fullName: fullName(request.employee),
      leaveType: request.leaveType.name,
      startDate: fmt(request.startDate),
      endDate: fmt(request.endDate),
      status: approve ? 'APPROVED' : 'REJECTED',
      reviewNote,
    })
    .catch((error) => logger.error(`Leave status email failed :: ${error.message}`));

  await auditService.record({
    req,
    action: approve ? 'APPROVE' : 'REJECT',
    entityType: 'LeaveRequest',
    entityId: id,
    description:
      `${approve ? 'Approved' : 'Rejected'} ${days} day(s) of ${request.leaveType.name} for ` +
      fullName(request.employee),
    newValues: { status: approve ? 'APPROVED' : 'REJECTED', reviewNote },
  });

  return updated;
}

/* --- Cancel --------------------------------------------------------------- */

/**
 * Employees cancel their own requests; admins can cancel anyone's.
 * A pending request releases its hold; an approved one refunds `used` and
 * clears the ON_LEAVE attendance rows.
 */
async function cancel(id, { cancelReason }, actor, req) {
  const request = await prisma.leaveRequest.findUnique({
    where: { id },
    include: {
      leaveType: { select: { name: true, isPaid: true } },
      employee: { select: { id: true, firstName: true, lastName: true, user: { select: { id: true } } } },
    },
  });

  if (!request) throw ApiError.notFound('Leave request not found');

  if (!actor.isAdmin && request.employeeId !== actor.employeeId) {
    throw ApiError.forbidden('You can only cancel your own leave requests.');
  }

  if (!['PENDING', 'APPROVED'].includes(request.status)) {
    throw ApiError.badRequest(
      `A ${request.status.toLowerCase()} request cannot be cancelled.`
    );
  }

  // An employee cannot retroactively cancel leave they have already taken.
  if (!actor.isAdmin && request.status === 'APPROVED' && request.startDate < today()) {
    throw ApiError.badRequest(
      'This leave has already started. Ask HR to cancel it on your behalf.'
    );
  }

  const year = request.startDate.getUTCFullYear();
  const days = Number(request.totalDays);

  const updated = await prisma.$transaction(async (tx) => {
    const balance = await tx.leaveBalance.findUnique({
      where: {
        employeeId_leaveTypeId_year: {
          employeeId: request.employeeId,
          leaveTypeId: request.leaveTypeId,
          year,
        },
      },
    });

    if (balance) {
      await tx.leaveBalance.update({
        where: { id: balance.id },
        data:
          request.status === 'PENDING'
            ? { pending: { decrement: days } }
            : // Approved leave already moved into `used`; refund it.
              { used: { decrement: days } },
      });
    }

    if (request.status === 'APPROVED') {
      // Remove the markers this leave wrote. HALF_DAY is included because a
      // half-day request writes that status; `checkInAt: null` keeps any day
      // the employee actually punched for untouched.
      await tx.attendance.deleteMany({
        where: {
          employeeId: request.employeeId,
          date: { gte: request.startDate, lte: request.endDate },
          status: { in: ['ON_LEAVE', 'HALF_DAY'] },
          checkInAt: null,
        },
      });
    }

    return tx.leaveRequest.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelReason,
        balanceAppliedAt: null,
      },
      include: { leaveType: { select: { name: true, code: true } } },
    });
  });

  if (request.employee.user && actor.isAdmin) {
    await notificationService.notify({
      userId: request.employee.user.id,
      type: 'LEAVE_REJECTED',
      title: 'Leave cancelled',
      message:
        `Your ${request.leaveType.name} request for ${fmt(request.startDate)} – ` +
        `${fmt(request.endDate)} was cancelled by HR.` +
        (cancelReason ? ` Reason: ${cancelReason}` : ''),
      actionUrl: '/leave',
      entityType: 'LeaveRequest',
      entityId: id,
    });
  }

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'LeaveRequest',
    entityId: id,
    description: `Cancelled ${days} day(s) of ${request.leaveType.name}`,
    newValues: { status: 'CANCELLED', cancelReason },
  });

  return updated;
}

/* --- Queries -------------------------------------------------------------- */

async function list(query, { employeeId } = {}) {
  const { page, limit, skip, take } = getPagination(query);

  const where = {
    ...(employeeId ? { employeeId } : {}),
    ...(query.employeeId && !employeeId ? { employeeId: query.employeeId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
    ...(query.departmentId ? { employee: { departmentId: query.departmentId } } : {}),
    // Any request overlapping the window, not only ones fully inside it.
    ...(query.from || query.to
      ? {
          startDate: query.to ? { lte: query.to } : undefined,
          endDate: query.from ? { gte: query.from } : undefined,
        }
      : {}),
  };

  const [items, total, statusCounts] = await Promise.all([
    prisma.leaveRequest.findMany({
      where,
      skip,
      take,
      orderBy: [{ status: 'asc' }, { startDate: 'desc' }],
      include: {
        leaveType: { select: { id: true, name: true, code: true, colorHex: true, isPaid: true } },
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            middleName: true,
            lastName: true,
            photoUrl: true,
            department: { select: { id: true, name: true } },
            designation: { select: { title: true } },
          },
        },
        reviewer: { select: { id: true, email: true } },
      },
    }),
    prisma.leaveRequest.count({ where }),
    prisma.leaveRequest.groupBy({
      by: ['status'],
      where: employeeId ? { employeeId } : {},
      _count: { _all: true },
    }),
  ]);

  return {
    items,
    total,
    page,
    limit,
    counts: Object.fromEntries(statusCounts.map((row) => [row.status, row._count._all])),
  };
}

async function getById(id, actor) {
  const request = await prisma.leaveRequest.findUnique({
    where: { id },
    include: {
      leaveType: true,
      employee: {
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          middleName: true,
          lastName: true,
          photoUrl: true,
          workEmail: true,
          department: { select: { name: true } },
          designation: { select: { title: true } },
        },
      },
      reviewer: { select: { id: true, email: true } },
    },
  });

  if (!request) throw ApiError.notFound('Leave request not found');
  if (!actor.isAdmin && request.employeeId !== actor.employeeId) {
    throw ApiError.forbidden('You can only view your own leave requests.');
  }

  return request;
}

/** Who is away between two dates — for the team calendar. */
async function getCalendar(query) {
  const requests = await prisma.leaveRequest.findMany({
    where: {
      status: 'APPROVED',
      startDate: { lte: query.to },
      endDate: { gte: query.from },
      ...(query.departmentId ? { employee: { departmentId: query.departmentId } } : {}),
    },
    include: {
      leaveType: { select: { name: true, code: true, colorHex: true } },
      employee: {
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          middleName: true,
          lastName: true,
          photoUrl: true,
          department: { select: { name: true } },
        },
      },
    },
    orderBy: { startDate: 'asc' },
  });

  const holidays = await prisma.holiday.findMany({
    where: { date: { gte: query.from, lte: query.to } },
    select: { id: true, name: true, date: true, type: true },
  });

  return { from: query.from, to: query.to, requests, holidays };
}

/* --- Admin balance adjustment --------------------------------------------- */

async function adjustBalance(payload, req) {
  const year = payload.year || new Date().getUTCFullYear();

  const [employee, leaveType] = await Promise.all([
    prisma.employee.findFirst({ where: { id: payload.employeeId, deletedAt: null } }),
    prisma.leaveType.findUnique({ where: { id: payload.leaveTypeId } }),
  ]);

  if (!employee) throw ApiError.notFound('Employee not found');
  if (!leaveType) throw ApiError.notFound('Leave type not found');

  const balance = await prisma.leaveBalance.upsert({
    where: {
      employeeId_leaveTypeId_year: {
        employeeId: payload.employeeId,
        leaveTypeId: payload.leaveTypeId,
        year,
      },
    },
    create: {
      employeeId: payload.employeeId,
      leaveTypeId: payload.leaveTypeId,
      year,
      allocated: Math.max(0, payload.days),
    },
    update: { allocated: { increment: payload.days } },
  });

  if (availableFrom(balance) < 0) {
    logger.warn(
      `Balance adjustment left ${employee.employeeCode} with a negative ${leaveType.code} balance`
    );
  }

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'LeaveBalance',
    entityId: balance.id,
    description:
      `Adjusted ${leaveType.name} for ${employee.employeeCode} by ` +
      `${payload.days > 0 ? '+' : ''}${payload.days} day(s): ${payload.reason}`,
    newValues: { days: payload.days, reason: payload.reason, year },
  });

  return balance;
}

/* --- Accrual -------------------------------------------------------------- */

/**
 * Credits one month's worth of a MONTHLY-accrual leave type to every active
 * employee. Idempotent within a month: the credited amount is derived from how
 * many months have elapsed, so a second run in the same month adds nothing.
 */
async function accrueMonthly(referenceDate = new Date()) {
  const year = referenceDate.getUTCFullYear();
  const monthIndex = referenceDate.getUTCMonth(); // 0-based
  const monthsElapsed = monthIndex + 1;

  const leaveTypes = await prisma.leaveType.findMany({
    where: { isActive: true, accrualType: 'MONTHLY', annualQuota: { gt: 0 } },
  });

  const employees = await prisma.employee.findMany({
    where: { deletedAt: null, status: { notIn: ['RESIGNED', 'TERMINATED'] } },
    select: { id: true, gender: true, dateOfJoining: true, createdAt: true },
  });

  let updated = 0;

  for (const leaveType of leaveTypes) {
    const perMonth = Number(leaveType.annualQuota) / 12;

    for (const employee of employees) {
      if (leaveType.applicableGender && leaveType.applicableGender !== employee.gender) continue;

      /*
       * Accrual starts the month someone is both employed and on this system,
       * matching the paid allowance. Counting from the joining date alone
       * credits a backlog to anyone entered into HRMS after they started, whose
       * earlier leave was already handled off-system — the same mistake, and
       * two counters disagreeing about when a person began is worse than either
       * being wrong on its own.
       */
      const startedOn =
        employee.createdAt > employee.dateOfJoining ? employee.createdAt : employee.dateOfJoining;

      const startMonth = startedOn.getUTCFullYear() === year ? startedOn.getUTCMonth() : 0;
      const startsLater = startedOn.getUTCFullYear() > year;
      const eligibleMonths = startsLater ? 0 : Math.max(0, monthsElapsed - startMonth);

      const target = Math.round(perMonth * eligibleMonths * 100) / 100;
      if (target <= 0) continue;

      const balance = await prisma.leaveBalance.findUnique({
        where: {
          employeeId_leaveTypeId_year: {
            employeeId: employee.id,
            leaveTypeId: leaveType.id,
            year,
          },
        },
      });

      if (!balance) {
        await prisma.leaveBalance.create({
          data: {
            employeeId: employee.id,
            leaveTypeId: leaveType.id,
            year,
            allocated: target,
          },
        });
        updated += 1;
        continue;
      }

      // Only ever move allocated upward — never claw back what was credited.
      if (Number(balance.allocated) < target) {
        await prisma.leaveBalance.update({
          where: { id: balance.id },
          data: { allocated: target },
        });
        updated += 1;
      }
    }
  }

  logger.info(`Leave accrual for ${year}-${String(monthIndex + 1).padStart(2, '0')}: ${updated} balance(s) updated`);
  return { year, month: monthIndex + 1, updated };
}

module.exports = {
  apply,
  review,
  cancel,
  list,
  getById,
  getBalances,
  getPaidLeaveAllowance,
  getCalendar,
  adjustBalance,
  accrueMonthly,
  calculateLeaveDays,
  defaultLeaveType,
  availableFrom,
};
