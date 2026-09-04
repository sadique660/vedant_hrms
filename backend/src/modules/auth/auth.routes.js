'use strict';

const express = require('express');
const controller = require('./auth.controller');
const validate = require('../../middleware/validate');
const { authenticate } = require('../../middleware/auth');
const { authLimiter } = require('../../middleware/rateLimiter');
const schemas = require('./auth.validation');

const router = express.Router();

router.post('/login', authLimiter, validate({ body: schemas.loginSchema }), controller.login);
router.post('/refresh-token', validate({ body: schemas.refreshSchema }), controller.refresh);
router.post('/logout', controller.logout);

router.post(
  '/forgot-password',
  authLimiter,
  validate({ body: schemas.forgotPasswordSchema }),
  controller.forgotPassword
);
router.post(
  '/reset-password',
  authLimiter,
  validate({ body: schemas.resetPasswordSchema }),
  controller.resetPassword
);

// Everything below requires a valid access token.
router.use(authenticate);

router.get('/me', controller.me);
router.post('/logout-all', controller.logoutAll);
// Deliberately NOT behind requirePasswordChanged — this is the escape hatch a
// user with a temporary password needs.
router.post(
  '/change-password',
  validate({ body: schemas.changePasswordSchema }),
  controller.changePassword
);

module.exports = router;
