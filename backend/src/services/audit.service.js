'use strict';

const { prisma } = require('../config/prisma');
const logger = require('../utils/logger');
const { AUDIT_REDACTED_FIELDS } = require('../config/constants');

/** Replaces sensitive values with "[REDACTED]" before they reach the log table. */
function redact(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  if (Array.isArray(payload)) return payload.map(redact);

  return Object.fromEntries(
    Object.entries(payload).map(([key, value]) => {
      if (AUDIT_REDACTED_FIELDS.includes(key)) return [key, '[REDACTED]'];
      if (value && typeof value === 'object' && !(value instanceof Date)) return [key, redact(value)];
      return [key, value];
    })
  );
}

/** Keeps only the fields that actually changed, so diffs stay readable. */
function diff(before, after) {
  if (!before || !after) return { oldValues: redact(before), newValues: redact(after) };

  const oldValues = {};
  const newValues = {};

  for (const key of Object.keys(after)) {
    const a = before[key];
    const b = after[key];
    const changed =
      a instanceof Date || b instanceof Date
        ? new Date(a).getTime() !== new Date(b).getTime()
        : JSON.stringify(a) !== JSON.stringify(b);

    if (changed) {
      oldValues[key] = a === undefined ? null : a;
      newValues[key] = b;
    }
  }

  if (Object.keys(newValues).length === 0) return null;
  return { oldValues: redact(oldValues), newValues: redact(newValues) };
}

/**
 * Writes an audit row. Never throws — an audit failure must not roll back or
 * fail the business operation that triggered it.
 */
async function record({
  req,
  user,
  action,
  entityType,
  entityId,
  description,
  oldValues,
  newValues,
}) {
  try {
    const actor = user || (req && req.user) || null;

    await prisma.auditLog.create({
      data: {
        userId: actor ? actor.id : null,
        actorEmail: actor ? actor.email : null,
        actorRole: actor ? actor.role : null,
        action,
        entityType,
        entityId: entityId ? String(entityId) : null,
        description,
        oldValues: oldValues ? redact(oldValues) : undefined,
        newValues: newValues ? redact(newValues) : undefined,
        ipAddress: req ? req.ip : null,
        userAgent: req ? String(req.headers['user-agent'] || '').slice(0, 512) : null,
      },
    });
  } catch (error) {
    logger.error(`Failed to write audit log for ${entityType}:${entityId} :: ${error.message}`);
  }
}

/** Convenience wrapper that records only when something actually changed. */
async function recordUpdate({ req, entityType, entityId, description, before, after }) {
  const changes = diff(before, after);
  if (!changes) return;
  await record({ req, action: 'UPDATE', entityType, entityId, description, ...changes });
}

module.exports = { record, recordUpdate, redact, diff };
