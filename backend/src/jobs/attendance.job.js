'use strict';

const attendanceService = require('../modules/attendance/attendance.service');
const { dayjs, DEFAULT_TZ } = require('../utils/datetime');
const logger = require('../utils/logger');

/**
 * Closes out the previous day: anyone with no attendance row is marked ABSENT,
 * unless the day was a holiday, a week-off, or they were on approved leave.
 *
 * Runs after midnight, so it always targets *yesterday* — running it for today
 * would mark everyone absent before they had a chance to check in.
 */
async function markYesterdayAbsentees() {
  const yesterday = dayjs().tz(DEFAULT_TZ).subtract(1, 'day').format('YYYY-MM-DD');
  const result = await attendanceService.markAbsentees(`${yesterday}T00:00:00.000Z`);
  return `${result.created} row(s) created, ${result.skipped} already recorded`;
}

/**
 * Employees still checked in from a previous day never punched out. Left alone
 * they'd accumulate a runaway "hours worked" figure, so they are closed at the
 * shift end and flagged for HR to regularize.
 */
async function closeStaleCheckIns() {
  const { prisma } = require('../config/prisma');
  const { combineDateAndTime, minutesBetween } = require('../utils/datetime');

  const cutoff = new Date(`${dayjs().tz(DEFAULT_TZ).format('YYYY-MM-DD')}T00:00:00.000Z`);

  const stale = await prisma.attendance.findMany({
    where: { checkInAt: { not: null }, checkOutAt: null, date: { lt: cutoff } },
    include: { officeLocation: true },
  });

  let closed = 0;
  for (const row of stale) {
    const office = row.officeLocation;
    // Fall back to a plain 8-hour day when the office has no shift configured.
    const shiftEnd = office
      ? combineDateAndTime(row.date, office.shiftEnd, office.timezone)
      : new Date(row.checkInAt.getTime() + 8 * 60 * 60 * 1000);

    const checkOutAt = shiftEnd > row.checkInAt ? shiftEnd : row.checkInAt;
    const workedMinutes = minutesBetween(row.checkInAt, checkOutAt);
    const fullDayMinutes = office ? office.fullDayMinutes : 480;
    const halfDayMinutes = office ? office.halfDayMinutes : 240;

    let status = row.status;
    let payableDayValue = 1;
    if (workedMinutes >= fullDayMinutes) status = row.lateByMinutes > 0 ? 'LATE' : 'PRESENT';
    else if (workedMinutes >= halfDayMinutes) {
      status = 'HALF_DAY';
      payableDayValue = 0.5;
    } else {
      status = 'ABSENT';
      payableDayValue = 0;
    }

    await prisma.attendance.update({
      where: { id: row.id },
      data: {
        checkOutAt,
        workedMinutes,
        status,
        payableDayValue,
        remarks:
          (row.remarks ? `${row.remarks} · ` : '') +
          'Auto-closed at shift end — no check-out recorded. Raise a regularization if incorrect.',
      },
    });
    closed += 1;
  }

  if (closed > 0) logger.warn(`Auto-closed ${closed} attendance row(s) with no check-out`);
  return `${closed} stale check-in(s) closed`;
}

module.exports = { markYesterdayAbsentees, closeStaleCheckIns };
