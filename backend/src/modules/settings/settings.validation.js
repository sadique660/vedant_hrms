'use strict';

const { z } = require('zod');
const { latitude, longitude, optional, uuid } = require('../../utils/validators');

/** "HH:mm", 24-hour. */
const timeOfDay = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:mm, e.g. 09:30');

/**
 * Bulk settings update: { "payroll.overtime_enabled": false, ... }
 *
 * Values arrive as their natural JSON type and are coerced to the string the
 * column stores, according to each key's declared valueType.
 */
const updateSettingsSchema = z
  .record(z.string().min(1).max(120), z.union([z.string(), z.number(), z.boolean(), z.null()]))
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one setting to update',
  });

/**
 * Office configuration.
 *
 * `weekOffDays` is the list of weekdays that are NOT worked — 0 = Sunday,
 * 6 = Saturday. Mon–Fri is [0, 6]; Mon–Sat is [0].
 */
const updateOfficeSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    addressLine1: optional(z.string().trim().max(255)),
    addressLine2: optional(z.string().trim().max(255)),
    city: optional(z.string().trim().max(120)),
    state: optional(z.string().trim().max(120)),
    country: optional(z.string().trim().max(120)),
    postalCode: optional(z.string().trim().max(20)),

    latitude: latitude.optional(),
    longitude: longitude.optional(),
    radiusMeters: z.coerce.number().int().min(10, 'A radius under 10m is unusable').max(5000).optional(),

    shiftStart: timeOfDay.optional(),
    shiftEnd: timeOfDay.optional(),
    graceMinutes: z.coerce.number().int().min(0).max(240).optional(),
    fullDayMinutes: z.coerce.number().int().min(60).max(1440).optional(),
    halfDayMinutes: z.coerce.number().int().min(30).max(1440).optional(),

    timezone: z.string().trim().max(64).optional(),
    weekOffDays: z
      .array(z.coerce.number().int().min(0).max(6))
      .max(7)
      .optional()
      // Duplicates would double-count a day in the week-off check.
      .transform((days) => (days ? [...new Set(days)].sort((a, b) => a - b) : days)),

    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  })
  .refine(
    (data) =>
      data.halfDayMinutes === undefined ||
      data.fullDayMinutes === undefined ||
      data.halfDayMinutes < data.fullDayMinutes,
    { message: 'Half-day minutes must be less than full-day minutes', path: ['halfDayMinutes'] }
  )
  .refine(
    // Overnight shifts are not modelled — attendance assumes one calendar day.
    (data) =>
      data.shiftStart === undefined ||
      data.shiftEnd === undefined ||
      data.shiftEnd > data.shiftStart,
    { message: 'Shift end must be after shift start', path: ['shiftEnd'] }
  )
  .refine((data) => !data.weekOffDays || data.weekOffDays.length < 7, {
    message: 'At least one day must be a working day',
    path: ['weekOffDays'],
  });

const officeIdParam = z.object({ id: uuid });

module.exports = { updateSettingsSchema, updateOfficeSchema, officeIdParam, timeOfDay };
