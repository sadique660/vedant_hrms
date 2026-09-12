'use strict';

const express = require('express');
const { z } = require('zod');

const service = require('./celebration.service');
const validate = require('../../middleware/validate');
const { adminOnly } = require('../../middleware/rbac');
const asyncHandler = require('../../utils/asyncHandler');
const { sendSuccess, sendCreated } = require('../../utils/response');
const { idParam, optional } = require('../../utils/validators');

const router = express.Router();

const dateOnly = z.coerce.date();

const celebrationBody = z.object({
  title: z.string().trim().min(2).max(160),
  date: dateOnly,
  description: optional(z.string().trim().max(2000)),
  emoji: optional(z.string().trim().max(16)),
  isRecurring: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
});

/* --- Reads (everyone) ------------------------------------------------------ */

/** The greetings the app renders as buttons, so the two cannot drift apart. */
router.get(
  '/greetings',
  asyncHandler(async (_req, res) =>
    sendSuccess(res, { message: 'Greetings loaded', data: service.GREETINGS })
  )
);

router.get(
  '/',
  validate({ query: z.object({ days: z.coerce.number().int().min(0).max(366).optional() }) }),
  asyncHandler(async (req, res) =>
    sendSuccess(res, {
      message: 'Celebrations loaded',
      data: await service.listCelebrations({
        days: req.query.days ?? 30,
        viewerUserId: req.user.id,
      }),
    })
  )
);

/** Celebrations that have passed and were wished — the history. */
router.get(
  '/past',
  validate({ query: z.object({ limit: z.coerce.number().int().min(1).max(100).optional() }) }),
  asyncHandler(async (req, res) =>
    sendSuccess(res, {
      message: 'Past celebrations loaded',
      data: await service.listPastCelebrations({
        limit: req.query.limit ?? 40,
        viewerUserId: req.user.id,
      }),
    })
  )
);

/* --- Company celebrations (admin) ----------------------------------------- */

router.get(
  '/custom',
  adminOnly,
  asyncHandler(async (_req, res) =>
    sendSuccess(res, { message: 'Company celebrations loaded', data: await service.listCustom() })
  )
);

router.post(
  '/custom',
  adminOnly,
  validate({ body: celebrationBody }),
  asyncHandler(async (req, res) =>
    sendCreated(res, {
      message: 'Celebration created',
      data: await service.createCustom(req.body, req),
    })
  )
);

router.put(
  '/custom/:id',
  adminOnly,
  validate({ params: idParam, body: celebrationBody.partial() }),
  asyncHandler(async (req, res) =>
    sendSuccess(res, {
      message: 'Celebration updated',
      data: await service.updateCustom(req.params.id, req.body, req),
    })
  )
);

router.delete(
  '/custom/:id',
  adminOnly,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const result = await service.removeCustom(req.params.id, req);
    return sendSuccess(res, {
      message: result.hidden
        ? 'Celebration hidden — its wishes were kept'
        : 'Celebration deleted',
      data: result,
    });
  })
);

/* --- One celebration and its wishes ---------------------------------------- */

/*
 * Declared after /past and /custom so those are not swallowed by :key, which
 * would otherwise match them and fail on a malformed key.
 */
const keyParam = z.object({ key: z.string().trim().min(5).max(120) });

router.get(
  '/:key',
  validate({ params: keyParam }),
  asyncHandler(async (req, res) =>
    sendSuccess(res, {
      message: 'Celebration loaded',
      data: await service.getCelebration(req.params.key, req.user.id),
    })
  )
);

router.get(
  '/:key/wishes',
  validate({ params: keyParam }),
  asyncHandler(async (req, res) =>
    sendSuccess(res, { message: 'Wishes loaded', data: await service.listWishes(req.params.key) })
  )
);

router.post(
  '/:key/wishes',
  validate({
    params: keyParam,
    body: z.object({
      message: optional(z.string().trim().max(500)),
      emoji: optional(z.string().trim().max(16)),
    }),
  }),
  asyncHandler(async (req, res) =>
    sendCreated(res, {
      message: 'Your wish has been added',
      data: await service.addWish(
        {
          key: req.params.key,
          senderUserId: req.user.id,
          message: req.body.message,
          emoji: req.body.emoji,
        },
        req
      ),
    })
  )
);

module.exports = router;
