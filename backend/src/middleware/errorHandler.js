'use strict';

const { Prisma } = require('@prisma/client');
const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');
const env = require('../config/env');

/** 404 for anything that fell through the router. */
function notFoundHandler(req, _res, next) {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} does not exist`));
}

/** Maps Prisma's error codes onto meaningful HTTP responses. */
function translatePrismaError(error) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case 'P2002': {
        const fields = (error.meta && error.meta.target) || [];
        const label = Array.isArray(fields) ? fields.join(', ') : String(fields);
        return ApiError.conflict(`A record with this ${label || 'value'} already exists`, {
          code: 'DUPLICATE_ENTRY',
          details: { fields },
        });
      }
      case 'P2003':
        return ApiError.badRequest('Related record does not exist', {
          code: 'FOREIGN_KEY_VIOLATION',
          details: error.meta,
        });
      case 'P2025':
        return ApiError.notFound((error.meta && error.meta.cause) || 'Record not found', {
          code: 'RECORD_NOT_FOUND',
        });
      case 'P2014':
        return ApiError.badRequest('This change would break a required relation', {
          code: 'RELATION_VIOLATION',
        });
      default:
        return ApiError.internal('Database request failed', { code: error.code });
    }
  }

  if (error instanceof Prisma.PrismaClientValidationError) {
    return ApiError.badRequest('Malformed database query', { code: 'PRISMA_VALIDATION' });
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    return ApiError.internal('Cannot reach the database', { code: 'DB_UNAVAILABLE' });
  }

  return null;
}

// eslint-disable-next-line no-unused-vars -- Express identifies error middleware by arity.
function errorHandler(err, req, res, _next) {
  let error = err;

  if (!(error instanceof ApiError)) {
    const translated = translatePrismaError(error);
    if (translated) {
      error = translated;
    } else if (error && error.type === 'entity.parse.failed') {
      error = ApiError.badRequest('Request body is not valid JSON');
    } else if (error && error.name === 'JsonWebTokenError') {
      error = ApiError.unauthorized('Invalid authentication token');
    } else if (error && error.name === 'TokenExpiredError') {
      error = ApiError.unauthorized('Session expired');
    } else {
      error = new ApiError(error.statusCode || 500, error.message || 'Something went wrong');
      error.isOperational = false;
    }
  }

  const isServerError = error.statusCode >= 500;
  const context = `${req.method} ${req.originalUrl}${req.user ? ` [${req.user.email}]` : ''}`;

  if (isServerError) {
    logger.error(`${context} :: ${err.message}`, env.isProduction ? '' : err.stack);
  } else {
    logger.warn(`${context} :: ${error.statusCode} ${error.message}`);
  }

  const body = {
    success: false,
    message: isServerError && env.isProduction ? 'Something went wrong' : error.message,
    code: error.code,
  };

  if (error.details) body.details = error.details;
  if (!env.isProduction && isServerError) body.stack = err.stack;

  return res.status(error.statusCode || 500).json(body);
}

module.exports = { errorHandler, notFoundHandler };
