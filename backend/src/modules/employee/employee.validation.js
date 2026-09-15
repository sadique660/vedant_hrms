'use strict';

const { z } = require('zod');
const {
  email,
  phone,
  dateOnly,
  money,
  panNumber,
  aadhaarNumber,
  ifscCode,
  optional,
  clearable,
  listQuery,
  uuid,
} = require('../../utils/validators');
const { WORK_MODE_VALUES } = require('../../config/constants');

const GENDERS = ['MALE', 'FEMALE', 'OTHER'];
const MARITAL = ['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED'];
const BLOOD = [
  'A_POSITIVE', 'A_NEGATIVE', 'B_POSITIVE', 'B_NEGATIVE',
  'AB_POSITIVE', 'AB_NEGATIVE', 'O_POSITIVE', 'O_NEGATIVE',
];
const EMPLOYMENT = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN', 'CONSULTANT'];
const STATUSES = [
  'ACTIVE', 'PROBATION', 'NOTICE_PERIOD', 'RESIGNED', 'TERMINATED', 'ON_LEAVE',
];
const DOCUMENT_TYPES = [
  'AADHAAR', 'PAN', 'PASSPORT', 'DRIVING_LICENSE', 'RESUME', 'OFFER_LETTER',
  'APPOINTMENT_LETTER', 'RELIEVING_LETTER', 'EXPERIENCE_LETTER',
  'EDUCATION_CERTIFICATE', 'BANK_PROOF', 'PHOTO', 'OTHER',
];

const name = (label) => z.string().trim().min(1, `${label} is required`).max(80);

/* --- Step 1: personal details --------------------------------------------- */

const personal = {
  firstName: name('First name'),
  middleName: optional(z.string().trim().max(80)),
  lastName: name('Last name'),
  personalEmail: optional(email),
  phone: optional(phone),
  alternatePhone: optional(phone),
  dateOfBirth: optional(dateOnly),
  gender: optional(z.enum(GENDERS)),
  maritalStatus: optional(z.enum(MARITAL)),
  bloodGroup: optional(z.enum(BLOOD)),
  nationality: optional(z.string().trim().max(80)),
  photoUrl: optional(z.string().trim().url('Must be a valid URL').max(512)),

  panNumber: optional(panNumber),
  aadhaarNumber: optional(aadhaarNumber),
  uanNumber: optional(z.string().trim().max(24)),
  pfNumber: optional(z.string().trim().max(32)),
  esiNumber: optional(z.string().trim().max(32)),

  currentAddressLine1: optional(z.string().trim().max(255)),
  currentAddressLine2: optional(z.string().trim().max(255)),
  currentCity: optional(z.string().trim().max(120)),
  currentState: optional(z.string().trim().max(120)),
  currentCountry: optional(z.string().trim().max(120)),
  currentPostalCode: optional(z.string().trim().max(20)),
  permanentAddressLine1: optional(z.string().trim().max(255)),
  permanentAddressLine2: optional(z.string().trim().max(255)),
  permanentCity: optional(z.string().trim().max(120)),
  permanentState: optional(z.string().trim().max(120)),
  permanentCountry: optional(z.string().trim().max(120)),
  permanentPostalCode: optional(z.string().trim().max(20)),
};

/* --- Step 2: official details --------------------------------------------- */

const official = {
  workEmail: email,
  dateOfJoining: dateOnly,
  confirmationDate: optional(dateOnly),
  probationMonths: z.coerce.number().int().min(0).max(24).optional().default(6),
  employmentType: z.enum(EMPLOYMENT).optional().default('FULL_TIME'),
  /** Decides how this person's attendance punch is checked. See WORK_MODES. */
  workMode: z.enum(WORK_MODE_VALUES).optional().default('OFFICE'),
  status: z.enum(STATUSES).optional().default('ACTIVE'),
  departmentId: optional(uuid),
  designationId: optional(uuid),
  officeLocationId: optional(uuid),
};

/* --- Step 3: salary structure --------------------------------------------- */

const salarySchema = z.object({
  annualCtc: money,
  effectiveFrom: optional(dateOnly),
  pfApplicable: z.boolean().optional().default(true),
  esiApplicable: z.boolean().optional().default(false),
  ptApplicable: z.boolean().optional().default(true),
  tdsApplicable: z.boolean().optional().default(true),

  /*
   * Per-employee rates, as people write them: 12 means 12%. Omitted or null
   * means "use the company default", which is not the same as zero — zero is a
   * deliberate decision to deduct nothing.
   */
  pfPercent: optional(z.coerce.number().min(0).max(100)),
  ptAmount: optional(z.coerce.number().min(0).max(100000)),
  tdsPercent: optional(z.coerce.number().min(0).max(100)),

  revisionReason: optional(z.string().trim().max(1000)),
  /**
   * Explicit component breakdown. When omitted the service derives the
   * standard split (Basic 40% of CTC, HRA 50% of basic, …).
   */
  components: z
    .array(
      z.object({
        code: z.string().trim().min(1).max(32),
        monthlyAmount: money,
      })
    )
    .optional(),
});

const bankSchema = z.object({
  accountHolderName: z.string().trim().min(2).max(160),
  bankName: z.string().trim().min(2).max(160),
  branchName: optional(z.string().trim().max(160)),
  accountNumber: z.string().trim().regex(/^\d{6,20}$/, 'Account number must be 6-20 digits'),
  ifscCode,
  accountType: optional(z.string().trim().max(40)),
  isPrimary: z.boolean().optional().default(true),
});

/* --- Create / update ------------------------------------------------------ */

const createEmployeeSchema = z
  .object({
    ...personal,
    ...official,
    employeeCode: optional(z.string().trim().max(32)),
    salary: salarySchema.optional(),
    bankDetails: bankSchema.optional(),
    /** Creates a login and emails a temporary password. */
    createLogin: z.boolean().optional().default(true),
    role: z.enum(['HR_ADMIN', 'EMPLOYEE']).optional().default('EMPLOYEE'),
    sendWelcomeEmail: z.boolean().optional().default(true),
  })
  .refine(
    (data) =>
      !data.dateOfBirth || !data.dateOfJoining || data.dateOfBirth < data.dateOfJoining,
    { message: 'Date of birth must be before the joining date', path: ['dateOfBirth'] }
  )
  .refine(
    (data) => !data.dateOfBirth || data.dateOfBirth <= new Date(Date.now() - 14 * 365 * 864e5),
    { message: 'Employee must be at least 14 years old', path: ['dateOfBirth'] }
  );

/*
 * Fields an edit may erase.
 *
 * On create, an empty box means "nothing to say" and is discarded. On an edit
 * it is an instruction — the middle name that was there is to go — so these
 * accept null and pass it through to be cleared. Everything not listed keeps
 * the create behaviour, where blank still means "leave alone".
 */
const erasable = {
  middleName: clearable(z.string().trim().max(80)),
  personalEmail: clearable(email),
  phone: clearable(phone),
  alternatePhone: clearable(phone),
  dateOfBirth: clearable(dateOnly),
  gender: clearable(z.enum(GENDERS)),
  maritalStatus: clearable(z.enum(MARITAL)),
  bloodGroup: clearable(z.enum(BLOOD)),
  nationality: clearable(z.string().trim().max(80)),

  panNumber: clearable(panNumber),
  aadhaarNumber: clearable(aadhaarNumber),
  uanNumber: clearable(z.string().trim().max(24)),
  pfNumber: clearable(z.string().trim().max(32)),
  esiNumber: clearable(z.string().trim().max(32)),

  currentAddressLine1: clearable(z.string().trim().max(255)),
  currentAddressLine2: clearable(z.string().trim().max(255)),
  currentCity: clearable(z.string().trim().max(120)),
  currentState: clearable(z.string().trim().max(120)),
  currentCountry: clearable(z.string().trim().max(120)),
  currentPostalCode: clearable(z.string().trim().max(20)),
  permanentAddressLine1: clearable(z.string().trim().max(255)),
  permanentAddressLine2: clearable(z.string().trim().max(255)),
  permanentCity: clearable(z.string().trim().max(120)),
  permanentState: clearable(z.string().trim().max(120)),
  permanentCountry: clearable(z.string().trim().max(120)),
  permanentPostalCode: clearable(z.string().trim().max(20)),

  confirmationDate: clearable(dateOnly),
  departmentId: clearable(uuid),
  designationId: clearable(uuid),
  officeLocationId: clearable(uuid),
};

const updateEmployeeSchema = z
  .object({
    ...personal,
    ...official,
    ...erasable,
    // Every field is optional on update.
    firstName: personal.firstName.optional(),
    lastName: personal.lastName.optional(),
    workEmail: email.optional(),
    dateOfJoining: dateOnly.optional(),
    resignationDate: optional(dateOnly),
    lastWorkingDay: optional(dateOnly),
    exitReason: optional(z.string().trim().max(2000)),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

const listEmployeesSchema = listQuery.extend({
  departmentId: optional(uuid),
  designationId: optional(uuid),
  status: optional(z.enum(STATUSES)),
  employmentType: optional(z.enum(EMPLOYMENT)),
  workMode: optional(z.enum(WORK_MODE_VALUES)),
  /** Joining-date window, so "new this month" on the dashboard can be opened. */
  joinedFrom: optional(dateOnly),
  joinedTo: optional(dateOnly),
  /** Include soft-deleted rows. Admin-only, enforced in the route. */
  includeArchived: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

/* --- Sub-resources -------------------------------------------------------- */

const educationSchema = z.object({
  degree: z.string().trim().min(1).max(160),
  specialization: optional(z.string().trim().max(160)),
  institution: z.string().trim().min(1).max(200),
  board: optional(z.string().trim().max(160)),
  startYear: optional(z.coerce.number().int().min(1950).max(2100)),
  endYear: optional(z.coerce.number().int().min(1950).max(2100)),
  gradeOrCgpa: optional(z.string().trim().max(40)),
});

const experienceSchema = z
  .object({
    companyName: z.string().trim().min(1).max(200),
    jobTitle: z.string().trim().min(1).max(160),
    location: optional(z.string().trim().max(160)),
    startDate: dateOnly,
    endDate: optional(dateOnly),
    isCurrent: z.boolean().optional().default(false),
    lastCtc: optional(money),
    description: optional(z.string().trim().max(2000)),
  })
  .refine((data) => !data.endDate || data.endDate >= data.startDate, {
    message: 'End date cannot be before the start date',
    path: ['endDate'],
  });

const emergencyContactSchema = z.object({
  name: z.string().trim().min(1).max(160),
  relationship: z.string().trim().min(1).max(80),
  phone,
  alternatePhone: optional(phone),
  email: optional(email),
  address: optional(z.string().trim().max(1000)),
  isPrimary: z.boolean().optional().default(false),
});

const documentSchema = z.object({
  type: z.enum(DOCUMENT_TYPES),
  title: z.string().trim().min(1).max(180),
  fileUrl: z.string().trim().url('Must be a valid URL').max(512),
  fileName: optional(z.string().trim().max(255)),
  mimeType: optional(z.string().trim().max(120)),
  fileSize: optional(z.coerce.number().int().nonnegative()),
  documentNumber: optional(z.string().trim().max(80)),
  issueDate: optional(dateOnly),
  expiryDate: optional(dateOnly),
  notes: optional(z.string().trim().max(2000)),
});

module.exports = {
  createEmployeeSchema,
  updateEmployeeSchema,
  listEmployeesSchema,
  salarySchema,
  bankSchema,
  educationSchema,
  experienceSchema,
  emergencyContactSchema,
  documentSchema,
  STATUSES,
  EMPLOYMENT,
};
