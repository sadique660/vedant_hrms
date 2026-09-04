'use strict';

const express = require('express');
const service = require('./holiday.service');
const schemas = require('./holiday.validation');
const validate = require('../../middleware/validate');
const { adminOnly } = require('../../middleware/rbac');
const { ROLES } = require('../../config/constants');
const asyncHandler = require('../../utils/asyncHandler');
const { sendSuccess, sendCreated } = require('../../utils/response');
const { idParam } = require('../../utils/validators');

const router = express.Router();

const isAdminUser = (user) => user.role === ROLES.SUPER_ADMIN || user.role === ROLES.HR_ADMIN;

/* --- Reads (everyone) ------------------------------------------------------ */

router.get(
  '/',
  validate({ query: schemas.listHolidaysSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Holidays loaded',
      data: await service.list(req.query),
    });
  })
);

/** The calendar grid: holidays, week-offs and approved leave for a range. */
router.get(
  '/calendar',
  validate({ query: schemas.calendarSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Calendar loaded',
      data: await service.getCalendar(req.query, {
        user: req.user,
        isAdmin: isAdminUser(req.user),
      }),
    });
  })
);

/* --- Writes (admin) -------------------------------------------------------- */

router.post(
  '/',
  adminOnly,
  validate({ body: schemas.createHolidaySchema }),
  asyncHandler(async (req, res) => {
    const holiday = await service.create(req.body, req);
    return sendCreated(res, {
      message:
        holiday.attendanceUpdated > 0
          ? `Holiday added — ${holiday.attendanceUpdated} attendance record(s) updated`
          : 'Holiday added',
      data: holiday,
    });
  })
);

router.post(
  '/bulk',
  adminOnly,
  validate({ body: schemas.bulkCreateSchema }),
  asyncHandler(async (req, res) => {
    const results = await service.bulkCreate(req.body, req);
    return sendCreated(res, {
      message:
        `${results.created.length} holiday(s) added` +
        (results.skipped.length ? `, ${results.skipped.length} skipped` : '') +
        (results.blocked.length ? `, ${results.blocked.length} blocked` : ''),
      data: results,
    });
  })
);

router.put(
  '/:id',
  adminOnly,
  validate({ params: idParam, body: schemas.updateHolidaySchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Holiday updated',
      data: await service.update(req.params.id, req.body, req),
    });
  })
);

router.delete(
  '/:id',
  adminOnly,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const result = await service.remove(req.params.id, req);
    return sendSuccess(res, {
      message:
        result.attendanceReverted > 0
          ? `Holiday removed — ${result.attendanceReverted} attendance record(s) reverted`
          : 'Holiday removed',
      data: result,
    });
  })
);

module.exports = router;
