'use strict';

const express = require('express');
const service = require('./settings.admin.service');
const schemas = require('./settings.validation');
const validate = require('../../middleware/validate');
const { adminOnly } = require('../../middleware/rbac');
const asyncHandler = require('../../utils/asyncHandler');
const { sendSuccess } = require('../../utils/response');
const settingsService = require('../../services/settings.service');
const mailService = require('../../services/mail.service');

const router = express.Router();

/**
 * Public settings only — company name, logo and the like, which the UI needs
 * before anyone opens the admin screens. Never exposes the full table.
 */
router.get(
  '/public',
  asyncHandler(async (_req, res) => {
    const all = await settingsService.loadAll();
    const { prisma } = require('../../config/prisma');
    const publicKeys = await prisma.setting.findMany({
      where: { isPublic: true },
      select: { key: true },
    });

    const data = Object.fromEntries(
      publicKeys.map(({ key }) => [key, all[key]]).filter(([, value]) => value !== undefined)
    );

    return sendSuccess(res, { message: 'Public settings loaded', data });
  })
);

// Everything below is admin-only.
router.use(adminOnly);

/*
 * What this server can actually send mail with.
 *
 * Mail settings come from the host's environment, so working credentials on a
 * laptop or in another application prove nothing about the deployed server —
 * different variables, different network. This reports what the running
 * process holds and whether the SMTP host answers it, without revealing the
 * password.
 */
router.get(
  '/mail/diagnostics',
  asyncHandler(async (_req, res) => {
    return sendSuccess(res, {
      message: 'Mail diagnostics',
      data: await mailService.diagnose(),
    });
  })
);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    return sendSuccess(res, {
      message: 'Settings loaded',
      data: await service.listGrouped(),
    });
  })
);

router.put(
  '/',
  validate({ body: schemas.updateSettingsSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.updateMany(req.body, req);
    return sendSuccess(res, {
      message:
        result.updated === 0
          ? 'No changes to save'
          : `${result.updated} setting(s) updated`,
      data: result,
    });
  })
);

/* --- Office locations ------------------------------------------------------ */

router.get(
  '/offices',
  asyncHandler(async (_req, res) => {
    return sendSuccess(res, {
      message: 'Office locations loaded',
      data: await service.listOffices(),
    });
  })
);

router.put(
  '/offices/:id',
  validate({ params: schemas.officeIdParam, body: schemas.updateOfficeSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.updateOffice(req.params.id, req.body, req);
    return sendSuccess(res, {
      message: result.affectsAttendance
        ? 'Office updated — the new values apply from the next check-in onward'
        : 'Office updated',
      data: result.office,
    });
  })
);

module.exports = router;
