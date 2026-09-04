// Arithmetic checks for the payroll calculator, verified against hand-computed
// values. Run with: npm run test:payroll
const calc = require("../src/modules/payroll/payroll.calculator");

let pass = 0;
let fail = 0;
function check(label, actual, expected) {
  const ok = Math.abs(Number(actual) - Number(expected)) < 0.51;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label.padEnd(46)} got ${actual}  expected ${expected}`);
  ok ? pass++ : fail++;
}

const CONFIG = {
  lateDeductionEnabled: true,
  lateCountPerDayCut: 3,
  overtimeEnabled: true,
  overtimeMultiplier: 2,
  professionalTaxAmount: 200,
  ptExemptionBelowGross: 7500,
  pfWageCeiling: 15000,
  pfEmployeeRate: 0.12,
  pfEmployerRate: 0.12,
  esiGrossCeiling: 21000,
  esiEmployeeRate: 0.0075,
  esiEmployerRate: 0.0325,
  tdsSlabs: [
    { from: 0, to: 400000, rate: 0 },
    { from: 400000, to: 800000, rate: 5 },
    { from: 800000, to: 1200000, rate: 10 },
    { from: 1200000, to: 1600000, rate: 15 },
    { from: 1600000, to: 2000000, rate: 20 },
    { from: 2000000, to: 2400000, rate: 25 },
    { from: 2400000, to: null, rate: 30 },
  ],
  tdsStandardDeduction: 75000,
  tdsRebateLimit: 1200000,
  tdsRebateAmount: 60000,
  tdsCessRate: 4,
};

console.log("=== PF: 12% of basic, capped at the 15,000 wage ceiling ===");
check("basic 60,000 -> capped at 15,000", calc.calculatePf({ basicPaid: 60000, applicable: true, wageCeiling: 15000, employeeRate: 0.12, employerRate: 0.12 }).employee, 1800);
check("basic 10,000 -> below ceiling", calc.calculatePf({ basicPaid: 10000, applicable: true, wageCeiling: 15000, employeeRate: 0.12, employerRate: 0.12 }).employee, 1200);
check("not applicable -> 0", calc.calculatePf({ basicPaid: 60000, applicable: false, wageCeiling: 15000, employeeRate: 0.12, employerRate: 0.12 }).employee, 0);

console.log("\n=== ESI: only at or below the 21,000 gross ceiling ===");
check("gross 20,000 employee 0.75%", calc.calculateEsi({ grossEarnings: 20000, applicable: true, grossCeiling: 21000, employeeRate: 0.0075, employerRate: 0.0325 }).employee, 150);
check("gross 20,000 employer 3.25%", calc.calculateEsi({ grossEarnings: 20000, applicable: true, grossCeiling: 21000, employeeRate: 0.0075, employerRate: 0.0325 }).employer, 650);
check("gross 21,001 -> not applied", calc.calculateEsi({ grossEarnings: 21001, applicable: true, grossCeiling: 21000, employeeRate: 0.0075, employerRate: 0.0325 }).employee, 0);

console.log("\n=== Professional tax ===");
check("gross 50,000 -> 200", calc.calculateProfessionalTax({ grossEarnings: 50000, applicable: true, amount: 200, exemptionBelow: 7500 }), 200);
check("gross 7,000 -> exempt", calc.calculateProfessionalTax({ grossEarnings: 7000, applicable: true, amount: 200, exemptionBelow: 7500 }), 0);

console.log("\n=== TDS slabs (new regime, standard deduction 75,000) ===");
// 6,00,000 - 75,000 = 5,25,000 taxable. Slab: 4L-8L @5% on 1,25,000 = 6,250.
// Under the 12L rebate limit -> rebate 60,000 wipes it out -> 0.
check("annual 6L -> rebate wipes tax", calc.calculateTds({ annualGross: 600000, applicable: true, ...tdsArgs() }).annual, 0);
// 20,00,000 - 75,000 = 19,25,000 taxable.
// 4-8L @5% = 20,000; 8-12L @10% = 40,000; 12-16L @15% = 60,000; 16-19.25L @20% = 65,000
// = 1,85,000 + 4% cess = 1,92,400
check("annual 20L -> 1,92,400 incl. cess", calc.calculateTds({ annualGross: 2000000, applicable: true, ...tdsArgs() }).annual, 192400);
check("annual 20L monthly", calc.calculateTds({ annualGross: 2000000, applicable: true, ...tdsArgs() }).monthly, 16033);
check("not applicable -> 0", calc.calculateTds({ annualGross: 2000000, applicable: false, ...tdsArgs() }).annual, 0);

function tdsArgs() {
  return {
    slabs: CONFIG.tdsSlabs,
    standardDeduction: CONFIG.tdsStandardDeduction,
    rebateLimit: CONFIG.tdsRebateLimit,
    rebateAmount: CONFIG.tdsRebateAmount,
    cessRate: CONFIG.tdsCessRate,
  };
}

console.log("\n=== Expected days: mid-month joiner / leaver ===");
const P = { periodStart: new Date("2026-06-01T00:00:00Z"), periodEnd: new Date("2026-06-30T00:00:00Z") };
check("full month", calc.calculateExpectedDays({ ...P, dateOfJoining: new Date("2020-01-01T00:00:00Z") }), 30);
check("joined 16 Jun -> 15 days", calc.calculateExpectedDays({ ...P, dateOfJoining: new Date("2026-06-16T00:00:00Z") }), 15);
check("left 10 Jun -> 10 days", calc.calculateExpectedDays({ ...P, dateOfJoining: new Date("2020-01-01T00:00:00Z"), lastWorkingDay: new Date("2026-06-10T00:00:00Z") }), 10);
check("joined after period -> 0", calc.calculateExpectedDays({ ...P, dateOfJoining: new Date("2026-07-05T00:00:00Z") }), 0);

console.log("\n=== Full payslip: 18L CTC, full attendance, June 2026 (30 days) ===");
const structure = {
  annualCtc: 1800000,
  monthlyGross: 150000,
  pfApplicable: true,
  esiApplicable: false,
  ptApplicable: true,
  tdsApplicable: true,
  items: [
    { componentId: "1", monthlyAmount: 60000, component: { name: "Basic Salary", code: "BASIC", type: "EARNING", isProrated: true, displayOrder: 1 } },
    { componentId: "2", monthlyAmount: 30000, component: { name: "HRA", code: "HRA", type: "EARNING", isProrated: true, displayOrder: 2 } },
    { componentId: "3", monthlyAmount: 1600, component: { name: "Conveyance", code: "CONV", type: "EARNING", isProrated: true, displayOrder: 3 } },
    { componentId: "4", monthlyAmount: 1250, component: { name: "Medical", code: "MED", type: "EARNING", isProrated: true, displayOrder: 4 } },
    { componentId: "5", monthlyAmount: 57150, component: { name: "Special Allowance", code: "SPL", type: "EARNING", isProrated: true, displayOrder: 5 } },
  ],
};
const fullAttendance = Array.from({ length: 30 }, () => ({ status: "PRESENT", payableDayValue: 1, overtimeMinutes: 0 }));
const slip = calc.buildPayslip({
  employee: { dateOfJoining: new Date("2020-01-01T00:00:00Z"), lastWorkingDay: null },
  structure,
  attendance: fullAttendance,
  period: { start: P.periodStart, end: P.periodEnd, totalDays: 30 },
  config: CONFIG,
});
check("payable days", slip.payableDays, 30);
check("gross earnings", slip.grossEarnings, 150000);
check("basic paid", slip.basicPaid, 60000);
check("PF employee (ceiling)", slip.pfEmployee, 1800);
check("ESI (gross > 21k)", slip.esiEmployee, 0);
check("professional tax", slip.professionalTax, 200);
check("loss of pay days", slip.lossOfPayDays, 0);
// TDS on 18L: 18L-75k = 17.25L. 5%*4L=20000 + 10%*4L=40000 + 15%*4L=60000 + 20%*1.25L=25000
// = 145000 + 4% cess = 150800 -> /12 = 12567
check("TDS monthly (18L annual)", slip.tds, 12567);
check("total deductions", slip.totalDeductions, 1800 + 200 + 12567);
check("net pay", slip.netPay, 150000 - (1800 + 200 + 12567));

console.log("\n=== Mid-month joiner: joined 16 Jun, present every day since ===");
const joinerAttendance = Array.from({ length: 15 }, () => ({ status: "PRESENT", payableDayValue: 1, overtimeMinutes: 0 }));
const joiner = calc.buildPayslip({
  employee: { dateOfJoining: new Date("2026-06-16T00:00:00Z"), lastWorkingDay: null },
  structure,
  attendance: joinerAttendance,
  period: { start: P.periodStart, end: P.periodEnd, totalDays: 30 },
  config: CONFIG,
});
check("expected days", joiner.expectedDays, 15);
check("payable days", joiner.payableDays, 15);
check("loss of pay days (MUST be 0)", joiner.lossOfPayDays, 0);
check("gross = half of 150,000", joiner.grossEarnings, 75000);

console.log("\n=== Absences: 3 days absent, 2 late ===");
const mixed = [
  ...Array.from({ length: 25 }, () => ({ status: "PRESENT", payableDayValue: 1, overtimeMinutes: 0 })),
  ...Array.from({ length: 3 }, () => ({ status: "ABSENT", payableDayValue: 0, overtimeMinutes: 0 })),
  ...Array.from({ length: 2 }, () => ({ status: "LATE", payableDayValue: 1, overtimeMinutes: 0 })),
];
const mixedSlip = calc.buildPayslip({
  employee: { dateOfJoining: new Date("2020-01-01T00:00:00Z"), lastWorkingDay: null },
  structure,
  attendance: mixed,
  period: { start: P.periodStart, end: P.periodEnd, totalDays: 30 },
  config: CONFIG,
});
check("payable days (27 of 30)", mixedSlip.payableDays, 27);
check("loss of pay days", mixedSlip.lossOfPayDays, 3);
check("gross prorated 27/30", mixedSlip.grossEarnings, 135000);
check("late count 2 -> no cut yet (needs 3)", mixedSlip.lateDeduction, 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
