'use strict';

const express = require('express');
const { z } = require('zod');
const service = require('./department.service');
const validate = require('../../middleware/validate');
const { adminOnly } = require('../../middleware/rbac');
const asyncHandler = require('../../utils/asyncHandler');
const { sendSuccess, sendCreated, sendPaginated } = require('../../utils/response');
const { idParam, listQuery, optional, uuid } = require('../../utils/validators');

const router = express.Router();

const createSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  code: optional(z.string().trim().min(2).max(24)),
  description: optional(z.string().trim().max(2000)),
  headId: optional(uuid),
  isActive: z.boolean().optional().default(true),
});

// Every field optional on update, but at least one must be present.
const updateSchema = createSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'Provide at least one field to update' }
);

const listSchema = listQuery.extend({
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
});

// Reading the org chart is fine for any signed-in user; writing is admin-only.
router.get(
  '/',
  validate({ query: listSchema }),
  asyncHandler(async (req, res) => {
    const { items, total, page, limit } = await service.list(req.query);
    return sendPaginated(res, { message: 'Departments loaded', data: items, page, limit, total });
  })
);

router.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Department loaded',
      data: await service.getById(req.params.id),
    });
  })
);

router.post(
  '/',
  adminOnly,
  validate({ body: createSchema }),
  asyncHandler(async (req, res) => {
    return sendCreated(res, {
      message: 'Department created',
      data: await service.create(req.body, req),
    });
  })
);

router.put(
  '/:id',
  adminOnly,
  validate({ params: idParam, body: updateSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Department updated',
      data: await service.update(req.params.id, req.body, req),
    });
  })
);

router.delete(
  '/:id',
  adminOnly,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    await service.remove(req.params.id, req);
    return sendSuccess(res, { message: 'Department deleted' });
  })
);

module.exports = router;
