'use strict';

const express = require('express');
const service = require('./notice.service');
const schemas = require('./notice.validation');
const validate = require('../../middleware/validate');
const { adminOnly } = require('../../middleware/rbac');
const { ROLES } = require('../../config/constants');
const asyncHandler = require('../../utils/asyncHandler');
const { sendSuccess, sendCreated, sendPaginated } = require('../../utils/response');
const { idParam } = require('../../utils/validators');

const router = express.Router();

const isAdminUser = (user) => user.role === ROLES.SUPER_ADMIN || user.role === ROLES.HR_ADMIN;
const ctx = (req) => ({ user: req.user, isAdmin: isAdminUser(req.user) });

/* --- Reads (everyone, scoped by audience) --------------------------------- */

router.get(
  '/',
  validate({ query: schemas.listNoticesSchema }),
  asyncHandler(async (req, res) => {
    const { items, total, page, limit, unreadCount } = await service.list(req.query, ctx(req));
    return sendPaginated(res, {
      message: 'Notices loaded',
      data: { items, unreadCount },
      page,
      limit,
      total,
    });
  })
);

/** Badge count for the topbar. */
router.get(
  '/unread-count',
  asyncHandler(async (req, res) => {
    const employee = req.user.employee || null;
    const count = await service.countUnread({
      userId: req.user.id,
      employeeId: req.user.employeeId,
      departmentId: employee ? employee.departmentId : null,
    });
    return sendSuccess(res, { message: 'Unread count loaded', data: { count } });
  })
);

router.post(
  '/mark-all-read',
  asyncHandler(async (req, res) => {
    const count = await service.markAllAsRead(req.user);
    return sendSuccess(res, { message: `${count} notice(s) marked as read`, data: { count } });
  })
);

/* --- Writes (admin) ------------------------------------------------------- */

router.post(
  '/',
  adminOnly,
  validate({ body: schemas.createNoticeSchema }),
  asyncHandler(async (req, res) => {
    const notice = await service.create(req.body, req);
    return sendCreated(res, {
      message:
        notice.status === 'PUBLISHED'
          ? 'Notice published'
          : notice.status === 'SCHEDULED'
            ? 'Notice scheduled'
            : 'Notice saved as draft',
      data: notice,
    });
  })
);

/* --- Single notice -------------------------------------------------------- */

router.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Notice loaded',
      data: await service.getById(req.params.id, ctx(req)),
    });
  })
);

router.post(
  '/:id/read',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const unreadCount = await service.markAsRead(req.params.id, req.user);
    return sendSuccess(res, { message: 'Marked as read', data: { unreadCount } });
  })
);

router.get(
  '/:id/receipts',
  adminOnly,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Read receipts loaded',
      data: await service.getReadReceipts(req.params.id),
    });
  })
);

router.put(
  '/:id',
  adminOnly,
  validate({ params: idParam, body: schemas.updateNoticeSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Notice updated',
      data: await service.update(req.params.id, req.body, req),
    });
  })
);

router.put(
  '/:id/publish',
  adminOnly,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Notice published',
      data: await service.publish(req.params.id, req),
    });
  })
);

router.put(
  '/:id/archive',
  adminOnly,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Notice archived',
      data: await service.archive(req.params.id, req),
    });
  })
);

router.delete(
  '/:id',
  adminOnly,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    await service.remove(req.params.id, req);
    return sendSuccess(res, { message: 'Notice deleted' });
  })
);

module.exports = router;
