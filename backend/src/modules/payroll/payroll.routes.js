'use strict';

const express = require('express');
const { z } = require('zod');
const service = require('./payroll.service');
const validate = require('../../middleware/validate');
const { adminOnly } = require('../../middleware/rbac');
const { ROLES } = require('../../config/constants');
const asyncHandler = require('../../utils/asyncHandler');
const ApiError = require('../../utils/ApiError');
const { sendSuccess, sendCreated, sendPaginated } = require('../../utils/response');
const { idParam, optional, dateOnly, uuid } = require('../../utils/validators');

const router = express.Router();

const isAdminUser = (user) => user.role === ROLES.SUPER_ADMIN || user.role === ROLES.HR_ADMIN;
const actorFrom = (req) => ({
  isAdmin: isAdminUser(req.user),
  employeeId: req.user.employeeId,
});

const periodSchema = z.object({
  month: z.coerce.number().int().min(1).max(12),
  year: z.coerce.number().int().min(2000).max(2100),
});

/** Per-employee bonus / arrears / ad-hoc deductions, keyed by employee id. */
const extrasSchema = z
  .record(
    z.string().uuid(),
    z.object({
      bonus: z.coerce.number().nonnegative().optional(),
      arrears: z.coerce.number().nonnegative().optional(),
      otherDeductions: z.coerce.number().nonnegative().optional(),
    })
  )
  .optional();

const generateSchema = periodSchema.extend({
  payDate: optional(dateOnly),
  notes: optional(z.string().trim().max(2000)),
  extras: extrasSchema,
});

/* --- Employee-facing (declared before adminOnly) --------------------------- */

/**
 * The signed-in employee's own payslip history. Only released (PAID) runs are
 * visible to them — see listPayslips.
 */
router.get(
  '/payslips/me',
  validate({
    query: z.object({
      page: z.coerce.number().int().positive().optional().default(1),
      limit: z.coerce.number().int().positive().max(100).optional().default(12),
      year: optional(z.coerce.number().int().min(2000).max(2100)),
    }),
  }),
  asyncHandler(async (req, res) => {
    if (!req.user.employeeId) {
      throw ApiError.badRequest('Your account is not linked to an employee record.');
    }
    const { items, total, page, limit } = await service.listPayslips(
      req.user.employeeId,
      req.query,
      { isAdmin: false }
    );
    return sendPaginated(res, { message: 'Payslips loaded', data: items, page, limit, total });
  })
);

/** A single payslip. Ownership and release-status are enforced in the service. */
router.get(
  '/payslips/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Payslip loaded',
      data: await service.getPayslip(req.params.id, actorFrom(req)),
    });
  })
);

/* --- Everything below is admin-only ---------------------------------------- */

router.use(adminOnly);

router.get(
  '/',
  validate({
    query: z.object({
      page: z.coerce.number().int().positive().optional().default(1),
      limit: z.coerce.number().int().positive().max(100).optional().default(12),
      year: optional(z.coerce.number().int().min(2000).max(2100)),
      status: optional(
        z.enum(['DRAFT', 'PROCESSING', 'PENDING_APPROVAL', 'APPROVED', 'PAID', 'CANCELLED'])
      ),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { items, total, page, limit } = await service.listRuns(req.query);
    return sendPaginated(res, { message: 'Payroll runs loaded', data: items, page, limit, total });
  })
);

/**
 * Dry run — computes every figure without writing. Lets HR review exclusions
 * and warnings before committing.
 */
router.post(
  '/preview',
  validate({ body: generateSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Payroll preview computed',
      data: await service.preview(req.body),
    });
  })
);

router.post(
  '/generate',
  validate({ body: generateSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.generate(req.body, req);
    return sendCreated(res, {
      message: `Payroll generated for ${service.MONTHS[req.body.month - 1]} ${req.body.year}`,
      data: result,
    });
  })
);

router.get(
  '/employee/:employeeId',
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.employeeId).success) {
      throw ApiError.badRequest('Invalid employee id');
    }
    const { items, total, page, limit } = await service.listPayslips(
      req.params.employeeId,
      req.query,
      { isAdmin: true }
    );
    return sendPaginated(res, { message: 'Payslips loaded', data: items, page, limit, total });
  })
);

router.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Payroll run loaded',
      data: await service.getRun(req.params.id),
    });
  })
);

router.get(
  '/:id/bank-transfer',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Bank transfer sheet loaded',
      data: await service.getBankTransferSheet(req.params.id),
    });
  })
);

router.put(
  '/:id/approve',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Payroll approved',
      data: await service.approve(req.params.id, req),
    });
  })
);

router.put(
  '/:id/mark-paid',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Payroll marked as paid — payslips released to employees',
      data: await service.markPaid(req.params.id, req),
    });
  })
);

router.put(
  '/:id/cancel',
  validate({
    params: idParam,
    body: z.object({ reason: optional(z.string().trim().max(1000)) }),
  }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Payroll run cancelled',
      data: await service.cancel(req.params.id, req.body.reason, req),
    });
  })
);

module.exports = router;
