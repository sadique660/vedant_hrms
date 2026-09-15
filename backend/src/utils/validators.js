'use strict';

const { z } = require('zod');

/* Shared Zod fragments, so field rules stay identical across modules. */

const uuid = z.string().uuid('Must be a valid id');

/** Route params are always strings; this validates the common `:id` case. */
const idParam = z.object({ id: uuid });

const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(191);

/** E.164-ish: optional +, 7-15 digits, spaces and dashes tolerated. */
const phone = z
  .string()
  .trim()
  .regex(/^\+?[\d\s-]{7,20}$/, 'Enter a valid phone number')
  .transform((value) => value.replace(/\s+/g, ' '));

/** Accepts "YYYY-MM-DD" or an ISO datetime, always yields UTC midnight. */
const dateOnly = z
  .union([z.string(), z.date()])
  .transform((value, ctx) => {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid date' });
      return z.NEVER;
    }
    return new Date(`${date.toISOString().slice(0, 10)}T00:00:00.000Z`);
  });

const money = z.coerce
  .number({ invalid_type_error: 'Must be a number' })
  .nonnegative('Cannot be negative')
  .max(999999999.99, 'Value is too large');

const latitude = z.coerce.number().min(-90).max(90);
const longitude = z.coerce.number().min(-180).max(180);

/** India-specific identifiers. Kept lenient — HR often backfills these later. */
const panNumber = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'PAN must look like ABCDE1234F');

const aadhaarNumber = z
  .string()
  .trim()
  .regex(/^\d{12}$/, 'Aadhaar must be 12 digits');

const ifscCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'IFSC must look like HDFC0000123');

/**
 * Turns "" and null into undefined, so an untouched optional form field isn't
 * a value.
 *
 * The blanking happens BEFORE the inner schema runs, which matters for coercing
 * schemas: a union would hand "" to `z.coerce.number()` first, and that parses
 * it as 0 — a candidate who skipped "notice period" would arrive on record as
 * an immediate joiner. Multipart form posts make this routine, since every
 * untouched text field arrives as "".
 */
const optional = (schema) =>
  z.preprocess((value) => (value === '' || value === null ? undefined : value), schema.optional());

/**
 * Optional, and explicitly clearable.
 *
 * `optional` folds "" and null into undefined, which reads as "not provided" —
 * right for a create, and wrong for an edit, where erasing a field is a
 * deliberate instruction. It made a middle name impossible to remove once set:
 * the empty box arrived looking exactly like a field nobody touched.
 *
 * Here an empty string or null means null — clear it — while undefined still
 * means leave it alone.
 */
const clearable = (schema) =>
  z.preprocess((value) => (value === '' ? null : value), schema.nullable().optional());

/** Standard list query: ?page=&limit=&sortBy=&sortOrder=&search= */
const listQuery = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
  search: z.string().trim().max(120).optional(),
});

module.exports = {
  uuid,
  idParam,
  email,
  phone,
  dateOnly,
  money,
  latitude,
  longitude,
  panNumber,
  aadhaarNumber,
  ifscCode,
  optional,
  clearable,
  listQuery,
};
