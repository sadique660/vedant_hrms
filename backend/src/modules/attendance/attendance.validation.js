'use strict';

const { z } = require('zod');
const {
  latitude,
  longitude,
  dateOnly,
  optional,
  listQuery,
  uuid,
} = require('../../utils/validators');

const ATTENDANCE_STATUSES = [
  'PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'ON_LEAVE',
  'HOLIDAY', 'WEEK_OFF', 'WORK_FROM_HOME',
];

/**
 * GPS payload sent by the mobile app.
 *
 * `latitude`/`longitude` are optional so the API can distinguish "GPS is off /
 * permission denied" (rejected with GPS_UNAVAILABLE) from "coordinates are
 * present but outside the fence" (rejected with OUTSIDE_GEOFENCE). Validating
 * them as required would collapse those two cases into a generic 400.
 */
const gpsPayload = {
  latitude: optional(latitude),
  longitude: optional(longitude),
  /** Device's own horizontal-accuracy estimate, in metres. */
  accuracy: optional(z.coerce.number().nonnegative().max(100000)),
  /** True when the OS reports a mock-location provider. */
  isMockLocation: z.boolean().optional().default(false),
  address: optional(z.string().trim().max(500)),
  selfieUrl: optional(z.string().trim().max(512)),

  deviceId: optional(z.string().trim().max(191)),
  deviceModel: optional(z.string().trim().max(160)),
  osVersion: optional(z.string().trim().max(80)),
  appVersion: optional(z.string().trim().max(40)),
};

const checkInSchema = z.object({
  ...gpsPayload,
  /** Set by the app when the employee is on an approved work-from-home day. */
  isWorkFromHome: z.boolean().optional().default(false),
  remarks: optional(z.string().trim().max(500)),
});

const checkOutSchema = z.object({
  ...gpsPayload,
  remarks: optional(z.string().trim().max(500)),
});

const historyQuery = listQuery.extend({
  from: optional(dateOnly),
  to: optional(dateOnly),
  status: optional(z.enum(ATTENDANCE_STATUSES)),
});

/**
 * Admin view: everyone's attendance for a single day.
 *
 * `status` accepts a comma-separated list so the UI can filter on a *group*
 * rather than one literal status — "present" has to include LATE, HALF_DAY and
 * WORK_FROM_HOME, or a late employee vanishes from the present filter.
 */
const dailyQuery = z.object({
  date: optional(dateOnly),
  departmentId: optional(uuid),
  status: optional(
    z
      .string()
      .transform((value) => value.split(',').map((part) => part.trim()).filter(Boolean))
      .superRefine((values, ctx) => {
        for (const value of values) {
          if (!ATTENDANCE_STATUSES.includes(value)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Unknown attendance status: ${value}`,
            });
          }
        }
      })
  ),
  search: optional(z.string().trim().max(120)),
});

const regularizationSchema = z
  .object({
    date: dateOnly,
    requestedCheckIn: optional(z.coerce.date()),
    requestedCheckOut: optional(z.coerce.date()),
    requestedStatus: optional(z.enum(ATTENDANCE_STATUSES)),
    reason: z.string().trim().min(10, 'Give at least 10 characters of context').max(1000),
  })
  .refine(
    (data) => data.requestedCheckIn || data.requestedCheckOut || data.requestedStatus,
    { message: 'Request a check-in time, a check-out time, or a status change' }
  )
  .refine(
    (data) =>
      !data.requestedCheckIn ||
      !data.requestedCheckOut ||
      data.requestedCheckOut > data.requestedCheckIn,
    { message: 'Check-out must be after check-in', path: ['requestedCheckOut'] }
  );

const reviewSchema = z.object({
  reviewNote: optional(z.string().trim().max(1000)),
});

/** Admin manual entry — used for corrections and bulk backfill. */
const manualEntrySchema = z
  .object({
    employeeId: uuid,
    date: dateOnly,
    status: z.enum(ATTENDANCE_STATUSES),
    checkInAt: optional(z.coerce.date()),
    checkOutAt: optional(z.coerce.date()),
    remarks: optional(z.string().trim().max(500)),
  })
  .refine(
    (data) => !data.checkInAt || !data.checkOutAt || data.checkOutAt > data.checkInAt,
    { message: 'Check-out must be after check-in', path: ['checkOutAt'] }
  );

module.exports = {
  checkInSchema,
  checkOutSchema,
  historyQuery,
  dailyQuery,
  regularizationSchema,
  reviewSchema,
  manualEntrySchema,
  ATTENDANCE_STATUSES,
};
