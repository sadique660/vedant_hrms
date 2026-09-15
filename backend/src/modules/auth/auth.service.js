'use strict';

const { prisma } = require('../../config/prisma');
const { fullName } = require('../../utils/name');
const storageService = require('../../services/storage.service');
const env = require('../../config/env');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const { hashPassword, comparePassword } = require('../../utils/password');
const {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  hashToken,
  randomToken,
  parseDuration,
} = require('../../utils/token');
const auditService = require('../../services/audit.service');

/** The public shape of a user — never leaks passwordHash or reset tokens. */
function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt,
    employee: user.employee
      ? {
          id: user.employee.id,
          employeeCode: user.employee.employeeCode,
          firstName: user.employee.firstName,
          lastName: user.employee.lastName,
          fullName: fullName(user.employee),
          workEmail: user.employee.workEmail,
          photoUrl: storageService.mediaUrl(user.employee.photoUrl),
          status: user.employee.status,
          department: user.employee.department || null,
          designation: user.employee.designation || null,
        }
      : null,
  };
}

const USER_INCLUDE = {
  employee: {
    include: {
      department: { select: { id: true, name: true, code: true } },
      designation: { select: { id: true, title: true, code: true } },
    },
  },
};

/** Issues an access token plus a fresh, persisted refresh token. */
async function issueTokens(user, { req, tx = prisma } = {}) {
  const rawRefreshToken = randomToken(48);
  const expiresAt = new Date(Date.now() + parseDuration(env.jwt.refreshExpiresIn));

  const stored = await tx.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(rawRefreshToken),
      expiresAt,
      userAgent: req ? String(req.headers['user-agent'] || '').slice(0, 512) : null,
      ipAddress: req ? req.ip : null,
    },
  });

  return {
    accessToken: signAccessToken({
      userId: user.id,
      role: user.role,
      employeeId: user.employeeId,
    }),
    // The JWT wraps the raw token id; the raw secret itself is what we hash.
    refreshToken: `${stored.id}.${rawRefreshToken}`,
    refreshExpiresAt: expiresAt,
  };
}

/** Records the device that signed in, for the buddy-punching audit trail. */
async function trackDevice(userId, device, req) {
  if (!device || !device.deviceId) return;
  try {
    await prisma.deviceLog.upsert({
      where: { userId_deviceId: { userId, deviceId: device.deviceId } },
      create: {
        userId,
        deviceId: device.deviceId,
        deviceModel: device.deviceModel,
        platform: device.platform,
        osVersion: device.osVersion,
        appVersion: device.appVersion,
        ipAddress: req ? req.ip : null,
        userAgent: req ? String(req.headers['user-agent'] || '').slice(0, 512) : null,
      },
      update: {
        lastSeenAt: new Date(),
        loginCount: { increment: 1 },
        ipAddress: req ? req.ip : undefined,
        osVersion: device.osVersion,
        appVersion: device.appVersion,
      },
    });
  } catch (error) {
    logger.warn(`Device tracking failed for user ${userId} :: ${error.message}`);
  }
}

async function login({ email, password, device }, req) {
  const user = await prisma.user.findUnique({ where: { email }, include: USER_INCLUDE });

  // Same message for "no such user" and "wrong password" — a different one
  // would let an attacker enumerate valid email addresses.
  const invalidCredentials = ApiError.unauthorized('Invalid email or password');

  if (!user) {
    // Spend comparable time on the miss so response timing doesn't leak either.
    await comparePassword(password, '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinva');
    throw invalidCredentials;
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    const minutes = Math.ceil((user.lockedUntil - Date.now()) / 60000);
    throw ApiError.forbidden(
      `Account locked after too many failed attempts. Try again in ${minutes} minute(s).`,
      { code: 'ACCOUNT_LOCKED' }
    );
  }

  const passwordMatches = await comparePassword(password, user.passwordHash);

  if (!passwordMatches) {
    const attempts = user.failedLoginCount + 1;
    const shouldLock = attempts >= env.security.maxLoginAttempts;

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: attempts,
        lockedUntil: shouldLock
          ? new Date(Date.now() + env.security.lockoutMinutes * 60000)
          : null,
      },
    });

    await auditService.record({
      req,
      user,
      action: 'LOGIN_FAILED',
      entityType: 'User',
      entityId: user.id,
      description: `Failed login attempt ${attempts}/${env.security.maxLoginAttempts}`,
    });

    throw invalidCredentials;
  }

  if (!user.isActive) throw ApiError.forbidden('Your account has been deactivated');
  if (user.employee && user.employee.deletedAt) {
    throw ApiError.forbidden('Your employee record has been archived');
  }

  const tokens = await issueTokens(user, { req });

  await prisma.user.update({
    where: { id: user.id },
    data: {
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
      lastLoginIp: req ? req.ip : null,
    },
  });

  await trackDevice(user.id, device, req);
  await auditService.record({
    req,
    user,
    action: 'LOGIN',
    entityType: 'User',
    entityId: user.id,
    description: 'Signed in successfully',
  });

  return { user: toPublicUser(user), ...tokens };
}

/**
 * Rotates a refresh token. Re-using an already-rotated token is treated as
 * theft: the whole token family for that user is revoked.
 */
async function refresh(rawToken, req) {
  const invalid = ApiError.unauthorized('Invalid or expired refresh token', {
    code: 'REFRESH_INVALID',
  });

  if (!rawToken || !rawToken.includes('.')) throw invalid;

  const separatorIndex = rawToken.indexOf('.');
  const tokenId = rawToken.slice(0, separatorIndex);
  const secret = rawToken.slice(separatorIndex + 1);

  const stored = await prisma.refreshToken.findUnique({
    where: { id: tokenId },
    include: { user: { include: USER_INCLUDE } },
  });

  if (!stored || stored.tokenHash !== hashToken(secret)) throw invalid;

  if (stored.revokedAt) {
    // Reuse of a revoked token — assume the token was stolen and cut all sessions.
    await prisma.refreshToken.updateMany({
      where: { userId: stored.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    logger.warn(`Refresh token reuse detected for user ${stored.userId}; all sessions revoked`);
    throw ApiError.unauthorized('Session revoked for security reasons, please sign in again', {
      code: 'REFRESH_REUSED',
    });
  }

  if (stored.expiresAt <= new Date()) throw invalid;
  if (!stored.user || !stored.user.isActive) throw ApiError.forbidden('Account is not active');

  const { user } = stored;

  const tokens = await prisma.$transaction(async (tx) => {
    const issued = await issueTokens(user, { req, tx });
    const newTokenId = issued.refreshToken.slice(0, issued.refreshToken.indexOf('.'));
    await tx.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date(), replacedById: newTokenId },
    });
    return issued;
  });

  return { user: toPublicUser(user), ...tokens };
}

async function logout(rawToken, req) {
  if (rawToken && rawToken.includes('.')) {
    const tokenId = rawToken.slice(0, rawToken.indexOf('.'));
    await prisma.refreshToken.updateMany({
      where: { id: tokenId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  if (req && req.user) {
    await auditService.record({
      req,
      action: 'LOGOUT',
      entityType: 'User',
      entityId: req.user.id,
      description: 'Signed out',
    });
  }
}

/** Revokes every active session for a user (used on password change). */
async function logoutAll(userId) {
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

async function getMe(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: USER_INCLUDE });
  if (!user) throw ApiError.notFound('Account not found');
  return toPublicUser(user);
}

async function changePassword(userId, { currentPassword, newPassword }, req) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw ApiError.notFound('Account not found');

  if (!(await comparePassword(currentPassword, user.passwordHash))) {
    throw ApiError.unauthorized('Current password is incorrect');
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash: await hashPassword(newPassword),
      mustChangePassword: false,
      passwordChangedAt: new Date(),
    },
  });

  // Force every other device to re-authenticate with the new password.
  await logoutAll(userId);

  await auditService.record({
    req,
    user,
    action: 'PASSWORD_CHANGE',
    entityType: 'User',
    entityId: userId,
    description: 'Password changed',
  });
}

/**
 * Always resolves, whether or not the email exists — otherwise the endpoint
 * becomes an account-enumeration oracle.
 */
async function forgotPassword(email, req) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.isActive) return null;

  const resetToken = randomToken(32);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      resetToken: hashToken(resetToken),
      resetTokenExpires: new Date(Date.now() + 60 * 60 * 1000),
    },
  });

  await auditService.record({
    req,
    user,
    action: 'PASSWORD_RESET',
    entityType: 'User',
    entityId: user.id,
    description: 'Password reset requested',
  });

  return { user, resetToken };
}

async function resetPassword({ token, newPassword }, req) {
  const user = await prisma.user.findFirst({
    where: { resetToken: hashToken(token), resetTokenExpires: { gt: new Date() } },
  });

  if (!user) throw ApiError.badRequest('Reset link is invalid or has expired');

  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(newPassword),
      resetToken: null,
      resetTokenExpires: null,
      mustChangePassword: false,
      passwordChangedAt: new Date(),
      failedLoginCount: 0,
      lockedUntil: null,
    },
  });

  await logoutAll(user.id);

  await auditService.record({
    req,
    user,
    action: 'PASSWORD_RESET',
    entityType: 'User',
    entityId: user.id,
    description: 'Password reset completed',
  });
}

/** Housekeeping: drops refresh tokens that expired or were revoked long ago. */
async function purgeExpiredTokens() {
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const { count } = await prisma.refreshToken.deleteMany({
    where: { OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { lt: cutoff } }] },
  });
  return count;
}

module.exports = {
  login,
  refresh,
  logout,
  logoutAll,
  getMe,
  changePassword,
  forgotPassword,
  resetPassword,
  purgeExpiredTokens,
  issueTokens,
  toPublicUser,
  USER_INCLUDE,
};
