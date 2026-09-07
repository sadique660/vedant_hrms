'use strict';

const { z } = require('zod');
const { optional, dateOnly } = require('../../utils/validators');

/**
 * One position from a handset.
 *
 * Latitude and longitude are required; everything else is best-effort, because
 * a phone will happily return a fix with no speed, no heading and no battery
 * reading. Rejecting those would throw away the only thing that matters.
 */
const pingSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  accuracy: optional(z.coerce.number().min(0).max(100000)),
  speed: optional(z.coerce.number().min(-1).max(1000)),
  heading: optional(z.coerce.number().min(-1).max(360)),
  batteryPercent: optional(z.coerce.number().int().min(0).max(100)),
  isMockLocation: optional(z.coerce.boolean()),
  /** When the handset fixed the position, not when it was sent. */
  recordedAt: z.coerce.date(),
});

/**
 * A batch. Capped at 240 - twenty hours of five-minute pings - so a device with
 * a wrong clock or a runaway loop cannot post an unbounded payload.
 */
const recordPingsSchema = z.object({
  pings: z.array(pingSchema).min(1).max(240),
});

const trailQuery = z.object({
  date: optional(dateOnly),
});

module.exports = { pingSchema, recordPingsSchema, trailQuery };
