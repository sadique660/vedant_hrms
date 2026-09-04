'use strict';

const express = require('express');
const { z } = require('zod');
const { prisma } = require('../../config/prisma');
const validate = require('../../middleware/validate');
const { adminOnly } = require('../../middleware/rbac');
const asyncHandler = require('../../utils/asyncHandler');
const ApiError = require('../../utils/ApiError');
const auditService = require('../../services/audit.service');
const { sendSuccess, sendCreated, sendPaginated } = require('../../utils/response');
const { getPagination, getSorting } = require('../../utils/pagination');
const { slugifyCode } = require('../../utils/codes');
const { idParam, listQuery, optional, uuid } = require('../../utils/validators');

const router = express.Router();

const createSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(120),
  code: optional(z.string().trim().min(2).max(24)),
  // Seniority rank, used for org-chart ordering.
  level: z.coerce.number().int().min(1).max(20).optional().default(1),
  description: optional(z.string().trim().max(2000)),
  departmentId: optional(uuid),
  isActive: z.boolean().optional().default(true),
});

const updateSchema = createSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'Provide at least one field to update' }
);

const listSchema = listQuery.extend({
  departmentId: optional(uuid),
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
});

const INCLUDE = {
  department: { select: { id: true, name: true, code: true } },
  _count: { select: { employees: { where: { deletedAt: null } } } },
};

const shape = ({ _count, ...rest }) => ({ ...rest, employeeCount: _count.employees });

router.get(
  '/',
  validate({ query: listSchema }),
  asyncHandler(async (req, res) => {
    const { page, limit, skip, take } = getPagination(req.query);
    const orderBy = getSorting(req.query, ['title', 'level', 'createdAt'], { level: 'asc' });

    const where = {
      ...(req.query.departmentId ? { departmentId: req.query.departmentId } : {}),
      ...(req.query.isActive !== undefined ? { isActive: req.query.isActive } : {}),
      ...(req.query.search
        ? {
            OR: [
              { title: { contains: req.query.search, mode: 'insensitive' } },
              { code: { contains: req.query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.designation.findMany({ where, skip, take, orderBy, include: INCLUDE }),
      prisma.designation.count({ where }),
    ]);

    return sendPaginated(res, {
      message: 'Designations loaded',
      data: items.map(shape),
      page,
      limit,
      total,
    });
  })
);

router.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const designation = await prisma.designation.findUnique({
      where: { id: req.params.id },
      include: INCLUDE,
    });
    if (!designation) throw ApiError.notFound('Designation not found');
    return sendSuccess(res, { message: 'Designation loaded', data: shape(designation) });
  })
);

router.post(
  '/',
  adminOnly,
  validate({ body: createSchema }),
  asyncHandler(async (req, res) => {
    const code = req.body.code ? slugifyCode(req.body.code) : slugifyCode(req.body.title);

    const designation = await prisma.designation.create({
      data: { ...req.body, code },
      include: INCLUDE,
    });

    await auditService.record({
      req,
      action: 'CREATE',
      entityType: 'Designation',
      entityId: designation.id,
      description: `Created designation "${designation.title}"`,
      newValues: { title: designation.title, code: designation.code },
    });

    return sendCreated(res, { message: 'Designation created', data: shape(designation) });
  })
);

router.put(
  '/:id',
  adminOnly,
  validate({ params: idParam, body: updateSchema }),
  asyncHandler(async (req, res) => {
    const before = await prisma.designation.findUnique({ where: { id: req.params.id } });
    if (!before) throw ApiError.notFound('Designation not found');

    const data = { ...req.body };
    if (data.code) data.code = slugifyCode(data.code);

    const after = await prisma.designation.update({
      where: { id: req.params.id },
      data,
      include: INCLUDE,
    });

    await auditService.recordUpdate({
      req,
      entityType: 'Designation',
      entityId: req.params.id,
      description: `Updated designation "${after.title}"`,
      before,
      after,
    });

    return sendSuccess(res, { message: 'Designation updated', data: shape(after) });
  })
);

router.delete(
  '/:id',
  adminOnly,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const designation = await prisma.designation.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { employees: { where: { deletedAt: null } } } } },
    });
    if (!designation) throw ApiError.notFound('Designation not found');

    // Employees reference this row; deleting it would erase their job title.
    if (designation._count.employees > 0) {
      throw ApiError.conflict(
        `Cannot delete "${designation.title}" — ${designation._count.employees} employee(s) hold it. ` +
          'Reassign them first, or deactivate the designation instead.'
      );
    }

    await prisma.designation.delete({ where: { id: req.params.id } });

    await auditService.record({
      req,
      action: 'DELETE',
      entityType: 'Designation',
      entityId: req.params.id,
      description: `Deleted designation "${designation.title}"`,
      oldValues: { title: designation.title, code: designation.code },
    });

    return sendSuccess(res, { message: 'Designation deleted' });
  })
);

module.exports = router;
