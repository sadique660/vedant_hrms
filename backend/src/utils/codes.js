'use strict';

/**
 * Sequential employee code, e.g. "VH-2026-0042".
 *
 * Takes a Prisma transaction client so the read-max-then-increment happens
 * inside the same transaction as the employee insert. The unique constraint on
 * employeeCode is the real guard against a concurrent duplicate.
 */
async function generateEmployeeCode(tx, { prefix = 'VH', year = new Date().getFullYear() } = {}) {
  const scope = `${prefix}-${year}-`;
  const latest = await tx.employee.findFirst({
    where: { employeeCode: { startsWith: scope } },
    orderBy: { employeeCode: 'desc' },
    select: { employeeCode: true },
  });

  const lastSequence = latest ? Number.parseInt(latest.employeeCode.slice(scope.length), 10) : 0;
  const next = (Number.isNaN(lastSequence) ? 0 : lastSequence) + 1;
  return `${scope}${String(next).padStart(4, '0')}`;
}

/** e.g. "PS-2026-07-VH-2026-0042" — unique per employee per cycle. */
function generatePayslipNumber({ year, month, employeeCode }) {
  return `PS-${year}-${String(month).padStart(2, '0')}-${employeeCode}`;
}

/** Uppercased, non-alphanumerics collapsed to a single dash. */
function slugifyCode(value, maxLength = 24) {
  return String(value)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength);
}

module.exports = { generateEmployeeCode, generatePayslipNumber, slugifyCode };
