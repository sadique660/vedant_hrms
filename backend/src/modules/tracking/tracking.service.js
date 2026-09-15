'use strict';

const { prisma } = require('../../config/prisma');
const { fullName } = require('../../utils/name');
const storageService = require('../../services/storage.service');
const settingsService = require('../../services/settings.service');
const geocodingService = require('../../services/geocoding.service');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const { today, toDateOnly } = require('../../utils/datetime');

/**
 * The work modes whose phones report a position trail.
 *
 * Field staff are the obvious case - they are out, and where they are is the
 * question. Office staff are tracked too, on the same terms: the geofence
 * proves they arrived, the trail shows where the rest of the shift was spent.
 *
 * REMOTE is deliberately absent. Someone working from home would be reporting
 * their home address every five minutes, which is a different and much harder
 * thing to justify than confirming a visit or an office arrival.
 */
const TRACKED_WORK_MODES = ['FIELD', 'OFFICE'];

const isTracked = (workMode) => TRACKED_WORK_MODES.includes(workMode);

/**
 * Live location for field staff.
 *
 * Two rules shape everything here, and both are enforced on the server rather
 * than trusted to the app:
 *
 *   1. Only FIELD and OFFICE employees are tracked; REMOTE is out of scope.
 *      Modes are compared as bare strings, matching attendance.service -
 *      `WORK_MODES` in constants maps each mode to a descriptor object for the
 *      UI, so `WORK_MODES.FIELD` is `{ value, label, description }` and is
 *      silently never equal to a column value.
 *   2. Tracking runs between a check-in and a check-out, and nowhere else. A
 *      ping that arrives outside an open session is refused, not stored. This
 *      is what makes "we only track you during work" a property of the system
 *      instead of a promise in a handbook: a phone that keeps reporting after
 *      hours is simply ignored.
 */

const DEFAULTS = {
  'tracking.enabled': true,
  'tracking.ping_interval_seconds': 300,
  'tracking.retention_days': 90,
  /** Pings less accurate than this are stored but flagged as coarse. */
  'tracking.coarse_accuracy_meters': 200,
  /** A trail is stale once nothing has arrived for this long. */
  'tracking.stale_after_minutes': 20,
};

async function loadConfig() {
  return settingsService.getMany(DEFAULTS);
}

/**
 * Midnight today, in the same normalisation attendance uses.
 *
 * This has to go through the shared helpers, and the reason is not cosmetic.
 * The previous version built the key from the SERVER's local calendar
 * (`Date.UTC(d.getFullYear(), ...)`), while attendance writes its `date` column
 * from the office timezone. On a UTC host those agree for most of the day and
 * disagree between 00:00 and 05:30 IST, when it is already tomorrow in the
 * office and still today in UTC.
 *
 * In that window every ping looked up an attendance row dated yesterday, found
 * no open session, and came back NO_OPEN_SESSION - which the app treats as
 * permanent and shuts its background task down for. An early shift could
 * therefore lose tracking for the whole day, and the trail HR opened would be
 * the wrong day's.
 */
function startOfDay(value) {
  return value ? toDateOnly(value) : today();
}

/**
 * The session a ping may attach to: today's attendance row, checked in and not
 * yet checked out.
 *
 * Returned rather than thrown on so the caller can decide - the ping endpoint
 * refuses, while the status endpoint just reports "not tracking".
 */
async function openSessionFor(employeeId, date) {
  return prisma.attendance.findFirst({
    where: {
      employeeId,
      date: startOfDay(date),
      checkInAt: { not: null },
      checkOutAt: null,
    },
    select: { id: true, checkInAt: true, workMode: true, date: true },
  });
}

const num = (value) => (value === null || value === undefined ? null : Number(value));

function shapePing(ping) {
  if (!ping) return null;
  return {
    id: ping.id,
    latitude: num(ping.latitude),
    longitude: num(ping.longitude),
    address: ping.address ?? null,
    accuracy: num(ping.accuracy),
    speed: num(ping.speed),
    heading: num(ping.heading),
    batteryPercent: ping.batteryPercent,
    isMockLocation: ping.isMockLocation,
    recordedAt: ping.recordedAt,
    receivedAt: ping.createdAt,
  };
}

/* --- Writing -------------------------------------------------------------- */

/**
 * Accepts a batch of positions from a field employee's phone.
 *
 * Batched because the phone queues while offline, which is the normal case for
 * field work - a basement, a lift, a patch with no signal. Each ping carries
 * its own `recordedAt`, so a batch that arrives forty minutes late still plots
 * in the right order at the right times.
 *
 * Duplicates are dropped rather than rejected. A retry after a timeout will
 * resend positions the server already has, and failing the whole batch for that
 * would lose the new ones alongside them.
 */
async function recordPings(employeeId, pings, req) {
  const config = await loadConfig();
  if (!config['tracking.enabled']) {
    throw ApiError.forbidden('Location tracking is switched off.', { code: 'TRACKING_DISABLED' });
  }

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: { id: true, workMode: true, status: true },
  });
  if (!employee) throw ApiError.notFound('Employee not found');

  if (!isTracked(employee.workMode)) {
    throw ApiError.forbidden('Location tracking does not apply to this work mode.', {
      code: 'NOT_FIELD_EMPLOYEE',
    });
  }

  const session = await openSessionFor(employeeId);
  if (!session) {
    /*
     * The app should have stopped on check-out, but a killed process or a
     * queued batch can arrive afterwards. Refusing with a specific code lets
     * the app shut its background task down for good rather than retry.
     */
    throw ApiError.forbidden('Tracking runs only between check-in and check-out.', {
      code: 'NO_OPEN_SESSION',
    });
  }

  const rows = pings.map((p) => ({
    employeeId,
    attendanceId: session.id,
    latitude: p.latitude,
    longitude: p.longitude,
    accuracy: p.accuracy ?? null,
    speed: p.speed ?? null,
    heading: p.heading ?? null,
    batteryPercent: p.batteryPercent ?? null,
    isMockLocation: Boolean(p.isMockLocation),
    recordedAt: new Date(p.recordedAt),
  }));

  /*
   * Two bounds, and both matter.
   *
   * Anything stamped before the session opened belongs to a previous shift.
   * Anything stamped in the future comes from a handset with a wrong clock, and
   * would be far more damaging: it would sort to the end of the trail and read
   * as the live position until real time caught up with it, so HR would be
   * looking at a stale point believing it was current. A few minutes of slack
   * covers ordinary clock drift; beyond that the ping is discarded.
   */
  const futureLimit = new Date(Date.now() + 5 * 60_000);
  const usable = rows.filter((r) => r.recordedAt >= session.checkInAt && r.recordedAt <= futureLimit);

  if (usable.length === 0) {
    /*
     * Logged, and at warn, because this is the one outcome that looks like
     * success from both ends. The phone gets a 201 and clears its queue; HR
     * gets an empty map and a "no positions" notice identical to a handset
     * that never reported at all. The usual cause is a device clock far enough
     * out that every position sorts before the check-in it belongs to, and
     * without a line in the log there is nothing to tell that apart from a
     * denied permission.
     */
    logger.warn(
      `Tracking: all ${rows.length} ping(s) outside session window for employee ${employeeId} ` +
        `(session opened ${session.checkInAt.toISOString()}, ` +
        `pings ${rows[0].recordedAt.toISOString()}..${rows[rows.length - 1].recordedAt.toISOString()})`
    );
    return { accepted: 0, skipped: rows.length, attendanceId: session.id };
  }

  const result = await prisma.locationPing.createMany({ data: usable });

  /*
   * Addresses are filled in behind the response, never in front of it.
   *
   * The handset is on mobile data and may have queued this batch for an hour;
   * making it wait on a geocoding provider as well would be a poor trade for
   * something the trail does not depend on. Re-read rather than reusing
   * `usable`, because createMany does not hand back ids.
   */
  const stored = await prisma.locationPing.findMany({
    where: { attendanceId: session.id, address: null },
    select: { id: true, latitude: true, longitude: true, address: true },
    orderBy: { recordedAt: 'desc' },
    take: 50,
  });
  geocodingService.fillAddressesInBackground(stored);

  /*
   * One line per accepted batch, at info so it survives production's log level.
   * Morgan's access log runs at debug and is therefore invisible in a deployed
   * environment, which left no way to answer the first question worth asking
   * when a trail is empty: is the handset reporting at all? A refusal already
   * logs through the error handler; this is the other half.
   */
  logger.info(
    `Tracking: ${result.count} ping(s) from employee ${employeeId} ` +
      `(${rows.length - usable.length} skipped, session ${session.id})`
  );

  return {
    accepted: result.count,
    skipped: rows.length - usable.length,
    attendanceId: session.id,
    /** Echoed back so the app can adopt a changed interval without a release. */
    intervalSeconds: Number(config['tracking.ping_interval_seconds']),
  };
}

/* --- Reading (employee's own) --------------------------------------------- */

/**
 * Tells the app whether it should be tracking right now.
 *
 * The phone asks on launch and after each punch instead of deciding for itself,
 * so switching someone from field to office, or turning tracking off entirely,
 * takes effect without waiting for an app update.
 */
async function getSelfStatus(employeeId) {
  const config = await loadConfig();
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: { workMode: true },
  });
  if (!employee) throw ApiError.notFound('Employee not found');

  const session = await openSessionFor(employeeId);
  const eligible = Boolean(config['tracking.enabled']) && isTracked(employee.workMode);

  return {
    /** Is this employee tracked at all? */
    eligible,
    /** Should the phone be reporting at this moment? */
    shouldTrack: eligible && Boolean(session),
    workMode: employee.workMode,
    intervalSeconds: Number(config['tracking.ping_interval_seconds']),
    retentionDays: Number(config['tracking.retention_days']),
    sessionStartedAt: session ? session.checkInAt : null,
  };
}

/* --- Reading (admin) ------------------------------------------------------- */

/**
 * Where every field employee currently on shift was last seen.
 *
 * Built from one query per concern rather than a join with a correlated
 * subquery: the population is small (field staff who are checked in today) and
 * keeping it readable matters more than shaving a query on a table this size.
 */
async function getLiveBoard() {
  const config = await loadConfig();
  const staleAfterMs = Number(config['tracking.stale_after_minutes']) * 60_000;

  const sessions = await prisma.attendance.findMany({
    where: {
      date: startOfDay(),
      workMode: { in: TRACKED_WORK_MODES },
      checkInAt: { not: null },
      checkOutAt: null,
    },
    select: {
      id: true,
      checkInAt: true,
      employee: {
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          middleName: true,
          lastName: true,
          photoUrl: true,
          phone: true,
          department: { select: { name: true } },
          designation: { select: { title: true } },
        },
      },
    },
  });

  if (sessions.length === 0) return { onShift: 0, employees: [] };

  const latest = await Promise.all(
    sessions.map((s) =>
      prisma.locationPing.findFirst({
        where: { attendanceId: s.id },
        orderBy: { recordedAt: 'desc' },
      })
    )
  );

  const now = Date.now();
  const employees = sessions.map((s, i) => {
    const ping = latest[i];
    const e = s.employee;
    return {
      id: e.id,
      employeeCode: e.employeeCode,
      fullName: fullName(e),
      photoUrl: storageService.mediaUrl(e.photoUrl),
      phone: e.phone,
      department: e.department ? e.department.name : null,
      designation: e.designation ? e.designation.title : null,
      checkInAt: s.checkInAt,
      lastPing: shapePing(ping),
      isStale: !ping || now - new Date(ping.recordedAt).getTime() > staleAfterMs,
    };
  });

  return { onShift: sessions.length, employees };
}

/**
 * One employee's current position, plus the day's trail.
 *
 * `date` defaults to today. Asking for an older day returns the trail with no
 * live position, which is the honest answer - nobody is live in the past.
 */
async function getEmployeeTrail(employeeId, { date } = {}) {
  const config = await loadConfig();
  const staleAfterMs = Number(config['tracking.stale_after_minutes']) * 60_000;

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      photoUrl: true,
      phone: true,
      workMode: true,
      department: { select: { name: true } },
      designation: { select: { title: true } },
      officeLocation: { select: { name: true, latitude: true, longitude: true } },
    },
  });
  if (!employee) throw ApiError.notFound('Employee not found');

  const day = startOfDay(date);
  const isToday = day.getTime() === startOfDay().getTime();

  const attendance = await prisma.attendance.findFirst({
    where: { employeeId, date: day },
    select: { id: true, checkInAt: true, checkOutAt: true, status: true, workMode: true },
  });

  let pings = attendance
    ? await prisma.locationPing.findMany({
        where: { attendanceId: attendance.id },
        orderBy: { recordedAt: 'asc' },
      })
    : [];

  /*
   * A second chance at the addresses, for the positions somebody is actually
   * looking at.
   *
   * The fill at ingest can miss - the provider was down, the daily quota was
   * spent, or the rows predate geocoding being configured at all. Opening a
   * trail is a cheap moment to catch up, and it is bounded: only the gaps, only
   * this day, and capped inside the geocoding service.
   */
  if (pings.some((p) => !p.address) && geocodingService.isConfigured()) {
    const filled = await geocodingService
      .fillAddresses(pings.map((p) => ({ id: p.id, latitude: p.latitude, longitude: p.longitude, address: p.address })))
      .catch(() => 0);

    if (filled > 0) {
      pings = await prisma.locationPing.findMany({
        where: { attendanceId: attendance.id },
        orderBy: { recordedAt: 'asc' },
      });
    }
  }

  const last = pings.length ? pings[pings.length - 1] : null;
  const sessionOpen = Boolean(attendance && attendance.checkInAt && !attendance.checkOutAt);

  return {
    employee: {
      id: employee.id,
      employeeCode: employee.employeeCode,
      fullName: fullName(employee),
      photoUrl: storageService.mediaUrl(employee.photoUrl),
      phone: employee.phone,
      workMode: employee.workMode,
      department: employee.department ? employee.department.name : null,
      designation: employee.designation ? employee.designation.title : null,
      office: employee.officeLocation
        ? {
            name: employee.officeLocation.name,
            latitude: num(employee.officeLocation.latitude),
            longitude: num(employee.officeLocation.longitude),
          }
        : null,
    },
    date: day,
    isTrackable: isTracked(employee.workMode) && Boolean(config['tracking.enabled']),
    session: attendance
      ? {
          checkInAt: attendance.checkInAt,
          checkOutAt: attendance.checkOutAt,
          status: attendance.status,
          isOpen: sessionOpen,
        }
      : null,
    /** Only meaningful for an open session today. */
    live: isToday && sessionOpen ? shapePing(last) : null,
    isStale:
      isToday && sessionOpen
        ? !last || Date.now() - new Date(last.recordedAt).getTime() > staleAfterMs
        : false,
    trail: pings.map(shapePing),
    distanceMeters: totalDistance(pings),
    retentionDays: Number(config['tracking.retention_days']),
  };
}

/** Great-circle distance between consecutive points, in metres. */
function totalDistance(pings) {
  if (pings.length < 2) return 0;
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  let total = 0;

  for (let i = 1; i < pings.length; i += 1) {
    const a = pings[i - 1];
    const b = pings[i];
    const dLat = rad(Number(b.latitude) - Number(a.latitude));
    const dLon = rad(Number(b.longitude) - Number(a.longitude));
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(rad(Number(a.latitude))) * Math.cos(rad(Number(b.latitude))) * Math.sin(dLon / 2) ** 2;
    total += 2 * R * Math.asin(Math.sqrt(h));
  }
  return Math.round(total);
}

/**
 * Deletes trails older than the retention window.
 *
 * Location history is the most sensitive thing this system holds, and the DPDP
 * Act expects it to be kept only as long as the stated purpose needs. Called
 * from the scheduler; safe to run repeatedly.
 */
async function purgeExpired() {
  const config = await loadConfig();
  const days = Number(config['tracking.retention_days']);
  if (!Number.isFinite(days) || days <= 0) return { deleted: 0 };

  const cutoff = new Date(Date.now() - days * 86_400_000);
  const { count } = await prisma.locationPing.deleteMany({
    where: { recordedAt: { lt: cutoff } },
  });
  return { deleted: count, cutoff };
}

module.exports = {
  recordPings,
  getSelfStatus,
  getLiveBoard,
  getEmployeeTrail,
  purgeExpired,
  totalDistance,
};
