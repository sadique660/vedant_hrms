'use strict';

const { z } = require('zod');
const { dateOnly, optional, listQuery, uuid } = require('../../utils/validators');

const LEAVE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];
const DAY_PARTS = ['FULL_DAY', 'FIRST_HALF', 'SECOND_HALF'];

const applySchema = z
  .object({
    /*
     * Optional: an employee asks for days off, not for a category. One is still
     * accepted so an older app keeps working, and the server fills in the
     * single internal type when it is absent.
     */
    leaveTypeId: optional(uuid),
    startDate: dateOnly,
    endDate: dateOnly,
    dayPart: z.enum(DAY_PARTS).optional().default('FULL_DAY'),
    reason: z
      .string()
      .trim()
      .min(10, 'Give at least 10 characters of context')
      .max(1000),
    contactDuringLeave: optional(z.string().trim().max(24)),
    attachmentUrl: optional(z.string().trim().url('Must be a valid URL').max(512)),
  })
  .refine((data) => data.endDate >= data.startDate, {
    message: 'End date cannot be before the start date',
    path: ['endDate'],
  })
  .refine(
    // A half-day only makes sense on a single date.
    (data) => data.dayPart === 'FULL_DAY' || data.startDate.getTime() === data.endDate.getTime(),
    { message: 'A half day must start and end on the same date', path: ['dayPart'] }
  );

const reviewSchema = z.object({
  reviewNote: optional(z.string().trim().max(1000)),
});

const rejectSchema = z.object({
  reviewNote: z
    .string()
    .trim()
    .min(5, 'Give a reason so the employee knows why')
    .max(1000),
});

const cancelSchema = z.object({
  cancelReason: optional(z.string().trim().max(1000)),
});

const listSchema = listQuery.extend({
  status: optional(z.enum(LEAVE_STATUSES)),
  leaveTypeId: optional(uuid),
  employeeId: optional(uuid),
  departmentId: optional(uuid),
  from: optional(dateOnly),
  to: optional(dateOnly),
  /** Admins may request the org-wide queue; employees always see their own. */
  scope: optional(z.enum(['mine', 'all'])),
});

const calendarSchema = z.object({
  from: dateOnly,
  to: dateOnly,
  departmentId: optional(uuid),
});

/* --- Leave types (admin) -------------------------------------------------- */

const leaveTypeSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(1).max(24).toUpperCase(),
  annualQuota: z.coerce.number().nonnegative().max(400).optional().default(0),
  accrualType: z.enum(['MONTHLY', 'YEARLY', 'NONE']).optional().default('YEARLY'),
  isPaid: z.boolean().optional().default(true),
  allowCarryForward: z.boolean().optional().default(false),
  maxCarryForward: z.coerce.number().nonnegative().max(400).optional().default(0),
  allowHalfDay: z.boolean().optional().default(true),
  maxNegativeBalance: z.coerce.number().nonnegative().max(400).optional().default(0),
  minNoticeDays: z.coerce.number().int().nonnegative().max(365).optional().default(0),
  maxConsecutiveDays: optional(z.coerce.number().int().positive().max(400)),
  requiresDocument: z.boolean().optional().default(false),
  applicableGender: optional(z.enum(['MALE', 'FEMALE', 'OTHER'])),
  minServiceMonths: z.coerce.number().int().nonnegative().max(240).optional().default(0),
  excludeHolidays: z.boolean().optional().default(true),
  colorHex: optional(z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #16a34a')),
  isActive: z.boolean().optional().default(true),
  description: optional(z.string().trim().max(2000)),
});

const leaveTypeUpdateSchema = leaveTypeSchema
  .partial()
  /*
   * Not a column: the route uses it to let an admin disable the last enabled
   * type on purpose. Declared here because unknown keys are stripped before the
   * route sees the body, so an undeclared flag could never arrive.
   */
  .extend({ confirmCloseLeave: z.boolean().optional() })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

/** Manual balance adjustment — comp-off credit, correction, encashment. */
const adjustBalanceSchema = z.object({
  employeeId: uuid,
  leaveTypeId: uuid,
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  /** Positive credits, negative debits. */
  days: z.coerce.number().refine((value) => value !== 0, 'Adjustment cannot be zero'),
  reason: z.string().trim().min(5, 'Give a reason for the adjustment').max(500),
});

module.exports = {
  applySchema,
  reviewSchema,
  rejectSchema,
  cancelSchema,
  listSchema,
  calendarSchema,
  leaveTypeSchema,
  leaveTypeUpdateSchema,
  adjustBalanceSchema,
  LEAVE_STATUSES,
  DAY_PARTS,
};
