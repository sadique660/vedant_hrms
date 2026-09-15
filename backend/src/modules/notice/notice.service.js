'use strict';

const { prisma } = require('../../config/prisma');
const { fullName } = require('../../utils/name');
const storageService = require('../../services/storage.service');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const { getPagination } = require('../../utils/pagination');
const auditService = require('../../services/audit.service');
const mailService = require('../../services/mail.service');
const notificationService = require('../../services/notification.service');

/* --- Visibility ----------------------------------------------------------- */

/**
 * The Prisma `where` clause deciding which notices an employee may see.
 *
 * This is the security boundary for the module: a DEPARTMENT notice must never
 * reach another department, and a SPECIFIC_EMPLOYEES notice must never reach
 * anyone outside its recipient list. Every employee-facing read goes through
 * here — do not hand-roll a filter elsewhere.
 */
function visibilityFilter({ employeeId, departmentId }) {
  const now = new Date();

  return {
    status: 'PUBLISHED',
    // A scheduled notice that has not reached its publish time stays hidden
    // even if something flipped its status early.
    OR: [{ publishAt: null }, { publishAt: { lte: now } }],
    AND: [
      { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      {
        OR: [
          { audience: 'EVERYONE' },
          // Guarded against a null departmentId: without this, an employee
          // with no department would match every departmental notice.
          ...(departmentId ? [{ audience: 'DEPARTMENT', departmentId }] : []),
          ...(employeeId
            ? [{ audience: 'SPECIFIC_EMPLOYEES', recipients: { some: { employeeId } } }]
            : []),
        ],
      },
    ],
  };
}

const LIST_INCLUDE = (userId) => ({
  department: { select: { id: true, name: true, code: true } },
  createdBy: {
    select: {
      id: true,
      email: true,
      employee: { select: { firstName: true,
          middleName: true, lastName: true, photoUrl: true } },
    },
  },
  reads: userId ? { where: { userId }, select: { id: true, readAt: true }, take: 1 } : false,
  _count: { select: { reads: true, recipients: true } },
});

function shape(notice, { userId } = {}) {
  const { reads, _count, createdBy, ...rest } = notice;

  return {
    ...rest,
    isRead: Array.isArray(reads) ? reads.length > 0 : false,
    readAt: Array.isArray(reads) && reads[0] ? reads[0].readAt : null,
    readCount: _count ? _count.reads : undefined,
    recipientCount: _count ? _count.recipients : undefined,
    author: createdBy
      ? {
          id: createdBy.id,
          email: createdBy.email,
          name: createdBy.employee
            ? fullName(createdBy.employee)
            : createdBy.email,
          photoUrl: createdBy.employee ? createdBy.employee.photoUrl : null,
        }
      : null,
  };
}

/* --- Reads ---------------------------------------------------------------- */

async function list(query, { user, isAdmin }) {
  const { page, limit, skip, take } = getPagination(query);

  const employee = user.employee || null;
  const wantsAll = isAdmin && query.scope === 'all';

  const where = wantsAll
    ? {
        // The admin console: every notice regardless of status or audience.
        ...(query.status ? { status: query.status } : {}),
        ...(query.priority ? { priority: query.priority } : {}),
        ...(query.audience ? { audience: query.audience } : {}),
        ...(query.departmentId ? { departmentId: query.departmentId } : {}),
        ...(query.search
          ? {
              OR: [
                { title: { contains: query.search, mode: 'insensitive' } },
                { content: { contains: query.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }
    : {
        ...visibilityFilter({
          employeeId: user.employeeId,
          departmentId: employee ? employee.departmentId : null,
        }),
        ...(query.priority ? { priority: query.priority } : {}),
        ...(query.search
          ? {
              title: { contains: query.search, mode: 'insensitive' },
            }
          : {}),
      };

  const [items, total] = await Promise.all([
    prisma.notice.findMany({
      where,
      skip,
      take,
      // Pinned first, then newest published.
      orderBy: [{ isPinned: 'desc' }, { publishAt: 'desc' }, { createdAt: 'desc' }],
      include: LIST_INCLUDE(user.id),
    }),
    prisma.notice.count({ where }),
  ]);

  const shaped = items.map((notice) => shape(notice, { userId: user.id }));

  // Filtering unread in SQL would need a NOT EXISTS against notice_reads;
  // doing it here keeps the query simple at the cost of a short page.
  const filtered = query.unreadOnly ? shaped.filter((notice) => !notice.isRead) : shaped;

  const unreadCount = wantsAll
    ? undefined
    : await countUnread({
        userId: user.id,
        employeeId: user.employeeId,
        departmentId: employee ? employee.departmentId : null,
      });

  return { items: filtered, total, page, limit, unreadCount };
}

/** How many visible notices this user has not opened. */
async function countUnread({ userId, employeeId, departmentId }) {
  const visible = await prisma.notice.count({
    where: visibilityFilter({ employeeId, departmentId }),
  });

  const read = await prisma.noticeRead.count({
    where: {
      userId,
      notice: visibilityFilter({ employeeId, departmentId }),
    },
  });

  return Math.max(0, visible - read);
}

async function getById(id, { user, isAdmin }) {
  const notice = await prisma.notice.findUnique({
    where: { id },
    include: {
      ...LIST_INCLUDE(user.id),
      recipients: isAdmin
        ? {
            include: {
              employee: {
                select: { id: true, employeeCode: true, firstName: true,
          middleName: true, lastName: true },
              },
            },
          }
        : false,
    },
  });

  if (!notice) throw ApiError.notFound('Notice not found');

  if (!isAdmin) {
    // Re-run the visibility filter as a targeted query rather than trusting the
    // id: an employee guessing a UUID must not read another department's notice.
    const employee = user.employee || null;
    const visible = await prisma.notice.findFirst({
      where: {
        id,
        ...visibilityFilter({
          employeeId: user.employeeId,
          departmentId: employee ? employee.departmentId : null,
        }),
      },
      select: { id: true },
    });

    if (!visible) throw ApiError.notFound('Notice not found');
  }

  return shape(notice, { userId: user.id });
}

/** Who has and has not opened a notice. Admin-only. */
async function getReadReceipts(id) {
  const notice = await prisma.notice.findUnique({
    where: { id },
    include: {
      department: { select: { id: true, name: true } },
      recipients: { select: { employeeId: true } },
    },
  });
  if (!notice) throw ApiError.notFound('Notice not found');

  // Work out the intended audience, then subtract who has read it.
  const audienceWhere = {
    deletedAt: null,
    status: { notIn: ['RESIGNED', 'TERMINATED'] },
    ...(notice.audience === 'DEPARTMENT' ? { departmentId: notice.departmentId } : {}),
    ...(notice.audience === 'SPECIFIC_EMPLOYEES'
      ? { id: { in: notice.recipients.map((r) => r.employeeId) } }
      : {}),
  };

  const [audience, reads] = await Promise.all([
    prisma.employee.findMany({
      where: audienceWhere,
      orderBy: { employeeCode: 'asc' },
      select: {
        id: true,
        employeeCode: true,
        firstName: true,
        middleName: true,
        lastName: true,
        photoUrl: true,
        department: { select: { name: true } },
        user: { select: { id: true } },
      },
    }),
    prisma.noticeRead.findMany({ where: { noticeId: id }, select: { userId: true, readAt: true } }),
  ]);

  const readByUserId = new Map(reads.map((row) => [row.userId, row.readAt]));

  const rows = audience.map((employee) => ({
    employee: {
      id: employee.id,
      employeeCode: employee.employeeCode,
      fullName: fullName(employee),
      photoUrl: storageService.mediaUrl(employee.photoUrl),
      department: employee.department ? employee.department.name : null,
    },
    // Someone with no login can never read it — surfaced rather than hidden.
    hasLogin: Boolean(employee.user),
    readAt: employee.user ? readByUserId.get(employee.user.id) || null : null,
  }));

  return {
    noticeId: id,
    title: notice.title,
    audienceSize: rows.length,
    readCount: rows.filter((row) => row.readAt).length,
    rows,
  };
}

/* --- Writes --------------------------------------------------------------- */

/**
 * A notice asked to publish with a future `publishAt` becomes SCHEDULED — the
 * cron flips it to PUBLISHED at the right time. Without this it would be
 * immediately visible despite the schedule.
 */
function resolveStatus(requestedStatus, publishAt) {
  if (requestedStatus !== 'PUBLISHED' && requestedStatus !== 'SCHEDULED') {
    return { status: requestedStatus, publishAt };
  }

  const now = new Date();
  if (publishAt && new Date(publishAt) > now) {
    return { status: 'SCHEDULED', publishAt: new Date(publishAt) };
  }
  return { status: 'PUBLISHED', publishAt: publishAt ? new Date(publishAt) : now };
}

async function create(payload, req) {
  const { employeeIds, ...data } = payload;

  if (data.audience === 'DEPARTMENT') {
    const exists = await prisma.department.count({ where: { id: data.departmentId } });
    if (!exists) throw ApiError.badRequest('The selected department does not exist');
  }

  if (data.audience === 'SPECIFIC_EMPLOYEES') {
    const found = await prisma.employee.count({
      where: { id: { in: employeeIds }, deletedAt: null },
    });
    if (found !== employeeIds.length) {
      throw ApiError.badRequest('One or more selected employees do not exist');
    }
  }

  // Only a departmental notice keeps a departmentId.
  if (data.audience !== 'DEPARTMENT') data.departmentId = undefined;

  const { status, publishAt } = resolveStatus(data.status, data.publishAt);

  const notice = await prisma.notice.create({
    data: {
      ...data,
      status,
      publishAt,
      createdById: req.user.id,
      ...(data.audience === 'SPECIFIC_EMPLOYEES' && employeeIds
        ? { recipients: { create: employeeIds.map((employeeId) => ({ employeeId })) } }
        : {}),
    },
    include: LIST_INCLUDE(req.user.id),
  });

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'Notice',
    entityId: notice.id,
    description: `Created notice "${notice.title}" (${status.toLowerCase()}, ${notice.audience.toLowerCase()})`,
    newValues: { title: notice.title, audience: notice.audience, status },
  });

  if (status === 'PUBLISHED') await fanOut(notice);

  return shape(notice, { userId: req.user.id });
}

async function update(id, payload, req) {
  const before = await prisma.notice.findUnique({ where: { id } });
  if (!before) throw ApiError.notFound('Notice not found');

  const { employeeIds, ...data } = payload;

  if (data.audience && data.audience !== 'DEPARTMENT') data.departmentId = null;

  const resolved =
    data.status || data.publishAt !== undefined
      ? resolveStatus(data.status || before.status, data.publishAt ?? before.publishAt)
      : {};

  const after = await prisma.$transaction(async (tx) => {
    if (employeeIds) {
      await tx.noticeRecipient.deleteMany({ where: { noticeId: id } });
      if (employeeIds.length > 0) {
        await tx.noticeRecipient.createMany({
          data: employeeIds.map((employeeId) => ({ noticeId: id, employeeId })),
          skipDuplicates: true,
        });
      }
    }

    return tx.notice.update({
      where: { id },
      data: { ...data, ...resolved },
      include: LIST_INCLUDE(req.user.id),
    });
  });

  await auditService.recordUpdate({
    req,
    entityType: 'Notice',
    entityId: id,
    description: `Updated notice "${after.title}"`,
    before,
    after,
  });

  // Publishing an existing draft notifies for the first time.
  if (before.status !== 'PUBLISHED' && after.status === 'PUBLISHED') {
    await fanOut(after);
  }

  return shape(after, { userId: req.user.id });
}

/** Publishes immediately, whatever the schedule said. */
async function publish(id, req) {
  const notice = await prisma.notice.findUnique({ where: { id } });
  if (!notice) throw ApiError.notFound('Notice not found');

  if (notice.status === 'PUBLISHED') {
    throw ApiError.badRequest('This notice is already published.');
  }
  if (notice.status === 'ARCHIVED') {
    throw ApiError.badRequest('An archived notice cannot be published. Duplicate it instead.');
  }

  const updated = await prisma.notice.update({
    where: { id },
    data: { status: 'PUBLISHED', publishAt: new Date() },
    include: LIST_INCLUDE(req.user.id),
  });

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'Notice',
    entityId: id,
    description: `Published notice "${updated.title}"`,
  });

  await fanOut(updated);
  return shape(updated, { userId: req.user.id });
}

async function archive(id, req) {
  const notice = await prisma.notice.findUnique({ where: { id } });
  if (!notice) throw ApiError.notFound('Notice not found');

  const updated = await prisma.notice.update({
    where: { id },
    data: { status: 'ARCHIVED' },
  });

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'Notice',
    entityId: id,
    description: `Archived notice "${notice.title}"`,
  });

  return updated;
}

/**
 * Hard delete. Read receipts and recipient rows cascade.
 *
 * Archiving is preferred for anything that was ever published — deleting
 * destroys the record that people were informed.
 */
async function remove(id, req) {
  const notice = await prisma.notice.findUnique({
    where: { id },
    include: { _count: { select: { reads: true } } },
  });
  if (!notice) throw ApiError.notFound('Notice not found');

  if (notice.status === 'PUBLISHED' && notice._count.reads > 0) {
    throw ApiError.conflict(
      `"${notice.title}" has been read by ${notice._count.reads} employee(s). ` +
        'Archive it instead of deleting, so the record of who was informed survives.'
    );
  }

  await prisma.notice.delete({ where: { id } });

  await auditService.record({
    req,
    action: 'DELETE',
    entityType: 'Notice',
    entityId: id,
    description: `Deleted notice "${notice.title}"`,
    oldValues: { title: notice.title, status: notice.status },
  });
}

/* --- Read tracking -------------------------------------------------------- */

async function markAsRead(id, user) {
  const employee = user.employee || null;

  // Only a notice the user can actually see may be marked read.
  const visible = await prisma.notice.findFirst({
    where: {
      id,
      ...visibilityFilter({
        employeeId: user.employeeId,
        departmentId: employee ? employee.departmentId : null,
      }),
    },
    select: { id: true },
  });

  if (!visible) throw ApiError.notFound('Notice not found');

  // Upsert keeps the original readAt if they open it again.
  await prisma.noticeRead.upsert({
    where: { noticeId_userId: { noticeId: id, userId: user.id } },
    create: { noticeId: id, userId: user.id },
    update: {},
  });

  return countUnread({
    userId: user.id,
    employeeId: user.employeeId,
    departmentId: employee ? employee.departmentId : null,
  });
}

async function markAllAsRead(user) {
  const employee = user.employee || null;
  const filter = visibilityFilter({
    employeeId: user.employeeId,
    departmentId: employee ? employee.departmentId : null,
  });

  const visible = await prisma.notice.findMany({ where: filter, select: { id: true } });

  if (visible.length > 0) {
    await prisma.noticeRead.createMany({
      data: visible.map((notice) => ({ noticeId: notice.id, userId: user.id })),
      skipDuplicates: true,
    });
  }

  return visible.length;
}

/* --- Fan-out -------------------------------------------------------------- */

/** Resolves a notice's audience to the user ids that should be notified. */
async function resolveAudienceUserIds(notice) {
  const where = {
    deletedAt: null,
    status: { notIn: ['RESIGNED', 'TERMINATED'] },
    user: { isNot: null },
    ...(notice.audience === 'DEPARTMENT' ? { departmentId: notice.departmentId } : {}),
    ...(notice.audience === 'SPECIFIC_EMPLOYEES'
      ? { targetedNotices: { some: { noticeId: notice.id } } }
      : {}),
  };

  const employees = await prisma.employee.findMany({
    where,
    select: { user: { select: { id: true, isActive: true } }, workEmail: true, firstName: true },
  });

  return employees
    .filter((employee) => employee.user && employee.user.isActive)
    .map((employee) => ({
      userId: employee.user.id,
      email: employee.workEmail,
      firstName: employee.firstName,
    }));
}

/**
 * Sends in-app notifications (and email for URGENT) to a published notice's
 * audience. Failures are logged, never thrown — a notification problem must not
 * fail the publish.
 */
async function fanOut(notice) {
  try {
    const recipients = await resolveAudienceUserIds(notice);
    if (recipients.length === 0) {
      logger.warn(`Notice "${notice.title}" published to an empty audience`);
      return 0;
    }

    await notificationService.notifyMany(
      recipients.map((r) => r.userId),
      {
        type: 'NOTICE_PUBLISHED',
        title: notice.priority === 'URGENT' ? `Urgent: ${notice.title}` : notice.title,
        message: notice.summary || `${notice.content.slice(0, 140)}…`,
        actionUrl: `/notices/${notice.id}`,
        entityType: 'Notice',
        entityId: notice.id,
      }
    );

    // Only urgent notices interrupt people by email.
    if (notice.priority === 'URGENT') {
      for (const recipient of recipients) {
        mailService
          .sendNoticePublished({
            to: recipient.email,
            title: notice.title,
            summary: notice.summary,
          })
          .catch((error) => logger.error(`Notice email failed :: ${error.message}`));
      }
    }

    logger.info(`Notice "${notice.title}" fanned out to ${recipients.length} employee(s)`);
    return recipients.length;
  } catch (error) {
    logger.error(`Notice fan-out failed for ${notice.id} :: ${error.message}`);
    return 0;
  }
}

/**
 * Cron entry point: flips SCHEDULED notices whose publishAt has arrived, and
 * archives anything past its expiry.
 */
async function processScheduled() {
  const now = new Date();

  const due = await prisma.notice.findMany({
    where: { status: 'SCHEDULED', publishAt: { lte: now } },
  });

  for (const notice of due) {
    await prisma.notice.update({ where: { id: notice.id }, data: { status: 'PUBLISHED' } });
    await fanOut(notice);
  }

  const { count: expired } = await prisma.notice.updateMany({
    where: { status: 'PUBLISHED', expiresAt: { lt: now } },
    data: { status: 'ARCHIVED' },
  });

  if (due.length > 0 || expired > 0) {
    logger.info(`Notices: published ${due.length} scheduled, archived ${expired} expired`);
  }

  return { published: due.length, archived: expired };
}

module.exports = {
  list,
  getById,
  getReadReceipts,
  create,
  update,
  publish,
  archive,
  remove,
  markAsRead,
  markAllAsRead,
  countUnread,
  processScheduled,
  visibilityFilter,
};
