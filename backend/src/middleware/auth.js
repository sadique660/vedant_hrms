'use strict';

const jwt = require('jsonwebtoken');
const { prisma } = require('../config/prisma');
const ApiError = require('../utils/ApiError');
const { verifyAccessToken } = require('../utils/token');
const asyncHandler = require('../utils/asyncHandler');

function extractToken(req) {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) return header.slice(7).trim();
  // Cookie fallback so the Next.js server components can call the API too.
  if (req.cookies && req.cookies.accessToken) return req.cookies.accessToken;
  return null;
}

/**
 * Verifies the access token and loads the current user.
 *
 * The DB read is deliberate: it means deactivating an employee revokes access
 * immediately rather than when their 15-minute token happens to expire.
 */
const authenticate = asyncHandler(async (req, _res, next) => {
  const token = extractToken(req);
  if (!token) throw ApiError.unauthorized('Authentication token is missing');

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw ApiError.unauthorized('Session expired, please refresh', { code: 'TOKEN_EXPIRED' });
    }
    throw ApiError.unauthorized('Invalid authentication token', { code: 'TOKEN_INVALID' });
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      mustChangePassword: true,
      passwordChangedAt: true,
      employeeId: true,
      employee: {
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          middleName: true,
          lastName: true,
          photoUrl: true,
          status: true,
          deletedAt: true,
          departmentId: true,
          officeLocationId: true,
        },
      },
    },
  });

  if (!user) throw ApiError.unauthorized('Account no longer exists');
  if (!user.isActive) throw ApiError.forbidden('Your account has been deactivated');
  if (user.employee && user.employee.deletedAt) {
    throw ApiError.forbidden('Your employee record has been archived');
  }

  // A password change invalidates tokens issued before it.
  //
  // Both sides are floored to whole seconds. JWT `iat` has one-second
  // resolution, while passwordChangedAt carries milliseconds — comparing them
  // directly rejects a token minted in the SAME second as the change, which is
  // exactly what happens when a user changes their password and immediately
  // signs back in.
  if (user.passwordChangedAt) {
    const changedAtSeconds = Math.floor(new Date(user.passwordChangedAt).getTime() / 1000);
    if (payload.iat < changedAtSeconds) {
      throw ApiError.unauthorized('Password was changed, please sign in again', {
        code: 'TOKEN_STALE',
      });
    }
  }

  req.user = user;
  req.tokenPayload = payload;
  return next();
});

/**
 * Blocks every route except the password-change endpoint until a user with a
 * system-generated temporary password has set their own.
 */
function requirePasswordChanged(req, _res, next) {
  if (req.user && req.user.mustChangePassword) {
    return next(
      ApiError.forbidden('You must change your temporary password before continuing', {
        code: 'PASSWORD_CHANGE_REQUIRED',
      })
    );
  }
  return next();
}

/** Attaches req.user when a valid token is present, but never rejects. */
const optionalAuthenticate = asyncHandler(async (req, _res, next) => {
  if (!extractToken(req)) return next();
  try {
    return await authenticate(req, _res, next);
  } catch {
    return next();
  }
});

module.exports = { authenticate, optionalAuthenticate, requirePasswordChanged };
