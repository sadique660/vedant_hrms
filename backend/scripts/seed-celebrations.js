'use strict';

/**
 * Two colleagues to try celebrations against: a birthday today, and someone
 * reaching exactly one year today.
 *
 * Dates are computed from the day it runs, so the celebrations are always
 * "today" whenever you use it. Neither gets a login, so nobody is emailed and
 * no temporary password is left lying around — they exist to be wished, not to
 * sign in.
 *
 *   node scripts/seed-celebrations.js            # create or refresh them
 *   node scripts/seed-celebrations.js --remove   # take them away again
 */

const { prisma } = require('../src/config/prisma');

// Found and removed by their addresses, which is why they use a .sample one.
const PEOPLE = [
  {
    firstName: 'Ayesha',
    lastName: 'Khan',
    workEmail: 'ayesha.sample@vedanthr.local',
    /** Turns 30 today. */
    birthYearsAgo: 30,
    joinedYearsAgo: 3,
  },
  {
    firstName: 'Rahul',
    lastName: 'Verma',
    workEmail: 'rahul.sample@vedanthr.local',
    birthYearsAgo: 28,
    /** Exactly one year today — their first work anniversary. */
    joinedYearsAgo: 1,
  },
];

/** Midnight UTC, matching how @db.Date columns are stored. */
function dateOnly(year, month, day) {
  return new Date(Date.UTC(year, month, day));
}

async function nextEmployeeCode() {
  const prefix = 'VA';
  const year = new Date().getUTCFullYear();
  const last = await prisma.employee.findFirst({
    where: { employeeCode: { startsWith: `${prefix}-${year}-` } },
    orderBy: { employeeCode: 'desc' },
    select: { employeeCode: true },
  });
  const next = last ? Number(last.employeeCode.split('-').pop()) + 1 : 1;
  return `${prefix}-${year}-${String(next).padStart(4, '0')}`;
}

async function remove() {
  const people = await prisma.employee.findMany({
    where: { workEmail: { in: PEOPLE.map((p) => p.workEmail) } },
    select: { id: true, employeeCode: true, firstName: true, lastName: true },
  });

  if (people.length === 0) {
    console.log('nothing to remove');
    return;
  }

  for (const person of people) {
    // Wishes cascade with the employee; say what is going so it is not a surprise.
    const wishes = await prisma.birthdayWish.count({ where: { recipientId: person.id } });
    await prisma.employee.delete({ where: { id: person.id } });
    console.log(
      `  removed ${person.employeeCode} ${person.firstName} ${person.lastName}` +
        (wishes > 0 ? ` (and ${wishes} wish(es) on them)` : '')
    );
  }
}

async function create() {
  const now = new Date();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  const year = now.getUTCFullYear();

  const office = await prisma.officeLocation.findFirst({ select: { id: true, name: true } });

  for (const person of PEOPLE) {
    const dateOfBirth = dateOnly(year - person.birthYearsAgo, month, day);
    const dateOfJoining = dateOnly(year - person.joinedYearsAgo, month, day);

    const existing = await prisma.employee.findFirst({ where: { workEmail: person.workEmail } });

    if (existing) {
      await prisma.employee.update({
        where: { id: existing.id },
        data: { dateOfBirth, dateOfJoining, deletedAt: null, status: 'ACTIVE' },
      });
      console.log(
        `  refreshed ${existing.employeeCode} ${person.firstName} ${person.lastName} — ` +
          `birthday ${dateOfBirth.toISOString().slice(0, 10)}, joined ${dateOfJoining
            .toISOString()
            .slice(0, 10)}`
      );
      continue;
    }

    const created = await prisma.employee.create({
      data: {
        employeeCode: await nextEmployeeCode(),
        firstName: person.firstName,
        lastName: person.lastName,
        workEmail: person.workEmail,
        dateOfBirth,
        dateOfJoining,
        status: 'ACTIVE',
        workMode: 'OFFICE',
        officeLocationId: office ? office.id : undefined,
        currentCity: 'Ranchi',
        currentState: 'Jharkhand',
      },
    });

    console.log(
      `  created ${created.employeeCode} ${person.firstName} ${person.lastName} — ` +
        `birthday ${dateOfBirth.toISOString().slice(0, 10)}, joined ${dateOfJoining
          .toISOString()
          .slice(0, 10)} (${person.joinedYearsAgo} year${person.joinedYearsAgo === 1 ? '' : 's'} today)`
    );
  }

  console.log(`\noffice: ${office ? office.name : '(none configured)'}`);
}

async function main() {
  if (process.argv.includes('--remove')) {
    console.log('removing the sample colleagues');
    await remove();
    return;
  }

  console.log('seeding two colleagues celebrating today');
  await create();
  console.log('\nOpen Celebrations in the app — both should appear under "Today".');
}

main()
  .catch((error) => {
    console.error('FAILED:', error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
