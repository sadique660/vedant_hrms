'use strict';

/**
 * Open this year's leave balances for employees who have none.
 *
 * Balances are created when an employee is created, but only for the leave
 * types active at that moment. Anyone added while a type was switched off never
 * gets a row for it, and enabling the type later does not go back and fix them —
 * so applying fails with "Insufficient balance" for a type that looks perfectly
 * available in the app.
 *
 * Safe to re-run: it only ever creates rows that are missing, and never touches
 * an allocation that already exists. Monthly-accrual types are left at zero and
 * credited afterwards by the accrual pass, exactly as they are for a new hire.
 *
 *   node scripts/backfill-leave-balances.js            # report only
 *   node scripts/backfill-leave-balances.js --confirm  # create the rows
 */

const { prisma } = require('../src/config/prisma');
const leaveService = require('../src/modules/leave/leave.service');

async function main() {
  const confirm = process.argv.includes('--confirm');
  const year = new Date().getUTCFullYear();

  const types = await prisma.leaveType.findMany({
    where: { isActive: true, annualQuota: { gt: 0 } },
  });

  const employees = await prisma.employee.findMany({
    where: { deletedAt: null, status: { notIn: ['RESIGNED', 'TERMINATED'] } },
    select: { id: true, employeeCode: true, firstName: true, lastName: true, gender: true },
  });

  console.log(`${employees.length} active employee(s), ${types.length} enabled type(s) with a quota`);
  for (const type of types) {
    console.log(`  ${type.code.padEnd(5)} ${type.name.padEnd(16)} ${type.accrualType} quota ${type.annualQuota}`);
  }

  const existing = await prisma.leaveBalance.findMany({
    where: { year, employeeId: { in: employees.map((e) => e.id) } },
    select: { employeeId: true, leaveTypeId: true },
  });
  const have = new Set(existing.map((row) => `${row.employeeId}:${row.leaveTypeId}`));

  const missing = [];
  for (const employee of employees) {
    for (const type of types) {
      // A gendered type only applies to the gender it is for; an employee whose
      // gender is not recorded yet is skipped rather than guessed at.
      if (type.applicableGender && type.applicableGender !== employee.gender) continue;
      if (have.has(`${employee.id}:${type.id}`)) continue;
      missing.push({ employee, type });
    }
  }

  console.log(`\n${missing.length} balance row(s) missing:`);
  for (const { employee, type } of missing) {
    const allocated = type.accrualType === 'MONTHLY' ? 0 : Number(type.annualQuota);
    console.log(
      `  ${employee.employeeCode}  ${(employee.firstName + ' ' + employee.lastName).padEnd(20)}` +
        `${type.code.padEnd(5)} allocated ${allocated}` +
        (type.accrualType === 'MONTHLY' ? '  (credited by accrual below)' : '')
    );
  }

  if (!confirm) {
    console.log('\nDRY RUN — nothing created. Re-run with --confirm to apply.');
    return;
  }

  if (missing.length > 0) {
    await prisma.leaveBalance.createMany({
      data: missing.map(({ employee, type }) => ({
        employeeId: employee.id,
        leaveTypeId: type.id,
        year,
        allocated: type.accrualType === 'MONTHLY' ? 0 : Number(type.annualQuota),
      })),
      skipDuplicates: true,
    });
    console.log(`\ncreated ${missing.length} balance row(s)`);
  }

  const result = await leaveService.accrueMonthly();
  console.log(`accrual pass: ${JSON.stringify(result)}`);

  const after = await prisma.leaveBalance.findMany({
    where: { year },
    include: { leaveType: { select: { code: true } }, employee: { select: { employeeCode: true } } },
    orderBy: [{ employee: { employeeCode: 'asc' } }],
  });
  console.log('\n=== balances now ===');
  for (const row of after) {
    console.log(
      `  ${row.employee.employeeCode}  ${row.leaveType.code.padEnd(5)} ` +
        `allocated ${row.allocated}  used ${row.used}  pending ${row.pending}`
    );
  }
}

main()
  .catch((error) => {
    console.error('FAILED:', error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
