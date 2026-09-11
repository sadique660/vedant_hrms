'use strict';

/**
 * Seeds a working VedantHR instance: settings, org structure, leave types,
 * salary components, holidays, admin logins and a set of sample employees
 * with attendance, leave and payroll history.
 *
 * Idempotent — every write is an upsert keyed on a natural unique field, so
 * running it repeatedly converges rather than duplicating.
 *
 *   npm run seed
 */

const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

const ROUNDS = Number(process.env.BCRYPT_ROUNDS || 12);
const YEAR = new Date().getFullYear();

const log = (message) => console.log(`  ${message}`);
const section = (title) => console.log(`\n▸ ${title}`);

/** UTC-midnight Date, matching how the app normalises @db.Date columns. */
const dateOnly = (iso) => new Date(`${iso}T00:00:00.000Z`);

// ---------------------------------------------------------------------------
// SETTINGS
// ---------------------------------------------------------------------------

const SETTINGS = [
  ['company.name', 'Vedant Technologies Pvt. Ltd.', 'STRING', 'company', 'Company name', true],
  ['company.email', 'hr@vedanthr.local', 'STRING', 'company', 'HR contact email', true],
  ['company.phone', '+91 22 4000 1200', 'STRING', 'company', 'Company phone', true],
  ['company.address', '5th Floor, Vedant House, Andheri East, Mumbai 400069', 'STRING', 'company', 'Registered address', true],
  ['company.fiscal_year_start_month', '4', 'NUMBER', 'company', 'Fiscal year start month (1-12)', true],
  ['employee.code_prefix', 'VH', 'STRING', 'employee', 'Employee ID prefix', false],
  ['attendance.require_geofence', 'true', 'BOOLEAN', 'attendance', 'Reject check-ins outside the office radius', false],
  ['attendance.require_selfie', 'false', 'BOOLEAN', 'attendance', 'Require a selfie at check-in', false],
  ['attendance.allow_mock_location', 'false', 'BOOLEAN', 'attendance', 'Allow devices reporting a mock GPS provider', false],
  ['attendance.late_grace_minutes', '15', 'NUMBER', 'attendance', 'Grace period before a check-in counts as late', false],
  ['attendance.field_max_accuracy_meters', '100', 'NUMBER', 'attendance', 'Field staff: worst GPS accuracy accepted for a punch (0 = no limit)', false],
  ['leave.paid_days_per_month', '1', 'NUMBER', 'leave', 'Paid leave days per month', false],
  ['payroll.late_deduction_enabled', 'true', 'BOOLEAN', 'payroll', 'Deduct pay for repeated late arrivals', false],
  ['payroll.late_count_per_day_cut', '3', 'NUMBER', 'payroll', 'Late arrivals that equal one day of loss of pay', false],
  ['payroll.overtime_enabled', 'true', 'BOOLEAN', 'payroll', 'Pay for approved overtime', false],
  ['payroll.professional_tax_amount', '200', 'NUMBER', 'payroll', 'Monthly professional tax', false],
  ['notification.birthday_email', 'true', 'BOOLEAN', 'notification', 'Email birthday wishes', false],
  ['notification.leave_email', 'true', 'BOOLEAN', 'notification', 'Email leave status updates', false],
];

async function seedSettings() {
  section('Settings');
  for (const [key, value, valueType, category, label, isPublic] of SETTINGS) {
    await prisma.setting.upsert({
      where: { key },
      create: { key, value, valueType, category, label, isPublic },
      update: { label, category, valueType, isPublic },
    });
  }
  log(`${SETTINGS.length} settings`);
}

// ---------------------------------------------------------------------------
// OFFICE
// ---------------------------------------------------------------------------

async function seedOffice() {
  section('Office location');
  const office = await prisma.officeLocation.upsert({
    where: { code: 'HO' },
    create: {
      name: 'Head Office',
      code: 'HO',
      city: 'Ranchi',
      state: 'Jharkhand',
      country: 'India',
      // Real office coordinates. Attendance check-in is validated against a
      // radiusMeters geofence centred here — see utils/geo.isWithinRadius.
      latitude: 23.35421737678723,
      longitude: 85.32347798209635,
      radiusMeters: 150,
      shiftStart: '09:30',
      shiftEnd: '18:30',
      graceMinutes: 15,
      fullDayMinutes: 480,
      halfDayMinutes: 240,
      timezone: 'Asia/Kolkata',
      weekOffDays: [0, 6],
    },
    update: {},
  });
  log(`${office.name} (radius ${office.radiusMeters}m)`);
  return office;
}

// ---------------------------------------------------------------------------
// DEPARTMENTS & DESIGNATIONS
// ---------------------------------------------------------------------------

const DEPARTMENTS = [
  ['Human Resources', 'HR', 'Hiring, people operations and employee welfare'],
  ['Engineering', 'ENG', 'Product engineering and platform development'],
  ['Sales', 'SAL', 'Revenue, partnerships and client acquisition'],
  ['Marketing', 'MKT', 'Brand, demand generation and communications'],
  ['Finance', 'FIN', 'Accounting, payroll operations and compliance'],
  ['IT Support', 'IT', 'Internal systems, devices and helpdesk'],
  ['Operations', 'OPS', 'Delivery, logistics and process management'],
];

const DESIGNATIONS = [
  ['HR Executive', 'HR-EXE', 2, 'HR'],
  ['HR Manager', 'HR-MGR', 4, 'HR'],
  ['Admin Manager', 'ADM-MGR', 4, 'OPS'],
  ['Software Engineer', 'ENG-SE', 2, 'ENG'],
  ['Senior Software Engineer', 'ENG-SSE', 3, 'ENG'],
  ['Engineering Manager', 'ENG-MGR', 5, 'ENG'],
  ['Sales Executive', 'SAL-EXE', 2, 'SAL'],
  ['Sales Manager', 'SAL-MGR', 4, 'SAL'],
  ['Marketing Executive', 'MKT-EXE', 2, 'MKT'],
  ['Accountant', 'FIN-ACC', 2, 'FIN'],
  ['IT Support Specialist', 'IT-SUP', 2, 'IT'],
];

async function seedOrg() {
  section('Departments & designations');
  const departments = {};

  for (const [name, code, description] of DEPARTMENTS) {
    departments[code] = await prisma.department.upsert({
      where: { code },
      create: { name, code, description },
      update: { name, description },
    });
  }
  log(`${Object.keys(departments).length} departments`);

  const designations = {};
  for (const [title, code, level, deptCode] of DESIGNATIONS) {
    designations[code] = await prisma.designation.upsert({
      where: { code },
      create: { title, code, level, departmentId: departments[deptCode].id },
      update: { title, level, departmentId: departments[deptCode].id },
    });
  }
  log(`${Object.keys(designations).length} designations`);

  return { departments, designations };
}

// ---------------------------------------------------------------------------
// LEAVE TYPES
// ---------------------------------------------------------------------------

const LEAVE_TYPES = [
  {
    name: 'Casual Leave', code: 'CL', annualQuota: 12, accrualType: 'MONTHLY', isPaid: true,
    allowCarryForward: false, allowHalfDay: true, colorHex: '#3b82f6',
    description: 'Short personal absences, planned in advance.',
  },
  {
    name: 'Sick Leave', code: 'SL', annualQuota: 12, accrualType: 'YEARLY', isPaid: true,
    allowCarryForward: false, allowHalfDay: true, requiresDocument: true, colorHex: '#ef4444',
    description: 'Illness or medical appointments. A certificate is required beyond 2 consecutive days.',
  },
  {
    name: 'Earned Leave', code: 'EL', annualQuota: 15, accrualType: 'MONTHLY', isPaid: true,
    allowCarryForward: true, maxCarryForward: 30, allowHalfDay: true, minNoticeDays: 7,
    minServiceMonths: 6, colorHex: '#16a34a',
    description: 'Accrues monthly and carries forward up to 30 days.',
  },
  {
    name: 'Maternity Leave', code: 'ML', annualQuota: 182, accrualType: 'NONE', isPaid: true,
    allowHalfDay: false, applicableGender: 'FEMALE', requiresDocument: true, colorHex: '#ec4899',
    description: '26 weeks under the Maternity Benefit Act.',
  },
  {
    name: 'Paternity Leave', code: 'PL', annualQuota: 15, accrualType: 'NONE', isPaid: true,
    allowHalfDay: false, applicableGender: 'MALE', colorHex: '#8b5cf6',
    description: '15 days following the birth of a child.',
  },
  {
    name: 'Work From Home', code: 'WFH', annualQuota: 24, accrualType: 'MONTHLY', isPaid: true,
    allowHalfDay: false, colorHex: '#0ea5e9',
    description: 'Approved remote working days. Does not reduce pay.',
  },
  {
    name: 'Comp Off', code: 'CO', annualQuota: 0, accrualType: 'NONE', isPaid: true,
    allowHalfDay: true, colorHex: '#f59e0b',
    description: 'Credited manually against approved work on a holiday or week-off.',
  },
  {
    name: 'Loss of Pay', code: 'LOP', annualQuota: 0, accrualType: 'NONE', isPaid: false,
    allowHalfDay: true, maxNegativeBalance: 365, colorHex: '#6b7280',
    description: 'Unpaid absence. Deducted from salary on a pro-rata basis.',
  },
];

async function seedLeaveTypes() {
  section('Leave types');
  const types = {};
  for (const type of LEAVE_TYPES) {
    types[type.code] = await prisma.leaveType.upsert({
      where: { code: type.code },
      create: type,
      update: type,
    });
  }
  log(`${Object.keys(types).length} leave types`);
  return types;
}

// ---------------------------------------------------------------------------
// SALARY COMPONENTS
// ---------------------------------------------------------------------------

const SALARY_COMPONENTS = [
  { name: 'Basic Salary', code: 'BASIC', type: 'EARNING', calculationType: 'PERCENT_OF_CTC', percentage: 40, isTaxable: true, isProrated: true, displayOrder: 1 },
  { name: 'House Rent Allowance', code: 'HRA', type: 'EARNING', calculationType: 'PERCENT_OF_BASIC', percentage: 50, isTaxable: true, isProrated: true, displayOrder: 2 },
  { name: 'Conveyance Allowance', code: 'CONV', type: 'EARNING', calculationType: 'FIXED', defaultAmount: 1600, isTaxable: false, isProrated: true, displayOrder: 3 },
  { name: 'Medical Allowance', code: 'MED', type: 'EARNING', calculationType: 'FIXED', defaultAmount: 1250, isTaxable: false, isProrated: true, displayOrder: 4 },
  { name: 'Special Allowance', code: 'SPL', type: 'EARNING', calculationType: 'FIXED', defaultAmount: 0, isTaxable: true, isProrated: true, displayOrder: 5 },
  { name: 'Provident Fund (Employee)', code: 'PF_EE', type: 'DEDUCTION', calculationType: 'PERCENT_OF_BASIC', percentage: 12, isStatutory: true, isProrated: true, affectsGross: false, displayOrder: 10 },
  { name: 'ESI (Employee)', code: 'ESI_EE', type: 'DEDUCTION', calculationType: 'PERCENT_OF_GROSS', percentage: 0.75, isStatutory: true, isProrated: true, affectsGross: false, displayOrder: 11 },
  { name: 'Professional Tax', code: 'PT', type: 'DEDUCTION', calculationType: 'FIXED', defaultAmount: 200, isStatutory: true, isProrated: false, affectsGross: false, displayOrder: 12 },
  { name: 'TDS', code: 'TDS', type: 'DEDUCTION', calculationType: 'FIXED', defaultAmount: 0, isStatutory: true, isProrated: false, affectsGross: false, displayOrder: 13 },
  { name: 'Provident Fund (Employer)', code: 'PF_ER', type: 'EMPLOYER_CONTRIBUTION', calculationType: 'PERCENT_OF_BASIC', percentage: 12, isStatutory: true, affectsGross: false, isProrated: true, displayOrder: 20 },
  { name: 'ESI (Employer)', code: 'ESI_ER', type: 'EMPLOYER_CONTRIBUTION', calculationType: 'PERCENT_OF_GROSS', percentage: 3.25, isStatutory: true, affectsGross: false, isProrated: true, displayOrder: 21 },
];

async function seedSalaryComponents() {
  section('Salary components');
  const components = {};
  for (const component of SALARY_COMPONENTS) {
    components[component.code] = await prisma.salaryComponent.upsert({
      where: { code: component.code },
      create: component,
      update: component,
    });
  }
  log(`${Object.keys(components).length} components`);
  return components;
}

// ---------------------------------------------------------------------------
// HOLIDAYS
// ---------------------------------------------------------------------------

function holidaysFor(year) {
  // Fixed-date national holidays. Lunar/variable festivals are left for HR to
  // add each year through the Holiday Calendar screen.
  return [
    [`${year}-01-01`, "New Year's Day", 'COMPANY'],
    [`${year}-01-26`, 'Republic Day', 'PUBLIC'],
    [`${year}-05-01`, 'Maharashtra Day / Labour Day', 'PUBLIC'],
    [`${year}-08-15`, 'Independence Day', 'PUBLIC'],
    [`${year}-10-02`, 'Gandhi Jayanti', 'PUBLIC'],
    [`${year}-12-25`, 'Christmas Day', 'PUBLIC'],
  ];
}

async function seedHolidays(office) {
  section('Holiday calendar');
  let count = 0;
  for (const year of [YEAR, YEAR + 1]) {
    for (const [iso, name, type] of holidaysFor(year)) {
      const date = dateOnly(iso);
      await prisma.holiday.upsert({
        where: { date_officeLocationId: { date, officeLocationId: office.id } },
        create: { name, date, type, year, officeLocationId: office.id, isPaid: true },
        update: { name, type },
      });
      count += 1;
    }
  }
  log(`${count} holidays across ${YEAR}-${YEAR + 1}`);
}

// ---------------------------------------------------------------------------
// EMPLOYEES
// ---------------------------------------------------------------------------

/**
 * Splits an annual CTC into the standard component breakdown. Special
 * Allowance is the balancing figure so the parts always sum to the gross.
 */
function buildSalaryBreakdown(annualCtc, components) {
  const monthlyGross = annualCtc / 12;
  const basic = Math.round(monthlyGross * 0.4);
  const hra = Math.round(basic * 0.5);
  const conveyance = 1600;
  const medical = 1250;
  const special = Math.max(0, Math.round(monthlyGross - basic - hra - conveyance - medical));

  const monthly = {
    BASIC: basic,
    HRA: hra,
    CONV: conveyance,
    MED: medical,
    SPL: special,
  };

  const items = Object.entries(monthly).map(([code, amount]) => ({
    componentId: components[code].id,
    monthlyAmount: amount,
    annualAmount: amount * 12,
  }));

  return { basic, monthlyGross: Math.round(monthlyGross), items };
}

const EMPLOYEES = [
  {
    code: 'VH-2023-0001', first: 'Aarav', last: 'Sharma', workEmail: 'aarav.sharma@vedanthr.local',
    dept: 'HR', desig: 'HR-MGR', joined: '2023-02-01', dob: '1990-04-18', gender: 'MALE',
    ctc: 1800000, phone: '+91 98200 11001', role: 'HR_ADMIN', isDeptHead: true,
  },
  {
    code: 'VH-2023-0002', first: 'Jordan', last: 'Lee', workEmail: 'jordan.lee@vedanthr.local',
    dept: 'OPS', desig: 'ADM-MGR', joined: '2023-05-15', dob: '1988-07-27', gender: 'MALE',
    ctc: 3600000, phone: '+91 98200 11002', isDeptHead: true,
  },
  {
    code: 'VH-2024-0003', first: 'Ibrahim', last: 'Miah', workEmail: 'ibrahim.miah@vedanthr.local',
    dept: 'MKT', desig: 'MKT-EXE', joined: '2024-01-08', dob: '1995-11-02', gender: 'MALE',
    ctc: 3600000, phone: '+91 98200 11003', isDeptHead: true,
  },
  {
    code: 'VH-2024-0004', first: 'Mira', last: 'Talukdar', workEmail: 'mira.talukdar@vedanthr.local',
    dept: 'HR', desig: 'HR-EXE', joined: '2024-03-11', dob: '1997-07-28', gender: 'FEMALE',
    ctc: 3000000, phone: '+91 98200 11004',
  },
  {
    code: 'VH-2024-0005', first: 'Taylor', last: 'Kim', workEmail: 'taylor.kim@vedanthr.local',
    dept: 'IT', desig: 'IT-SUP', joined: '2024-06-03', dob: '1993-02-14', gender: 'OTHER',
    ctc: 4200000, phone: '+91 98200 11005', isDeptHead: true,
  },
  {
    code: 'VH-2024-0006', first: 'Priya', last: 'Nair', workEmail: 'priya.nair@vedanthr.local',
    dept: 'ENG', desig: 'ENG-MGR', joined: '2024-08-19', dob: '1991-09-30', gender: 'FEMALE',
    ctc: 5400000, phone: '+91 98200 11006', isDeptHead: true,
  },
  {
    code: 'VH-2025-0007', first: 'Rohan', last: 'Deshmukh', workEmail: 'rohan.deshmukh@vedanthr.local',
    dept: 'ENG', desig: 'ENG-SSE', joined: '2025-01-06', dob: '1994-12-05', gender: 'MALE',
    ctc: 4800000, phone: '+91 98200 11007',
  },
  {
    code: 'VH-2025-0008', first: 'Sneha', last: 'Iyer', workEmail: 'sneha.iyer@vedanthr.local',
    dept: 'FIN', desig: 'FIN-ACC', joined: '2025-04-21', dob: '1996-06-11', gender: 'FEMALE',
    ctc: 2400000, phone: '+91 98200 11008', isDeptHead: true,
  },
  {
    code: 'VH-2025-0009', first: 'Kabir', last: 'Malhotra', workEmail: 'kabir.malhotra@vedanthr.local',
    dept: 'SAL', desig: 'SAL-MGR', joined: '2025-07-14', dob: '1992-03-22', gender: 'MALE',
    ctc: 3900000, phone: '+91 98200 11009', isDeptHead: true,
  },
  {
    code: 'VH-2026-0010', first: 'Ananya', last: 'Bose', workEmail: 'ananya.bose@vedanthr.local',
    dept: 'ENG', desig: 'ENG-SE', joined: '2026-02-02', dob: '1999-07-27', gender: 'FEMALE',
    ctc: 2100000, phone: '+91 98200 11010',
  },
  {
    code: 'VH-2026-0011', first: 'Vikram', last: 'Reddy', workEmail: 'vikram.reddy@vedanthr.local',
    dept: 'SAL', desig: 'SAL-EXE', joined: '2026-05-18', dob: '1998-10-09', gender: 'MALE',
    ctc: 1800000, phone: '+91 98200 11011',
  },
  {
    code: 'VH-2026-0012', first: 'Fatima', last: 'Khan', workEmail: 'fatima.khan@vedanthr.local',
    dept: 'MKT', desig: 'MKT-EXE', joined: '2026-07-01', dob: '2000-01-15', gender: 'FEMALE',
    ctc: 1500000, phone: '+91 98200 11012',
  },
];

async function seedEmployees({ departments, designations, components, office }) {
  section('Employees');
  const passwordHash = await bcrypt.hash('Employee@123', ROUNDS);
  const created = [];

  for (const spec of EMPLOYEES) {
    const employee = await prisma.employee.upsert({
      where: { employeeCode: spec.code },
      create: {
        employeeCode: spec.code,
        firstName: spec.first,
        lastName: spec.last,
        workEmail: spec.workEmail,
        personalEmail: `${spec.first.toLowerCase()}.${spec.last.toLowerCase()}@example.com`,
        phone: spec.phone,
        dateOfBirth: dateOnly(spec.dob),
        gender: spec.gender,
        maritalStatus: 'SINGLE',
        nationality: 'Indian',
        dateOfJoining: dateOnly(spec.joined),
        employmentType: 'FULL_TIME',
        status: 'ACTIVE',
        departmentId: departments[spec.dept].id,
        designationId: designations[spec.desig].id,
        officeLocationId: office.id,
        currentCity: 'Mumbai',
        currentState: 'Maharashtra',
        currentCountry: 'India',
      },
      update: {
        departmentId: departments[spec.dept].id,
        designationId: designations[spec.desig].id,
        officeLocationId: office.id,
      },
    });

    // -- Login ------------------------------------------------------------
    await prisma.user.upsert({
      where: { email: spec.workEmail },
      create: {
        email: spec.workEmail,
        passwordHash,
        role: spec.role || 'EMPLOYEE',
        employeeId: employee.id,
        // Seeded demo logins are usable immediately.
        mustChangePassword: false,
        passwordChangedAt: new Date(),
      },
      update: { employeeId: employee.id, role: spec.role || 'EMPLOYEE' },
    });

    // -- Bank -------------------------------------------------------------
    const existingBank = await prisma.bankDetail.findFirst({
      where: { employeeId: employee.id, isPrimary: true },
    });
    if (!existingBank) {
      await prisma.bankDetail.create({
        data: {
          employeeId: employee.id,
          accountHolderName: `${spec.first} ${spec.last}`,
          bankName: 'HDFC Bank',
          branchName: 'Andheri East',
          accountNumber: `5010${String(Math.abs(hashCode(spec.code))).padStart(10, '0').slice(0, 10)}`,
          ifscCode: 'HDFC0000123',
          accountType: 'SAVINGS',
          isPrimary: true,
          isVerified: true,
        },
      });
    }

    // -- Emergency contact -------------------------------------------------
    const existingContact = await prisma.emergencyContact.findFirst({
      where: { employeeId: employee.id },
    });
    if (!existingContact) {
      await prisma.emergencyContact.create({
        data: {
          employeeId: employee.id,
          name: `${spec.last} Family`,
          relationship: 'Parent',
          phone: spec.phone.replace(/\d{4}$/, '9999'),
          isPrimary: true,
        },
      });
    }

    // -- Salary structure --------------------------------------------------
    const effectiveFrom = dateOnly(spec.joined);
    const breakdown = buildSalaryBreakdown(spec.ctc, components);

    const existingStructure = await prisma.salaryStructure.findUnique({
      where: { employeeId_effectiveFrom: { employeeId: employee.id, effectiveFrom } },
    });

    if (!existingStructure) {
      await prisma.salaryStructure.create({
        data: {
          employeeId: employee.id,
          effectiveFrom,
          annualCtc: spec.ctc,
          monthlyGross: breakdown.monthlyGross,
          basicSalary: breakdown.basic,
          pfApplicable: true,
          // ESI only applies below the ₹21,000/month gross ceiling.
          esiApplicable: breakdown.monthlyGross <= 21000,
          ptApplicable: true,
          tdsApplicable: spec.ctc > 700000,
          isActive: true,
          items: { create: breakdown.items },
        },
      });
    }

    created.push({ ...employee, deptCode: spec.dept, isDeptHead: spec.isDeptHead });
  }

  // -- Department heads ---------------------------------------------------
  for (const employee of created.filter((e) => e.isDeptHead)) {
    await prisma.department.update({
      where: { code: employee.deptCode },
      data: { headId: employee.id },
    });
  }

  log(`${created.length} employees with logins, bank details and salary structures`);
  return created;
}

/** Small deterministic hash, used to fabricate stable fake account numbers. */
function hashCode(value) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

// ---------------------------------------------------------------------------
// ADMIN LOGINS
// ---------------------------------------------------------------------------

async function seedAdmins() {
  section('Administrator logins');

  const superAdmin = await prisma.user.upsert({
    where: { email: 'superadmin@vedanthr.local' },
    create: {
      email: 'superadmin@vedanthr.local',
      passwordHash: await bcrypt.hash('SuperAdmin@123', ROUNDS),
      role: 'SUPER_ADMIN',
      mustChangePassword: false,
      passwordChangedAt: new Date(),
    },
    update: { role: 'SUPER_ADMIN' },
  });
  log(`SUPER_ADMIN :: ${superAdmin.email} / SuperAdmin@123`);

  const hrAdmin = await prisma.user.upsert({
    where: { email: 'hr@vedanthr.local' },
    create: {
      email: 'hr@vedanthr.local',
      passwordHash: await bcrypt.hash('HrAdmin@123', ROUNDS),
      role: 'HR_ADMIN',
      mustChangePassword: false,
      passwordChangedAt: new Date(),
    },
    update: { role: 'HR_ADMIN' },
  });
  log(`HR_ADMIN    :: ${hrAdmin.email} / HrAdmin@123`);

  return { superAdmin, hrAdmin };
}

// ---------------------------------------------------------------------------
// LEAVE BALANCES
// ---------------------------------------------------------------------------

async function seedLeaveBalances(employees, leaveTypes) {
  section('Leave balances');
  let count = 0;

  for (const employee of employees) {
    for (const type of Object.values(leaveTypes)) {
      if (Number(type.annualQuota) === 0) continue;
      // Gender-restricted types only go to eligible employees.
      if (type.applicableGender && type.applicableGender !== employee.gender) continue;

      await prisma.leaveBalance.upsert({
        where: {
          employeeId_leaveTypeId_year: {
            employeeId: employee.id,
            leaveTypeId: type.id,
            year: YEAR,
          },
        },
        create: {
          employeeId: employee.id,
          leaveTypeId: type.id,
          year: YEAR,
          allocated: type.annualQuota,
        },
        update: {},
      });
      count += 1;
    }
  }

  log(`${count} balance rows for ${YEAR}`);
}

// ---------------------------------------------------------------------------
// NOTICES
// ---------------------------------------------------------------------------

async function seedNotices(hrAdminId) {
  section('Notice board');

  const notices = [
    {
      title: 'Revised work-from-home policy, effective 1 August',
      summary: 'Up to two remote days per week, subject to manager approval.',
      content:
        'Effective 1 August, all full-time employees may work remotely for up to two days per week. ' +
        'Requests must be raised through the Leave module using the Work From Home type at least one ' +
        'working day in advance. Client-facing roles should coordinate with their department head before applying.',
      priority: 'HIGH',
      isPinned: true,
    },
    {
      title: 'Quarterly town hall — Friday, 4:00 PM',
      summary: 'Company update, product roadmap and Q&A. Attendance is encouraged.',
      content:
        'Join us in the 5th floor auditorium this Friday at 4:00 PM for the quarterly town hall. ' +
        'We will cover business performance, the product roadmap for the coming quarter, and close with an open Q&A. ' +
        'A recording will be shared afterwards for anyone unable to attend.',
      priority: 'NORMAL',
    },
    {
      title: 'Payroll cut-off date moved to the 25th',
      summary: 'Attendance regularisation and expense claims must be submitted by the 25th.',
      content:
        'From this month, the payroll cut-off moves from the 28th to the 25th. Any attendance ' +
        'regularisation, overtime claim or reimbursement submitted after the 25th will be processed in the ' +
        'following cycle. Please plan submissions accordingly.',
      priority: 'URGENT',
      isPinned: true,
    },
  ];

  for (const notice of notices) {
    const existing = await prisma.notice.findFirst({ where: { title: notice.title } });
    if (existing) continue;
    await prisma.notice.create({
      data: {
        ...notice,
        audience: 'EVERYONE',
        status: 'PUBLISHED',
        publishAt: new Date(),
        createdById: hrAdminId,
      },
    });
  }

  log(`${notices.length} notices published`);
}

// ---------------------------------------------------------------------------
// MAIN
// ---------------------------------------------------------------------------

async function main() {
  console.log('\n════════════════════════════════════════');
  console.log('  VedantHR :: seeding hrms_db');
  console.log('════════════════════════════════════════');

  await seedSettings();
  const office = await seedOffice();
  const { departments, designations } = await seedOrg();
  const leaveTypes = await seedLeaveTypes();
  const components = await seedSalaryComponents();
  await seedHolidays(office);

  const { hrAdmin } = await seedAdmins();
  const employees = await seedEmployees({ departments, designations, components, office });

  await seedLeaveBalances(employees, leaveTypes);
  await seedNotices(hrAdmin.id);

  console.log('\n════════════════════════════════════════');
  console.log('  Seed complete. Sign in with:');
  console.log('    superadmin@vedanthr.local / SuperAdmin@123');
  console.log('    hr@vedanthr.local         / HrAdmin@123');
  console.log('    jordan.lee@vedanthr.local / Employee@123');
  console.log('════════════════════════════════════════\n');
}

main()
  .catch((error) => {
    console.error('\nSeed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
