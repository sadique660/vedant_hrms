'use strict';

const { z } = require('zod');
const { dateOnly, optional, uuid } = require('../../utils/validators');

const HOLIDAY_TYPES = ['PUBLIC', 'RESTRICTED', 'COMPANY', 'WEEK_OFF'];

const holidayBase = {
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(160),
  date: dateOnly,
  type: z.enum(HOLIDAY_TYPES).optional().default('PUBLIC'),
  description: optional(z.string().trim().max(2000)),
  isPaid: z.boolean().optional().default(true),
  /** Optional holidays are opt-in; they do not close the office. */
  isOptional: z.boolean().optional().default(false),
  /** Null means the holiday applies to every office. */
  officeLocationId: optional(uuid),
};

const createHolidaySchema = z.object(holidayBase);

const updateHolidaySchema = z
  .object(holidayBase)
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

const listHolidaysSchema = z.object({
  year: optional(z.coerce.number().int().min(2000).max(2100)),
  officeLocationId: optional(uuid),
  type: optional(z.enum(HOLIDAY_TYPES)),
  from: optional(dateOnly),
  to: optional(dateOnly),
});

/** Range the calendar grid renders. */
const calendarSchema = z
  .object({
    from: dateOnly,
    to: dateOnly,
    departmentId: optional(uuid),
  })
  .refine((data) => data.to >= data.from, {
    message: 'End date cannot be before the start date',
    path: ['to'],
  })
  .refine(
    // A full year is the largest useful window; anything more is a mistake.
    (data) => (data.to - data.from) / 86400000 <= 400,
    { message: 'Range cannot exceed 400 days', path: ['to'] }
  );

/** Pasting a whole year's list in one go. */
const bulkCreateSchema = z.object({
  officeLocationId: optional(uuid),
  holidays: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(160),
        date: dateOnly,
        type: z.enum(HOLIDAY_TYPES).optional().default('PUBLIC'),
        isOptional: z.boolean().optional().default(false),
      })
    )
    .min(1, 'Provide at least one holiday')
    .max(100, 'At most 100 holidays at a time'),
  /** Overwrite an existing holiday on the same date instead of skipping it. */
  replaceExisting: z.boolean().optional().default(false),
});

module.exports = {
  createHolidaySchema,
  updateHolidaySchema,
  listHolidaysSchema,
  calendarSchema,
  bulkCreateSchema,
  HOLIDAY_TYPES,
};
