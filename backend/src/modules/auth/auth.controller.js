'use strict';

const authService = require('./auth.service');
const mailService = require('../../services/mail.service');
const env = require('../../config/env');
const asyncHandler = require('../../utils/asyncHandler');
const { sendSuccess } = require('../../utils/response');
const { parseDuration } = require('../../utils/token');
const logger = require('../../utils/logger');

const REFRESH_COOKIE = 'refreshToken';

function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.security.cookieSecure,
    sameSite: env.security.cookieSameSite,
    domain: env.security.cookieDomain,
    maxAge: parseDuration(env.jwt.refreshExpiresIn),
    path: '/',
  };
}

/** Reads the refresh token from the body first, then the httpOnly cookie. */
function readRefreshToken(req) {
  return (req.body && req.body.refreshToken) || (req.cookies && req.cookies[REFRESH_COOKIE]) || null;
}

const login = asyncHandler(async (req, res) => {
  const result = await authService.login(req.body, req);

  res.cookie(REFRESH_COOKIE, result.refreshToken, refreshCookieOptions());

  return sendSuccess(res, {
    message: result.user.mustChangePassword
      ? 'Signed in. You must change your temporary password.'
      : 'Signed in successfully',
    data: {
      user: result.user,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      expiresIn: env.jwt.accessExpiresIn,
    },
  });
});

const refresh = asyncHandler(async (req, res) => {
  const result = await authService.refresh(readRefreshToken(req), req);

  res.cookie(REFRESH_COOKIE, result.refreshToken, refreshCookieOptions());

  return sendSuccess(res, {
    message: 'Token refreshed',
    data: {
      user: result.user,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      expiresIn: env.jwt.accessExpiresIn,
    },
  });
});

const logout = asyncHandler(async (req, res) => {
  await authService.logout(readRefreshToken(req), req);
  res.clearCookie(REFRESH_COOKIE, { ...refreshCookieOptions(), maxAge: undefined });
  return sendSuccess(res, { message: 'Signed out successfully' });
});

const logoutAll = asyncHandler(async (req, res) => {
  await authService.logoutAll(req.user.id);
  res.clearCookie(REFRESH_COOKIE, { ...refreshCookieOptions(), maxAge: undefined });
  return sendSuccess(res, { message: 'Signed out from all devices' });
});

const me = asyncHandler(async (req, res) => {
  const user = await authService.getMe(req.user.id);
  return sendSuccess(res, { message: 'Profile loaded', data: user });
});

const changePassword = asyncHandler(async (req, res) => {
  await authService.changePassword(req.user.id, req.body, req);
  res.clearCookie(REFRESH_COOKIE, { ...refreshCookieOptions(), maxAge: undefined });
  return sendSuccess(res, {
    message: 'Password changed. Please sign in again with your new password.',
  });
});

const forgotPassword = asyncHandler(async (req, res) => {
  const result = await authService.forgotPassword(req.body.email, req);

  if (result) {
    // Sending happens best-effort; a mail outage must not reveal that the
    // address exists, nor fail the request.
    mailService
      .sendPasswordReset(result.user.email, result.resetToken)
      .catch((error) => logger.error(`Password reset email failed :: ${error.message}`));
  }

  return sendSuccess(res, {
    message: 'If an account exists for that email, a reset link has been sent.',
  });
});

const resetPassword = asyncHandler(async (req, res) => {
  await authService.resetPassword(req.body, req);
  return sendSuccess(res, { message: 'Password reset. You can now sign in.' });
});

module.exports = {
  login,
  refresh,
  logout,
  logoutAll,
  me,
  changePassword,
  forgotPassword,
  resetPassword,
};
