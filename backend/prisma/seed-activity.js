'use strict';

/**
 * Generates realistic operational history on top of the base seed: attendance
 * punches with GPS evidence, leave requests, and a completed payroll run.
 *
 * Kept separate from seed.js because it produces large volumes of derived data
 * and you may want to reset just this part.
 *
 *   node prisma/seed-activity.js [--days=60] [--reset]
 */

const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const args = process.argv.slice(2);
const DAYS = Number((args.find((a) => a.startsWith('--days=')) || '--days=60').split('=')[1]);
const RESET = args.includes('--reset');

const log = (message) => console.log(`  ${message}`);
const section = (title) => console.log(`\n▸ ${title}`);

const dateOnly = (date) =>
  new Date(`${new Date(date).toISOString().slice(0, 10)}T00:00:00.000Z`);

/**
 * Deterministic PRNG (mulberry32). A fixed seed means re-running produces the
 * same history, so the dashboard doesn't reshuffle on every seed.
 */
function makeRandom(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = makeRandom(20260727);

const pick = (items) => items[Math.floor(random() * items.length)];
const randomInt = (min, max) => Math.floor(random() * (max - min + 1)) + min;

/** Combines a UTC-midnight date with an IST wall-clock time. */
function atIst(date, hours, minutes) {
  const d = new Date(date);
  // IST is UTC+5:30, so 09:30 IST is 04:00 UTC on the same calendar date.
  const utcMinutes = hours * 60 + minutes - 330;
  d.setUTCMinutes(d.getUTCMinutes() + utcMinutes);
  return d;
}

async function resetActivity() {
  section('Resetting activity data');
  // Ordered by FK dependency; payslip items and attendance locations cascade.
  await prisma.payslipItem.deleteMany();
  await prisma.payslip.deleteMany();
  await prisma.payrollRun.deleteMany();
  await prisma.attendanceLocation.deleteMany();
  await prisma.attendanceRegularization.deleteMany();
  await prisma.attendance.deleteMany();
  await prisma.gpsLog.deleteMany();
  await prisma.leaveRequest.deleteMany();
  await prisma.leaveBalance.updateMany({ data: { used: 0, pending: 0 } });
  log('Cleared attendance, leave requests and payroll');
}

/* --- Attendance ----------------------------------------------------------- */

async function seedAttendance(employees, office, holidays) {
  section(`Attendance (${DAYS} days)`);

  const weekOffDays = office.weekOffDays || [0, 6];
  const holidayDates = new Set(
    holidays.map((h) => new Date(h.date).toISOString().slice(0, 10))
  );

  const today = dateOnly(new Date());
  let punches = 0;
  let skipped = 0;

  for (let offset = DAYS; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() - offset);

    const iso = date.toISOString().slice(0, 10);
    const isWeekOff = weekOffDays.includes(date.getUTCDay());
    const isHoliday = holidayDates.has(iso);

    for (const employee of employees) {
      // No attendance before an employee joined.
      if (date < dateOnly(employee.dateOfJoining)) {
        skipped += 1;
        continue;
      }

      let status;
      let checkInAt = null;
      let checkOutAt = null;
      let workedMinutes = 0;
      let lateByMinutes = 0;
      let overtimeMinutes = 0;
      let payableDayValue = 0;

      if (isHoliday) {
        status = 'HOLIDAY';
        payableDayValue = 1;
      } else if (isWeekOff) {
        status = 'WEEK_OFF';
        payableDayValue = 1;
      } else {
        // ~88% present, 4% late, 3% half day, 3% leave, 2% absent.
        const roll = random();

        if (roll < 0.02) {
          status = 'ABSENT';
        } else if (roll < 0.05) {
          status = 'ON_LEAVE';
          payableDayValue = 1;
        } else if (roll < 0.08) {
          status = 'HALF_DAY';
          checkInAt = atIst(date, 9, randomInt(20, 35));
          checkOutAt = atIst(date, 13, randomInt(30, 50));
          workedMinutes = Math.round((checkOutAt - checkInAt) / 60000);
          payableDayValue = 0.5;
        } else if (roll < 0.12) {
          status = 'LATE';
          const lateMinutes = randomInt(20, 75);
          checkInAt = atIst(date, 9, 30 + lateMinutes);
          checkOutAt = atIst(date, 18, randomInt(30, 55));
          workedMinutes = Math.round((checkOutAt - checkInAt) / 60000);
          lateByMinutes = lateMinutes - office.graceMinutes;
          payableDayValue = 1;
        } else if (roll < 0.16) {
          status = 'WORK_FROM_HOME';
          checkInAt = atIst(date, 9, randomInt(15, 40));
          checkOutAt = atIst(date, 18, randomInt(20, 50));
          workedMinutes = Math.round((checkOutAt - checkInAt) / 60000);
          payableDayValue = 1;
        } else {
          status = 'PRESENT';
          checkInAt = atIst(date, 9, randomInt(5, 29));
          checkOutAt = atIst(date, 18, randomInt(25, 70));
          workedMinutes = Math.round((checkOutAt - checkInAt) / 60000);
          overtimeMinutes = Math.max(0, workedMinutes - office.fullDayMinutes - 60);
          payableDayValue = 1;
        }
      }

      const attendance = await prisma.attendance.upsert({
        where: { employeeId_date: { employeeId: employee.id, date } },
        create: {
          employeeId: employee.id,
          date,
          checkInAt,
          checkOutAt,
          status,
          source: status === 'WORK_FROM_HOME' ? 'WEB' : 'MOBILE_GPS',
          workedMinutes,
          lateByMinutes: Math.max(0, lateByMinutes),
          overtimeMinutes,
          payableDayValue,
          officeLocationId: office.id,
        },
        update: {},
      });

      // GPS evidence only for on-site punches.
      if (checkInAt && status !== 'WORK_FROM_HOME') {
        const existing = await prisma.attendanceLocation.count({
          where: { attendanceId: attendance.id },
        });

        if (existing === 0) {
          // Jitter within ~150m of the office centre (~0.0013° ≈ 145m).
          const jitter = () => (random() - 0.5) * 0.0026;

          await prisma.attendanceLocation.createMany({
            data: [
              {
                attendanceId: attendance.id,
                punchType: 'CHECK_IN',
                capturedAt: checkInAt,
                latitude: Number(office.latitude) + jitter(),
                longitude: Number(office.longitude) + jitter(),
                accuracy: randomInt(5, 25),
                distanceMeters: randomInt(10, 180),
                isWithinGeofence: true,
                deviceId: `device-${employee.employeeCode}`,
                deviceModel: pick(['Pixel 8', 'iPhone 15', 'Galaxy S24', 'OnePlus 12']),
                osVersion: pick(['Android 15', 'iOS 18.2', 'Android 14']),
                appVersion: '1.0.0',
                ipAddress: `10.20.${randomInt(1, 20)}.${randomInt(2, 250)}`,
              },
              ...(checkOutAt
                ? [
                    {
                      attendanceId: attendance.id,
                      punchType: 'CHECK_OUT',
                      capturedAt: checkOutAt,
                      latitude: Number(office.latitude) + jitter(),
                      longitude: Number(office.longitude) + jitter(),
                      accuracy: randomInt(5, 25),
                      distanceMeters: randomInt(10, 180),
                      isWithinGeofence: true,
                      deviceId: `device-${employee.employeeCode}`,
                      appVersion: '1.0.0',
                    },
                  ]
                : []),
            ],
          });
          punches += checkOutAt ? 2 : 1;
        }
      }
    }
  }

  log(`${punches} GPS punches recorded (${skipped} day/employee pairs pre-date joining)`);
}

/* --- Leave ---------------------------------------------------------------- */

async function seedLeaveRequests(employees, leaveTypes, hrUserId) {
  section('Leave requests');

  const usableTypes = leaveTypes.filter((t) => ['CL', 'SL', 'EL', 'WFH'].includes(t.code));
  const today = dateOnly(new Date());
  let created = 0;

  for (const employee of employees) {
    const requestCount = randomInt(1, 3);

    for (let i = 0; i < requestCount; i += 1) {
      const type = pick(usableTypes);

      // Roughly a third are in the future and still pending.
      const isFuture = random() < 0.35;
      const dayOffset = isFuture ? randomInt(2, 25) : -randomInt(3, 50);

      const startDate = new Date(today);
      startDate.setUTCDate(startDate.getUTCDate() + dayOffset);

      const span = randomInt(0, 2);
      const endDate = new Date(startDate);
      endDate.setUTCDate(endDate.getUTCDate() + span);

      if (startDate < dateOnly(employee.dateOfJoining)) continue;

      const duplicate = await prisma.leaveRequest.count({
        where: { employeeId: employee.id, startDate },
      });
      if (duplicate > 0) continue;

      const status = isFuture ? 'PENDING' : pick(['APPROVED', 'APPROVED', 'APPROVED', 'REJECTED']);
      const totalDays = span + 1;

      await prisma.leaveRequest.create({
        data: {
          employeeId: employee.id,
          leaveTypeId: type.id,
          startDate,
          endDate,
          dayPart: 'FULL_DAY',
          totalDays,
          reason: pick([
            'Family function out of town.',
            'Not feeling well, need rest.',
            'Personal work that cannot be rescheduled.',
            'Travelling for a wedding.',
            'Medical appointment and follow-up.',
            'Home maintenance work requires my presence.',
          ]),
          status,
          reviewerId: status === 'PENDING' ? null : hrUserId,
          reviewedAt: status === 'PENDING' ? null : new Date(),
          reviewNote:
            status === 'REJECTED' ? 'Team capacity is short during this period.' : null,
          balanceAppliedAt: status === 'APPROVED' ? new Date() : null,
        },
      });

      // Keep the balance consistent with the request we just wrote.
      if (status === 'APPROVED' || status === 'PENDING') {
        await prisma.leaveBalance.updateMany({
          where: {
            employeeId: employee.id,
            leaveTypeId: type.id,
            year: startDate.getUTCFullYear(),
          },
          data:
            status === 'APPROVED'
              ? { used: { increment: totalDays } }
              : { pending: { increment: totalDays } },
        });
      }

      created += 1;
    }
  }

  log(`${created} leave requests across ${employees.length} employees`);
}

/* --- Payroll -------------------------------------------------------------- */

/** Payroll for the previous calendar month, driven by real attendance rows. */
async function seedPayroll(employees, hrUserId) {
  section('Payroll run');

  const now = new Date();
  const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const year = target.getUTCFullYear();
  const month = target.getUTCMonth() + 1;

  const periodStart = new Date(Date.UTC(year, month - 1, 1));
  const periodEnd = new Date(Date.UTC(year, month, 0));
  const payDate = new Date(Date.UTC(year, month, 0));
  const totalDaysInMonth = periodEnd.getUTCDate();

  const existing = await prisma.payrollRun.findUnique({ where: { month_year: { month, year } } });
  if (existing) {
    log(`Payroll run for ${month}/${year} already exists — skipping`);
    return;
  }

  const run = await prisma.payrollRun.create({
    data: {
      month,
      year,
      periodStart,
      periodEnd,
      payDate,
      status: 'PAID',
      createdById: hrUserId,
      approvedById: hrUserId,
      approvedAt: new Date(),
      paidAt: new Date(),
    },
  });

  let totalGross = 0;
  let totalDeductions = 0;
  let totalNetPay = 0;
  let totalEmployerCost = 0;
  let payslipCount = 0;

  for (const employee of employees) {
    if (dateOnly(employee.dateOfJoining) > periodEnd) continue;

    const structure = await prisma.salaryStructure.findFirst({
      where: { employeeId: employee.id, isActive: true },
      orderBy: { effectiveFrom: 'desc' },
      include: { items: { include: { component: true } } },
    });
    if (!structure) continue;

    // -- Attendance inputs --------------------------------------------------
    const attendance = await prisma.attendance.findMany({
      where: { employeeId: employee.id, date: { gte: periodStart, lte: periodEnd } },
      select: { status: true, payableDayValue: true, lateByMinutes: true, overtimeMinutes: true },
    });

    const tally = (predicate) => attendance.filter(predicate).length;
    const presentDays = tally((a) => ['PRESENT', 'LATE', 'WORK_FROM_HOME'].includes(a.status));
    const halfDays = tally((a) => a.status === 'HALF_DAY');
    const absentDays = tally((a) => a.status === 'ABSENT');
    const paidLeaveDays = tally((a) => a.status === 'ON_LEAVE');
    const weekOffDays = tally((a) => a.status === 'WEEK_OFF');
    const holidayDays = tally((a) => a.status === 'HOLIDAY');
    const lateCount = tally((a) => a.status === 'LATE');
    const overtimeHours =
      attendance.reduce((sum, a) => sum + a.overtimeMinutes, 0) / 60;

    const payableDays =
      presentDays + halfDays * 0.5 + paidLeaveDays + weekOffDays + holidayDays;
    // Everything the employee was expected to be paid for, minus what they were.
    const lopDays = Math.max(0, totalDaysInMonth - payableDays);
    const proration = payableDays / totalDaysInMonth;

    // -- Earnings -----------------------------------------------------------
    const items = [];
    let grossEarnings = 0;
    let basicPaid = 0;

    for (const item of structure.items) {
      const full = Number(item.monthlyAmount);
      const amount = item.component.isProrated ? Math.round(full * proration) : full;

      items.push({
        componentId: item.componentId,
        name: item.component.name,
        code: item.component.code,
        type: item.component.type,
        fullAmount: full,
        amount,
        displayOrder: item.component.displayOrder,
      });

      grossEarnings += amount;
      if (item.component.code === 'BASIC') basicPaid = amount;
    }

    // -- Statutory deductions ----------------------------------------------
    // PF: 12% of basic, capped at the ₹15,000 wage ceiling.
    const pfWage = Math.min(basicPaid, 15000);
    const pfEmployee = structure.pfApplicable ? Math.round(pfWage * 0.12) : 0;
    const pfEmployer = structure.pfApplicable ? Math.round(pfWage * 0.12) : 0;

    // ESI: only while monthly gross stays under ₹21,000.
    const esiApplies = structure.esiApplicable && grossEarnings <= 21000;
    const esiEmployee = esiApplies ? Math.ceil(grossEarnings * 0.0075) : 0;
    const esiEmployer = esiApplies ? Math.ceil(grossEarnings * 0.0325) : 0;

    const professionalTax = structure.ptApplicable && grossEarnings > 7500 ? 200 : 0;

    // Simplified TDS: 10% of the amount above a ₹50,000/month threshold.
    const tds = structure.tdsApplicable ? Math.round(Math.max(0, grossEarnings - 50000) * 0.1) : 0;

    // Every 3 late arrivals costs one day of pay.
    const perDayPay = Number(structure.monthlyGross) / totalDaysInMonth;
    const lateDeduction = Math.round(Math.floor(lateCount / 3) * perDayPay);
    const lossOfPayAmount = Math.round(lopDays * perDayPay);

    const overtimePay = Math.round(
      (basicPaid / totalDaysInMonth / 8) * overtimeHours * 2
    );

    const deductions =
      pfEmployee + esiEmployee + professionalTax + tds + lateDeduction;
    const netPay = grossEarnings + overtimePay - deductions;

    items.push(
      { name: 'Provident Fund (Employee)', code: 'PF_EE', type: 'DEDUCTION', fullAmount: pfEmployee, amount: pfEmployee, displayOrder: 10 },
      ...(esiEmployee ? [{ name: 'ESI (Employee)', code: 'ESI_EE', type: 'DEDUCTION', fullAmount: esiEmployee, amount: esiEmployee, displayOrder: 11 }] : []),
      ...(professionalTax ? [{ name: 'Professional Tax', code: 'PT', type: 'DEDUCTION', fullAmount: professionalTax, amount: professionalTax, displayOrder: 12 }] : []),
      ...(tds ? [{ name: 'TDS', code: 'TDS', type: 'DEDUCTION', fullAmount: tds, amount: tds, displayOrder: 13 }] : []),
    );

    const bank = await prisma.bankDetail.findFirst({
      where: { employeeId: employee.id, isPrimary: true },
    });

    await prisma.payslip.create({
      data: {
        payrollRunId: run.id,
        employeeId: employee.id,
        payslipNumber: `PS-${year}-${String(month).padStart(2, '0')}-${employee.employeeCode}`,
        totalDays: totalDaysInMonth,
        payableDays,
        presentDays,
        paidLeaveDays,
        unpaidLeaveDays: 0,
        absentDays,
        weekOffDays,
        holidayDays,
        lateCount,
        overtimeHours,
        grossEarnings,
        basicPaid,
        overtimePay,
        lossOfPayAmount,
        lateDeduction,
        pfEmployee,
        pfEmployer,
        esiEmployee,
        esiEmployer,
        professionalTax,
        tds,
        totalDeductions: deductions,
        netPay,
        // A few payslips are left pending, matching the dashboard's mixed states.
        status: random() < 0.75 ? 'PAID' : 'GENERATED',
        bankAccountNumber: bank ? bank.accountNumber : null,
        bankIfscCode: bank ? bank.ifscCode : null,
        bankName: bank ? bank.bankName : null,
        items: { create: items },
      },
    });

    totalGross += grossEarnings + overtimePay;
    totalDeductions += deductions;
    totalNetPay += netPay;
    totalEmployerCost += grossEarnings + overtimePay + pfEmployer + esiEmployer;
    payslipCount += 1;
  }

  await prisma.payrollRun.update({
    where: { id: run.id },
    data: {
      totalEmployees: payslipCount,
      totalGross,
      totalDeductions,
      totalNetPay,
      totalEmployerCost,
    },
  });

  log(`${month}/${year} :: ${payslipCount} payslips`);
  log(`Gross ₹${totalGross.toLocaleString('en-IN')} · Deductions ₹${totalDeductions.toLocaleString('en-IN')} · Net ₹${totalNetPay.toLocaleString('en-IN')}`);
}

/* --- Main ----------------------------------------------------------------- */

async function main() {
  console.log('\n════════════════════════════════════════');
  console.log('  VedantHR :: seeding activity data');
  console.log('════════════════════════════════════════');

  if (RESET) await resetActivity();

  const office = await prisma.officeLocation.findUnique({ where: { code: 'HO' } });
  if (!office) throw new Error('Run `npm run seed` first — no office location found.');

  const employees = await prisma.employee.findMany({
    where: { deletedAt: null },
    select: { id: true, employeeCode: true, dateOfJoining: true },
    orderBy: { employeeCode: 'asc' },
  });
  if (employees.length === 0) throw new Error('Run `npm run seed` first — no employees found.');

  const holidays = await prisma.holiday.findMany({ select: { date: true } });
  const leaveTypes = await prisma.leaveType.findMany();

  const hrUser = await prisma.user.findUnique({ where: { email: 'hr@vedanthr.local' } });

  await seedAttendance(employees, office, holidays);
  await seedLeaveRequests(employees, leaveTypes, hrUser ? hrUser.id : null);
  await seedPayroll(employees, hrUser ? hrUser.id : null);

  console.log('\n════════════════════════════════════════');
  console.log('  Activity seed complete.');
  console.log('════════════════════════════════════════\n');
}

main()
  .catch((error) => {
    console.error('\nActivity seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
