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
const { prisma } = require('../../config/prisma');

const router = express.Router();

const isAdminUser = (user) => user.role === ROLES.SUPER_ADMIN || user.role === ROLES.HR_ADMIN;

/* --- Reads (everyone) ------------------------------------------------------ */

router.get(
  '/',
  validate({ query: schemas.listHolidaysSchema }),
  asyncHandler(async (req, res) => {
    const query = { ...req.query };

    /*
     * An employee sees their own office's calendar, the same one the dashboard
     * counts from.
     *
     * Without this the office filter only applied when the caller thought to
     * ask for it, which the app does not — so the calendar listed every
     * office's holidays while the dashboard listed one office's, and the two
     * disagreed for anyone outside the head office. Admins still pass an office
     * explicitly to inspect a particular one.
     */
    if (!isAdminUser(req.user) && req.user.employeeId && !query.officeLocationId) {
      const employee = await prisma.employee.findUnique({
        where: { id: req.user.employeeId },
        select: { officeLocationId: true },
      });
      if (employee?.officeLocationId) query.officeLocationId = employee.officeLocationId;
    }

    return sendSuccess(res, {
      message: 'Holidays loaded',
      data: await service.list(query),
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
