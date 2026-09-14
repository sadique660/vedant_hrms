'use strict';

/**
 * Pure payroll arithmetic — no database access, no I/O.
 *
 * Kept separate from the service so every figure on a payslip can be unit-tested
 * with plain inputs, and so the rules are readable in one place.
 */

const { STATUTORY } = require('../../config/constants');

const round = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const rupees = (value) => Math.round(Number(value));

/* --- Provident Fund ------------------------------------------------------- */

/**
 * PF is 12% of basic, capped at a statutory wage ceiling (₹15,000/month).
 * Both employee and employer contribute the same rate.
 */
function calculatePf({ basicPaid, applicable, wageCeiling, employeeRate, employerRate }) {
  if (!applicable) return { employee: 0, employer: 0, wage: 0 };

  const wage = Math.min(Number(basicPaid), Number(wageCeiling));
  return {
    wage: rupees(wage),
    employee: rupees(wage * employeeRate),
    employer: rupees(wage * employerRate),
  };
}

/* --- ESI ------------------------------------------------------------------ */

/**
 * ESI applies only while monthly gross stays at or below the ceiling
 * (₹21,000). Crossing it mid-year normally keeps the employee in the scheme
 * until the contribution period ends — that nuance is NOT modelled here; the
 * check is per-month.
 */
function calculateEsi({ grossEarnings, applicable, grossCeiling, employeeRate, employerRate }) {
  if (!applicable || Number(grossEarnings) > Number(grossCeiling)) {
    return { employee: 0, employer: 0, applied: false };
  }
  return {
    applied: true,
    // ESI contributions round UP to the next rupee by statute.
    employee: Math.ceil(Number(grossEarnings) * employeeRate),
    employer: Math.ceil(Number(grossEarnings) * employerRate),
  };
}

/* --- Professional tax ----------------------------------------------------- */

function calculateProfessionalTax({ grossEarnings, applicable, amount, exemptionBelow }) {
  if (!applicable || Number(grossEarnings) <= Number(exemptionBelow)) return 0;
  return rupees(amount);
}

/* --- TDS ------------------------------------------------------------------ */

/**
 * Annual income tax from a slab table, divided across the remaining months.
 *
 * The slabs, standard deduction, rebate and cess are all PARAMETERS, not
 * constants — Indian tax law changes every budget, and hardcoding this year's
 * numbers guarantees the figure is silently wrong next year. The defaults live
 * in the `settings` table so HR can update them without a deploy.
 *
 * This models the new-regime salaried case only. It does NOT handle old-regime
 * declarations (80C, HRA exemption, home-loan interest), surcharge on very high
 * incomes, or previous-employer income. Anywhere those matter, HR should set an
 * explicit TDS amount on the employee's salary structure, which overrides this.
 */
function calculateTds({
  annualGross,
  applicable,
  slabs,
  standardDeduction,
  rebateLimit,
  rebateAmount,
  cessRate,
  monthsInYear = 12,
}) {
  if (!applicable) return { annual: 0, monthly: 0, taxableIncome: 0, estimated: true };

  const taxableIncome = Math.max(0, Number(annualGross) - Number(standardDeduction));

  let tax = 0;
  for (const slab of slabs) {
    const from = Number(slab.from);
    const to = slab.to === null || slab.to === undefined ? Infinity : Number(slab.to);
    if (taxableIncome <= from) break;
    const slice = Math.min(taxableIncome, to) - from;
    tax += slice * (Number(slab.rate) / 100);
  }

  // Section 87A style rebate: below the threshold, tax is wiped out entirely.
  if (taxableIncome <= Number(rebateLimit)) {
    tax = Math.max(0, tax - Number(rebateAmount));
  }

  const withCess = tax * (1 + Number(cessRate) / 100);
  const annual = rupees(Math.max(0, withCess));

  return {
    annual,
    monthly: rupees(annual / monthsInYear),
    taxableIncome: rupees(taxableIncome),
    estimated: true,
  };
}

/* --- Attendance-driven figures -------------------------------------------- */

/**
 * How many days the employee was actually expected to be paid for.
 *
 * A mid-month joiner is only liable from their joining date; someone who left
 * mid-month only until their last working day. Using the full month here — as
 * the seed script does — would treat every pre-joining day as loss of pay and
 * wipe out a new starter's first salary.
 */
function calculateExpectedDays({ periodStart, periodEnd, dateOfJoining, lastWorkingDay }) {
  const start = new Date(
    Math.max(new Date(periodStart).getTime(), new Date(dateOfJoining).getTime())
  );
  const end = lastWorkingDay
    ? new Date(Math.min(new Date(periodEnd).getTime(), new Date(lastWorkingDay).getTime()))
    : new Date(periodEnd);

  if (end < start) return 0;

  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((end.getTime() - start.getTime()) / msPerDay) + 1;
}

/**
 * Summarises a month of attendance rows.
 *
 * `payableDays` is summed from each row's `payableDayValue`, which attendance
 * and leave already computed — re-deriving it from statuses here would let the
 * two drift apart.
 */
function summariseAttendance(rows) {
  const tally = (predicate) => rows.filter(predicate).length;

  return {
    presentDays: tally((r) => ['PRESENT', 'LATE', 'WORK_FROM_HOME'].includes(r.status)),
    halfDays: tally((r) => r.status === 'HALF_DAY'),
    absentDays: tally((r) => r.status === 'ABSENT'),
    onLeaveDays: tally((r) => r.status === 'ON_LEAVE'),
    weekOffDays: tally((r) => r.status === 'WEEK_OFF'),
    holidayDays: tally((r) => r.status === 'HOLIDAY'),
    lateCount: tally((r) => r.status === 'LATE'),
    recordedDays: rows.length,
    payableDays: round(rows.reduce((sum, r) => sum + Number(r.payableDayValue), 0)),
    overtimeMinutes: rows.reduce((sum, r) => sum + (r.overtimeMinutes || 0), 0),
  };
}

/* --- The payslip ---------------------------------------------------------- */

/**
 * Produces every figure on one payslip.
 *
 * @param {object} input
 * @param {object} input.employee        { dateOfJoining, lastWorkingDay }
 * @param {object} input.structure       active SalaryStructure with items
 * @param {Array}  input.attendance      attendance rows for the period
 * @param {object} input.period          { start, end, totalDays }
 * @param {object} input.config          statutory + policy parameters
 * @param {object} input.extras          { bonus, arrears, otherDeductions }
 */
function buildPayslip({ employee, structure, attendance, period, config, extras = {} }) {
  const summary = summariseAttendance(attendance);

  const expectedDays = calculateExpectedDays({
    periodStart: period.start,
    periodEnd: period.end,
    dateOfJoining: employee.dateOfJoining,
    lastWorkingDay: employee.lastWorkingDay,
  });

  // Days with no attendance row at all are unaccounted for, not free.
  const unrecordedDays = Math.max(0, expectedDays - summary.recordedDays);
  const payableDays = round(summary.payableDays);
  const lossOfPayDays = round(Math.max(0, expectedDays - payableDays));

  /**
   * Proration is against EXPECTED days, not the calendar month. A joiner on the
   * 16th of a 30-day month has 15 expected days; working all of them must pay a
   * full 15/30 of salary, not 15/15.
   */
  const prorationBase = period.totalDays;
  const proration = prorationBase > 0 ? payableDays / prorationBase : 0;

  // --- Earnings -----------------------------------------------------------
  const items = [];
  let grossEarnings = 0;
  let basicPaid = 0;
  let basicFull = 0;

  for (const item of structure.items) {
    const component = item.component;
    const full = Number(item.monthlyAmount);
    const amount = component.isProrated ? rupees(full * proration) : rupees(full);

    items.push({
      componentId: item.componentId,
      name: component.name,
      code: component.code,
      type: component.type,
      fullAmount: full,
      amount,
      displayOrder: component.displayOrder,
    });

    if (component.type === 'EARNING') {
      grossEarnings += amount;
      if (component.code === 'BASIC') {
        basicPaid = amount;
        basicFull = full;
      }
    }
  }

  grossEarnings = rupees(grossEarnings);

  // --- Overtime -----------------------------------------------------------
  const overtimeHours = round(summary.overtimeMinutes / 60);
  const hourlyRate =
    prorationBase > 0 ? basicFull / prorationBase / STATUTORY.STANDARD_WORK_HOURS_PER_DAY : 0;
  const overtimePay = config.overtimeEnabled
    ? rupees(hourlyRate * overtimeHours * config.overtimeMultiplier)
    : 0;

  // --- Late deduction -----------------------------------------------------
  const perDayPay = prorationBase > 0 ? Number(structure.monthlyGross) / prorationBase : 0;
  const lateDeduction =
    config.lateDeductionEnabled && config.lateCountPerDayCut > 0
      ? rupees(Math.floor(summary.lateCount / config.lateCountPerDayCut) * perDayPay)
      : 0;

  // Informational: the pay already withheld by prorating down to payableDays.
  const lossOfPayAmount = rupees(lossOfPayDays * perDayPay);

  // --- Statutory ----------------------------------------------------------
  const bonus = rupees(extras.bonus || 0);
  const arrears = rupees(extras.arrears || 0);
  const otherDeductions = rupees(extras.otherDeductions || 0);

  /*
   * An employee's own rate beats the company default.
   *
   * Null means "use the default", so raising the company figure still moves
   * everyone who has not been given one of their own. Percentages are stored as
   * people write them — 12 means 12% — so they are divided here rather than at
   * every place they are typed.
   */
  const asRate = (percent) =>
    percent === null || percent === undefined ? null : Number(percent) / 100;

  const pfRate = asRate(structure.pfPercent);

  const pf = calculatePf({
    basicPaid,
    applicable: structure.pfApplicable,
    wageCeiling: config.pfWageCeiling,
    employeeRate: pfRate === null ? config.pfEmployeeRate : pfRate,
    // The employer match moves with it: a 10% scheme is 10% on both sides.
    employerRate: pfRate === null ? config.pfEmployerRate : pfRate,
  });

  const esi = calculateEsi({
    grossEarnings: grossEarnings + overtimePay + bonus,
    applicable: structure.esiApplicable,
    grossCeiling: config.esiGrossCeiling,
    employeeRate: config.esiEmployeeRate,
    employerRate: config.esiEmployerRate,
  });

  const professionalTax = calculateProfessionalTax({
    grossEarnings,
    applicable: structure.ptApplicable,
    amount:
      structure.ptAmount === null || structure.ptAmount === undefined
        ? config.professionalTaxAmount
        : Number(structure.ptAmount),
    exemptionBelow: config.ptExemptionBelowGross,
  });

  /**
   * An explicit TDS line on the salary structure always wins — that is HR's
   * computed figure from the employee's declarations. The slab estimate is only
   * a fallback so a payslip is never silently tax-free.
   */
  const explicitTdsItem = items.find((item) => item.code === 'TDS' && item.type === 'DEDUCTION');
  const explicitTds = explicitTdsItem ? Number(explicitTdsItem.amount) : 0;

  const tdsEstimate = calculateTds({
    annualGross: Number(structure.annualCtc),
    applicable: structure.tdsApplicable,
    slabs: config.tdsSlabs,
    standardDeduction: config.tdsStandardDeduction,
    rebateLimit: config.tdsRebateLimit,
    rebateAmount: config.tdsRebateAmount,
    cessRate: config.tdsCessRate,
  });

  /*
   * Order of precedence: an explicit TDS line, then the employee's own
   * percentage, then the slab estimate.
   *
   * A percentage set by HR comes from the employee's declarations and their
   * actual tax position; the slab table knows only the CTC and assumes no
   * investments, so it is the last resort rather than the first.
   */
  const tdsPercent = asRate(structure.tdsPercent);

  const tds = !structure.tdsApplicable
    ? 0
    : explicitTds > 0
      ? explicitTds
      : tdsPercent !== null
        ? rupees(grossEarnings * tdsPercent)
        : tdsEstimate.monthly;

  // --- Totals -------------------------------------------------------------
  const totalDeductions = rupees(
    pf.employee + esi.employee + professionalTax + tds + lateDeduction + otherDeductions
  );

  const netPay = rupees(grossEarnings + overtimePay + bonus + arrears - totalDeductions);

  // Statutory deduction lines are appended so the payslip shows them even
  // though they are not part of the salary structure's earning items.
  const deductionLines = [
    { code: 'PF_EE', name: 'Provident Fund (Employee)', amount: pf.employee, order: 10 },
    { code: 'ESI_EE', name: 'ESI (Employee)', amount: esi.employee, order: 11 },
    { code: 'PT', name: 'Professional Tax', amount: professionalTax, order: 12 },
    { code: 'TDS', name: 'TDS', amount: tds, order: 13 },
    { code: 'LATE', name: 'Late arrival deduction', amount: lateDeduction, order: 14 },
    { code: 'OTHER_DED', name: 'Other deductions', amount: otherDeductions, order: 15 },
  ]
    .filter((line) => line.amount > 0)
    // A TDS line already present on the structure must not be duplicated.
    .filter((line) => !(line.code === 'TDS' && explicitTds > 0))
    .map((line) => ({
      componentId: null,
      name: line.name,
      code: line.code,
      type: 'DEDUCTION',
      fullAmount: line.amount,
      amount: line.amount,
      displayOrder: line.order,
    }));

  const earningExtras = [
    { code: 'OT', name: 'Overtime', amount: overtimePay, order: 6 },
    { code: 'BONUS', name: 'Bonus', amount: bonus, order: 7 },
    { code: 'ARREARS', name: 'Arrears', amount: arrears, order: 8 },
  ]
    .filter((line) => line.amount > 0)
    .map((line) => ({
      componentId: null,
      name: line.name,
      code: line.code,
      type: 'EARNING',
      fullAmount: line.amount,
      amount: line.amount,
      displayOrder: line.order,
    }));

  return {
    // Attendance inputs
    totalDays: period.totalDays,
    expectedDays,
    payableDays,
    presentDays: summary.presentDays,
    paidLeaveDays: summary.onLeaveDays,
    unpaidLeaveDays: 0,
    absentDays: summary.absentDays,
    weekOffDays: summary.weekOffDays,
    holidayDays: summary.holidayDays,
    unrecordedDays,
    lateCount: summary.lateCount,
    overtimeHours,

    // Money
    grossEarnings,
    basicPaid,
    overtimePay,
    bonus,
    arrears,
    lossOfPayDays,
    lossOfPayAmount,
    lateDeduction,
    pfEmployee: pf.employee,
    pfEmployer: pf.employer,
    esiEmployee: esi.employee,
    esiEmployer: esi.employer,
    professionalTax,
    tds,
    tdsEstimated: explicitTds === 0 && tdsPercent === null && tds > 0,
    otherDeductions,
    totalDeductions,
    netPay,

    // Employer's total cost, for the run summary
    employerCost: rupees(grossEarnings + overtimePay + bonus + arrears + pf.employer + esi.employer),

    items: [...items, ...earningExtras, ...deductionLines].filter(
      // Zero-value structure lines add noise to the payslip.
      (line) => line.amount !== 0 || line.type === 'EARNING'
    ),
  };
}

module.exports = {
  buildPayslip,
  calculatePf,
  calculateEsi,
  calculateProfessionalTax,
  calculateTds,
  calculateExpectedDays,
  summariseAttendance,
};
