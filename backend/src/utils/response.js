'use strict';

/**
 * Every successful response has the same envelope so the frontend can unwrap
 * it in one place: { success, message, data, meta? }.
 */
function sendSuccess(res, { statusCode = 200, message = 'Success', data = null, meta } = {}) {
  const body = { success: true, message, data };
  if (meta) body.meta = meta;
  return res.status(statusCode).json(body);
}

function sendCreated(res, { message = 'Created successfully', data = null } = {}) {
  return sendSuccess(res, { statusCode: 201, message, data });
}

/**
 * Paginated list envelope. `page` and `limit` are echoed back so the client
 * doesn't have to remember what it asked for.
 */
function sendPaginated(res, { message = 'Success', data = [], page, limit, total }) {
  const totalPages = limit > 0 ? Math.ceil(total / limit) : 0;
  return sendSuccess(res, {
    message,
    data,
    meta: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  });
}

module.exports = { sendSuccess, sendCreated, sendPaginated };
