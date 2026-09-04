'use strict';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

/**
 * Short-lived access token. Carries only identity + role — never permissions,
 * so a role change takes effect on the next refresh rather than never.
 */
function signAccessToken({ userId, role, employeeId }) {
  return jwt.sign(
    { sub: userId, role, employeeId: employeeId || null, type: 'access' },
    env.jwt.accessSecret,
    { expiresIn: env.jwt.accessExpiresIn, issuer: env.jwt.issuer }
  );
}

/**
 * Long-lived refresh token. `jti` ties the JWT to a RefreshToken row so it can
 * be revoked server-side; a stateless refresh token cannot be.
 */
function signRefreshToken({ userId, tokenId }) {
  return jwt.sign({ sub: userId, jti: tokenId, type: 'refresh' }, env.jwt.refreshSecret, {
    expiresIn: env.jwt.refreshExpiresIn,
    issuer: env.jwt.issuer,
  });
}

function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.jwt.accessSecret, { issuer: env.jwt.issuer });
  if (payload.type !== 'access') {
    throw new jwt.JsonWebTokenError('Expected an access token');
  }
  return payload;
}

function verifyRefreshToken(token) {
  const payload = jwt.verify(token, env.jwt.refreshSecret, { issuer: env.jwt.issuer });
  if (payload.type !== 'refresh') {
    throw new jwt.JsonWebTokenError('Expected a refresh token');
  }
  return payload;
}

/** Refresh tokens are stored hashed, so a database leak can't mint sessions. */
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function randomToken(bytes = 48) {
  return crypto.randomBytes(bytes).toString('hex');
}

/** Converts "15m" / "7d" / "3600" into milliseconds. */
function parseDuration(value) {
  if (typeof value === 'number') return value * 1000;
  const match = /^(\d+)\s*([smhdw]?)$/i.exec(String(value).trim());
  if (!match) throw new Error(`Cannot parse duration: ${value}`);
  const amount = Number(match[1]);
  const unit = (match[2] || 's').toLowerCase();
  const multipliers = { s: 1000, m: 60000, h: 3600000, d: 86400000, w: 604800000 };
  return amount * multipliers[unit];
}

module.exports = {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  hashToken,
  randomToken,
  parseDuration,
};
