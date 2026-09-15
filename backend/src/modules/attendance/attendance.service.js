'use strict';

const { prisma } = require('../../config/prisma');
const { fullName } = require('../../utils/name');
const storageService = require('../../services/storage.service');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const { isWithinRadius, isValidCoordinate } = require('../../utils/geo');
const {
  today,
  toDateOnly,
  dayjs,
  combineDateAndTime,
  minutesBetween,
  eachDateBetween,
} = require('../../utils/datetime');
const { getPagination } = require('../../utils/pagination');
const { summariseStatusCounts } = require('../../config/constants');
const settingsService = require('../../services/settings.service');
const auditService = require('../../services/audit.service');
const notificationService = require('../../services/notification.service');

/**
 * Why a punch was refused. Returned as `code` so the mobile app can show the
 * right remedy (turn GPS on, move closer, contact HR) rather than a generic
 * error.
 */
const REJECTION = {
  GPS_UNAVAILABLE: 'Location is unavailable. Turn on GPS and allow location access.',
  GPS_INVALID: 'The location reported by your device is not valid.',
  MOCK_LOCATION: 'A mock location provider was detected. Disable it and try again.',
  OUTSIDE_GEOFENCE:
    'Sorry, you are not in the office zone. Go to the office and make attendance.',
  NO_OFFICE_ASSIGNED: 'You have no office location assigned. Contact HR.',
  GPS_ACCURACY_LOW:
    'Your location is not accurate enough to record a field visit. Step outside or wait a moment, then try again.',
  SELFIE_REQUIRED: 'A selfie is required to check in.',
  ALREADY_CHECKED_IN: 'You have already checked in today.',
  NOT_CHECKED_IN: 'You have not checked in today.',
  ALREADY_CHECKED_OUT: 'You have already checked out today.',
  ON_APPROVED_LEAVE: 'You are on approved leave today.',
  INACTIVE_EMPLOYEE: 'Your employee record is not active.',
};

/** Records every attempt — accepted or not — for the audit trail. */
async function logGpsAttempt({
  employeeId,
  punchType,
  payload,
  distance,
  accepted,
  rejectionReason,
  req,
}) {
  try {
    await prisma.gpsLog.create({
      data: {
        employeeId,
        punchType,
        latitude: isValidCoordinate(payload.latitude, payload.longitude)
          ? payload.latitude
          : null,
        longitude: isValidCoordinate(payload.latitude, payload.longitude)
          ? payload.longitude
          : null,
        accuracy: payload.accuracy ?? null,
        distanceMeters: distance ?? null,
        wasAccepted: accepted,
        rejectionReason: rejectionReason || null,
        deviceId: payload.deviceId || null,
        ipAddress: req ? req.ip : null,
      },
    });
  } catch (error) {
    // Never let the audit write block a legitimate punch.
    logger.error(`GPS log write failed for employee ${employeeId} :: ${error.message}`);
  }
}

/** "850 m" reads better than "850 metres"; past a kilometre, switch units. */
function formatDistance(meters) {
  if (meters === null || meters === undefined) return null;
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

function reject(code, extra) {
  return ApiError.forbidden(REJECTION[code], { code, details: extra });
}

/* --- Shared context ------------------------------------------------------- */

async function loadPunchContext(employeeId) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    include: { officeLocation: true },
  });

  if (!employee) throw ApiError.notFound('Employee not found');
  if (['RESIGNED', 'TERMINATED'].includes(employee.status)) {
    throw reject('INACTIVE_EMPLOYEE');
  }

  const config = await settingsService.getMany({
    'attendance.require_geofence': true,
    'attendance.require_selfie': false,
    'attendance.allow_mock_location': false,
    'attendance.late_grace_minutes': 15,
    'attendance.field_max_accuracy_meters': 100,
  });

  return { employee, office: employee.officeLocation, config };
}

/**
 * Decides whether a punch is allowed from where the employee is standing.
 *
 * The rule depends on how the person works, not on a single global switch:
 *
 *   OFFICE  GPS on, real, and inside the office radius. Anything else is
 *           refused - this is the original behaviour.
 *   FIELD   Sales and service staff work from the market, so there is no
 *           radius to be inside. The fence is replaced by evidence: GPS must
 *           be on, real, and accurate enough to be worth recording. Distance
 *           from the base office is still measured and stored, purely so HR
 *           can see where the day started.
 *   REMOTE  Location is stamped if the device offers it, and never checked.
 *
 * Refusing a field punch for being "too far away" would be exactly backwards:
 * a sales person standing in the office is the one who is not working.
 */
async function validateLocation({
  employeeId,
  payload,
  office,
  config,
  punchType,
  req,
  workMode = 'OFFICE',
}) {
  const geofenceRequired = config['attendance.require_geofence'];

  const skip = async () => {
    await logGpsAttempt({ employeeId, punchType, payload, accepted: true, req });
    return { distance: null, isWithinGeofence: false, skipped: true };
  };

  // Deployments that run without GPS at all, and staff who work from home.
  if (!geofenceRequired || workMode === 'REMOTE') return skip();

  const fail = async (code, distance, extra) => {
    await logGpsAttempt({
      employeeId,
      punchType,
      payload,
      distance,
      accepted: false,
      rejectionReason: code,
      req,
    });
    throw reject(code, {
      ...(distance !== undefined ? { distanceMeters: Math.round(distance) } : {}),
      ...extra,
    });
  };

  // --- Checks every located punch must pass ------------------------------
  if (payload.latitude === undefined || payload.longitude === undefined) {
    return fail('GPS_UNAVAILABLE');
  }
  if (!isValidCoordinate(payload.latitude, payload.longitude)) {
    return fail('GPS_INVALID');
  }
  if (payload.isMockLocation && !config['attendance.allow_mock_location']) {
    return fail('MOCK_LOCATION');
  }

  // --- Field staff: no fence, but the fix has to be worth trusting -------
  if (workMode === 'FIELD') {
    /**
     * An accuracy floor is what stops a "field visit" being punched from a
     * desk. Wi-Fi and cell-tower fixes land in the hundreds of metres; a real
     * satellite fix outdoors is usually under 30 m. Without this check the
     * fence is simply gone rather than replaced.
     */
    const limit = Number(config['attendance.field_max_accuracy_meters']);
    const accuracy = payload.accuracy === undefined ? null : Number(payload.accuracy);

    if (limit > 0 && accuracy !== null && accuracy > limit) {
      return fail('GPS_ACCURACY_LOW', undefined, {
        accuracyMeters: Math.round(accuracy),
        requiredMeters: limit,
      });
    }

    // Distance from the base office is recorded, never enforced.
    let distance = null;
    if (office) {
      distance = isWithinRadius({
        lat: payload.latitude,
        lon: payload.longitude,
        centerLat: office.latitude,
        centerLon: office.longitude,
        radiusMeters: office.radiusMeters,
        accuracy: payload.accuracy,
      }).distance;
    }

    await logGpsAttempt({ employeeId, punchType, payload, distance, accepted: true, req });
    return { distance, isWithinGeofence: false, skipped: false, isField: true };
  }

  // --- Office staff: the original fence ----------------------------------
  if (!office) {
    return fail('NO_OFFICE_ASSIGNED');
  }

  const { distance, isWithin } = isWithinRadius({
    lat: payload.latitude,
    lon: payload.longitude,
    centerLat: office.latitude,
    centerLon: office.longitude,
    radiusMeters: office.radiusMeters,
    accuracy: payload.accuracy,
  });

  if (!isWithin) return fail('OUTSIDE_GEOFENCE', distance);

  await logGpsAttempt({ employeeId, punchType, payload, distance, accepted: true, req });
  return { distance, isWithinGeofence: true, skipped: false };
}

/**
 * Renders the selfie on each punch row.
 *
 * Location rows are returned straight from Prisma in three places, so the
 * stored marker would otherwise reach the client untouched and render as a
 * broken image. Mapping here rather than at each call site means a fourth
 * caller inherits it.
 */
function shapeLocations(locations) {
  if (!Array.isArray(locations)) return locations;
  return locations.map((l) => ({ ...l, selfieUrl: storageService.mediaUrl(l.selfieUrl) }));
}

/** Is this calendar date a holiday or week-off for the employee's office? */
async function getDayKind(date, office) {
  const weekOffDays = office && office.weekOffDays ? office.weekOffDays : [0, 6];
  const isWeekOff = weekOffDays.includes(new Date(date).getUTCDay());

  const holiday = await prisma.holiday.findFirst({
    where: {
      date,
      OR: [{ officeLocationId: office ? office.id : null }, { officeLocationId: null }],
    },
  });

  return { isWeekOff, holiday };
}

/** An approved leave covering this date blocks a punch. */
async function getApprovedLeave(employeeId, date) {
  return prisma.leaveRequest.findFirst({
    where: {
      employeeId,
      status: 'APPROVED',
      startDate: { lte: date },
      endDate: { gte: date },
    },
    include: { leaveType: { select: { name: true, code: true } } },
  });
}

/* --- Check in ------------------------------------------------------------- */

async function checkIn(employeeId, payload, req) {
  const { employee, office, config } = await loadPunchContext(employeeId);
  const date = today(office ? office.timezone : undefined);

  // Reject duplicates BEFORE the geofence check, so a second attempt doesn't
  // spend a GPS log entry on an outcome that was never going to succeed.
  const existing = await prisma.attendance.findUnique({
    where: { employeeId_date: { employeeId, date } },
  });

  if (existing && existing.checkInAt) {
    throw reject('ALREADY_CHECKED_IN', {
      checkInAt: existing.checkInAt,
      status: existing.status,
    });
  }

  const leave = await getApprovedLeave(employeeId, date);
  if (leave && leave.leaveType.code !== 'WFH') {
    throw reject('ON_APPROVED_LEAVE', { leaveType: leave.leaveType.name });
  }

  const workMode = employee.workMode || 'OFFICE';
  const isFieldPunch = workMode === 'FIELD';
  const isWorkFromHome =
    workMode === 'REMOTE' || payload.isWorkFromHome || (leave && leave.leaveType.code === 'WFH');

  /**
   * A selfie is required for anyone punching from a place, which is office and
   * field staff alike.
   *
   * It used to hang on a setting that shipped off, so the evidence half of
   * "location and selfie" was absent unless somebody remembered to switch it
   * on. Location was always mandatory; this makes the pair consistent.
   *
   * Working from home is the exception and stays one: there is nothing to
   * verify against, and asking someone to photograph themselves at home every
   * morning is a different proposition entirely.
   */
  if (!payload.selfieUrl && !isWorkFromHome) {
    throw reject('SELFIE_REQUIRED');
  }

  // WFH punches are legitimately off-site, so they bypass the fence entirely.
  const location = isWorkFromHome
    ? { distance: null, isWithinGeofence: false, skipped: true }
    : await validateLocation({
        employeeId,
        payload,
        office,
        config,
        punchType: 'CHECK_IN',
        req,
        workMode,
      });

  const now = new Date();
  const { isWeekOff, holiday } = await getDayKind(date, office);

  // --- Late calculation ---------------------------------------------------
  const graceMinutes = office ? office.graceMinutes : config['attendance.late_grace_minutes'];
  const shiftStart = office
    ? combineDateAndTime(date, office.shiftStart, office.timezone)
    : null;

  let lateByMinutes = 0;
  if (shiftStart && now > shiftStart) {
    const minutesLate = minutesBetween(shiftStart, now);
    // Only the portion beyond the grace period counts as late.
    lateByMinutes = Math.max(0, minutesLate - graceMinutes);
  }

  let status;
  if (isWorkFromHome) status = 'WORK_FROM_HOME';
  else if (holiday) status = 'HOLIDAY';
  else if (isWeekOff) status = 'WEEK_OFF';
  else if (lateByMinutes > 0) status = 'LATE';
  else status = 'PRESENT';

  const attendance = await prisma.$transaction(async (tx) => {
    const row = await tx.attendance.upsert({
      where: { employeeId_date: { employeeId, date } },
      create: {
        employeeId,
        date,
        checkInAt: now,
        status,
        source: isWorkFromHome ? 'WEB' : 'MOBILE_GPS',
        workMode,
        lateByMinutes,
        officeLocationId: office ? office.id : null,
        remarks: payload.remarks,
      },
      update: {
        checkInAt: now,
        status,
        lateByMinutes,
        source: isWorkFromHome ? 'WEB' : 'MOBILE_GPS',
        workMode,
        remarks: payload.remarks,
      },
    });

    await tx.attendanceLocation.create({
      data: {
        attendanceId: row.id,
        punchType: 'CHECK_IN',
        capturedAt: now,
        // Columns are non-null; 0/0 stands in when the fence was skipped.
        latitude: payload.latitude ?? 0,
        longitude: payload.longitude ?? 0,
        accuracy: payload.accuracy ?? null,
        distanceMeters: location.distance ?? null,
        isWithinGeofence: location.isWithinGeofence,
        address: payload.address,
        selfieUrl: payload.selfieUrl,
        deviceId: payload.deviceId,
        deviceModel: payload.deviceModel,
        osVersion: payload.osVersion,
        appVersion: payload.appVersion,
        ipAddress: req ? req.ip : null,
        userAgent: req ? String(req.headers['user-agent'] || '').slice(0, 512) : null,
        isMockLocation: payload.isMockLocation || false,
      },
    });

    return row;
  });

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'Attendance',
    entityId: attendance.id,
    description:
      `${employee.firstName} ${employee.lastName} checked in (${status})` +
      (isFieldPunch
        ? ` from the field${payload.address ? ` - ${payload.address}` : ''}`
        : ''),
    newValues: {
      checkInAt: now,
      status,
      lateByMinutes,
      distanceMeters: location.distance ? Math.round(location.distance) : null,
    },
  });

  const distanceMeters = location.distance ? Math.round(location.distance) : null;

  /**
   * Field punches name the place, because "checked in successfully" tells HR
   * nothing when the person could be anywhere in the district. A rep who
   * happens to be standing at their own office is not "in the field", so the
   * distance has to clear the fence before it is worth mentioning.
   */
  const awayFromBase =
    distanceMeters !== null && office && distanceMeters > office.radiusMeters;

  const where = !isFieldPunch
    ? ''
    : payload.address
      ? ` from ${payload.address}`
      : awayFromBase
        ? ` from the field, ${formatDistance(distanceMeters)} from ${office.name}`
        : '';

  return {
    ...attendance,
    distanceMeters,
    workMode,
    isFieldPunch,
    shiftStart,
    message:
      status === 'LATE'
        ? `Checked in ${lateByMinutes} minute(s) late${where}.`
        : `Checked in successfully${where}.`,
  };
}

/* --- Check out ------------------------------------------------------------ */

async function checkOut(employeeId, payload, req) {
  const { employee, office, config } = await loadPunchContext(employeeId);
  const date = today(office ? office.timezone : undefined);

  const attendance = await prisma.attendance.findUnique({
    where: { employeeId_date: { employeeId, date } },
  });

  if (!attendance || !attendance.checkInAt) throw reject('NOT_CHECKED_IN');
  if (attendance.checkOutAt) {
    throw reject('ALREADY_CHECKED_OUT', {
      checkOutAt: attendance.checkOutAt,
      workedMinutes: attendance.workedMinutes,
    });
  }

  const isWorkFromHome = attendance.status === 'WORK_FROM_HOME';
  // The mode recorded at check-in governs the whole day, even if HR edits the
  // employee's mode between the two punches.
  const workMode = attendance.workMode || employee.workMode || 'OFFICE';

  const location = isWorkFromHome
    ? { distance: null, isWithinGeofence: false, skipped: true }
    : await validateLocation({
        employeeId,
        payload,
        office,
        config,
        punchType: 'CHECK_OUT',
        req,
        workMode,
      });

  const now = new Date();
  const workedMinutes = minutesBetween(attendance.checkInAt, now);

  const fullDayMinutes = office ? office.fullDayMinutes : 480;
  const halfDayMinutes = office ? office.halfDayMinutes : 240;

  // --- Early departure ----------------------------------------------------
  const shiftEnd = office ? combineDateAndTime(date, office.shiftEnd, office.timezone) : null;
  const earlyByMinutes = shiftEnd && now < shiftEnd ? minutesBetween(now, shiftEnd) : 0;

  // Overtime is time worked beyond a full day, ignoring the first hour so a
  // slightly long day doesn't register as overtime.
  const overtimeMinutes = Math.max(0, workedMinutes - fullDayMinutes - 60);

  // --- Status and payable value ------------------------------------------
  let status = attendance.status;
  let payableDayValue = 1;

  if (['HOLIDAY', 'WEEK_OFF', 'WORK_FROM_HOME'].includes(attendance.status)) {
    payableDayValue = 1;
  } else if (workedMinutes >= fullDayMinutes) {
    payableDayValue = 1;
    // A full day's work keeps LATE (it affects payroll's late deduction).
    status = attendance.lateByMinutes > 0 ? 'LATE' : 'PRESENT';
  } else if (workedMinutes >= halfDayMinutes) {
    payableDayValue = 0.5;
    status = 'HALF_DAY';
  } else {
    // Under the half-day threshold, the day isn't payable at all.
    payableDayValue = 0;
    status = 'ABSENT';
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.attendance.update({
      where: { id: attendance.id },
      data: {
        checkOutAt: now,
        workedMinutes,
        earlyByMinutes,
        overtimeMinutes,
        payableDayValue,
        status,
        remarks: payload.remarks ?? attendance.remarks,
      },
    });

    await tx.attendanceLocation.create({
      data: {
        attendanceId: attendance.id,
        punchType: 'CHECK_OUT',
        capturedAt: now,
        latitude: payload.latitude ?? 0,
        longitude: payload.longitude ?? 0,
        accuracy: payload.accuracy ?? null,
        distanceMeters: location.distance ?? null,
        isWithinGeofence: location.isWithinGeofence,
        address: payload.address,
        selfieUrl: payload.selfieUrl,
        deviceId: payload.deviceId,
        deviceModel: payload.deviceModel,
        osVersion: payload.osVersion,
        appVersion: payload.appVersion,
        ipAddress: req ? req.ip : null,
        userAgent: req ? String(req.headers['user-agent'] || '').slice(0, 512) : null,
        isMockLocation: payload.isMockLocation || false,
      },
    });

    return row;
  });

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'Attendance',
    entityId: attendance.id,
    description: `${employee.firstName} ${employee.lastName} checked out after ${Math.floor(workedMinutes / 60)}h ${workedMinutes % 60}m (${status})`,
    newValues: { checkOutAt: now, workedMinutes, overtimeMinutes, status },
  });

  return {
    ...updated,
    distanceMeters: location.distance ? Math.round(location.distance) : null,
    shiftEnd,
    message:
      status === 'HALF_DAY'
        ? 'Checked out. Worked less than a full day — recorded as a half day.'
        : status === 'ABSENT'
          ? 'Checked out, but the time worked is below the half-day threshold.'
          : 'Checked out successfully.',
  };
}

/* --- Reads ---------------------------------------------------------------- */

/** Everything the "today" widget needs in one call. */
async function getToday(employeeId) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    include: { officeLocation: true },
  });
  if (!employee) throw ApiError.notFound('Employee not found');

  const office = employee.officeLocation;
  const date = today(office ? office.timezone : undefined);

  const [attendance, dayKind, leave] = await Promise.all([
    prisma.attendance.findUnique({
      where: { employeeId_date: { employeeId, date } },
      include: { locations: { orderBy: { capturedAt: 'asc' } } },
    }),
    getDayKind(date, office),
    getApprovedLeave(employeeId, date),
  ]);

  const canCheckIn = !attendance || !attendance.checkInAt;
  const canCheckOut = Boolean(attendance && attendance.checkInAt && !attendance.checkOutAt);

  // Live elapsed time while still checked in.
  const workedMinutes =
    attendance && attendance.checkInAt && !attendance.checkOutAt
      ? minutesBetween(attendance.checkInAt, new Date())
      : attendance
        ? attendance.workedMinutes
        : 0;

  return {
    date,
    attendance: attendance
      ? { ...attendance, locations: shapeLocations(attendance.locations) }
      : attendance,
    workedMinutes,
    canCheckIn: canCheckIn && !(leave && leave.leaveType.code !== 'WFH'),
    canCheckOut,
    isWeekOff: dayKind.isWeekOff,
    holiday: dayKind.holiday,
    leave: leave
      ? { id: leave.id, type: leave.leaveType.name, code: leave.leaveType.code }
      : null,
    office: office
      ? {
          id: office.id,
          name: office.name,
          latitude: Number(office.latitude),
          longitude: Number(office.longitude),
          radiusMeters: office.radiusMeters,
          shiftStart: office.shiftStart,
          shiftEnd: office.shiftEnd,
          graceMinutes: office.graceMinutes,
          timezone: office.timezone,
        }
      : null,
  };
}

async function getHistory(employeeId, query) {
  const { page, limit, skip, take } = getPagination(query, { defaultLimit: 31 });

  const to = query.to || today();
  const from = query.from || toDateOnly(dayjs(to).subtract(30, 'day').toDate());

  const where = {
    employeeId,
    date: { gte: from, lte: to },
    ...(query.status ? { status: query.status } : {}),
  };

  const [items, total, aggregate] = await Promise.all([
    prisma.attendance.findMany({
      where,
      skip,
      take,
      orderBy: { date: 'desc' },
      include: { locations: { orderBy: { capturedAt: 'asc' } } },
    }),
    prisma.attendance.count({ where }),
    prisma.attendance.aggregate({
      where: { employeeId, date: { gte: from, lte: to } },
      _sum: { workedMinutes: true, overtimeMinutes: true, lateByMinutes: true },
    }),
  ]);

  // Status counts across the whole range, not just the current page.
  const grouped = await prisma.attendance.groupBy({
    by: ['status'],
    where: { employeeId, date: { gte: from, lte: to } },
    _count: { _all: true },
  });

  const counts = Object.fromEntries(grouped.map((row) => [row.status, row._count._all]));

  return {
    items: items.map((a) => ({ ...a, locations: shapeLocations(a.locations) })),
    total,
    page,
    limit,
    summary: {
      from,
      to,
      totalWorkedMinutes: aggregate._sum.workedMinutes || 0,
      totalOvertimeMinutes: aggregate._sum.overtimeMinutes || 0,
      totalLateMinutes: aggregate._sum.lateByMinutes || 0,
      // Shared rollup — `present` counts late and half-day arrivals too.
      ...summariseStatusCounts(counts),
    },
  };
}

/** Admin roster: every active employee's state for one date. */
async function getDaily(query) {
  const date = query.date || today();

  const employees = await prisma.employee.findMany({
    where: {
      deletedAt: null,
      status: { notIn: ['RESIGNED', 'TERMINATED'] },
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      ...(query.search
        ? {
            OR: [
              { firstName: { contains: query.search, mode: 'insensitive' } },
              { lastName: { contains: query.search, mode: 'insensitive' } },
              { employeeCode: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    orderBy: { employeeCode: 'asc' },
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      photoUrl: true,
      workMode: true,
      department: { select: { id: true, name: true } },
      designation: { select: { title: true } },
      attendances: {
        where: { date },
        include: { locations: { orderBy: { capturedAt: 'asc' } } },
      },
    },
  });

  const allRows = employees.map((employee) => {
    const attendance = employee.attendances[0] || null;

    /**
     * Where a field punch actually happened, pulled out of the location trail
     * so the roster doesn't have to dig for it. "Present" means nothing to a
     * sales manager without the place attached — that is the whole point of
     * letting field staff punch off-site.
     */
    const checkInLocation =
      attendance && attendance.locations
        ? attendance.locations.find((l) => l.punchType === 'CHECK_IN') || null
        : null;

    // The mode that applied on the day, falling back to the employee's current
    // one for dates with no punch (an absent field rep is still a field rep).
    const workMode = attendance ? attendance.workMode : employee.workMode;

    return {
      employee: {
        id: employee.id,
        employeeCode: employee.employeeCode,
        fullName: fullName(employee),
        photoUrl: storageService.mediaUrl(employee.photoUrl),
        department: employee.department,
        designation: employee.designation ? employee.designation.title : null,
        workMode: employee.workMode,
      },
      attendance: attendance
        ? { ...attendance, locations: shapeLocations(attendance.locations) }
        : attendance,
      workMode,
      punchLocation:
        workMode === 'FIELD' && checkInLocation
          ? {
              address: checkInLocation.address,
              latitude: Number(checkInLocation.latitude),
              longitude: Number(checkInLocation.longitude),
              accuracyMeters:
                checkInLocation.accuracy === null ? null : Math.round(Number(checkInLocation.accuracy)),
              distanceMeters:
                checkInLocation.distanceMeters === null
                  ? null
                  : Math.round(Number(checkInLocation.distanceMeters)),
              distanceLabel: formatDistance(
                checkInLocation.distanceMeters === null
                  ? null
                  : Math.round(Number(checkInLocation.distanceMeters))
              ),
              hasSelfie: Boolean(checkInLocation.selfieUrl),
            }
          : null,
      // No row at all means nobody punched — surfaced as ABSENT, not null.
      status: attendance ? attendance.status : 'ABSENT',
    };
  });

  /**
   * Counts come from the UNFILTERED set.
   *
   * The chips double as the filter control, so they must keep showing the whole
   * day's picture — computing them after filtering makes them collapse to the
   * one bucket you just selected ("0 of 0 present").
   */
  const summary = allRows.reduce((acc, row) => {
    acc[row.status] = (acc[row.status] || 0) + 1;
    return acc;
  }, {});

  // `status` may be a single status or a list, so "present" can mean the
  // rollup (PRESENT + LATE + HALF_DAY + WORK_FROM_HOME) rather than the
  // literal PRESENT status. A late arrival must appear when filtering present.
  const wanted = query.status
    ? Array.isArray(query.status)
      ? query.status
      : [query.status]
    : null;

  const rows = wanted ? allRows.filter((row) => wanted.includes(row.status)) : allRows;

  return {
    date,
    rows,
    /** Rows after filtering — what the table renders. */
    total: rows.length,
    /** Headcount for the day, regardless of any filter. */
    totalEmployees: allRows.length,
    summary,
    // Rolled-up buckets: `present` includes late and half-day arrivals.
    totals: summariseStatusCounts(summary),
  };
}

/* --- Regularization ------------------------------------------------------- */

async function requestRegularization(employeeId, payload, req) {
  const attendance = await prisma.attendance.findUnique({
    where: { employeeId_date: { employeeId, date: payload.date } },
  });

  if (!attendance) {
    throw ApiError.notFound(
      'No attendance record exists for that date. Ask HR to add one first.'
    );
  }

  const pending = await prisma.attendanceRegularization.findFirst({
    where: { attendanceId: attendance.id, status: 'PENDING' },
  });
  if (pending) {
    throw ApiError.conflict('A regularization request for this date is already pending.');
  }

  const request = await prisma.attendanceRegularization.create({
    data: {
      attendanceId: attendance.id,
      employeeId,
      requestedCheckIn: payload.requestedCheckIn,
      requestedCheckOut: payload.requestedCheckOut,
      requestedStatus: payload.requestedStatus,
      reason: payload.reason,
    },
    include: { employee: { select: { firstName: true,
          middleName: true, lastName: true } } },
  });

  await notificationService.notifyAdmins({
    type: 'ATTENDANCE_ALERT',
    title: 'Attendance regularization request',
    message:
      `${request.employee.firstName} ${request.employee.lastName} requested a correction for ` +
      `${dayjs(payload.date).utc().format('DD MMM YYYY')}.`,
    actionUrl: '/attendance/regularizations',
    entityType: 'AttendanceRegularization',
    entityId: request.id,
  });

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'AttendanceRegularization',
    entityId: request.id,
    description: `Requested attendance correction for ${dayjs(payload.date).utc().format('YYYY-MM-DD')}`,
  });

  return request;
}

/** Approving applies the requested values and recomputes the derived fields. */
async function reviewRegularization(id, { approve, reviewNote }, req) {
  const request = await prisma.attendanceRegularization.findUnique({
    where: { id },
    include: {
      attendance: { include: { officeLocation: true } },
      employee: { select: { firstName: true, lastName: true, user: { select: { id: true } } } },
    },
  });

  if (!request) throw ApiError.notFound('Regularization request not found');
  if (request.status !== 'PENDING') {
    throw ApiError.badRequest(`This request was already ${request.status.toLowerCase()}`);
  }

  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.attendanceRegularization.update({
      where: { id },
      data: {
        status: approve ? 'APPROVED' : 'REJECTED',
        reviewerId: req.user.id,
        reviewedAt: new Date(),
        reviewNote,
      },
    });

    if (!approve) return updated;

    const { attendance } = request;
    const office = attendance.officeLocation;

    const checkInAt = request.requestedCheckIn || attendance.checkInAt;
    const checkOutAt = request.requestedCheckOut || attendance.checkOutAt;

    const workedMinutes = checkInAt && checkOutAt ? minutesBetween(checkInAt, checkOutAt) : 0;
    const fullDayMinutes = office ? office.fullDayMinutes : 480;
    const halfDayMinutes = office ? office.halfDayMinutes : 240;

    let lateByMinutes = 0;
    if (office && checkInAt) {
      const shiftStart = combineDateAndTime(attendance.date, office.shiftStart, office.timezone);
      if (checkInAt > shiftStart) {
        lateByMinutes = Math.max(0, minutesBetween(shiftStart, checkInAt) - office.graceMinutes);
      }
    }

    let status = request.requestedStatus || attendance.status;
    let payableDayValue = 1;

    // An explicit status request wins; otherwise derive it from hours worked.
    if (!request.requestedStatus && checkInAt && checkOutAt) {
      if (workedMinutes >= fullDayMinutes) status = lateByMinutes > 0 ? 'LATE' : 'PRESENT';
      else if (workedMinutes >= halfDayMinutes) status = 'HALF_DAY';
      else status = 'ABSENT';
    }

    if (status === 'HALF_DAY') payableDayValue = 0.5;
    else if (status === 'ABSENT') payableDayValue = 0;

    await tx.attendance.update({
      where: { id: attendance.id },
      data: {
        checkInAt,
        checkOutAt,
        workedMinutes,
        lateByMinutes,
        overtimeMinutes: Math.max(0, workedMinutes - fullDayMinutes - 60),
        status,
        payableDayValue,
        isRegularized: true,
      },
    });

    return updated;
  });

  if (request.employee.user) {
    await notificationService.notify({
      userId: request.employee.user.id,
      type: 'ATTENDANCE_ALERT',
      title: `Regularization ${approve ? 'approved' : 'rejected'}`,
      message:
        `Your attendance correction for ${dayjs(request.attendance.date).utc().format('DD MMM YYYY')} ` +
        `was ${approve ? 'approved' : 'rejected'}.${reviewNote ? ` Note: ${reviewNote}` : ''}`,
      actionUrl: '/attendance',
      entityType: 'AttendanceRegularization',
      entityId: id,
    });
  }

  await auditService.record({
    req,
    action: approve ? 'APPROVE' : 'REJECT',
    entityType: 'AttendanceRegularization',
    entityId: id,
    description:
      `${approve ? 'Approved' : 'Rejected'} attendance correction for ` +
      fullName(request.employee),
  });

  return result;
}

async function listRegularizations(query, { employeeId } = {}) {
  const { page, limit, skip, take } = getPagination(query);

  const where = {
    ...(employeeId ? { employeeId } : {}),
    ...(query.status ? { status: query.status } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.attendanceRegularization.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        attendance: { select: { date: true, checkInAt: true, checkOutAt: true, status: true } },
        employee: {
          select: { id: true, employeeCode: true, firstName: true,
          middleName: true, lastName: true, photoUrl: true },
        },
        reviewer: { select: { id: true, email: true } },
      },
    }),
    prisma.attendanceRegularization.count({ where }),
  ]);

  return { items, total, page, limit };
}

/* --- Admin manual entry --------------------------------------------------- */

async function upsertManual(payload, req) {
  const employee = await prisma.employee.findFirst({
    where: { id: payload.employeeId, deletedAt: null },
    include: { officeLocation: true },
  });
  if (!employee) throw ApiError.notFound('Employee not found');

  const office = employee.officeLocation;
  const workedMinutes =
    payload.checkInAt && payload.checkOutAt
      ? minutesBetween(payload.checkInAt, payload.checkOutAt)
      : 0;

  const payableDayValue =
    payload.status === 'HALF_DAY' ? 0.5 : payload.status === 'ABSENT' ? 0 : 1;

  const before = await prisma.attendance.findUnique({
    where: { employeeId_date: { employeeId: payload.employeeId, date: payload.date } },
  });

  const attendance = await prisma.attendance.upsert({
    where: { employeeId_date: { employeeId: payload.employeeId, date: payload.date } },
    create: {
      employeeId: payload.employeeId,
      date: payload.date,
      checkInAt: payload.checkInAt,
      checkOutAt: payload.checkOutAt,
      status: payload.status,
      source: 'MANUAL',
      workedMinutes,
      payableDayValue,
      isRegularized: true,
      remarks: payload.remarks,
      officeLocationId: office ? office.id : null,
    },
    update: {
      checkInAt: payload.checkInAt,
      checkOutAt: payload.checkOutAt,
      status: payload.status,
      source: 'MANUAL',
      workedMinutes,
      payableDayValue,
      isRegularized: true,
      remarks: payload.remarks,
    },
  });

  await auditService.record({
    req,
    action: before ? 'UPDATE' : 'CREATE',
    entityType: 'Attendance',
    entityId: attendance.id,
    description:
      `Manually set ${employee.employeeCode} to ${payload.status} on ` +
      `${dayjs(payload.date).utc().format('YYYY-MM-DD')}`,
    oldValues: before ? { status: before.status, checkInAt: before.checkInAt } : undefined,
    newValues: { status: payload.status, checkInAt: payload.checkInAt },
  });

  return attendance;
}

/**
 * Marks employees who never punched in as ABSENT for a past date.
 * Skips holidays, week-offs and anyone on approved leave.
 */
async function markAbsentees(date, req) {
  const target = toDateOnly(date);

  const employees = await prisma.employee.findMany({
    where: {
      deletedAt: null,
      status: { notIn: ['RESIGNED', 'TERMINATED'] },
      dateOfJoining: { lte: target },
    },
    include: { officeLocation: true },
  });

  let created = 0;
  let skipped = 0;

  for (const employee of employees) {
    const existing = await prisma.attendance.findUnique({
      where: { employeeId_date: { employeeId: employee.id, date: target } },
    });
    if (existing) {
      skipped += 1;
      continue;
    }

    const { isWeekOff, holiday } = await getDayKind(target, employee.officeLocation);
    const leave = await getApprovedLeave(employee.id, target);

    let status = 'ABSENT';
    let payableDayValue = 0;

    if (holiday) {
      status = 'HOLIDAY';
      payableDayValue = 1;
    } else if (isWeekOff) {
      status = 'WEEK_OFF';
      payableDayValue = 1;
    } else if (leave) {
      status = 'ON_LEAVE';
      payableDayValue = leave.leaveType.code === 'LOP' ? 0 : 1;
    }

    await prisma.attendance.create({
      data: {
        employeeId: employee.id,
        date: target,
        status,
        source: 'MANUAL',
        payableDayValue,
        officeLocationId: employee.officeLocationId,
        remarks: status === 'ABSENT' ? 'Auto-marked: no check-in recorded' : null,
      },
    });
    created += 1;
  }

  logger.info(
    `Auto-absent for ${dayjs(target).utc().format('YYYY-MM-DD')}: ${created} created, ${skipped} already present`
  );

  if (req) {
    await auditService.record({
      req,
      action: 'CREATE',
      entityType: 'Attendance',
      description: `Auto-marked attendance for ${dayjs(target).utc().format('YYYY-MM-DD')} (${created} rows)`,
    });
  }

  return { date: target, created, skipped };
}

module.exports = {
  checkIn,
  checkOut,
  getToday,
  getHistory,
  getDaily,
  requestRegularization,
  reviewRegularization,
  listRegularizations,
  upsertManual,
  markAbsentees,
  REJECTION,
};
