'use strict';

const express = require('express');
const { prisma } = require('../../config/prisma');
const validate = require('../../middleware/validate');
const asyncHandler = require('../../utils/asyncHandler');
const ApiError = require('../../utils/ApiError');
const auditService = require('../../services/audit.service');
const { sendSuccess, sendCreated } = require('../../utils/response');
const { idParam } = require('../../utils/validators');

/**
 * Builds CRUD routes for a collection hanging off an employee
 * (/employees/:employeeId/<path>). All five sub-resources have the same shape,
 * so they share one implementation rather than five near-identical files.
 *
 * Mounted with `mergeParams`, so :employeeId from the parent router is visible.
 */
function subResourceRouter({
  model,
  entityType,
  schema,
  orderBy = { createdAt: 'desc' },
  label = (row) => row.id,
  /** Called before create/update to enforce collection-level invariants. */
  beforeWrite,
}) {
  const router = express.Router({ mergeParams: true });
  const delegate = () => prisma[model];

  async function assertOwnership(id, employeeId) {
    const row = await delegate().findUnique({ where: { id } });
    if (!row || row.employeeId !== employeeId) {
      throw ApiError.notFound(`${entityType} not found for this employee`);
    }
    return row;
  }

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const rows = await delegate().findMany({
        where: { employeeId: req.employeeId },
        orderBy,
      });
      return sendSuccess(res, { message: `${entityType} list loaded`, data: rows });
    })
  );

  router.post(
    '/',
    validate({ body: schema }),
    asyncHandler(async (req, res) => {
      if (beforeWrite) await beforeWrite(prisma, req.employeeId, req.body);

      const row = await delegate().create({
        data: { ...req.body, employeeId: req.employeeId },
      });

      await auditService.record({
        req,
        action: 'CREATE',
        entityType,
        entityId: row.id,
        description: `Added ${entityType.toLowerCase()} "${label(row)}"`,
        newValues: req.body,
      });

      return sendCreated(res, { message: `${entityType} added`, data: row });
    })
  );

  router.put(
    '/:id',
    validate({ params: idParam, body: schema.partial ? schema.partial() : schema }),
    asyncHandler(async (req, res) => {
      const before = await assertOwnership(req.params.id, req.employeeId);
      if (beforeWrite) await beforeWrite(prisma, req.employeeId, req.body, req.params.id);

      const after = await delegate().update({ where: { id: req.params.id }, data: req.body });

      await auditService.recordUpdate({
        req,
        entityType,
        entityId: req.params.id,
        description: `Updated ${entityType.toLowerCase()} "${label(after)}"`,
        before,
        after,
      });

      return sendSuccess(res, { message: `${entityType} updated`, data: after });
    })
  );

  router.delete(
    '/:id',
    validate({ params: idParam }),
    asyncHandler(async (req, res) => {
      const row = await assertOwnership(req.params.id, req.employeeId);
      await delegate().delete({ where: { id: req.params.id } });

      await auditService.record({
        req,
        action: 'DELETE',
        entityType,
        entityId: req.params.id,
        description: `Removed ${entityType.toLowerCase()} "${label(row)}"`,
        oldValues: row,
      });

      return sendSuccess(res, { message: `${entityType} removed` });
    })
  );

  return router;
}

/** Only one bank account may be primary — salary credits to exactly one. */
async function enforceSinglePrimaryBank(client, employeeId, payload, excludeId) {
  if (!payload.isPrimary) return;
  await client.bankDetail.updateMany({
    where: { employeeId, isPrimary: true, ...(excludeId ? { NOT: { id: excludeId } } : {}) },
    data: { isPrimary: false },
  });
}

/** Same rule for the primary emergency contact. */
async function enforceSinglePrimaryContact(client, employeeId, payload, excludeId) {
  if (!payload.isPrimary) return;
  await client.emergencyContact.updateMany({
    where: { employeeId, isPrimary: true, ...(excludeId ? { NOT: { id: excludeId } } : {}) },
    data: { isPrimary: false },
  });
}

module.exports = {
  subResourceRouter,
  enforceSinglePrimaryBank,
  enforceSinglePrimaryContact,
};
