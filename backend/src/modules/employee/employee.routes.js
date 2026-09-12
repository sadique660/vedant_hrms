'use strict';

const express = require('express');
const { z } = require('zod');
const service = require('./employee.service');
const schemas = require('./employee.validation');
const validate = require('../../middleware/validate');
const { adminOnly } = require('../../middleware/rbac');
const { ROLES } = require('../../config/constants');
const asyncHandler = require('../../utils/asyncHandler');
const ApiError = require('../../utils/ApiError');
const { sendSuccess, sendCreated, sendPaginated } = require('../../utils/response');
const { uuid } = require('../../utils/validators');
const { uploadAvatar } = require('../../middleware/upload');
const storageService = require('../../services/storage.service');
const { prisma } = require('../../config/prisma');
const {
  subResourceRouter,
  enforceSinglePrimaryBank,
  enforceSinglePrimaryContact,
} = require('./employee.subresource');

const router = express.Router();

const isAdminUser = (user) =>
  user.role === ROLES.SUPER_ADMIN || user.role === ROLES.HR_ADMIN;

/**
 * Resolves `:employeeId` — accepting the literal "me" — and authorises access.
 * Employees may only reach their own record; admins may reach anyone's.
 *
 * Sets req.employeeId and req.canSeeSensitive for downstream handlers.
 */
const resolveEmployee = asyncHandler(async (req, _res, next) => {
  const raw = req.params.employeeId;
  const admin = isAdminUser(req.user);

  let employeeId;
  if (raw === 'me') {
    if (!req.user.employeeId) {
      throw ApiError.badRequest('Your account is not linked to an employee record');
    }
    employeeId = req.user.employeeId;
  } else {
    if (!z.string().uuid().safeParse(raw).success) {
      throw ApiError.badRequest('Invalid employee id');
    }
    employeeId = raw;
  }

  const isSelf = employeeId === req.user.employeeId;
  // This is the ONLY gate on the full profile — everything downstream assumes
  // the caller is either an admin or the employee themselves.
  if (!admin && !isSelf) {
    throw ApiError.forbidden('You can only access your own employee record');
  }

  req.employeeId = employeeId;
  req.isSelf = isSelf;
  req.isAdmin = admin;
  return next();
});

/* --- Collection ----------------------------------------------------------- */

router.get(
  '/',
  adminOnly,
  validate({ query: schemas.listEmployeesSchema }),
  asyncHandler(async (req, res) => {
    const { items, total, page, limit } = await service.list(req.query, {
      isAdmin: isAdminUser(req.user),
    });
    return sendPaginated(res, { message: 'Employees loaded', data: items, page, limit, total });
  })
);

router.post(
  '/',
  adminOnly,
  validate({ body: schemas.createEmployeeSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.create(req.body, req);
    return sendCreated(res, {
      message: `Employee ${result.employee.employeeCode} created`,
      data: result,
    });
  })
);

/* --- Single employee ------------------------------------------------------ */

router.get(
  '/:employeeId',
  resolveEmployee,
  asyncHandler(async (req, res) => {
    // Salary is visible to admins and to the employee themselves — which, per
    // resolveEmployee, is everyone who reaches this line.
    const employee = await service.getById(req.employeeId, {
      includeSalary: true,
      // Only an admin needs to see an archived record — to restore it.
      includeArchived: isAdminUser(req.user),
    });
    return sendSuccess(res, { message: 'Employee loaded', data: employee });
  })
);

router.put(
  '/:employeeId',
  adminOnly,
  validate({ body: schemas.updateEmployeeSchema }),
  resolveEmployee,
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Employee updated',
      data: await service.update(req.employeeId, req.body, req),
    });
  })
);

router.delete(
  '/:employeeId',
  adminOnly,
  resolveEmployee,
  asyncHandler(async (req, res) => {
    await service.remove(req.employeeId, req);
    return sendSuccess(res, { message: 'Employee archived' });
  })
);

router.post(
  '/:employeeId/restore',
  adminOnly,
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.employeeId).success) {
      throw ApiError.badRequest('Invalid employee id');
    }
    return sendSuccess(res, {
      message: 'Employee restored',
      data: await service.restore(req.params.employeeId, req),
    });
  })
);

/* --- Derived views -------------------------------------------------------- */

router.get(
  '/:employeeId/leave-balance',
  resolveEmployee,
  asyncHandler(async (req, res) => {
    const year = Number.parseInt(req.query.year, 10) || new Date().getUTCFullYear();
    return sendSuccess(res, {
      message: 'Leave balance loaded',
      data: await service.getLeaveBalance(req.employeeId, year),
    });
  })
);

/* --- Profile photo --------------------------------------------------------- */

/**
 * Sets an employee's profile photo.
 *
 * Guarded by `resolveEmployee`, which accepts the literal "me" and refuses any
 * other id unless the caller is an admin - so an employee can change their own
 * picture and nobody else's.
 *
 * The previous file is deleted after the row is updated, never before: losing
 * the old photo while the new one fails to save would leave the employee with
 * no picture at all.
 */
router.post(
  '/:employeeId/photo',
  resolveEmployee,
  uploadAvatar,
  asyncHandler(async (req, res) => {
    if (!req.file) throw ApiError.badRequest('Attach an image under the field name "photo".');

    const employee = await prisma.employee.findUnique({
      where: { id: req.employeeId },
      select: { employeeCode: true, photoUrl: true },
    });
    if (!employee) throw ApiError.notFound('Employee not found');

    const stored = await storageService.saveAvatar(req.file, {
      employeeCode: employee.employeeCode,
    });

    const updated = await prisma.employee.update({
      where: { id: req.employeeId },
      data: { photoUrl: stored },
      select: { id: true, photoUrl: true },
    });

    await storageService.removeUpload(employee.photoUrl);

    return sendCreated(res, {
      message: 'Profile photo updated',
      data: { photoUrl: storageService.toPublicUrl(updated.photoUrl, req) },
    });
  })
);

router.delete(
  '/:employeeId/photo',
  resolveEmployee,
  asyncHandler(async (req, res) => {
    const employee = await prisma.employee.findUnique({
      where: { id: req.employeeId },
      select: { photoUrl: true },
    });

    await prisma.employee.update({
      where: { id: req.employeeId },
      data: { photoUrl: null },
    });
    await storageService.removeUpload(employee ? employee.photoUrl : null);

    return sendSuccess(res, { message: 'Profile photo removed', data: { photoUrl: null } });
  })
);

/* --- Salary --------------------------------------------------------------- */

router.post(
  '/:employeeId/salary',
  adminOnly,
  validate({ body: schemas.salarySchema }),
  resolveEmployee,
  asyncHandler(async (req, res) => {
    return sendCreated(res, {
      message: 'Salary structure revised',
      data: await service.reviseSalary(req.employeeId, req.body, req),
    });
  })
);

/* --- Login ---------------------------------------------------------------- */

// For an employee who cannot get in and cannot use the emailed reset link.
router.post(
  '/:employeeId/reset-password',
  adminOnly,
  validate({ body: z.object({ sendEmail: z.boolean().optional().default(true) }) }),
  resolveEmployee,
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Password reset',
      data: await service.resetLoginPassword(req.employeeId, req.body, req),
    });
  })
);

router.post(
  '/:employeeId/login',
  adminOnly,
  validate({
    body: z.object({
      role: z.enum(['HR_ADMIN', 'EMPLOYEE']).optional().default('EMPLOYEE'),
      sendEmail: z.boolean().optional().default(true),
    }),
  }),
  resolveEmployee,
  asyncHandler(async (req, res) => {
    return sendCreated(res, {
      message: 'Login created',
      data: await service.createLoginFor(req.employeeId, req.body, req),
    });
  })
);

/* --- Sub-resources -------------------------------------------------------- */

router.use(
  '/:employeeId/bank-details',
  resolveEmployee,
  subResourceRouter({
    model: 'bankDetail',
    entityType: 'Bank account',
    schema: schemas.bankSchema,
    orderBy: { isPrimary: 'desc' },
    label: (row) => `${row.bankName} ••••${String(row.accountNumber).slice(-4)}`,
    beforeWrite: enforceSinglePrimaryBank,
  })
);

router.use(
  '/:employeeId/education',
  resolveEmployee,
  subResourceRouter({
    model: 'education',
    entityType: 'Education',
    schema: schemas.educationSchema,
    orderBy: { endYear: 'desc' },
    label: (row) => `${row.degree}, ${row.institution}`,
  })
);

router.use(
  '/:employeeId/experience',
  resolveEmployee,
  subResourceRouter({
    model: 'experience',
    entityType: 'Experience',
    schema: schemas.experienceSchema,
    orderBy: { startDate: 'desc' },
    label: (row) => `${row.jobTitle} at ${row.companyName}`,
  })
);

router.use(
  '/:employeeId/emergency-contacts',
  resolveEmployee,
  subResourceRouter({
    model: 'emergencyContact',
    entityType: 'Emergency contact',
    schema: schemas.emergencyContactSchema,
    orderBy: { isPrimary: 'desc' },
    label: (row) => `${row.name} (${row.relationship})`,
    beforeWrite: enforceSinglePrimaryContact,
  })
);

router.use(
  '/:employeeId/documents',
  resolveEmployee,
  subResourceRouter({
    model: 'employeeDocument',
    entityType: 'Document',
    schema: schemas.documentSchema,
    label: (row) => row.title,
  })
);

module.exports = router;
