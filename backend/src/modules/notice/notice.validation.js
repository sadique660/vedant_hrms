'use strict';

const { z } = require('zod');
const { optional, listQuery, uuid } = require('../../utils/validators');

const AUDIENCES = ['EVERYONE', 'DEPARTMENT', 'SPECIFIC_EMPLOYEES'];
const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
const STATUSES = ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'];

const baseNotice = {
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(220),
  content: z.string().trim().min(10, 'Write at least 10 characters').max(20000),
  summary: optional(z.string().trim().max(500)),
  priority: z.enum(PRIORITIES).optional().default('NORMAL'),
  isPinned: z.boolean().optional().default(false),
  attachmentUrl: optional(z.string().trim().url('Must be a valid URL').max(512)),
  publishAt: optional(z.coerce.date()),
  expiresAt: optional(z.coerce.date()),
};

/**
 * Audience is a discriminated shape: DEPARTMENT needs a departmentId,
 * SPECIFIC_EMPLOYEES needs a non-empty employeeIds list, and EVERYONE needs
 * neither. Enforcing it here means the service never has to second-guess it.
 */
const audienceRefinements = (schema) =>
  schema
    .refine(
      (data) => data.audience !== 'DEPARTMENT' || Boolean(data.departmentId),
      { message: 'Choose a department for a department-wide notice', path: ['departmentId'] }
    )
    .refine(
      (data) =>
        data.audience !== 'SPECIFIC_EMPLOYEES' ||
        (Array.isArray(data.employeeIds) && data.employeeIds.length > 0),
      { message: 'Select at least one employee', path: ['employeeIds'] }
    )
    .refine(
      (data) => !data.expiresAt || !data.publishAt || data.expiresAt > data.publishAt,
      { message: 'Expiry must be after the publish date', path: ['expiresAt'] }
    );

const createNoticeSchema = audienceRefinements(
  z.object({
    ...baseNotice,
    audience: z.enum(AUDIENCES).optional().default('EVERYONE'),
    departmentId: optional(uuid),
    employeeIds: z.array(uuid).optional(),
    /**
     * DRAFT keeps it invisible. PUBLISHED goes out immediately unless publishAt
     * is in the future, in which case the service downgrades it to SCHEDULED.
     */
    status: z.enum(['DRAFT', 'PUBLISHED', 'SCHEDULED']).optional().default('DRAFT'),
  })
);

const updateNoticeSchema = audienceRefinements(
  z.object({
    ...baseNotice,
    title: baseNotice.title.optional(),
    content: baseNotice.content.optional(),
    audience: z.enum(AUDIENCES).optional(),
    departmentId: optional(uuid),
    employeeIds: z.array(uuid).optional(),
    status: z.enum(STATUSES).optional(),
  }).partial()
).refine((data) => Object.keys(data).length > 0, {
  message: 'Provide at least one field to update',
});

const listNoticesSchema = listQuery.extend({
  status: optional(z.enum(STATUSES)),
  priority: optional(z.enum(PRIORITIES)),
  audience: optional(z.enum(AUDIENCES)),
  departmentId: optional(uuid),
  /** Admin-only: include drafts, scheduled and archived notices. */
  scope: optional(z.enum(['mine', 'all'])),
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

module.exports = {
  createNoticeSchema,
  updateNoticeSchema,
  listNoticesSchema,
  AUDIENCES,
  PRIORITIES,
  STATUSES,
};
