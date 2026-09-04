'use strict';

const { prisma } = require('../config/prisma');
const logger = require('../utils/logger');
const { ROLES } = require('../config/constants');

/**
 * Creates an in-app notification. Swallows errors: a notification failure must
 * never fail the action that triggered it.
 */
async function notify({ userId, type, title, message, actionUrl, entityType, entityId, channel = 'IN_APP' }) {
  if (!userId) return null;
  try {
    return await prisma.notification.create({
      data: {
        userId,
        type,
        channel,
        title,
        message,
        actionUrl,
        entityType,
        entityId,
        isSent: channel === 'IN_APP',
        sentAt: channel === 'IN_APP' ? new Date() : null,
      },
    });
  } catch (error) {
    logger.error(`Notification create failed for user ${userId} :: ${error.message}`);
    return null;
  }
}

async function notifyMany(userIds, payload) {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (unique.length === 0) return 0;

  try {
    const { count } = await prisma.notification.createMany({
      data: unique.map((userId) => ({
        userId,
        type: payload.type,
        channel: payload.channel || 'IN_APP',
        title: payload.title,
        message: payload.message,
        actionUrl: payload.actionUrl,
        entityType: payload.entityType,
        entityId: payload.entityId,
        isSent: true,
        sentAt: new Date(),
      })),
    });
    return count;
  } catch (error) {
    logger.error(`Bulk notification failed :: ${error.message}`);
    return 0;
  }
}

/** Every active SUPER_ADMIN and HR_ADMIN — the approval inbox audience. */
async function getAdminUserIds() {
  const admins = await prisma.user.findMany({
    where: { role: { in: [ROLES.SUPER_ADMIN, ROLES.HR_ADMIN] }, isActive: true },
    select: { id: true },
  });
  return admins.map((a) => a.id);
}

async function notifyAdmins(payload) {
  return notifyMany(await getAdminUserIds(), payload);
}

async function listForUser(userId, { page = 1, limit = 20, unreadOnly = false } = {}) {
  const where = { userId, ...(unreadOnly ? { isRead: false } : {}) };

  const [items, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, isRead: false } }),
  ]);

  return { items, total, unreadCount };
}

async function markAsRead(userId, notificationId) {
  // updateMany (not update) so a mismatched userId is a no-op rather than a
  // cross-tenant write.
  const { count } = await prisma.notification.updateMany({
    where: { id: notificationId, userId, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  return count;
}

async function markAllAsRead(userId) {
  const { count } = await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  return count;
}

module.exports = {
  notify,
  notifyMany,
  notifyAdmins,
  getAdminUserIds,
  listForUser,
  markAsRead,
  markAllAsRead,
};
