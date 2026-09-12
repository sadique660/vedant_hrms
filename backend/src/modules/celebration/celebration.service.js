'use strict';

const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
dayjs.extend(utc);

const { prisma } = require('../../config/prisma');
const ApiError = require('../../utils/ApiError');
const storageService = require('../../services/storage.service');
const auditService = require('../../services/audit.service');
const notificationService = require('../../services/notification.service');

/** Midnight UTC today, matching how @db.Date columns are stored. */
function today() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

const ACTIVE_EMPLOYEE = { deletedAt: null, status: { notIn: ['RESIGNED', 'TERMINATED'] } };

/**
 * The greetings a wish may carry.
 *
 * A fixed set rather than free input: they are rendered as a stamp on the card,
 * and an arbitrary string there is a paste of anything at all.
 */
const GREETINGS = ['🎂', '🎉', '🎁', '🥳', '🎈', '👏', '💐', '❤️', '🌟', '🙌', '🍰', '✨'];

/** Days until the next occurrence of a month/day, ignoring the year. */
function daysUntil(source, from) {
  const target = dayjs(source).utc();
  let next = from.month(target.month()).date(target.date());
  if (next.isBefore(from, 'day')) next = next.add(1, 'year');
  return next.diff(from, 'day');
}

/**
 * Identifies one occurrence of a celebration.
 *
 * A birthday is the same celebration every year but a different occasion each
 * time, so the year is part of the identity — last year's wishes belong to last
 * year's card, and this year starts empty.
 */
function keyOf(entry) {
  return entry.kind === 'COMPANY'
    ? `company:${entry.celebrationId}:${entry.year}`
    : `${entry.kind.toLowerCase()}:${entry.employeeId}:${entry.year}`;
}

/**
 * Everything worth celebrating in the window, from both sources.
 *
 * Birthdays and anniversaries are derived from employee dates and have no rows
 * of their own; company celebrations are stored. They are merged here so the
 * app has one list to render rather than two to reconcile.
 */
async function listCelebrations({ days = 30, viewerUserId = null } = {}) {
  const now = dayjs(today()).utc();

  const [employees, celebrations] = await Promise.all([
    prisma.employee.findMany({
      where: ACTIVE_EMPLOYEE,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        photoUrl: true,
        dateOfBirth: true,
        dateOfJoining: true,
        designation: { select: { title: true } },
        department: { select: { name: true } },
      },
    }),
    prisma.celebration.findMany({ where: { isActive: true } }),
  ]);

  const entries = [];

  for (const employee of employees) {
    const person = {
      employeeId: employee.id,
      fullName: `${employee.firstName} ${employee.lastName}`,
      photoUrl: storageService.mediaUrl(employee.photoUrl),
      designation: employee.designation ? employee.designation.title : null,
      department: employee.department ? employee.department.name : null,
    };

    if (employee.dateOfBirth) {
      const offset = daysUntil(employee.dateOfBirth, now);
      if (offset <= days) {
        const on = now.add(offset, 'day');
        entries.push({
          ...person,
          kind: 'BIRTHDAY',
          title: `${person.fullName}'s birthday`,
          date: on.format('YYYY-MM-DD'),
          year: on.year(),
          daysAway: offset,
        });
      }
    }

    if (employee.dateOfJoining) {
      const offset = daysUntil(employee.dateOfJoining, now);
      const on = now.add(offset, 'day');
      const years = on.year() - dayjs(employee.dateOfJoining).utc().year();

      // The joining day itself is not an anniversary; the first one is a year on.
      if (offset <= days && years > 0) {
        entries.push({
          ...person,
          kind: 'WORK_ANNIVERSARY',
          title: `${person.fullName} — ${years} year${years === 1 ? '' : 's'}`,
          date: on.format('YYYY-MM-DD'),
          year: on.year(),
          daysAway: offset,
          years,
        });
      }
    }
  }

  for (const celebration of celebrations) {
    const offset = celebration.isRecurring
      ? daysUntil(celebration.date, now)
      : dayjs(celebration.date).utc().diff(now, 'day');

    // A one-off that has passed is history, not something still to come.
    if (offset < 0 || offset > days) continue;

    const on = now.add(offset, 'day');
    entries.push({
      celebrationId: celebration.id,
      kind: 'COMPANY',
      title: celebration.title,
      description: celebration.description,
      emoji: celebration.emoji,
      date: on.format('YYYY-MM-DD'),
      year: on.year(),
      daysAway: offset,
      isRecurring: celebration.isRecurring,
    });
  }

  entries.sort((a, b) => a.daysAway - b.daysAway || a.title.localeCompare(b.title));
  for (const entry of entries) {
    entry.key = keyOf(entry);
    /* Wishes open on the day and close with it. The thread stays readable. */
    entry.canWish = entry.daysAway === 0;
  }

  await attachWishSummary(entries, viewerUserId);
  return entries;
}

/**
 * How many have wished each entry, and whether the viewer is among them.
 *
 * Counted in two grouped queries rather than one per card, because a company of
 * any size turns a per-card query into a page that takes seconds to open.
 */
async function attachWishSummary(entries, viewerUserId) {
  for (const entry of entries) {
    entry.wishCount = 0;
    entry.wishedByMe = false;
  }
  if (entries.length === 0) return;

  const years = [...new Set(entries.map((e) => e.year))];

  const wishes = await prisma.birthdayWish.findMany({
    where: { year: { in: years } },
    select: { recipientId: true, celebrationId: true, occasion: true, year: true, senderId: true },
  });

  const counts = new Map();
  const mine = new Set();

  for (const wish of wishes) {
    const key = wish.celebrationId
      ? `company:${wish.celebrationId}:${wish.year}`
      : `${String(wish.occasion).toLowerCase()}:${wish.recipientId}:${wish.year}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (viewerUserId && wish.senderId === viewerUserId) mine.add(key);
  }

  for (const entry of entries) {
    entry.wishCount = counts.get(entry.key) ?? 0;
    entry.wishedByMe = mine.has(entry.key);
  }
}

/** Splits "birthday:<uuid>:2026" back into something queryable. */
function parseKey(key) {
  const [kind, id, year] = String(key).split(':');
  const parsed = Number(year);

  if (!id || !Number.isInteger(parsed)) throw ApiError.badRequest('Malformed celebration key');

  if (kind === 'company') return { kind: 'COMPANY', celebrationId: id, year: parsed };
  if (kind === 'birthday') return { kind: 'BIRTHDAY', employeeId: id, year: parsed };
  if (kind === 'work_anniversary') return { kind: 'WORK_ANNIVERSARY', employeeId: id, year: parsed };

  throw ApiError.badRequest('Unknown celebration kind');
}

/**
 * Every wish on one occurrence, oldest first so the thread reads downward.
 *
 * Kept for good: a wish is a message from a colleague, and there is no reason
 * for it to disappear when the day ends.
 */
async function listWishes(key) {
  const target = parseKey(key);

  const wishes = await prisma.birthdayWish.findMany({
    where:
      target.kind === 'COMPANY'
        ? { celebrationId: target.celebrationId, year: target.year }
        : { recipientId: target.employeeId, occasion: target.kind, year: target.year },
    orderBy: { createdAt: 'asc' },
    include: {
      sender: {
        select: {
          id: true,
          email: true,
          employee: {
            select: { firstName: true, lastName: true, photoUrl: true },
          },
        },
      },
    },
  });

  return wishes.map((wish) => ({
    id: wish.id,
    message: wish.message,
    emoji: wish.emoji,
    createdAt: wish.createdAt,
    sender: wish.sender
      ? {
          id: wish.sender.id,
          // A deleted employee keeps their wishes; fall back to the login name.
          fullName: wish.sender.employee
            ? `${wish.sender.employee.firstName} ${wish.sender.employee.lastName}`
            : wish.sender.email,
          photoUrl: wish.sender.employee
            ? storageService.mediaUrl(wish.sender.employee.photoUrl)
            : null,
        }
      : { id: null, fullName: 'A former colleague', photoUrl: null },
  }));
}

/** The celebration a key refers to, with its wishes — what the detail screen needs. */
async function getCelebration(key, viewerUserId) {
  const target = parseKey(key);
  const all = await listCelebrations({ days: 366, viewerUserId });
  const entry = all.find((candidate) => candidate.key === key);

  // Past occurrences are not in the forward-looking list but their wishes are
  // still worth reading, so a thin record is assembled rather than 404ing.
  const wishes = await listWishes(key);

  if (entry) return { ...entry, wishes };

  if (target.kind === 'COMPANY') {
    const celebration = await prisma.celebration.findUnique({
      where: { id: target.celebrationId },
    });
    if (!celebration) throw ApiError.notFound('Celebration not found');
    return {
      key,
      kind: 'COMPANY',
      celebrationId: celebration.id,
      title: celebration.title,
      description: celebration.description,
      emoji: celebration.emoji,
      date: dayjs(celebration.date).utc().year(target.year).format('YYYY-MM-DD'),
      year: target.year,
      daysAway: null,
      wishCount: wishes.length,
      wishes,
    };
  }

  const employee = await prisma.employee.findUnique({
    where: { id: target.employeeId },
    select: { firstName: true, lastName: true, photoUrl: true, dateOfBirth: true, dateOfJoining: true },
  });
  if (!employee) throw ApiError.notFound('Celebration not found');

  const source = target.kind === 'BIRTHDAY' ? employee.dateOfBirth : employee.dateOfJoining;
  return {
    key,
    kind: target.kind,
    employeeId: target.employeeId,
    fullName: `${employee.firstName} ${employee.lastName}`,
    photoUrl: storageService.mediaUrl(employee.photoUrl),
    title: `${employee.firstName} ${employee.lastName}`,
    date: source ? dayjs(source).utc().year(target.year).format('YYYY-MM-DD') : null,
    year: target.year,
    daysAway: null,
    wishCount: wishes.length,
    wishes,
  };
}

/**
 * Records one wish.
 *
 * Only on the day itself. Wishing someone a fortnight early is a slip rather
 * than an intention, and the one-per-year rule would spend their real wish on
 * it.
 */
async function addWish({ key, senderUserId, message, emoji }, req) {
  const target = parseKey(key);
  const now = dayjs(today()).utc();

  if (emoji && !GREETINGS.includes(emoji)) {
    throw ApiError.badRequest('Choose one of the available greetings');
  }

  const trimmed = typeof message === 'string' ? message.trim().slice(0, 500) : null;
  if (!trimmed && !emoji) {
    throw ApiError.badRequest('Write a message or pick a greeting');
  }

  let occasionDate;
  let recipientId = null;
  let celebrationId = null;
  let recipientName = null;

  if (target.kind === 'COMPANY') {
    const celebration = await prisma.celebration.findFirst({
      where: { id: target.celebrationId, isActive: true },
    });
    if (!celebration) throw ApiError.notFound('Celebration not found');
    celebrationId = celebration.id;
    recipientName = celebration.title;
    occasionDate = celebration.isRecurring
      ? now.add(daysUntil(celebration.date, now), 'day')
      : dayjs(celebration.date).utc();
  } else {
    const employee = await prisma.employee.findFirst({
      where: { id: target.employeeId, ...ACTIVE_EMPLOYEE },
      select: { id: true, firstName: true, lastName: true, dateOfBirth: true, dateOfJoining: true, user: { select: { id: true } } },
    });
    if (!employee) throw ApiError.notFound('Employee not found');

    const source = target.kind === 'BIRTHDAY' ? employee.dateOfBirth : employee.dateOfJoining;
    if (!source) throw ApiError.badRequest('That date is not recorded for this employee');

    recipientId = employee.id;
    recipientName = `${employee.firstName} ${employee.lastName}`;
    occasionDate = now.add(daysUntil(source, now), 'day');
  }

  if (!occasionDate.isSame(now, 'day')) {
    throw ApiError.badRequest('Wishes can only be sent on the day itself.');
  }
  if (occasionDate.year() !== target.year) {
    throw ApiError.badRequest('That celebration is not happening today.');
  }

  const existing = await prisma.birthdayWish.findFirst({
    where: {
      senderId: senderUserId,
      year: target.year,
      ...(celebrationId ? { celebrationId } : { recipientId, occasion: target.kind }),
    },
  });
  if (existing) throw ApiError.conflict('You have already wished this celebration.');

  const wish = await prisma.birthdayWish.create({
    data: {
      recipientId,
      celebrationId,
      senderId: senderUserId,
      occasion: target.kind,
      message: trimmed,
      emoji: emoji ?? null,
      year: target.year,
    },
  });

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'Wish',
    entityId: wish.id,
    description: `Wished ${recipientName}`,
  });

  // Tell the person being celebrated. A company celebration has no single
  // recipient, so nobody is notified for those.
  if (recipientId) {
    const recipient = await prisma.user.findFirst({ where: { employeeId: recipientId } });
    if (recipient) {
      /*
       * Wrapped in try/catch, not just .catch(): a wrong function name throws
       * synchronously, which a promise handler never sees — and a failed
       * notification must not undo a wish that is already written.
       */
      try {
        await notificationService.notify({
          userId: recipient.id,
          type: target.kind === 'BIRTHDAY' ? 'BIRTHDAY' : 'WORK_ANNIVERSARY',
          title: target.kind === 'BIRTHDAY' ? 'Birthday wishes' : 'Anniversary wishes',
          message: trimmed || 'A colleague sent you a greeting.',
          entityType: 'Wish',
          entityId: wish.id,
        });
      } catch {
        // Nothing to do: the wish stands whether or not the badge appears.
      }
    }
  }

  return { key, wishes: await listWishes(key) };
}

/**
 * Celebrations that have already happened and were wished.
 *
 * History is the point of keeping wishes, so it has to be reachable — the list
 * above only looks forward. Derived from the wishes themselves rather than by
 * walking every past date: a day nobody wished has nothing to show.
 */
async function listPastCelebrations({ limit = 40, viewerUserId = null } = {}) {
  const now = dayjs(today()).utc();

  const groups = await prisma.birthdayWish.groupBy({
    by: ['recipientId', 'celebrationId', 'occasion', 'year'],
    _count: { _all: true },
    _max: { createdAt: true },
    orderBy: { _max: { createdAt: 'desc' } },
    take: limit * 2, // trimmed below once today's are dropped
  });

  const employeeIds = [...new Set(groups.map((g) => g.recipientId).filter(Boolean))];
  const celebrationIds = [...new Set(groups.map((g) => g.celebrationId).filter(Boolean))];

  const [employees, celebrations, mine] = await Promise.all([
    employeeIds.length
      ? prisma.employee.findMany({
          where: { id: { in: employeeIds } },
          select: { id: true, firstName: true, lastName: true, photoUrl: true, dateOfBirth: true, dateOfJoining: true },
        })
      : [],
    celebrationIds.length
      ? prisma.celebration.findMany({ where: { id: { in: celebrationIds } } })
      : [],
    viewerUserId
      ? prisma.birthdayWish.findMany({
          where: { senderId: viewerUserId },
          select: { recipientId: true, celebrationId: true, occasion: true, year: true },
        })
      : [],
  ]);

  const byEmployee = new Map(employees.map((e) => [e.id, e]));
  const byCelebration = new Map(celebrations.map((c) => [c.id, c]));
  const wishedByMe = new Set(
    mine.map((w) =>
      w.celebrationId
        ? `company:${w.celebrationId}:${w.year}`
        : `${String(w.occasion).toLowerCase()}:${w.recipientId}:${w.year}`
    )
  );

  const entries = [];

  for (const group of groups) {
    if (group.celebrationId) {
      const celebration = byCelebration.get(group.celebrationId);
      if (!celebration) continue;
      const on = dayjs(celebration.date).utc().year(group.year);
      if (!on.isBefore(now, 'day')) continue; // today's belongs to the live list
      entries.push({
        key: `company:${celebration.id}:${group.year}`,
        kind: 'COMPANY',
        celebrationId: celebration.id,
        title: celebration.title,
        emoji: celebration.emoji,
        date: on.format('YYYY-MM-DD'),
        year: group.year,
        wishCount: group._count._all,
      });
      continue;
    }

    const employee = byEmployee.get(group.recipientId);
    if (!employee) continue;
    const source = group.occasion === 'BIRTHDAY' ? employee.dateOfBirth : employee.dateOfJoining;
    if (!source) continue;

    const on = dayjs(source).utc().year(group.year);
    if (!on.isBefore(now, 'day')) continue;

    const fullName = `${employee.firstName} ${employee.lastName}`;
    const years = group.year - dayjs(employee.dateOfJoining).utc().year();

    entries.push({
      key: `${String(group.occasion).toLowerCase()}:${employee.id}:${group.year}`,
      kind: group.occasion,
      employeeId: employee.id,
      fullName,
      photoUrl: storageService.mediaUrl(employee.photoUrl),
      title:
        group.occasion === 'BIRTHDAY'
          ? `${fullName}'s birthday`
          : `${fullName} — ${years} year${years === 1 ? '' : 's'}`,
      date: on.format('YYYY-MM-DD'),
      year: group.year,
      wishCount: group._count._all,
      ...(group.occasion === 'WORK_ANNIVERSARY' ? { years } : {}),
    });
  }

  for (const entry of entries) {
    entry.wishedByMe = wishedByMe.has(entry.key);
    /* The day has gone, so the thread is readable but closed to new wishes. */
    entry.canWish = false;
  }

  entries.sort((a, b) => b.date.localeCompare(a.date));
  return entries.slice(0, limit);
}

/* --- Company celebrations (admin) ----------------------------------------- */

async function listCustom() {
  return prisma.celebration.findMany({
    orderBy: { date: 'asc' },
    include: { _count: { select: { wishes: true } } },
  });
}

async function createCustom(payload, req) {
  const celebration = await prisma.celebration.create({
    data: { ...payload, createdById: req.user.id },
  });

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'Celebration',
    entityId: celebration.id,
    description: `Created celebration "${celebration.title}"`,
    newValues: { title: celebration.title, date: celebration.date },
  });

  return celebration;
}

async function updateCustom(id, payload, req) {
  const before = await prisma.celebration.findUnique({ where: { id } });
  if (!before) throw ApiError.notFound('Celebration not found');

  const after = await prisma.celebration.update({ where: { id }, data: payload });

  await auditService.recordUpdate({
    req,
    entityType: 'Celebration',
    entityId: id,
    description: `Updated celebration "${after.title}"`,
    before,
    after,
  });

  return after;
}

async function removeCustom(id, req) {
  const celebration = await prisma.celebration.findUnique({
    where: { id },
    include: { _count: { select: { wishes: true } } },
  });
  if (!celebration) throw ApiError.notFound('Celebration not found');

  /*
   * Deleting takes its wishes with it, which are other people's messages. One
   * that has been wished is deactivated instead, so it stops appearing without
   * destroying what colleagues wrote on it.
   */
  if (celebration._count.wishes > 0) {
    const hidden = await prisma.celebration.update({ where: { id }, data: { isActive: false } });
    await auditService.record({
      req,
      action: 'UPDATE',
      entityType: 'Celebration',
      entityId: id,
      description: `Hid celebration "${celebration.title}" (kept ${celebration._count.wishes} wish(es))`,
    });
    return { deleted: false, hidden: true, celebration: hidden };
  }

  await prisma.celebration.delete({ where: { id } });
  await auditService.record({
    req,
    action: 'DELETE',
    entityType: 'Celebration',
    entityId: id,
    description: `Deleted celebration "${celebration.title}"`,
  });

  return { deleted: true, hidden: false };
}

module.exports = {
  GREETINGS,
  listCelebrations,
  listPastCelebrations,
  getCelebration,
  listWishes,
  addWish,
  listCustom,
  createCustom,
  updateCustom,
  removeCustom,
};
