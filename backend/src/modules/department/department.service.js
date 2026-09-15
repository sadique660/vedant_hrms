'use strict';

const { prisma } = require('../../config/prisma');
const { fullName } = require('../../utils/name');
const storageService = require('../../services/storage.service');
const ApiError = require('../../utils/ApiError');
const { getPagination, getSorting } = require('../../utils/pagination');
const { slugifyCode } = require('../../utils/codes');
const auditService = require('../../services/audit.service');

const HEAD_SELECT = {
  select: {
    id: true,
    employeeCode: true,
    firstName: true,
    middleName: true,
    lastName: true,
    photoUrl: true,
    designation: { select: { title: true } },
  },
};

function shape(department) {
  const { _count, head, ...rest } = department;
  return {
    ...rest,
    head: head
      ? {
          id: head.id,
          employeeCode: head.employeeCode,
          fullName: fullName(head),
          photoUrl: storageService.mediaUrl(head.photoUrl),
          designation: head.designation ? head.designation.title : null,
        }
      : null,
    employeeCount: _count ? _count.employees : undefined,
    designationCount: _count ? _count.designations : undefined,
  };
}

async function list(query) {
  const { page, limit, skip, take } = getPagination(query);
  const orderBy = getSorting(query, ['name', 'code', 'createdAt'], { name: 'asc' });

  const where = {
    ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { code: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.department.findMany({
      where,
      skip,
      take,
      orderBy,
      include: {
        head: HEAD_SELECT,
        // Only active employees count toward headcount.
        _count: {
          select: {
            employees: { where: { deletedAt: null, status: { not: 'RESIGNED' } } },
            designations: true,
          },
        },
      },
    }),
    prisma.department.count({ where }),
  ]);

  return { items: items.map(shape), total, page, limit };
}

async function getById(id) {
  const department = await prisma.department.findUnique({
    where: { id },
    include: {
      head: HEAD_SELECT,
      designations: {
        where: { isActive: true },
        orderBy: { level: 'asc' },
        select: { id: true, title: true, code: true, level: true },
      },
      _count: {
        select: {
          employees: { where: { deletedAt: null, status: { not: 'RESIGNED' } } },
          designations: true,
        },
      },
    },
  });

  if (!department) throw ApiError.notFound('Department not found');
  return shape(department);
}

async function create(payload, req) {
  const code = payload.code ? slugifyCode(payload.code) : slugifyCode(payload.name);

  if (payload.headId) {
    const head = await prisma.employee.findFirst({
      where: { id: payload.headId, deletedAt: null },
      select: { id: true },
    });
    if (!head) throw ApiError.badRequest('The selected department head does not exist');
  }

  const department = await prisma.department.create({
    data: { ...payload, code },
    include: { head: HEAD_SELECT },
  });

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'Department',
    entityId: department.id,
    description: `Created department "${department.name}"`,
    newValues: { name: department.name, code: department.code },
  });

  return shape(department);
}

async function update(id, payload, req) {
  const before = await prisma.department.findUnique({ where: { id } });
  if (!before) throw ApiError.notFound('Department not found');

  if (payload.headId) {
    const head = await prisma.employee.findFirst({
      where: { id: payload.headId, deletedAt: null },
      select: { id: true },
    });
    if (!head) throw ApiError.badRequest('The selected department head does not exist');
  }

  const data = { ...payload };
  if (data.code) data.code = slugifyCode(data.code);

  const after = await prisma.department.update({
    where: { id },
    data,
    include: { head: HEAD_SELECT },
  });

  await auditService.recordUpdate({
    req,
    entityType: 'Department',
    entityId: id,
    description: `Updated department "${after.name}"`,
    before,
    after,
  });

  return shape(after);
}

/**
 * Deactivates rather than deletes when employees are attached — removing a
 * department would orphan their history.
 */
async function remove(id, req) {
  const department = await prisma.department.findUnique({
    where: { id },
    include: {
      _count: { select: { employees: { where: { deletedAt: null } } } },
    },
  });

  if (!department) throw ApiError.notFound('Department not found');

  if (department._count.employees > 0) {
    throw ApiError.conflict(
      `Cannot delete "${department.name}" — ${department._count.employees} employee(s) are still assigned. ` +
        'Reassign them first, or deactivate the department instead.'
    );
  }

  await prisma.department.delete({ where: { id } });

  await auditService.record({
    req,
    action: 'DELETE',
    entityType: 'Department',
    entityId: id,
    description: `Deleted department "${department.name}"`,
    oldValues: { name: department.name, code: department.code },
  });
}

module.exports = { list, getById, create, update, remove };
