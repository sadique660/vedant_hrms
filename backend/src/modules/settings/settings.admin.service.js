'use strict';

const { prisma } = require('../../config/prisma');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const settingsService = require('../../services/settings.service');
const auditService = require('../../services/audit.service');

/** Human labels for the tab strip, in display order. */
const CATEGORY_META = {
  company: { label: 'Company', order: 1, description: 'Details shown on payslips and emails.' },
  attendance: {
    label: 'Attendance',
    order: 2,
    description: 'How check-in is verified and when an arrival counts as late.',
  },
  leave: {
    label: 'Leave',
    order: 3,
    description:
      'Which leave types employees may apply for, and how many days a month the company pays for.',
  },
  payroll: {
    label: 'Payroll',
    order: 4,
    description: 'Deduction rules and statutory amounts applied when payroll runs.',
  },
  employee: { label: 'Employees', order: 5, description: 'Defaults applied to new employees.' },
  notification: {
    label: 'Notifications',
    order: 6,
    description: 'Which events also send an email.',
  },
};

/** Settings grouped into the tabs the UI renders. */
async function listGrouped() {
  const rows = await prisma.setting.findMany({
    orderBy: [{ category: 'asc' }, { key: 'asc' }],
    include: { updatedBy: { select: { id: true, email: true } } },
  });

  const groups = new Map();

  for (const row of rows) {
    if (!groups.has(row.category)) {
      const meta = CATEGORY_META[row.category] || {
        label: row.category,
        order: 99,
        description: null,
      };
      groups.set(row.category, { category: row.category, ...meta, settings: [] });
    }

    groups.get(row.category).settings.push({
      key: row.key,
      label: row.label,
      description: row.description,
      valueType: row.valueType,
      // Typed for the client so a checkbox gets a boolean, not the string "true".
      value: settingsService.coerce(row.value, row.valueType),
      isEditable: row.isEditable,
      isPublic: row.isPublic,
      updatedAt: row.updatedAt,
      updatedBy: row.updatedBy ? row.updatedBy.email : null,
    });
  }

  return [...groups.values()].sort((a, b) => a.order - b.order);
}

/** Rejects a value that doesn't match the key's declared type. */
function serialise(value, valueType, key) {
  if (value === null || value === undefined) return '';

  switch (valueType) {
    case 'NUMBER': {
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) {
        throw ApiError.badRequest(`${key} must be a number, received "${value}"`);
      }
      return String(parsed);
    }
    case 'BOOLEAN': {
      if (typeof value === 'boolean') return String(value);
      const text = String(value).toLowerCase();
      if (!['true', 'false', '1', '0', 'yes', 'no'].includes(text)) {
        throw ApiError.badRequest(`${key} must be true or false, received "${value}"`);
      }
      return String(['true', '1', 'yes'].includes(text));
    }
    case 'JSON':
      try {
        return typeof value === 'string' ? JSON.stringify(JSON.parse(value)) : JSON.stringify(value);
      } catch {
        throw ApiError.badRequest(`${key} must be valid JSON`);
      }
    case 'DATE': {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) {
        throw ApiError.badRequest(`${key} must be a valid date`);
      }
      return date.toISOString();
    }
    default:
      return String(value);
  }
}

/**
 * Applies a batch of settings in one transaction — a half-applied batch would
 * leave the system in a state the admin never asked for.
 */
async function updateMany(payload, req) {
  const keys = Object.keys(payload);

  const rows = await prisma.setting.findMany({ where: { key: { in: keys } } });
  const byKey = new Map(rows.map((row) => [row.key, row]));

  const unknown = keys.filter((key) => !byKey.has(key));
  if (unknown.length > 0) {
    throw ApiError.badRequest(`Unknown setting(s): ${unknown.join(', ')}`);
  }

  const locked = keys.filter((key) => !byKey.get(key).isEditable);
  if (locked.length > 0) {
    throw ApiError.forbidden(`These settings cannot be changed: ${locked.join(', ')}`);
  }

  // Validate every value before writing any of them.
  const writes = keys.map((key) => {
    const row = byKey.get(key);
    return { key, previous: row.value, next: serialise(payload[key], row.valueType, key) };
  });

  const changed = writes.filter((write) => write.previous !== write.next);
  if (changed.length === 0) return { updated: 0, changes: [] };

  await prisma.$transaction(
    changed.map((write) =>
      prisma.setting.update({
        where: { key: write.key },
        data: { value: write.next, updatedById: req.user.id },
      })
    )
  );

  // The service caches settings for 30s; drop it so changes take effect now.
  settingsService.invalidate();

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'Setting',
    description: `Updated ${changed.length} setting(s): ${changed.map((c) => c.key).join(', ')}`,
    oldValues: Object.fromEntries(changed.map((c) => [c.key, c.previous])),
    newValues: Object.fromEntries(changed.map((c) => [c.key, c.next])),
  });

  logger.info(`Settings updated: ${changed.map((c) => c.key).join(', ')}`);

  return {
    updated: changed.length,
    changes: changed.map((c) => ({ key: c.key, from: c.previous, to: c.next })),
  };
}

/* --- Office locations ------------------------------------------------------ */

function shapeOffice(office) {
  return {
    ...office,
    latitude: Number(office.latitude),
    longitude: Number(office.longitude),
    employeeCount: office._count ? office._count.employees : undefined,
  };
}

async function listOffices() {
  const offices = await prisma.officeLocation.findMany({
    orderBy: { name: 'asc' },
    include: { _count: { select: { employees: { where: { deletedAt: null } } } } },
  });
  return offices.map(shapeOffice);
}

async function updateOffice(id, payload, req) {
  const before = await prisma.officeLocation.findUnique({ where: { id } });
  if (!before) throw ApiError.notFound('Office location not found');

  const after = await prisma.officeLocation.update({
    where: { id },
    data: payload,
    include: { _count: { select: { employees: { where: { deletedAt: null } } } } },
  });

  await auditService.recordUpdate({
    req,
    entityType: 'OfficeLocation',
    entityId: id,
    description: `Updated office "${after.name}"`,
    before,
    after,
  });

  /**
   * Shift times, week-offs and the geofence feed attendance calculations, but
   * only from now on. Attendance rows already written keep the status they were
   * given — this never rewrites history.
   */
  const affectsAttendance = [
    'shiftStart',
    'shiftEnd',
    'graceMinutes',
    'fullDayMinutes',
    'halfDayMinutes',
    'weekOffDays',
    'latitude',
    'longitude',
    'radiusMeters',
  ].some((field) => payload[field] !== undefined);

  return { office: shapeOffice(after), affectsAttendance };
}

module.exports = { listGrouped, updateMany, listOffices, updateOffice, CATEGORY_META };
