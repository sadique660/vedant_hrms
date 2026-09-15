'use strict';

const express = require('express');
const { z } = require('zod');
const service = require('./attendance.service');
const report = require('./attendance.report');
const schemas = require('./attendance.validation');
const validate = require('../../middleware/validate');
const { adminOnly } = require('../../middleware/rbac');
const { attendanceLimiter } = require('../../middleware/rateLimiter');
const { uploadSelfie } = require('../../middleware/upload');
const storageService = require('../../services/storage.service');
const { prisma } = require('../../config/prisma');
const { ROLES } = require('../../config/constants');
const asyncHandler = require('../../utils/asyncHandler');
const ApiError = require('../../utils/ApiError');
const { sendSuccess, sendCreated, sendPaginated } = require('../../utils/response');
const { idParam, dateOnly, optional, uuid } = require('../../utils/validators');

const router = express.Router();

const isAdminUser = (user) => user.role === ROLES.SUPER_ADMIN || user.role === ROLES.HR_ADMIN;

/** Punching is always for yourself — there is no "check in on behalf of". */
function requireOwnEmployee(req) {
  if (!req.user.employeeId) {
    throw ApiError.badRequest(
      'Your account is not linked to an employee record, so attendance cannot be recorded.'
    );
  }
  return req.user.employeeId;
}

/* --- Punching ------------------------------------------------------------- */

router.post(
  '/checkin',
  attendanceLimiter,
  validate({ body: schemas.checkInSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.checkIn(requireOwnEmployee(req), req.body, req);
    return sendCreated(res, { message: result.message, data: result });
  })
);

router.post(
  '/checkout',
  attendanceLimiter,
  validate({ body: schemas.checkOutSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.checkOut(requireOwnEmployee(req), req.body, req);
    return sendSuccess(res, { message: result.message, data: result });
  })
);

/**
 * Stores a punch selfie and hands back its URL, which the client then sends
 * with the punch itself.
 *
 * Split from the punch rather than folded into it so a flaky upload on a
 * roaming connection can be retried on its own, without the employee losing
 * their place in the check-in flow. The file is charged against the caller's
 * own employee record - there is no way to upload a photo as somebody else.
 */
router.post(
  '/selfie',
  attendanceLimiter,
  uploadSelfie,
  asyncHandler(async (req, res) => {
    const employeeId = requireOwnEmployee(req);
    if (!req.file) throw ApiError.badRequest('Attach a photo under the field name "selfie".');

    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: { employeeCode: true },
    });

    const punchType = req.body.punchType === 'CHECK_OUT' ? 'out' : 'in';
    const stored = await storageService.saveSelfie(req.file, {
      employeeCode: employee ? employee.employeeCode : null,
      punchType,
    });

    return sendCreated(res, {
      message: 'Selfie uploaded',
      /*
       * `selfieUrl` is the STORED form, because the client sends it straight
       * back as part of the punch and it is persisted for the life of the
       * attendance record.
       *
       * It used to be the display URL, which was harmless while that was a
       * stable path on disk. Off-box storage signs its URLs and they expire in
       * minutes, so persisting one would put a link in the database that works
       * for the rest of the afternoon and 404s for ever after.
       */
      data: {
        selfieUrl: stored,
        /** Same value; kept for callers that were already using this name. */
        selfiePath: stored,
        /** Short-lived, for anything that wants to show the photo right now. */
        previewUrl: storageService.toPublicUrl(stored, req),
      },
    });
  })
);

/* --- Self views ----------------------------------------------------------- */

router.get(
  '/today',
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: "Today's attendance loaded",
      data: await service.getToday(requireOwnEmployee(req)),
    });
  })
);

router.get(
  '/history',
  validate({ query: schemas.historyQuery }),
  asyncHandler(async (req, res) => {
    const { items, total, page, limit, summary } = await service.getHistory(
      requireOwnEmployee(req),
      req.query
    );
    return sendPaginated(res, {
      message: 'Attendance history loaded',
      data: { items, summary },
      page,
      limit,
      total,
    });
  })
);

/* --- Regularization ------------------------------------------------------- */

router.post(
  '/regularization',
  validate({ body: schemas.regularizationSchema }),
  asyncHandler(async (req, res) => {
    return sendCreated(res, {
      message: 'Regularization request submitted',
      data: await service.requestRegularization(requireOwnEmployee(req), req.body, req),
    });
  })
);

router.get(
  '/regularization',
  validate({
    query: z.object({
      page: z.coerce.number().int().positive().optional().default(1),
      limit: z.coerce.number().int().positive().max(100).optional().default(20),
      status: optional(z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'])),
      /** Admins may request the org-wide queue; employees always see their own. */
      scope: optional(z.enum(['mine', 'all'])),
    }),
  }),
  asyncHandler(async (req, res) => {
    const wantsAll = req.query.scope === 'all' && isAdminUser(req.user);
    const { items, total, page, limit } = await service.listRegularizations(
      req.query,
      wantsAll ? {} : { employeeId: requireOwnEmployee(req) }
    );
    return sendPaginated(res, {
      message: 'Regularization requests loaded',
      data: items,
      page,
      limit,
      total,
    });
  })
);

router.put(
  '/regularization/:id/approve',
  adminOnly,
  validate({ params: idParam, body: schemas.reviewSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Regularization approved',
      data: await service.reviewRegularization(
        req.params.id,
        { approve: true, reviewNote: req.body.reviewNote },
        req
      ),
    });
  })
);

router.put(
  '/regularization/:id/reject',
  adminOnly,
  validate({ params: idParam, body: schemas.reviewSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Regularization rejected',
      data: await service.reviewRegularization(
        req.params.id,
        { approve: false, reviewNote: req.body.reviewNote },
        req
      ),
    });
  })
);

/* --- Admin ---------------------------------------------------------------- */

router.get(
  '/daily',
  adminOnly,
  validate({ query: schemas.dailyQuery }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Daily attendance loaded',
      data: await service.getDaily(req.query),
    });
  })
);

router.get(
  '/employee/:employeeId',
  adminOnly,
  validate({ query: schemas.historyQuery }),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.employeeId).success) {
      throw ApiError.badRequest('Invalid employee id');
    }
    const { items, total, page, limit, summary } = await service.getHistory(
      req.params.employeeId,
      req.query
    );
    return sendPaginated(res, {
      message: 'Attendance history loaded',
      data: { items, summary },
      page,
      limit,
      total,
    });
  })
);

/* --- Monthly report -------------------------------------------------------- */

const reportQuery = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12),
  departmentId: optional(uuid),
});

router.get(
  '/report',
  adminOnly,
  validate({ query: reportQuery }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Attendance report loaded',
      data: await report.getMonthlyReport(req.query),
    });
  })
);

/** One employee's day-by-day month, behind a name in the report. */
router.get(
  '/report/:employeeId',
  adminOnly,
  // The param is employeeId here, so idParam (which expects `id`) does not fit.
  validate({ params: z.object({ employeeId: uuid }), query: reportQuery }),
  asyncHandler(async (req, res) => {
    const data = await report.getEmployeeMonth({
      employeeId: req.params.employeeId,
      year: req.query.year,
      month: req.query.month,
    });
    if (!data) throw ApiError.notFound('Employee not found');
    return sendSuccess(res, { message: 'Attendance loaded', data });
  })
);

router.get(
  '/report/export/xlsx',
  adminOnly,
  validate({ query: reportQuery }),
  asyncHandler(async (req, res) => {
    const { buffer, filename } = await report.buildMonthlyWorkbook(req.query);

    /*
     * Streamed straight back rather than written anywhere: the server's disk is
     * wiped on every deploy, and a report nobody asked to keep has no business
     * outliving the request that made it.
     */
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.byteLength);
    return res.send(Buffer.from(buffer));
  })
);

router.post(
  '/manual',
  adminOnly,
  validate({ body: schemas.manualEntrySchema }),
  asyncHandler(async (req, res) => {
    return sendCreated(res, {
      message: 'Attendance recorded',
      data: await service.upsertManual(req.body, req),
    });
  })
);

router.post(
  '/mark-absentees',
  adminOnly,
  validate({ body: z.object({ date: optional(dateOnly) }) }),
  asyncHandler(async (req, res) => {
    const result = await service.markAbsentees(req.body.date || new Date(), req);
    return sendSuccess(res, {
      message: `${result.created} attendance row(s) created`,
      data: result,
    });
  })
);

module.exports = router;
