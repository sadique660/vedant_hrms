'use strict';

const { prisma } = require('../config/prisma');
const env = require('../config/env');
const logger = require('../utils/logger');

/**
 * Turns coordinates into street addresses, for the location trail.
 *
 * Three constraints shape this, and they all push the same way:
 *
 *   1. It must never be load-bearing. Coordinates are the record; the address
 *      is a convenience laid on top. Every failure path here returns null and
 *      the trail carries on exactly as it did before.
 *   2. It must be cheap. A field employee reports roughly a hundred positions a
 *      shift and stands still for most of them, so the same question would be
 *      asked over and over. Rounded-coordinate caching collapses a stationary
 *      hour into one lookup.
 *   3. It must not block a phone. Pings are geocoded after the response has
 *      gone back to the handset, never in front of it - a punch or a batch
 *      upload must not wait on a third party.
 */

/**
 * Four decimal places is about 11 metres at the equator, comfortably inside the
 * accuracy of a phone GPS fix. Two positions that round to the same key are, as
 * far as anyone reading a trail is concerned, the same place.
 */
const CACHE_PRECISION = 4;

/** Ceiling on lookups triggered by one request, so a long trail cannot fan out. */
const MAX_LOOKUPS_PER_BATCH = 25;

const cacheKey = (lat, lon) =>
  `${Number(lat).toFixed(CACHE_PRECISION)},${Number(lon).toFixed(CACHE_PRECISION)}`;

function isConfigured() {
  return Boolean(env.geocoding.url);
}

/**
 * Asks the provider. Nominatim's response shape, which LocationIQ and a
 * self-hosted Nominatim both speak - `display_name` is the full address.
 *
 * Returns undefined for "ask again later" (network, rate limit, provider down)
 * and null for "there is genuinely nothing here". Only the latter is cached;
 * caching a timeout would poison the entry permanently.
 */
async function askProvider(latitude, longitude) {
  const url = env.geocoding.url
    .replace('{lat}', String(latitude))
    .replace('{lon}', String(longitude))
    .replace('{key}', env.geocoding.key || '');

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.geocoding.timeoutMs);

    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        // Nominatim's usage policy requires an identifying User-Agent, and
        // returns 403 to clients that omit one.
        'User-Agent': `${env.appName}/1.0 (${env.appUrl})`,
        Accept: 'application/json',
      },
    }).finally(() => clearTimeout(timer));

    if (response.status === 429 || response.status >= 500) return undefined;
    if (!response.ok) {
      logger.warn(`Geocoding refused (${response.status}) for ${latitude},${longitude}`);
      return undefined;
    }

    const body = await response.json();
    const address = body && typeof body.display_name === 'string' ? body.display_name : null;
    return address && address.trim() ? address.trim() : null;
  } catch (error) {
    // Aborts, DNS failures, malformed JSON - all "ask again later".
    logger.warn(`Geocoding failed :: ${error.message}`);
    return undefined;
  }
}

/**
 * One address, from cache where possible.
 *
 * Returns undefined when it could not be determined this time, which the caller
 * should treat as "leave it blank and try again another day" rather than "there
 * is no address here".
 */
async function lookup(latitude, longitude) {
  if (!isConfigured()) return undefined;

  const id = cacheKey(latitude, longitude);

  const cached = await prisma.geocodeCache.findUnique({ where: { id } });
  if (cached) return cached.address;

  const address = await askProvider(latitude, longitude);
  if (address === undefined) return undefined;

  // upsert, not create: two trails opening at once can race on the same key.
  await prisma.geocodeCache
    .upsert({
      where: { id },
      create: { id, latitude, longitude, address },
      update: { address },
    })
    .catch(() => {});

  return address;
}

/**
 * Fills in addresses for pings that do not have one yet.
 *
 * Deliberately not awaited by request handlers. Positions are grouped by their
 * rounded key first, so a hundred pings from one parked car cost one lookup and
 * update all hundred rows.
 */
async function fillAddresses(pings) {
  if (!isConfigured() || !Array.isArray(pings) || pings.length === 0) return 0;

  const missing = pings.filter((p) => !p.address);
  if (missing.length === 0) return 0;

  /** key -> the rows sharing it */
  const groups = new Map();
  for (const ping of missing) {
    const key = cacheKey(ping.latitude, ping.longitude);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(ping);
  }

  let filled = 0;
  let budget = MAX_LOOKUPS_PER_BATCH;

  for (const [, rows] of groups) {
    if (budget <= 0) break;
    budget -= 1;

    const address = await lookup(rows[0].latitude, rows[0].longitude);
    if (address === undefined || address === null) continue;

    await prisma.locationPing
      .updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { address } })
      .catch(() => {});
    filled += rows.length;
  }

  return filled;
}

/**
 * Fire-and-forget wrapper.
 *
 * Geocoding a batch takes as long as the provider takes, and nothing waiting on
 * an HTTP response should care. Failures are logged, never thrown - this runs
 * with no one listening.
 */
function fillAddressesInBackground(pings) {
  if (!isConfigured()) return;
  setImmediate(() => {
    fillAddresses(pings).catch((error) =>
      logger.warn(`Address backfill failed :: ${error.message}`),
    );
  });
}

module.exports = {
  isConfigured,
  lookup,
  fillAddresses,
  fillAddressesInBackground,
  cacheKey,
  CACHE_PRECISION,
};
