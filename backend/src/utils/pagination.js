'use strict';

const MAX_LIMIT = 100;

/**
 * Normalises `?page=&limit=` into Prisma's skip/take. Clamps limit so a client
 * can't ask for the entire employees table in one request.
 */
function getPagination(query = {}, { defaultLimit = 20 } = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const requested = Number.parseInt(query.limit, 10) || defaultLimit;
  const limit = Math.min(MAX_LIMIT, Math.max(1, requested));

  return { page, limit, skip: (page - 1) * limit, take: limit };
}

/**
 * Builds a Prisma orderBy from `?sortBy=&sortOrder=`, restricted to an
 * allow-list so a caller can't sort by an unindexed or sensitive column.
 */
function getSorting(query = {}, allowedFields = [], fallback = { createdAt: 'desc' }) {
  const { sortBy, sortOrder } = query;
  if (!sortBy || !allowedFields.includes(sortBy)) return fallback;
  return { [sortBy]: String(sortOrder).toLowerCase() === 'asc' ? 'asc' : 'desc' };
}

module.exports = { getPagination, getSorting, MAX_LIMIT };
