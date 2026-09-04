'use strict';

const { prisma } = require('../config/prisma');
const logger = require('../utils/logger');

/**
 * Settings are read on nearly every attendance punch, so they're cached in
 * process. The TTL is short enough that an admin's change takes effect quickly
 * without a restart, and `invalidate()` makes it immediate for this instance.
 *
 * Note: with multiple API instances, a change propagates within the TTL rather
 * than instantly. Move to Redis pub/sub if that ever matters.
 */
const CACHE_TTL_MS = 30_000;

let cache = null;
let cachedAt = 0;

function coerce(value, valueType) {
  switch (valueType) {
    case 'NUMBER': {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : 0;
    }
    case 'BOOLEAN':
      return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
    case 'JSON':
      try {
        return JSON.parse(value);
      } catch {
        logger.warn(`Setting value is not valid JSON: ${String(value).slice(0, 80)}`);
        return null;
      }
    case 'DATE':
      return new Date(value);
    default:
      return value;
  }
}

async function loadAll(force = false) {
  const isStale = Date.now() - cachedAt > CACHE_TTL_MS;
  if (cache && !isStale && !force) return cache;

  const rows = await prisma.setting.findMany();
  cache = Object.fromEntries(rows.map((row) => [row.key, coerce(row.value, row.valueType)]));
  cachedAt = Date.now();
  return cache;
}

async function get(key, fallback = undefined) {
  const all = await loadAll();
  return all[key] !== undefined ? all[key] : fallback;
}

/** Reads several keys at once, so a request makes one cache hit rather than N. */
async function getMany(keysWithFallbacks) {
  const all = await loadAll();
  return Object.fromEntries(
    Object.entries(keysWithFallbacks).map(([key, fallback]) => [
      key,
      all[key] !== undefined ? all[key] : fallback,
    ])
  );
}

function invalidate() {
  cache = null;
  cachedAt = 0;
}

async function set(key, value, updatedById) {
  const existing = await prisma.setting.findUnique({ where: { key } });
  if (!existing) throw new Error(`Unknown setting: ${key}`);
  if (!existing.isEditable) throw new Error(`Setting ${key} is not editable`);

  const updated = await prisma.setting.update({
    where: { key },
    data: { value: String(value), updatedById },
  });

  invalidate();
  return updated;
}

module.exports = { get, getMany, set, loadAll, invalidate, coerce };
