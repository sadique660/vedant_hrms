'use strict';

const express = require('express');
const { z } = require('zod');
const service = require('./tracking.service');
const schemas = require('./tracking.validation');
const validate = require('../../middleware/validate');
const { adminOnly } = require('../../middleware/rbac');
const asyncHandler = require('../../utils/asyncHandler');
const ApiError = require('../../utils/ApiError');
const { sendSuccess, sendCreated } = require('../../utils/response');

const router = express.Router();

/** Pings are always for yourself. There is no "report a location on behalf of". */
function requireOwnEmployee(req) {
  if (!req.user.employeeId) {
    throw ApiError.badRequest('Your account is not linked to an employee record.');
  }
  return req.user.employeeId;
}

/* --- Employee ------------------------------------------------------------- */

router.post(
  '/pings',
  validate({ body: schemas.recordPingsSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.recordPings(requireOwnEmployee(req), req.body.pings, req);
    return sendCreated(res, { message: `${result.accepted} position(s) recorded`, data: result });
  })
);

router.get(
  '/me',
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Tracking status loaded',
      data: await service.getSelfStatus(requireOwnEmployee(req)),
    });
  })
);

/* --- Admin / HR ------------------------------------------------------------ */

/**
 * Everyone on shift right now, with their last known position.
 *
 * Deliberately not paginated: this is "who is out today", a list measured in
 * tens, and a page boundary through a live map would be a strange thing to
 * hand somebody.
 */
router.get(
  '/live',
  adminOnly,
  asyncHandler(async (_req, res) => {
    return sendSuccess(res, {
      message: 'Live locations loaded',
      data: await service.getLiveBoard(),
    });
  })
);

router.get(
  '/employees/:employeeId',
  adminOnly,
  validate({ query: schemas.trailQuery }),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.employeeId).success) {
      throw ApiError.badRequest('Invalid employee id');
    }
    return sendSuccess(res, {
      message: 'Location trail loaded',
      data: await service.getEmployeeTrail(req.params.employeeId, req.query),
    });
  })
);

router.post(
  '/purge',
  adminOnly,
  asyncHandler(async (_req, res) => {
    const result = await service.purgeExpired();
    return sendSuccess(res, {
      message: `${result.deleted} expired position(s) deleted`,
      data: result,
    });
  })
);

module.exports = router;
