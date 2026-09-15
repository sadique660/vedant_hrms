'use strict';

const { prisma } = require('../../config/prisma');
const { fullName } = require('../../utils/name');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const { getPagination } = require('../../utils/pagination');
const { startOfMonth, endOfMonth, daysInMonth, dayjs } = require('../../utils/datetime');
const { generatePayslipNumber } = require('../../utils/codes');
const { STATUTORY } = require('../../config/constants');
const settingsService = require('../../services/settings.service');
const auditService = require('../../services/audit.service');
const mailService = require('../../services/mail.service');
const notificationService = require('../../services/notification.service');
const { buildPayslip } = require('./payroll.calculator');

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * Allowed status transitions. A run that has been PAID is terminal — payslips
 * are financial records employees have already been paid against, so nothing
 * may rewrite them.
 */
const TRANSITIONS = {
  DRAFT: ['PROCESSING', 'PENDING_APPROVAL', 'CANCELLED'],
  PROCESSING: ['PENDING_APPROVAL', 'DRAFT', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['PAID', 'PENDING_APPROVAL', 'CANCELLED'],
  PAID: [],
  CANCELLED: [],
};

/** Runs in these states may still be regenerated. */
const REGENERATABLE = ['DRAFT', 'PROCESSING', 'PENDING_APPROVAL'];

function assertTransition(from, to) {
  const allowed = TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    throw ApiError.badRequest(
      `A ${from.replace('_', ' ').toLowerCase()} payroll run cannot move to ` +
        `${to.replace('_', ' ').toLowerCase()}.` +
        (from === 'PAID' ? ' Paid runs are final.' : '')
    );
  }
}

/* --- Configuration -------------------------------------------------------- */

/**
 * Default TDS parameters (India, new regime, salaried).
 *
 * These are DEFAULTS, not law. They live in settings so HR can update them each
 * budget without a deploy — see the note in payroll.calculator.calculateTds.
 */
const DEFAULT_TDS_SLABS = [
  { from: 0, to: 400000, rate: 0 },
  { from: 400000, to: 800000, rate: 5 },
  { from: 800000, to: 1200000, rate: 10 },
  { from: 1200000, to: 1600000, rate: 15 },
  { from: 1600000, to: 2000000, rate: 20 },
  { from: 2000000, to: 2400000, rate: 25 },
  { from: 2400000, to: null, rate: 30 },
];

async function loadConfig() {
  const settings = await settingsService.getMany({
    'payroll.late_deduction_enabled': true,
    'payroll.late_count_per_day_cut': 3,
    'payroll.overtime_enabled': true,
    'payroll.professional_tax_amount': STATUTORY.PT_MONTHLY_DEFAULT,
    'payroll.tds_slabs': null,
    'payroll.tds_standard_deduction': 75000,
    'payroll.tds_rebate_limit': 1200000,
    'payroll.tds_rebate_amount': 60000,
    'payroll.tds_cess_rate': 4,
  });

  const rawSlabs = settings['payroll.tds_slabs'];
  let tdsSlabs = DEFAULT_TDS_SLABS;
  if (rawSlabs) {
    // A malformed slab table would silently zero everyone's tax.
    if (Array.isArray(rawSlabs) && rawSlabs.every((s) => typeof s.from === 'number')) {
      tdsSlabs = rawSlabs;
    } else {
      logger.warn('payroll.tds_slabs is not a valid slab array — falling back to defaults');
    }
  }

  return {
    lateDeductionEnabled: settings['payroll.late_deduction_enabled'],
    lateCountPerDayCut: Number(settings['payroll.late_count_per_day_cut']),
    overtimeEnabled: settings['payroll.overtime_enabled'],
    overtimeMultiplier: STATUTORY.OVERTIME_MULTIPLIER,
    professionalTaxAmount: Number(settings['payroll.professional_tax_amount']),
    ptExemptionBelowGross: STATUTORY.PT_EXEMPTION_BELOW_GROSS,
    pfWageCeiling: STATUTORY.PF_WAGE_CEILING,
    pfEmployeeRate: STATUTORY.PF_EMPLOYEE_RATE,
    pfEmployerRate: STATUTORY.PF_EMPLOYER_RATE,
    esiGrossCeiling: STATUTORY.ESI_GROSS_CEILING,
    esiEmployeeRate: STATUTORY.ESI_EMPLOYEE_RATE,
    esiEmployerRate: STATUTORY.ESI_EMPLOYER_RATE,
    tdsSlabs,
    tdsStandardDeduction: Number(settings['payroll.tds_standard_deduction']),
    tdsRebateLimit: Number(settings['payroll.tds_rebate_limit']),
    tdsRebateAmount: Number(settings['payroll.tds_rebate_amount']),
    tdsCessRate: Number(settings['payroll.tds_cess_rate']),
  };
}

/* --- Preview / generate --------------------------------------------------- */

/**
 * Collects everyone who should appear in the run, along with the inputs their
 * payslip needs.
 */
async function gatherPayrollInputs(periodStart, periodEnd) {
  const employees = await prisma.employee.findMany({
    where: {
      deletedAt: null,
      // Anyone employed for at least part of the period, including leavers.
      dateOfJoining: { lte: periodEnd },
      OR: [{ lastWorkingDay: null }, { lastWorkingDay: { gte: periodStart } }],
    },
    orderBy: { employeeCode: 'asc' },
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      workEmail: true,
      dateOfJoining: true,
      lastWorkingDay: true,
      status: true,
      salaryStructures: {
        where: { effectiveFrom: { lte: periodEnd } },
        orderBy: { effectiveFrom: 'desc' },
        take: 1,
        include: {
          items: {
            include: {
              component: {
                select: {
                  name: true,
                  code: true,
                  type: true,
                  isProrated: true,
                  displayOrder: true,
                },
              },
            },
          },
        },
      },
      bankDetails: { where: { isPrimary: true }, take: 1 },
      attendances: {
        where: { date: { gte: periodStart, lte: periodEnd } },
        select: { status: true, payableDayValue: true, overtimeMinutes: true },
      },
    },
  });

  return employees;
}

/**
 * Computes the whole run WITHOUT writing anything. Lets HR see the numbers and
 * any exclusions before committing.
 */
async function preview({ month, year, extras = {} }) {
  const periodStart = startOfMonth(year, month);
  const periodEnd = endOfMonth(year, month);
  const totalDays = daysInMonth(year, month);

  const [employees, config] = await Promise.all([
    gatherPayrollInputs(periodStart, periodEnd),
    loadConfig(),
  ]);

  const payslips = [];
  const excluded = [];

  for (const employee of employees) {
    const structure = employee.salaryStructures[0];

    if (!structure) {
      excluded.push({
        employeeId: employee.id,
        employeeCode: employee.employeeCode,
        fullName: fullName(employee),
        reason: 'No salary structure defined',
      });
      continue;
    }

    if (employee.bankDetails.length === 0) {
      // Still paid, but flagged — the transfer will fail without an account.
      logger.warn(`${employee.employeeCode} has no primary bank account`);
    }

    const computed = buildPayslip({
      employee,
      structure,
      attendance: employee.attendances,
      period: { start: periodStart, end: periodEnd, totalDays },
      config,
      extras: extras[employee.id] || {},
    });

    payslips.push({
      employee: {
        id: employee.id,
        employeeCode: employee.employeeCode,
        fullName: fullName(employee),
        workEmail: employee.workEmail,
        hasBankAccount: employee.bankDetails.length > 0,
      },
      structureId: structure.id,
      bank: employee.bankDetails[0] || null,
      ...computed,
    });
  }

  const totals = payslips.reduce(
    (acc, slip) => ({
      totalGross: acc.totalGross + slip.grossEarnings + slip.overtimePay + slip.bonus + slip.arrears,
      totalDeductions: acc.totalDeductions + slip.totalDeductions,
      totalNetPay: acc.totalNetPay + slip.netPay,
      totalEmployerCost: acc.totalEmployerCost + slip.employerCost,
    }),
    { totalGross: 0, totalDeductions: 0, totalNetPay: 0, totalEmployerCost: 0 }
  );

  return {
    month,
    year,
    monthLabel: `${MONTHS[month - 1]} ${year}`,
    periodStart,
    periodEnd,
    totalDays,
    payslips,
    excluded,
    warnings: payslips
      .filter((slip) => !slip.employee.hasBankAccount)
      .map((slip) => ({
        employeeCode: slip.employee.employeeCode,
        message: 'No primary bank account — payment cannot be transferred.',
      }))
      .concat(
        payslips
          .filter((slip) => slip.unrecordedDays > 0)
          .map((slip) => ({
            employeeCode: slip.employee.employeeCode,
            message: `${slip.unrecordedDays} day(s) have no attendance record and are treated as loss of pay.`,
          }))
      ),
    totals: {
      totalEmployees: payslips.length,
      ...totals,
    },
  };
}

/**
 * Creates or regenerates a run.
 *
 * Regeneration replaces every payslip in the run, which is why it is refused
 * once the run is APPROVED or PAID.
 */
async function generate({ month, year, payDate, notes, extras }, req) {
  const existing = await prisma.payrollRun.findUnique({ where: { month_year: { month, year } } });

  if (existing && !REGENERATABLE.includes(existing.status)) {
    throw ApiError.conflict(
      `Payroll for ${MONTHS[month - 1]} ${year} is ${existing.status.replace('_', ' ').toLowerCase()} ` +
        'and can no longer be regenerated.'
    );
  }

  const computed = await preview({ month, year, extras });

  if (computed.payslips.length === 0) {
    throw ApiError.badRequest(
      'No employees are eligible for this payroll run. Check that salary structures are defined.'
    );
  }

  const resolvedPayDate = payDate || computed.periodEnd;

  const run = await prisma.$transaction(
    async (tx) => {
      const payrollRun = existing
        ? await tx.payrollRun.update({
            where: { id: existing.id },
            data: {
              status: 'PROCESSING',
              payDate: resolvedPayDate,
              notes,
              totalEmployees: computed.totals.totalEmployees,
              totalGross: computed.totals.totalGross,
              totalDeductions: computed.totals.totalDeductions,
              totalNetPay: computed.totals.totalNetPay,
              totalEmployerCost: computed.totals.totalEmployerCost,
            },
          })
        : await tx.payrollRun.create({
            data: {
              month,
              year,
              periodStart: computed.periodStart,
              periodEnd: computed.periodEnd,
              payDate: resolvedPayDate,
              status: 'PROCESSING',
              notes,
              createdById: req.user.id,
              totalEmployees: computed.totals.totalEmployees,
              totalGross: computed.totals.totalGross,
              totalDeductions: computed.totals.totalDeductions,
              totalNetPay: computed.totals.totalNetPay,
              totalEmployerCost: computed.totals.totalEmployerCost,
            },
          });

      // Regenerating: clear the previous payslips first.
      if (existing) {
        await tx.payslipItem.deleteMany({ where: { payslip: { payrollRunId: payrollRun.id } } });
        await tx.payslip.deleteMany({ where: { payrollRunId: payrollRun.id } });
      }

      for (const slip of computed.payslips) {
        await tx.payslip.create({
          data: {
            payrollRunId: payrollRun.id,
            employeeId: slip.employee.id,
            payslipNumber: generatePayslipNumber({
              year,
              month,
              employeeCode: slip.employee.employeeCode,
            }),
            totalDays: slip.totalDays,
            payableDays: slip.payableDays,
            presentDays: slip.presentDays,
            paidLeaveDays: slip.paidLeaveDays,
            unpaidLeaveDays: slip.unpaidLeaveDays,
            absentDays: slip.absentDays,
            weekOffDays: slip.weekOffDays,
            holidayDays: slip.holidayDays,
            lateCount: slip.lateCount,
            overtimeHours: slip.overtimeHours,
            grossEarnings: slip.grossEarnings,
            basicPaid: slip.basicPaid,
            overtimePay: slip.overtimePay,
            bonus: slip.bonus,
            arrears: slip.arrears,
            lossOfPayAmount: slip.lossOfPayAmount,
            lateDeduction: slip.lateDeduction,
            pfEmployee: slip.pfEmployee,
            pfEmployer: slip.pfEmployer,
            esiEmployee: slip.esiEmployee,
            esiEmployer: slip.esiEmployer,
            professionalTax: slip.professionalTax,
            tds: slip.tds,
            otherDeductions: slip.otherDeductions,
            totalDeductions: slip.totalDeductions,
            netPay: slip.netPay,
            status: 'GENERATED',
            // Snapshotted: a later account change must not rewrite history.
            bankAccountNumber: slip.bank ? slip.bank.accountNumber : null,
            bankIfscCode: slip.bank ? slip.bank.ifscCode : null,
            bankName: slip.bank ? slip.bank.bankName : null,
            items: { create: slip.items },
          },
        });
      }

      return tx.payrollRun.update({
        where: { id: payrollRun.id },
        data: { status: 'PENDING_APPROVAL' },
      });
    },
    // Generating for a large headcount exceeds the 5s default.
    { timeout: 120000, maxWait: 10000 }
  );

  await auditService.record({
    req,
    action: existing ? 'UPDATE' : 'CREATE',
    entityType: 'PayrollRun',
    entityId: run.id,
    description:
      `${existing ? 'Regenerated' : 'Generated'} payroll for ${MONTHS[month - 1]} ${year} — ` +
      `${computed.totals.totalEmployees} payslip(s), net ₹${computed.totals.totalNetPay.toLocaleString('en-IN')}`,
    newValues: {
      month,
      year,
      totalEmployees: computed.totals.totalEmployees,
      totalNetPay: computed.totals.totalNetPay,
    },
  });

  return { run, excluded: computed.excluded, warnings: computed.warnings };
}

/* --- State transitions ---------------------------------------------------- */

async function approve(id, req) {
  const run = await prisma.payrollRun.findUnique({ where: { id } });
  if (!run) throw ApiError.notFound('Payroll run not found');
  assertTransition(run.status, 'APPROVED');

  const updated = await prisma.payrollRun.update({
    where: { id },
    data: { status: 'APPROVED', approvedById: req.user.id, approvedAt: new Date() },
  });

  await auditService.record({
    req,
    action: 'APPROVE',
    entityType: 'PayrollRun',
    entityId: id,
    description: `Approved payroll for ${MONTHS[run.month - 1]} ${run.year} (₹${Number(run.totalNetPay).toLocaleString('en-IN')} net)`,
  });

  return updated;
}

/**
 * Marks the run paid and releases payslips to employees.
 *
 * Terminal: after this, nothing about the run may change.
 */
async function markPaid(id, req) {
  const run = await prisma.payrollRun.findUnique({
    where: { id },
    include: {
      payslips: {
        include: {
          employee: {
            select: {
              firstName: true,
              middleName: true,
              lastName: true,
              workEmail: true,
              user: { select: { id: true } },
            },
          },
        },
      },
    },
  });

  if (!run) throw ApiError.notFound('Payroll run not found');
  assertTransition(run.status, 'PAID');

  const updated = await prisma.$transaction(async (tx) => {
    await tx.payslip.updateMany({
      where: { payrollRunId: id },
      data: { status: 'PAID' },
    });
    return tx.payrollRun.update({
      where: { id },
      data: { status: 'PAID', paidAt: new Date() },
    });
  });

  // Notify everyone their payslip is available.
  const monthLabel = `${MONTHS[run.month - 1]} ${run.year}`;
  await notificationService.notifyMany(
    run.payslips.filter((slip) => slip.employee.user).map((slip) => slip.employee.user.id),
    {
      type: 'PAYSLIP_READY',
      title: `Payslip for ${monthLabel}`,
      message: `Your payslip for ${monthLabel} is now available to download.`,
      actionUrl: '/payroll',
      entityType: 'PayrollRun',
      entityId: id,
    }
  );

  for (const slip of run.payslips) {
    mailService
      .sendPayslipReady({
        to: slip.employee.workEmail,
        fullName: fullName(slip.employee),
        month: MONTHS[run.month - 1],
        year: run.year,
        netPay: Number(slip.netPay).toLocaleString('en-IN'),
      })
      .catch((error) => logger.error(`Payslip email failed :: ${error.message}`));
  }

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'PayrollRun',
    entityId: id,
    description: `Marked payroll for ${monthLabel} as PAID — ${run.payslips.length} payslip(s) released`,
  });

  return updated;
}

async function cancel(id, reason, req) {
  const run = await prisma.payrollRun.findUnique({ where: { id } });
  if (!run) throw ApiError.notFound('Payroll run not found');
  assertTransition(run.status, 'CANCELLED');

  const updated = await prisma.payrollRun.update({
    where: { id },
    data: { status: 'CANCELLED', notes: reason },
  });

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'PayrollRun',
    entityId: id,
    description: `Cancelled payroll for ${MONTHS[run.month - 1]} ${run.year}: ${reason || 'no reason given'}`,
  });

  return updated;
}

/* --- Reads ---------------------------------------------------------------- */

async function listRuns(query) {
  const { page, limit, skip, take } = getPagination(query);

  const where = {
    ...(query.year ? { year: query.year } : {}),
    ...(query.status ? { status: query.status } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.payrollRun.findMany({
      where,
      skip,
      take,
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
      include: {
        createdBy: { select: { id: true, email: true } },
        approvedBy: { select: { id: true, email: true } },
        _count: { select: { payslips: true } },
      },
    }),
    prisma.payrollRun.count({ where }),
  ]);

  return {
    items: items.map((run) => ({
      ...run,
      monthLabel: `${MONTHS[run.month - 1]} ${run.year}`,
      payslipCount: run._count.payslips,
      totalGross: Number(run.totalGross),
      totalDeductions: Number(run.totalDeductions),
      totalNetPay: Number(run.totalNetPay),
      totalEmployerCost: Number(run.totalEmployerCost),
    })),
    total,
    page,
    limit,
  };
}

async function getRun(id) {
  const run = await prisma.payrollRun.findUnique({
    where: { id },
    include: {
      createdBy: { select: { id: true, email: true } },
      approvedBy: { select: { id: true, email: true } },
      payslips: {
        orderBy: { employee: { employeeCode: 'asc' } },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              middleName: true,
              lastName: true,
              photoUrl: true,
              department: { select: { name: true } },
              designation: { select: { title: true } },
            },
          },
        },
      },
    },
  });

  if (!run) throw ApiError.notFound('Payroll run not found');

  return {
    ...run,
    monthLabel: `${MONTHS[run.month - 1]} ${run.year}`,
    totalGross: Number(run.totalGross),
    totalDeductions: Number(run.totalDeductions),
    totalNetPay: Number(run.totalNetPay),
    totalEmployerCost: Number(run.totalEmployerCost),
    payslips: run.payslips.map((slip) => ({
      ...slip,
      fullName: fullName(slip.employee),
      grossEarnings: Number(slip.grossEarnings),
      totalDeductions: Number(slip.totalDeductions),
      netPay: Number(slip.netPay),
    })),
  };
}

/** One payslip in full. Employees may only read their own. */
async function getPayslip(id, actor) {
  const payslip = await prisma.payslip.findUnique({
    where: { id },
    include: {
      items: { orderBy: { displayOrder: 'asc' } },
      payrollRun: true,
      employee: {
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          middleName: true,
          lastName: true,
          workEmail: true,
          panNumber: true,
          uanNumber: true,
          dateOfJoining: true,
          department: { select: { name: true } },
          designation: { select: { title: true } },
        },
      },
    },
  });

  if (!payslip) throw ApiError.notFound('Payslip not found');

  if (!actor.isAdmin && payslip.employeeId !== actor.employeeId) {
    throw ApiError.forbidden('You can only view your own payslips.');
  }

  // A payslip that has not been released is not an employee's business yet.
  if (!actor.isAdmin && payslip.payrollRun.status !== 'PAID') {
    throw ApiError.forbidden('This payslip has not been released yet.');
  }

  return {
    ...payslip,
    // Composed here so the payslip does not have to assemble a name itself,
    // and so a middle name appears on it like everywhere else.
    employee: { ...payslip.employee, fullName: fullName(payslip.employee) },
    monthLabel: `${MONTHS[payslip.payrollRun.month - 1]} ${payslip.payrollRun.year}`,
    grossEarnings: Number(payslip.grossEarnings),
    netPay: Number(payslip.netPay),
    totalDeductions: Number(payslip.totalDeductions),
    items: payslip.items.map((item) => ({
      ...item,
      amount: Number(item.amount),
      fullAmount: Number(item.fullAmount),
    })),
  };
}

/** An employee's own payslip history — released runs only. */
async function listPayslips(employeeId, query, { isAdmin } = {}) {
  const { page, limit, skip, take } = getPagination(query);

  const where = {
    employeeId,
    // Employees never see draft or unapproved payslips.
    ...(isAdmin ? {} : { payrollRun: { status: 'PAID' } }),
    ...(query.year ? { payrollRun: { ...(isAdmin ? {} : { status: 'PAID' }), year: query.year } } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.payslip.findMany({
      where,
      skip,
      take,
      orderBy: [{ payrollRun: { year: 'desc' } }, { payrollRun: { month: 'desc' } }],
      include: {
        payrollRun: { select: { month: true, year: true, payDate: true, status: true } },
      },
    }),
    prisma.payslip.count({ where }),
  ]);

  return {
    items: items.map((slip) => ({
      ...slip,
      monthLabel: `${MONTHS[slip.payrollRun.month - 1]} ${slip.payrollRun.year}`,
      grossEarnings: Number(slip.grossEarnings),
      totalDeductions: Number(slip.totalDeductions),
      netPay: Number(slip.netPay),
    })),
    total,
    page,
    limit,
  };
}

/** Bank-transfer sheet for an approved run. */
async function getBankTransferSheet(id) {
  const run = await getRun(id);

  if (!['APPROVED', 'PAID'].includes(run.status)) {
    throw ApiError.badRequest(
      'The transfer sheet is only available once the run has been approved.'
    );
  }

  const rows = run.payslips.map((slip) => ({
    employeeCode: slip.employee.employeeCode,
    beneficiaryName: slip.fullName,
    accountNumber: slip.bankAccountNumber,
    ifscCode: slip.bankIfscCode,
    bankName: slip.bankName,
    amount: slip.netPay,
    hasBankDetails: Boolean(slip.bankAccountNumber && slip.bankIfscCode),
  }));

  return {
    runId: run.id,
    monthLabel: run.monthLabel,
    payDate: run.payDate,
    rows,
    totalAmount: rows.reduce((sum, row) => sum + row.amount, 0),
    // Surfaced so nobody uploads a file that will bounce at the bank.
    missingBankDetails: rows.filter((row) => !row.hasBankDetails),
  };
}

module.exports = {
  preview,
  generate,
  approve,
  markPaid,
  cancel,
  listRuns,
  getRun,
  getPayslip,
  listPayslips,
  getBankTransferSheet,
  loadConfig,
  MONTHS,
  DEFAULT_TDS_SLABS,
};
