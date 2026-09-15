'use strict';

const ExcelJS = require('exceljs');

const { prisma } = require('../../config/prisma');
const { fullName } = require('../../utils/name');

/**
 * A month of attendance, one row per employee.
 *
 * Built as a single pass over the month's rows rather than a query per person:
 * with two dozen employees that is the difference between one round trip and
 * twenty-five, and it grows the wrong way as the company does.
 */

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Statuses that mean the person worked, however partially. */
const WORKED = ['PRESENT', 'LATE', 'WORK_FROM_HOME', 'HALF_DAY'];

function monthBounds(year, month) {
  return {
    from: new Date(Date.UTC(year, month - 1, 1)),
    to: new Date(Date.UTC(year, month, 0)),
    nextMonth: new Date(Date.UTC(year, month, 1)),
    days: new Date(Date.UTC(year, month, 0)).getUTCDate(),
  };
}

const hours = (minutes) => Math.round(((minutes || 0) / 60) * 100) / 100;

async function getMonthlyReport({ year, month, departmentId }) {
  const { from, nextMonth, days } = monthBounds(year, month);

  const employees = await prisma.employee.findMany({
    where: {
      deletedAt: null,
      status: { notIn: ['RESIGNED', 'TERMINATED'] },
      ...(departmentId ? { departmentId } : {}),
    },
    orderBy: { employeeCode: 'asc' },
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      workMode: true,
      dateOfJoining: true,
      department: { select: { name: true } },
      designation: { select: { title: true } },
    },
  });

  const rows = await prisma.attendance.findMany({
    where: {
      date: { gte: from, lt: nextMonth },
      employeeId: { in: employees.map((e) => e.id) },
    },
    select: {
      employeeId: true,
      date: true,
      status: true,
      workedMinutes: true,
      overtimeMinutes: true,
      lateByMinutes: true,
      payableDayValue: true,
    },
  });

  const byEmployee = new Map();
  for (const row of rows) {
    if (!byEmployee.has(row.employeeId)) byEmployee.set(row.employeeId, []);
    byEmployee.get(row.employeeId).push(row);
  }

  const report = employees.map((employee) => {
    const mine = byEmployee.get(employee.id) ?? [];
    const count = (status) => mine.filter((r) => r.status === status).length;

    const worked = mine.filter((r) => WORKED.includes(r.status)).length;
    const payableDays = mine.reduce((sum, r) => sum + Number(r.payableDayValue ?? 0), 0);

    /*
     * Days with no row at all are their own fact.
     *
     * They are not absences — nobody marked them either way — and reporting
     * them as absent would turn a gap in record-keeping into an accusation.
     */
    const recorded = mine.length;

    return {
      employeeId: employee.id,
      employeeCode: employee.employeeCode,
      fullName: fullName(employee),
      department: employee.department ? employee.department.name : null,
      designation: employee.designation ? employee.designation.title : null,
      workMode: employee.workMode,

      present: count('PRESENT'),
      late: count('LATE'),
      halfDay: count('HALF_DAY'),
      workFromHome: count('WORK_FROM_HOME'),
      onLeave: count('ON_LEAVE'),
      absent: count('ABSENT'),
      holiday: count('HOLIDAY'),
      weekOff: count('WEEK_OFF'),

      daysWorked: worked,
      recordedDays: recorded,
      unrecordedDays: Math.max(0, days - recorded),
      payableDays: Math.round(payableDays * 100) / 100,

      workedHours: hours(mine.reduce((sum, r) => sum + (r.workedMinutes || 0), 0)),
      overtimeHours: hours(mine.reduce((sum, r) => sum + (r.overtimeMinutes || 0), 0)),
      lateMinutes: mine.reduce((sum, r) => sum + (r.lateByMinutes || 0), 0),
    };
  });

  return {
    year,
    month,
    monthLabel: `${MONTHS[month - 1]} ${year}`,
    daysInMonth: days,
    employees: report,
    totals: {
      employees: report.length,
      daysWorked: report.reduce((sum, r) => sum + r.daysWorked, 0),
      absent: report.reduce((sum, r) => sum + r.absent, 0),
      onLeave: report.reduce((sum, r) => sum + r.onLeave, 0),
      payableDays: Math.round(report.reduce((sum, r) => sum + r.payableDays, 0) * 100) / 100,
      workedHours: Math.round(report.reduce((sum, r) => sum + r.workedHours, 0) * 100) / 100,
    },
  };
}

/** One employee's day-by-day rows, for the detail view behind a name. */
async function getEmployeeMonth({ employeeId, year, month }) {
  const { from, nextMonth } = monthBounds(year, month);

  const [employee, rows] = await Promise.all([
    prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        employeeCode: true,
        firstName: true,
        middleName: true,
        lastName: true,
        department: { select: { name: true } },
        designation: { select: { title: true } },
      },
    }),
    prisma.attendance.findMany({
      where: { employeeId, date: { gte: from, lt: nextMonth } },
      orderBy: { date: 'asc' },
      select: {
        date: true,
        status: true,
        checkInAt: true,
        checkOutAt: true,
        workedMinutes: true,
        overtimeMinutes: true,
        lateByMinutes: true,
        payableDayValue: true,
        remarks: true,
      },
    }),
  ]);

  if (!employee) return null;

  return {
    employee: { ...employee, fullName: fullName(employee) },
    monthLabel: `${MONTHS[month - 1]} ${year}`,
    days: rows.map((r) => ({
      ...r,
      workedHours: hours(r.workedMinutes),
      overtimeHours: hours(r.overtimeMinutes),
      payableDayValue: Number(r.payableDayValue ?? 0),
    })),
  };
}

/* --- Excel ----------------------------------------------------------------- */

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B2A5B' } };

function styleHeader(sheet) {
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  header.fill = HEADER_FILL;
  header.alignment = { vertical: 'middle' };
  header.height = 22;
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

/**
 * The month as a workbook: a summary sheet, then one sheet per employee.
 *
 * Written to a buffer rather than a file — the server's disk is wiped on every
 * deploy, and a report nobody asked to keep has no business surviving the
 * request that made it.
 */
async function buildMonthlyWorkbook({ year, month, departmentId }) {
  const report = await getMonthlyReport({ year, month, departmentId });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'VedantHR';
  workbook.created = new Date();

  const summary = workbook.addWorksheet('Summary');
  summary.columns = [
    { header: 'Employee ID', key: 'employeeCode', width: 16 },
    { header: 'Name', key: 'fullName', width: 26 },
    { header: 'Department', key: 'department', width: 20 },
    { header: 'Designation', key: 'designation', width: 22 },
    { header: 'Work mode', key: 'workMode', width: 12 },
    { header: 'Present', key: 'present', width: 9 },
    { header: 'Late', key: 'late', width: 8 },
    { header: 'Half day', key: 'halfDay', width: 10 },
    { header: 'Work from home', key: 'workFromHome', width: 16 },
    { header: 'On leave', key: 'onLeave', width: 10 },
    { header: 'Absent', key: 'absent', width: 9 },
    { header: 'Holiday', key: 'holiday', width: 9 },
    { header: 'Week off', key: 'weekOff', width: 10 },
    { header: 'Days worked', key: 'daysWorked', width: 13 },
    { header: 'Not recorded', key: 'unrecordedDays', width: 14 },
    { header: 'Payable days', key: 'payableDays', width: 13 },
    { header: 'Hours worked', key: 'workedHours', width: 14 },
    { header: 'Overtime hours', key: 'overtimeHours', width: 15 },
    { header: 'Late (minutes)', key: 'lateMinutes', width: 14 },
  ];
  report.employees.forEach((row) => summary.addRow(row));
  styleHeader(summary);

  // A totals row, separated so it cannot be mistaken for another employee.
  summary.addRow({});
  const totals = summary.addRow({
    fullName: `${report.employees.length} employees`,
    daysWorked: report.totals.daysWorked,
    onLeave: report.totals.onLeave,
    absent: report.totals.absent,
    payableDays: report.totals.payableDays,
    workedHours: report.totals.workedHours,
  });
  totals.font = { bold: true };

  // One sheet per person: the detail behind each summary line.
  for (const employee of report.employees) {
    const detail = await getEmployeeMonth({ employeeId: employee.employeeId, year, month });
    if (!detail) continue;

    /* Sheet names cannot exceed 31 chars or contain : \ / ? * [ ] */
    const safe = `${employee.employeeCode} ${employee.fullName}`
      .replace(/[:\\/?*[\]]/g, ' ')
      .slice(0, 31);

    const sheet = workbook.addWorksheet(safe);
    sheet.columns = [
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Day', key: 'day', width: 10 },
      { header: 'Status', key: 'status', width: 16 },
      { header: 'Check in', key: 'checkIn', width: 12 },
      { header: 'Check out', key: 'checkOut', width: 12 },
      { header: 'Hours', key: 'workedHours', width: 9 },
      { header: 'Overtime', key: 'overtimeHours', width: 10 },
      { header: 'Late (min)', key: 'lateByMinutes', width: 11 },
      { header: 'Payable', key: 'payableDayValue', width: 9 },
      { header: 'Remarks', key: 'remarks', width: 40 },
    ];

    const time = (value) =>
      value
        ? new Date(value).toLocaleTimeString('en-IN', {
            hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata',
          })
        : '';

    for (const day of detail.days) {
      sheet.addRow({
        date: day.date.toISOString().slice(0, 10),
        day: day.date.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }),
        status: String(day.status).replace(/_/g, ' '),
        checkIn: time(day.checkInAt),
        checkOut: time(day.checkOutAt),
        workedHours: day.workedHours,
        overtimeHours: day.overtimeHours,
        lateByMinutes: day.lateByMinutes || 0,
        payableDayValue: day.payableDayValue,
        remarks: day.remarks || '',
      });
    }

    if (detail.days.length === 0) {
      sheet.addRow({ date: '', status: 'No attendance recorded this month' });
    }

    styleHeader(sheet);
  }

  return {
    buffer: await workbook.xlsx.writeBuffer(),
    filename: `attendance-${report.monthLabel.toLowerCase().replace(' ', '-')}.xlsx`,
    report,
  };
}

module.exports = { getMonthlyReport, getEmployeeMonth, buildMonthlyWorkbook, MONTHS };
