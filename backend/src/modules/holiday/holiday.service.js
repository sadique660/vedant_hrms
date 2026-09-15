'use strict';

const { prisma } = require('../../config/prisma');
const { fullName } = require('../../utils/name');
const storageService = require('../../services/storage.service');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const { today, dayjs, eachDateBetween } = require('../../utils/datetime');
const auditService = require('../../services/audit.service');

/* --- Payroll lock --------------------------------------------------------- */

/**
 * Refuses changes to a date already covered by a PAID payroll run.
 *
 * Holidays feed the working-day count used by leave and payroll. Adding or
 * removing one inside a paid period would retroactively change the arithmetic
 * behind payslips employees have already been paid against.
 */
async function assertNotLockedByPayroll(date, action) {
  const run = await prisma.payrollRun.findFirst({
    where: { status: 'PAID', periodStart: { lte: date }, periodEnd: { gte: date } },
    select: { month: true, year: true },
  });

  if (run) {
    const label = dayjs(new Date(run.year, run.month - 1, 1)).format('MMMM YYYY');
    throw ApiError.conflict(
      `Cannot ${action} a holiday on ${dayjs(date).utc().format('DD MMM YYYY')} — ` +
        `payroll for ${label} has already been paid. Changing it would alter payslips ` +
        'that have already gone out.'
    );
  }
}

/**
 * Attendance rows already written for a date are reconciled when a holiday is
 * added or removed. Days the employee actually worked are never touched.
 */
async function reconcileAttendance(date, { becomingHoliday, officeLocationId }, tx = prisma) {
  const where = {
    date,
    checkInAt: null,
    ...(officeLocationId ? { officeLocationId } : {}),
  };

  if (becomingHoliday) {
    const { count } = await tx.attendance.updateMany({
      where: { ...where, status: { in: ['ABSENT', 'WEEK_OFF'] } },
      data: { status: 'HOLIDAY', payableDayValue: 1 },
    });
    return count;
  }

  // Holiday removed: fall back to week-off or absent depending on the day.
  const offices = await tx.officeLocation.findMany({
    select: { id: true, weekOffDays: true },
  });
  const weekOffByOffice = new Map(offices.map((o) => [o.id, o.weekOffDays || [0, 6]]));
  const weekday = new Date(date).getUTCDay();

  const rows = await tx.attendance.findMany({
    where: { ...where, status: 'HOLIDAY' },
    select: { id: true, officeLocationId: true },
  });

  let count = 0;
  for (const row of rows) {
    const weekOffDays = weekOffByOffice.get(row.officeLocationId) || [0, 6];
    const isWeekOff = weekOffDays.includes(weekday);
    await tx.attendance.update({
      where: { id: row.id },
      data: {
        status: isWeekOff ? 'WEEK_OFF' : 'ABSENT',
        payableDayValue: isWeekOff ? 1 : 0,
      },
    });
    count += 1;
  }
  return count;
}

/* --- Reads ---------------------------------------------------------------- */

async function list(query) {
  const year = query.year;

  const where = {
    ...(year && !query.from ? { year } : {}),
    ...(query.type ? { type: query.type } : {}),
    ...(query.from || query.to
      ? { date: { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) } }
      : {}),
    // A holiday with no office applies everywhere, so it must always match.
    ...(query.officeLocationId
      ? { OR: [{ officeLocationId: query.officeLocationId }, { officeLocationId: null }] }
      : {}),
  };

  const holidays = await prisma.holiday.findMany({
    where,
    orderBy: { date: 'asc' },
    include: { officeLocation: { select: { id: true, name: true, code: true } } },
  });

  const now = today();

  return holidays.map((holiday) => ({
    ...holiday,
    isPast: holiday.date < now,
    weekday: dayjs(holiday.date).utc().format('dddd'),
  }));
}

/**
 * Everything the calendar grid needs for a range: holidays, week-off pattern,
 * and who is on approved leave.
 */
async function getCalendar(query, { user, isAdmin }) {
  const employee = user.employee || null;

  const [holidays, offices] = await Promise.all([
    prisma.holiday.findMany({
      where: { date: { gte: query.from, lte: query.to } },
      orderBy: { date: 'asc' },
      include: { officeLocation: { select: { id: true, name: true } } },
    }),
    prisma.officeLocation.findMany({
      select: { id: true, name: true, weekOffDays: true, shiftStart: true, shiftEnd: true },
    }),
  ]);

  // Employees see only their own leave; admins see the whole team's.
  const leave = await prisma.leaveRequest.findMany({
    where: {
      status: 'APPROVED',
      startDate: { lte: query.to },
      endDate: { gte: query.from },
      ...(isAdmin
        ? query.departmentId
          ? { employee: { departmentId: query.departmentId } }
          : {}
        : { employeeId: user.employeeId || '__none__' }),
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

  // Expand each request into the individual dates it covers, so the grid can
  // look up a day without scanning every range.
  const leaveByDate = {};
  for (const request of leave) {
    for (const date of eachDateBetween(request.startDate, request.endDate)) {
      const iso = dayjs(date).utc().format('YYYY-MM-DD');
      if (iso < dayjs(query.from).utc().format('YYYY-MM-DD')) continue;
      if (iso > dayjs(query.to).utc().format('YYYY-MM-DD')) continue;
      if (!leaveByDate[iso]) leaveByDate[iso] = [];
      leaveByDate[iso].push({
        requestId: request.id,
        employee: {
          id: request.employee.id,
          employeeCode: request.employee.employeeCode,
          fullName: fullName(request.employee),
          photoUrl: storageService.mediaUrl(request.employee.photoUrl),
          department: request.employee.department ? request.employee.department.name : null,
        },
        leaveType: request.leaveType,
        dayPart: request.dayPart,
      });
    }
  }

  // The viewer's own office decides which days are week-offs on the grid.
  const office =
    (employee && offices.find((o) => o.id === employee.officeLocationId)) || offices[0] || null;

  return {
    from: query.from,
    to: query.to,
    holidays: holidays.map((holiday) => ({
      ...holiday,
      iso: dayjs(holiday.date).utc().format('YYYY-MM-DD'),
    })),
    leaveByDate,
    weekOffDays: office ? office.weekOffDays : [0, 6],
    office: office
      ? { id: office.id, name: office.name, shiftStart: office.shiftStart, shiftEnd: office.shiftEnd }
      : null,
  };
}

/* --- Writes --------------------------------------------------------------- */

async function create(payload, req) {
  await assertNotLockedByPayroll(payload.date, 'add');

  if (payload.officeLocationId) {
    const exists = await prisma.officeLocation.count({
      where: { id: payload.officeLocationId },
    });
    if (!exists) throw ApiError.badRequest('The selected office location does not exist');
  }

  const duplicate = await prisma.holiday.findFirst({
    where: { date: payload.date, officeLocationId: payload.officeLocationId || null },
  });
  if (duplicate) {
    throw ApiError.conflict(
      `"${duplicate.name}" is already set for ${dayjs(payload.date).utc().format('DD MMM YYYY')}.`
    );
  }

  const holiday = await prisma.$transaction(async (tx) => {
    const created = await tx.holiday.create({
      data: {
        ...payload,
        officeLocationId: payload.officeLocationId || null,
        year: payload.date.getUTCFullYear(),
      },
      include: { officeLocation: { select: { id: true, name: true } } },
    });

    // Optional holidays don't close the office, so attendance is untouched.
    const reconciled = payload.isOptional
      ? 0
      : await reconcileAttendance(
          payload.date,
          { becomingHoliday: true, officeLocationId: payload.officeLocationId },
          tx
        );

    return { ...created, attendanceUpdated: reconciled };
  });

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'Holiday',
    entityId: holiday.id,
    description: `Added holiday "${holiday.name}" on ${dayjs(holiday.date).utc().format('DD MMM YYYY')}`,
    newValues: { name: holiday.name, date: holiday.date, type: holiday.type },
  });

  if (holiday.attendanceUpdated > 0) {
    logger.info(
      `Holiday "${holiday.name}" reconciled ${holiday.attendanceUpdated} attendance row(s)`
    );
  }

  return holiday;
}

async function update(id, payload, req) {
  const before = await prisma.holiday.findUnique({ where: { id } });
  if (!before) throw ApiError.notFound('Holiday not found');

  await assertNotLockedByPayroll(before.date, 'change');
  if (payload.date && payload.date.getTime() !== before.date.getTime()) {
    await assertNotLockedByPayroll(payload.date, 'move');
  }

  const after = await prisma.$transaction(async (tx) => {
    const updated = await tx.holiday.update({
      where: { id },
      data: {
        ...payload,
        ...(payload.officeLocationId !== undefined
          ? { officeLocationId: payload.officeLocationId || null }
          : {}),
        ...(payload.date ? { year: payload.date.getUTCFullYear() } : {}),
      },
      include: { officeLocation: { select: { id: true, name: true } } },
    });

    // A moved holiday frees the old date and claims the new one.
    if (payload.date && payload.date.getTime() !== before.date.getTime()) {
      await reconcileAttendance(
        before.date,
        { becomingHoliday: false, officeLocationId: before.officeLocationId },
        tx
      );
      await reconcileAttendance(
        payload.date,
        { becomingHoliday: true, officeLocationId: updated.officeLocationId },
        tx
      );
    }

    return updated;
  });

  await auditService.recordUpdate({
    req,
    entityType: 'Holiday',
    entityId: id,
    description: `Updated holiday "${after.name}"`,
    before,
    after,
  });

  return after;
}

async function remove(id, req) {
  const holiday = await prisma.holiday.findUnique({ where: { id } });
  if (!holiday) throw ApiError.notFound('Holiday not found');

  await assertNotLockedByPayroll(holiday.date, 'remove');

  const reverted = await prisma.$transaction(async (tx) => {
    const count = await reconcileAttendance(
      holiday.date,
      { becomingHoliday: false, officeLocationId: holiday.officeLocationId },
      tx
    );
    await tx.holiday.delete({ where: { id } });
    return count;
  });

  await auditService.record({
    req,
    action: 'DELETE',
    entityType: 'Holiday',
    entityId: id,
    description: `Removed holiday "${holiday.name}" on ${dayjs(holiday.date).utc().format('DD MMM YYYY')}`,
    oldValues: { name: holiday.name, date: holiday.date, type: holiday.type },
  });

  return { attendanceReverted: reverted };
}

/** Bulk import — reports what was added, skipped and blocked. */
async function bulkCreate(payload, req) {
  const results = { created: [], skipped: [], blocked: [] };

  for (const item of payload.holidays) {
    const label = `${item.name} (${dayjs(item.date).utc().format('DD MMM YYYY')})`;

    // Never silently edit a paid period, even in a bulk import.
    try {
      await assertNotLockedByPayroll(item.date, 'add');
    } catch (error) {
      results.blocked.push({ ...item, reason: error.message });
      continue;
    }

    const existing = await prisma.holiday.findFirst({
      where: { date: item.date, officeLocationId: payload.officeLocationId || null },
    });

    if (existing && !payload.replaceExisting) {
      results.skipped.push({ ...item, reason: `"${existing.name}" already set on this date` });
      continue;
    }

    if (existing) await prisma.holiday.delete({ where: { id: existing.id } });

    const created = await prisma.holiday.create({
      data: {
        name: item.name,
        date: item.date,
        type: item.type,
        isOptional: item.isOptional,
        isPaid: true,
        year: item.date.getUTCFullYear(),
        officeLocationId: payload.officeLocationId || null,
      },
    });

    if (!item.isOptional) {
      await reconcileAttendance(item.date, {
        becomingHoliday: true,
        officeLocationId: payload.officeLocationId,
      });
    }

    results.created.push({ id: created.id, name: created.name, date: created.date });
    void label;
  }

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'Holiday',
    description:
      `Bulk holiday import: ${results.created.length} added, ` +
      `${results.skipped.length} skipped, ${results.blocked.length} blocked`,
  });

  return results;
}

module.exports = {
  list,
  getCalendar,
  create,
  update,
  remove,
  bulkCreate,
  assertNotLockedByPayroll,
  reconcileAttendance,
};
