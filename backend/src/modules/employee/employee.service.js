'use strict';

const { prisma } = require('../../config/prisma');
const storageService = require('../../services/storage.service');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const { fullName } = require('../../utils/name');
const { getPagination, getSorting } = require('../../utils/pagination');
const { generateEmployeeCode } = require('../../utils/codes');
const { hashPassword, generateTemporaryPassword } = require('../../utils/password');
const { today, yearsSince } = require('../../utils/datetime');
const auditService = require('../../services/audit.service');
const mailService = require('../../services/mail.service');
const notificationService = require('../../services/notification.service');

/* --- Shaping -------------------------------------------------------------- */

const LIST_SELECT = {
  id: true,
  employeeCode: true,
  firstName: true,
  middleName: true,
  lastName: true,
  workEmail: true,
  phone: true,
  photoUrl: true,
  status: true,
  employmentType: true,
  workMode: true,
  dateOfJoining: true,
  dateOfBirth: true,
  deletedAt: true,
  department: { select: { id: true, name: true, code: true } },
  designation: { select: { id: true, title: true, code: true } },
  officeLocation: { select: { id: true, name: true, code: true } },
  user: { select: { id: true, email: true, role: true, isActive: true, lastLoginAt: true } },
};



function shapeListItem(employee) {
  return {
    ...employee,
    // Overrides the spread above: the stored value is a marker or a disk path,
    // never something a browser can fetch.
    photoUrl: storageService.mediaUrl(employee.photoUrl),
    fullName: fullName(employee),
    tenureYears: yearsSince(employee.dateOfJoining),
    hasLogin: Boolean(employee.user),
  };
}

/**
 * Full profile shape.
 *
 * There is deliberately NO PII masking here: the only callers are behind
 * `resolveEmployee`, which already rejects anyone who is neither an admin nor
 * the employee themselves. Masking at this layer would be dead code that reads
 * like a security control.
 *
 * If a colleague-facing directory endpoint is ever added (employees looking one
 * another up), it must NOT reuse this function — give it its own narrow
 * projection that omits panNumber, aadhaarNumber, bankDetails and salary
 * outright, rather than masking them after the fact.
 */
function shapeProfile(employee) {
  const { user, bankDetails, ...rest } = employee;

  return {
    ...rest,
    photoUrl: storageService.mediaUrl(employee.photoUrl),
    fullName: fullName(employee),
    tenureYears: yearsSince(employee.dateOfJoining),
    bankDetails: bankDetails || [],

    login: user
      ? {
          id: user.id,
          email: user.email,
          role: user.role,
          isActive: user.isActive,
          lastLoginAt: user.lastLoginAt,
          mustChangePassword: user.mustChangePassword,
        }
      : null,
  };
}

/* --- Salary breakdown ----------------------------------------------------- */

/**
 * Derives the standard component split from an annual CTC.
 * Special Allowance is the balancing figure, so the parts always sum to gross.
 */
async function buildSalaryItems(annualCtc, explicitComponents) {
  const components = await prisma.salaryComponent.findMany({
    where: { isActive: true, type: 'EARNING' },
  });
  const byCode = Object.fromEntries(components.map((c) => [c.code, c]));

  const monthlyGross = Math.round(annualCtc / 12);

  let monthly;
  if (explicitComponents && explicitComponents.length > 0) {
    monthly = {};
    for (const item of explicitComponents) {
      if (!byCode[item.code]) {
        throw ApiError.badRequest(`Unknown salary component code: ${item.code}`);
      }
      monthly[item.code] = Math.round(item.monthlyAmount);
    }

    const sum = Object.values(monthly).reduce((total, value) => total + value, 0);
    if (Math.abs(sum - monthlyGross) > 1) {
      throw ApiError.badRequest(
        `Salary components total ₹${sum.toLocaleString('en-IN')} but the monthly gross is ` +
          `₹${monthlyGross.toLocaleString('en-IN')}. They must match.`
      );
    }
  } else {
    const basic = Math.round(monthlyGross * 0.4);
    const hra = Math.round(basic * 0.5);
    const conveyance = byCode.CONV ? Number(byCode.CONV.defaultAmount || 1600) : 0;
    const medical = byCode.MED ? Number(byCode.MED.defaultAmount || 1250) : 0;
    const special = Math.max(0, monthlyGross - basic - hra - conveyance - medical);

    monthly = { BASIC: basic, HRA: hra, CONV: conveyance, MED: medical, SPL: special };
  }

  const items = Object.entries(monthly)
    .filter(([code]) => byCode[code])
    .map(([code, amount]) => ({
      componentId: byCode[code].id,
      monthlyAmount: amount,
      annualAmount: amount * 12,
    }));

  return { monthlyGross, basicSalary: monthly.BASIC || 0, items };
}

/* --- Queries -------------------------------------------------------------- */

async function list(query, { isAdmin }) {
  const { page, limit, skip, take } = getPagination(query);
  const orderBy = getSorting(
    query,
    ['employeeCode', 'firstName', 'lastName', 'dateOfJoining', 'createdAt'],
    { employeeCode: 'asc' }
  );

  const where = {
    // Only an admin may ask for archived rows.
    deletedAt: isAdmin && query.includeArchived ? undefined : null,
    ...(query.departmentId ? { departmentId: query.departmentId } : {}),
    ...(query.designationId ? { designationId: query.designationId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.employmentType ? { employmentType: query.employmentType } : {}),
    ...(query.workMode ? { workMode: query.workMode } : {}),
    ...(query.joinedFrom || query.joinedTo
      ? {
          dateOfJoining: {
            ...(query.joinedFrom ? { gte: query.joinedFrom } : {}),
            ...(query.joinedTo ? { lte: query.joinedTo } : {}),
          },
        }
      : {}),
    ...(query.search
      ? {
          OR: [
            { firstName: { contains: query.search, mode: 'insensitive' } },
            { lastName: { contains: query.search, mode: 'insensitive' } },
            { workEmail: { contains: query.search, mode: 'insensitive' } },
            { employeeCode: { contains: query.search, mode: 'insensitive' } },
            { phone: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.employee.findMany({ where, skip, take, orderBy, select: LIST_SELECT }),
    prisma.employee.count({ where }),
  ]);

  return { items: items.map(shapeListItem), total, page, limit };
}

const PROFILE_INCLUDE = {
  department: { select: { id: true, name: true, code: true } },
  designation: { select: { id: true, title: true, code: true, level: true } },
  officeLocation: {
    select: { id: true, name: true, code: true, city: true, shiftStart: true, shiftEnd: true },
  },
  user: {
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      lastLoginAt: true,
      mustChangePassword: true,
    },
  },
  bankDetails: { orderBy: { isPrimary: 'desc' } },
  educations: { orderBy: { endYear: 'desc' } },
  experiences: { orderBy: { startDate: 'desc' } },
  emergencyContacts: { orderBy: { isPrimary: 'desc' } },
  documents: { orderBy: { createdAt: 'desc' } },
  salaryStructures: {
    orderBy: { effectiveFrom: 'desc' },
    include: {
      items: {
        include: { component: { select: { name: true, code: true, type: true, displayOrder: true } } },
      },
    },
  },
};

/** Callers must already have authorised access — see shapeProfile's note. */
async function getById(id, { includeSalary = true, includeArchived = false } = {}) {
  const include = { ...PROFILE_INCLUDE };
  if (!includeSalary) delete include.salaryStructures;

  /*
   * Admins can open an archived profile; everyone else gets a 404.
   *
   * Restoring someone lives on their profile, and the profile refused to load
   * once they were archived — so the one action that undoes archiving could not
   * be reached, and archiving looked permanent when it never was.
   */
  const employee = await prisma.employee.findFirst({
    where: { id, ...(includeArchived ? {} : { deletedAt: null }) },
    include,
  });

  if (!employee) throw ApiError.notFound('Employee not found');
  return shapeProfile(employee);
}

/** Leave balances for the given year, with the derived `available` figure. */
async function getLeaveBalance(employeeId, year = new Date().getUTCFullYear()) {
  const balances = await prisma.leaveBalance.findMany({
    where: { employeeId, year },
    include: {
      leaveType: {
        select: { id: true, name: true, code: true, colorHex: true, isPaid: true },
      },
    },
    orderBy: { leaveType: { name: 'asc' } },
  });

  return balances.map((balance) => {
    const allocated = Number(balance.allocated);
    const carriedForward = Number(balance.carriedForward);
    const used = Number(balance.used);
    const pending = Number(balance.pending);

    return {
      ...balance,
      allocated,
      carriedForward,
      used,
      pending,
      // Pending requests are held so an employee can't over-commit their balance.
      available: allocated + carriedForward - used - pending,
    };
  });
}

/* --- Create --------------------------------------------------------------- */

/**
 * The full create-employee workflow from the spec:
 * personal → official → salary → department → employee ID → login → welcome email.
 *
 * Everything except the email happens in one transaction, so a failure part-way
 * cannot leave an employee without their salary structure or leave balances.
 */
async function create(payload, req) {
  const {
    salary,
    bankDetails,
    createLogin,
    role,
    sendWelcomeEmail,
    employeeCode: requestedCode,
    ...employeeData
  } = payload;

  // Validate FKs up front so the error names the actual problem.
  if (employeeData.departmentId) {
    const exists = await prisma.department.count({ where: { id: employeeData.departmentId } });
    if (!exists) throw ApiError.badRequest('The selected department does not exist');
  }
  if (employeeData.designationId) {
    const exists = await prisma.designation.count({ where: { id: employeeData.designationId } });
    if (!exists) throw ApiError.badRequest('The selected designation does not exist');
  }
  if (employeeData.officeLocationId) {
    const exists = await prisma.officeLocation.count({
      where: { id: employeeData.officeLocationId },
    });
    if (!exists) throw ApiError.badRequest('The selected office location does not exist');
  }

  if (createLogin) {
    const taken = await prisma.user.count({ where: { email: employeeData.workEmail } });
    if (taken) {
      throw ApiError.conflict(`A login already exists for ${employeeData.workEmail}`);
    }
  }

  const temporaryPassword = createLogin ? generateTemporaryPassword() : null;
  const passwordHash = temporaryPassword ? await hashPassword(temporaryPassword) : null;

  const salaryBreakdown = salary
    ? await buildSalaryItems(salary.annualCtc, salary.components)
    : null;

  const result = await prisma.$transaction(async (tx) => {
    const prefixSetting = await tx.setting.findUnique({ where: { key: 'employee.code_prefix' } });
    const prefix = prefixSetting ? prefixSetting.value : 'VH';

    const employeeCode =
      requestedCode || (await generateEmployeeCode(tx, { prefix, year: new Date().getFullYear() }));

    const employee = await tx.employee.create({
      data: { ...employeeData, employeeCode },
    });

    if (salaryBreakdown) {
      await tx.salaryStructure.create({
        data: {
          employeeId: employee.id,
          effectiveFrom: salary.effectiveFrom || employee.dateOfJoining,
          annualCtc: salary.annualCtc,
          monthlyGross: salaryBreakdown.monthlyGross,
          basicSalary: salaryBreakdown.basicSalary,
          pfApplicable: salary.pfApplicable,
          // ESI only applies below the ₹21,000/month gross ceiling.
          esiApplicable: salary.esiApplicable && salaryBreakdown.monthlyGross <= 21000,
          ptApplicable: salary.ptApplicable,
          tdsApplicable: salary.tdsApplicable,
          pfPercent: salary.pfPercent ?? null,
          ptAmount: salary.ptAmount ?? null,
          tdsPercent: salary.tdsPercent ?? null,
          revisionReason: salary.revisionReason,
          isActive: true,
          items: { create: salaryBreakdown.items },
        },
      });
    }

    if (bankDetails) {
      await tx.bankDetail.create({ data: { ...bankDetails, employeeId: employee.id } });
    }

    let user = null;
    if (createLogin) {
      user = await tx.user.create({
        data: {
          email: employee.workEmail,
          passwordHash,
          role,
          employeeId: employee.id,
          mustChangePassword: true,
        },
      });
    }

    // Open this year's leave balances so the employee can apply immediately.
    const leaveTypes = await tx.leaveType.findMany({
      where: { isActive: true, annualQuota: { gt: 0 } },
    });
    const year = new Date().getUTCFullYear();

    const applicable = leaveTypes.filter(
      (type) => !type.applicableGender || type.applicableGender === employee.gender
    );

    if (applicable.length > 0) {
      await tx.leaveBalance.createMany({
        data: applicable.map((type) => ({
          employeeId: employee.id,
          leaveTypeId: type.id,
          year,
          // Monthly-accrual types start at zero and are credited by the cron.
          allocated: type.accrualType === 'MONTHLY' ? 0 : type.annualQuota,
        })),
        skipDuplicates: true,
      });
    }

    return { employee, user };
  });

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'Employee',
    entityId: result.employee.id,
    description: `Created employee ${result.employee.employeeCode} (${fullName(result.employee)})`,
    newValues: {
      employeeCode: result.employee.employeeCode,
      workEmail: result.employee.workEmail,
      status: result.employee.status,
    },
  });

  /**
   * Outside the transaction: a mail outage must not roll back the employee.
   *
   * Awaited deliberately. The temporary password exists only in memory at this
   * point — it is stored hashed. If the email does not actually go out (mail
   * disabled, SMTP down) and we don't hand the password back to HR, the account
   * is created but nobody can ever sign into it. sendWelcome never throws; it
   * resolves { sent: false, reason } on failure.
   */
  let welcomeEmail = { sent: false, reason: 'NOT_REQUESTED' };

  if (createLogin && sendWelcomeEmail) {
    welcomeEmail = await mailService.sendWelcome({
      to: result.employee.workEmail,
      fullName: fullName(result.employee),
      employeeCode: result.employee.employeeCode,
      temporaryPassword,
    });

    if (!welcomeEmail.sent) {
      logger.warn(
        `Welcome email not delivered to ${result.employee.workEmail} (${welcomeEmail.reason}) — ` +
          'returning the temporary password to the caller instead.'
      );
    }
  }

  await notificationService.notifyAdmins({
    type: 'SYSTEM',
    title: 'New employee added',
    message: `${fullName(result.employee)} (${result.employee.employeeCode}) has joined.`,
    actionUrl: `/employees/${result.employee.id}`,
    entityType: 'Employee',
    entityId: result.employee.id,
  });

  const profile = await getById(result.employee.id, { includeSalary: true });

  return {
    employee: profile,
    // Shown once, so HR can hand it over whenever the email did NOT reach them.
    temporaryPassword: createLogin && !welcomeEmail.sent ? temporaryPassword : undefined,
    welcomeEmailSent: welcomeEmail.sent,
    welcomeEmailReason: welcomeEmail.sent ? undefined : welcomeEmail.reason,
  };
}

/* --- Update / delete ------------------------------------------------------ */

async function update(id, payload, req) {
  const before = await prisma.employee.findFirst({ where: { id, deletedAt: null } });
  if (!before) throw ApiError.notFound('Employee not found');

  // Keep the login's email in step with the work email.
  const after = await prisma.$transaction(async (tx) => {
    const updated = await tx.employee.update({ where: { id }, data: payload });

    if (payload.workEmail && payload.workEmail !== before.workEmail) {
      await tx.user.updateMany({
        where: { employeeId: id },
        data: { email: payload.workEmail },
      });
    }

    // Resigning or terminating an employee revokes their access.
    if (payload.status && ['RESIGNED', 'TERMINATED'].includes(payload.status)) {
      await tx.user.updateMany({ where: { employeeId: id }, data: { isActive: false } });
      await tx.refreshToken.updateMany({
        where: { user: { employeeId: id }, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    return updated;
  });

  await auditService.recordUpdate({
    req,
    entityType: 'Employee',
    entityId: id,
    description: `Updated employee ${after.employeeCode} (${fullName(after)})`,
    before,
    after,
  });

  return getById(id, { includeSalary: true });
}

/**
 * Soft delete. Attendance, payslips and audit history reference this row, so a
 * hard delete would destroy records the business is required to keep.
 */
async function remove(id, req) {
  const employee = await prisma.employee.findFirst({ where: { id, deletedAt: null } });
  if (!employee) throw ApiError.notFound('Employee not found');

  await prisma.$transaction(async (tx) => {
    await tx.employee.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'TERMINATED' },
    });
    await tx.user.updateMany({ where: { employeeId: id }, data: { isActive: false } });
    await tx.refreshToken.updateMany({
      where: { user: { employeeId: id }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    // Department headship must not point at an archived employee.
    await tx.department.updateMany({ where: { headId: id }, data: { headId: null } });
  });

  await auditService.record({
    req,
    action: 'DELETE',
    entityType: 'Employee',
    entityId: id,
    description: `Archived employee ${employee.employeeCode} (${fullName(employee)})`,
    oldValues: { employeeCode: employee.employeeCode, status: employee.status },
  });
}

async function restore(id, req) {
  const employee = await prisma.employee.findUnique({ where: { id } });
  if (!employee) throw ApiError.notFound('Employee not found');
  if (!employee.deletedAt) throw ApiError.badRequest('This employee is not archived');

  await prisma.$transaction(async (tx) => {
    await tx.employee.update({
      where: { id },
      data: { deletedAt: null, status: 'ACTIVE' },
    });
    await tx.user.updateMany({ where: { employeeId: id }, data: { isActive: true } });
  });

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'Employee',
    entityId: id,
    description: `Restored employee ${employee.employeeCode}`,
  });

  return getById(id, { includeSalary: true });
}

/* --- Salary revision ------------------------------------------------------ */

/** Closes the current structure and opens a new one from `effectiveFrom`. */
async function reviseSalary(employeeId, payload, req) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
  });
  if (!employee) throw ApiError.notFound('Employee not found');

  const effectiveFrom = payload.effectiveFrom || today();
  const breakdown = await buildSalaryItems(payload.annualCtc, payload.components);

  const structure = await prisma.$transaction(async (tx) => {
    const current = await tx.salaryStructure.findFirst({
      where: { employeeId, isActive: true },
      orderBy: { effectiveFrom: 'desc' },
    });

    if (current) {
      if (effectiveFrom <= current.effectiveFrom) {
        throw ApiError.badRequest(
          'The new structure must take effect after the current one ' +
            `(${current.effectiveFrom.toISOString().slice(0, 10)})`
        );
      }

      const effectiveTo = new Date(effectiveFrom);
      effectiveTo.setUTCDate(effectiveTo.getUTCDate() - 1);

      await tx.salaryStructure.update({
        where: { id: current.id },
        data: { isActive: false, effectiveTo },
      });
    }

    return tx.salaryStructure.create({
      data: {
        employeeId,
        effectiveFrom,
        annualCtc: payload.annualCtc,
        monthlyGross: breakdown.monthlyGross,
        basicSalary: breakdown.basicSalary,
        pfApplicable: payload.pfApplicable,
        esiApplicable: payload.esiApplicable && breakdown.monthlyGross <= 21000,
        ptApplicable: payload.ptApplicable,
        tdsApplicable: payload.tdsApplicable,
        // Undefined stays null: "use the company default", not "deduct nothing".
        pfPercent: payload.pfPercent ?? null,
        ptAmount: payload.ptAmount ?? null,
        tdsPercent: payload.tdsPercent ?? null,
        revisionReason: payload.revisionReason,
        isActive: true,
        items: { create: breakdown.items },
      },
      include: { items: { include: { component: true } } },
    });
  });

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'SalaryStructure',
    entityId: structure.id,
    description: `Revised salary for ${employee.employeeCode} to ₹${Number(payload.annualCtc).toLocaleString('en-IN')} CTC`,
    newValues: { annualCtc: payload.annualCtc, effectiveFrom },
  });

  return structure;
}

/* --- Login management ----------------------------------------------------- */

/** Creates a login for an employee who was added without one. */
/**
 * Issues a fresh temporary password to an employee who cannot get in.
 *
 * The self-service reset needs a working mailbox and a link that arrives; this
 * is the path for when it does not — a wrong address, a full inbox, someone
 * who no longer has access to the account the invite went to. Without it the
 * only remedy was deleting the employee and recreating them, which throws away
 * their attendance and leave along with the password.
 *
 * Every existing session is cut, because a forgotten password and a stolen one
 * look identical from here.
 */
async function resetLoginPassword(employeeId, { sendEmail = true }, req) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    include: { user: true },
  });
  if (!employee) throw ApiError.notFound('Employee not found');
  if (!employee.user) {
    throw ApiError.badRequest('This employee has no login yet. Create one instead.');
  }

  const temporaryPassword = generateTemporaryPassword();

  await prisma.$transaction([
    prisma.user.update({
      where: { id: employee.user.id },
      data: {
        passwordHash: await hashPassword(temporaryPassword),
        mustChangePassword: true,
        // A pending self-service reset must not survive an admin one.
        resetToken: null,
        resetTokenExpires: null,
      },
    }),
    prisma.refreshToken.updateMany({
      where: { userId: employee.user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'User',
    entityId: employee.id,
    description: `Reset the password for ${employee.employeeCode} (${employee.workEmail})`,
  });

  let email = { sent: false, reason: 'NOT_REQUESTED' };

  if (sendEmail) {
    email = await mailService.sendWelcome({
      to: employee.workEmail,
      fullName: fullName(employee),
      employeeCode: employee.employeeCode,
      temporaryPassword,
    });

    if (!email.sent) {
      logger.warn(
        `Password reset email not delivered to ${employee.workEmail} (${email.reason}) — ` +
          'returning the temporary password to the caller instead.'
      );
    }
  }

  return {
    email: employee.workEmail,
    // Same rule as creation: if the mail did not go, the caller must be told.
    temporaryPassword: email.sent ? undefined : temporaryPassword,
    emailSent: email.sent,
    emailReason: email.sent ? undefined : email.reason,
  };
}

async function createLoginFor(employeeId, { role = 'EMPLOYEE', sendEmail = true }, req) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    include: { user: true },
  });
  if (!employee) throw ApiError.notFound('Employee not found');
  if (employee.user) throw ApiError.conflict('This employee already has a login');

  const temporaryPassword = generateTemporaryPassword();

  await prisma.user.create({
    data: {
      email: employee.workEmail,
      passwordHash: await hashPassword(temporaryPassword),
      role,
      employeeId: employee.id,
      mustChangePassword: true,
    },
  });

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'User',
    entityId: employee.id,
    description: `Created login for ${employee.employeeCode} (${employee.workEmail})`,
  });

  // Same reasoning as create(): if the mail didn't go out, the password must
  // come back to the caller or the login is unusable.
  let welcomeEmail = { sent: false, reason: 'NOT_REQUESTED' };

  if (sendEmail) {
    welcomeEmail = await mailService.sendWelcome({
      to: employee.workEmail,
      fullName: fullName(employee),
      employeeCode: employee.employeeCode,
      temporaryPassword,
    });

    if (!welcomeEmail.sent) {
      logger.warn(
        `Welcome email not delivered to ${employee.workEmail} (${welcomeEmail.reason}) — ` +
          'returning the temporary password to the caller instead.'
      );
    }
  }

  return {
    email: employee.workEmail,
    temporaryPassword: welcomeEmail.sent ? undefined : temporaryPassword,
    welcomeEmailSent: welcomeEmail.sent,
    welcomeEmailReason: welcomeEmail.sent ? undefined : welcomeEmail.reason,
  };
}

module.exports = {
  list,
  getById,
  getLeaveBalance,
  create,
  update,
  remove,
  restore,
  reviseSalary,
  createLoginFor,
  resetLoginPassword,
  buildSalaryItems,
  fullName,
};
