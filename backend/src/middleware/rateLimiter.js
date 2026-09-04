'use strict';

const rateLimit = require('express-rate-limit');
const env = require('../config/env');

const jsonMessage = (message) => ({ success: false, message, code: 'TOO_MANY_REQUESTS' });

const apiLimiter = rateLimit({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.max,
  standardHeaders: true,
  legacyHeaders: false,
  message: jsonMessage('Too many requests, please try again later'),
  // Authenticated users get their own bucket; anonymous traffic shares by IP.
  keyGenerator: (req) => (req.user ? `user:${req.user.id}` : `ip:${req.ip}`),
});

/**
 * Tight limit on credential endpoints. Keyed by email + IP so one attacker
 * can't lock out a legitimate user by hammering their address from elsewhere.
 */
const authLimiter = rateLimit({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.authMax,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: jsonMessage('Too many login attempts, please try again later'),
  keyGenerator: (req) => `${req.ip}:${(req.body && req.body.email) || 'anonymous'}`,
});

/** Attendance punches are naturally low-frequency; anything more is a script. */
const attendanceLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: jsonMessage('Too many attendance requests, please wait a moment'),
  keyGenerator: (req) => (req.user ? `att:${req.user.id}` : `att-ip:${req.ip}`),
});

module.exports = { apiLimiter, authLimiter, attendanceLimiter };
