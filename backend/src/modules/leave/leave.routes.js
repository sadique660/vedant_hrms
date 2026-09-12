'use strict';

const express = require('express');
const { z } = require('zod');
const { prisma } = require('../../config/prisma');
const service = require('./leave.service');
const schemas = require('./leave.validation');
const validate = require('../../middleware/validate');
const { adminOnly } = require('../../middleware/rbac');
const { ROLES } = require('../../config/constants');
const asyncHandler = require('../../utils/asyncHandler');
const ApiError = require('../../utils/ApiError');
const auditService = require('../../services/audit.service');
const { sendSuccess, sendCreated, sendPaginated } = require('../../utils/response');
const { idParam, optional, uuid } = require('../../utils/validators');

const router = express.Router();

const isAdminUser = (user) => user.role === ROLES.SUPER_ADMIN || user.role === ROLES.HR_ADMIN;

function actorFrom(req) {
  return { isAdmin: isAdminUser(req.user), employeeId: req.user.employeeId };
}

function requireOwnEmployee(req) {
  if (!req.user.employeeId) {
    throw ApiError.badRequest('Your account is not linked to an employee record.');
  }
  return req.user.employeeId;
}

/* --- Leave types ---------------------------------------------------------- */

// Listing is open to everyone — the apply form needs it.
router.get(
  '/types',
  asyncHandler(async (req, res) => {
    const where = req.query.includeInactive === 'true' && isAdminUser(req.user)
      ? {}
      : { isActive: true };

    const types = await prisma.leaveType.findMany({ where, orderBy: { name: 'asc' } });
    return sendSuccess(res, { message: 'Leave types loaded', data: types });
  })
);

router.post(
  '/types',
  adminOnly,
  validate({ body: schemas.leaveTypeSchema }),
  asyncHandler(async (req, res) => {
    const type = await prisma.leaveType.create({ data: req.body });
    await auditService.record({
      req,
      action: 'CREATE',
      entityType: 'LeaveType',
      entityId: type.id,
      description: `Created leave type "${type.name}"`,
      newValues: { name: type.name, code: type.code, annualQuota: type.annualQuota },
    });
    return sendCreated(res, { message: 'Leave type created', data: type });
  })
);

router.put(
  '/types/:id',
  adminOnly,
  validate({ params: idParam, body: schemas.leaveTypeUpdateSchema }),
  asyncHandler(async (req, res) => {
    const before = await prisma.leaveType.findUnique({ where: { id: req.params.id } });
    if (!before) throw ApiError.notFound('Leave type not found');

    /*
     * Turning off the last enabled type closes leave for the whole company.
     *
     * The apply form then has nothing to offer, so its submit button can never
     * enable and employees get a dead screen with no explanation. That is a
     * reasonable thing to decide and an unreasonable thing to do by accident,
     * and it has happened three times from a settings toggle that looked
     * harmless — so it is refused here rather than only warned about in one
     * screen, which leaves any other client free to repeat it.
     */
    if (before.isActive && req.body.isActive === false && !req.body.confirmCloseLeave) {
      const stillEnabled = await prisma.leaveType.count({
        where: { isActive: true, id: { not: req.params.id } },
      });

      if (stillEnabled === 0) {
        throw ApiError.conflict(
          `"${before.name}" is the only enabled leave type. Turning it off means nobody can ` +
            'apply for leave at all — the apply form in the app will be empty. Enable another ' +
            'type first, or repeat this with confirmCloseLeave to close leave deliberately.'
        );
      }
    }

    const { confirmCloseLeave: _confirm, ...changes } = req.body;
    const after = await prisma.leaveType.update({ where: { id: req.params.id }, data: changes });
    await auditService.recordUpdate({
      req,
      entityType: 'LeaveType',
      entityId: req.params.id,
      description: `Updated leave type "${after.name}"`,
      before,
      after,
    });
    return sendSuccess(res, { message: 'Leave type updated', data: after });
  })
);

router.delete(
  '/types/:id',
  adminOnly,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const type = await prisma.leaveType.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { requests: true } } },
    });
    if (!type) throw ApiError.notFound('Leave type not found');

    // History references this row; deleting it would orphan past requests.
    if (type._count.requests > 0) {
      throw ApiError.conflict(
        `"${type.name}" has ${type._count.requests} request(s) against it. ` +
          'Deactivate it instead of deleting.'
      );
    }

    await prisma.leaveType.delete({ where: { id: req.params.id } });
    await auditService.record({
      req,
      action: 'DELETE',
      entityType: 'LeaveType',
      entityId: req.params.id,
      description: `Deleted leave type "${type.name}"`,
    });
    return sendSuccess(res, { message: 'Leave type deleted' });
  })
);

/* --- Balances ------------------------------------------------------------- */

router.get(
  '/balance',
  asyncHandler(async (req, res) => {
    const year = Number.parseInt(req.query.year, 10) || new Date().getUTCFullYear();

    // Admins may inspect anyone's balance; employees only their own.
    const targetId =
      req.query.employeeId && isAdminUser(req.user)
        ? req.query.employeeId
        : requireOwnEmployee(req);

    return sendSuccess(res, {
      message: 'Leave balance loaded',
      data: await service.getBalances(targetId, year),
    });
  })
);

// The paid-leave balance, so an employee can see what is actually free to take
// - including days carried in from earlier months - before applying rather
// than after being told it wasn't.
router.get(
  '/allowance',
  asyncHandler(async (req, res) => {
    const targetId =
      req.query.employeeId && isAdminUser(req.user)
        ? req.query.employeeId
        : requireOwnEmployee(req);

    const when = req.query.month ? new Date(`${req.query.month}-01T00:00:00.000Z`) : new Date();
    if (Number.isNaN(when.getTime())) {
      throw ApiError.badRequest('month must look like 2026-09');
    }

    return sendSuccess(res, {
      message: 'Leave allowance loaded',
      data: await service.getPaidLeaveAllowance(targetId, when),
    });
  })
);

router.post(
  '/balance/adjust',
  adminOnly,
  validate({ body: schemas.adjustBalanceSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Balance adjusted',
      data: await service.adjustBalance(req.body, req),
    });
  })
);

/* --- Calendar ------------------------------------------------------------- */

router.get(
  '/calendar',
  validate({ query: schemas.calendarSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Leave calendar loaded',
      data: await service.getCalendar(req.query),
    });
  })
);

/* --- Requests ------------------------------------------------------------- */

router.get(
  '/',
  validate({ query: schemas.listSchema }),
  asyncHandler(async (req, res) => {
    // Employees are always scoped to themselves regardless of what they ask for.
    const wantsAll = req.query.scope === 'all' && isAdminUser(req.user);
    const { items, total, page, limit, counts } = await service.list(
      req.query,
      wantsAll ? {} : { employeeId: requireOwnEmployee(req) }
    );

    return sendPaginated(res, {
      message: 'Leave requests loaded',
      data: { items, counts },
      page,
      limit,
      total,
    });
  })
);

router.post(
  '/',
  validate({ body: schemas.applySchema }),
  asyncHandler(async (req, res) => {
    return sendCreated(res, {
      message: 'Leave request submitted',
      data: await service.apply(requireOwnEmployee(req), req.body, req),
    });
  })
);

/**
 * Dry-run the day calculation so the apply form can show "this costs 3 days"
 * before the employee commits.
 */
router.post(
  '/preview',
  validate({
    body: z
      .object({
        leaveTypeId: uuid,
        startDate: z.coerce.date(),
        endDate: z.coerce.date(),
        dayPart: optional(z.enum(schemas.DAY_PARTS)),
      })
      .refine((data) => data.endDate >= data.startDate, {
        message: 'End date cannot be before the start date',
        path: ['endDate'],
      }),
  }),
  asyncHandler(async (req, res) => {
    const employeeId = requireOwnEmployee(req);
    const [employee, leaveType] = await Promise.all([
      prisma.employee.findUnique({
        where: { id: employeeId },
        select: { officeLocationId: true },
      }),
      prisma.leaveType.findUnique({ where: { id: req.body.leaveTypeId } }),
    ]);

    if (!leaveType) throw ApiError.notFound('Leave type not found');

    const toDate = (value) =>
      new Date(`${new Date(value).toISOString().slice(0, 10)}T00:00:00.000Z`);

    const result = await service.calculateLeaveDays({
      startDate: toDate(req.body.startDate),
      endDate: toDate(req.body.endDate),
      dayPart: req.body.dayPart || 'FULL_DAY',
      leaveType,
      officeLocationId: employee ? employee.officeLocationId : null,
    });

    const balances = await service.getBalances(employeeId, toDate(req.body.startDate).getUTCFullYear());
    const balance = balances.find((row) => row.leaveType.id === leaveType.id);

    return sendSuccess(res, {
      message: 'Leave preview',
      data: {
        totalDays: result.totalDays,
        breakdown: result.breakdown,
        available: balance ? balance.available : 0,
        sufficient: balance
          ? result.totalDays <= balance.available + Number(leaveType.maxNegativeBalance)
          : Number(leaveType.maxNegativeBalance) >= result.totalDays,
      },
    });
  })
);

router.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Leave request loaded',
      data: await service.getById(req.params.id, actorFrom(req)),
    });
  })
);

router.put(
  '/:id/approve',
  adminOnly,
  validate({ params: idParam, body: schemas.reviewSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Leave approved',
      data: await service.review(
        req.params.id,
        { approve: true, reviewNote: req.body.reviewNote },
        req
      ),
    });
  })
);

router.put(
  '/:id/reject',
  adminOnly,
  validate({ params: idParam, body: schemas.rejectSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Leave rejected',
      data: await service.review(
        req.params.id,
        { approve: false, reviewNote: req.body.reviewNote },
        req
      ),
    });
  })
);

router.put(
  '/:id/cancel',
  validate({ params: idParam, body: schemas.cancelSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Leave request cancelled',
      data: await service.cancel(req.params.id, req.body, actorFrom(req), req),
    });
  })
);

module.exports = router;
