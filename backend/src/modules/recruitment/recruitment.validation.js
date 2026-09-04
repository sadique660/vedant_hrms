'use strict';

const { z } = require('zod');
const {
  email,
  phone,
  dateOnly,
  money,
  optional,
  listQuery,
  uuid,
} = require('../../utils/validators');

const JOB_STATUSES = ['DRAFT', 'PUBLISHED', 'ON_HOLD', 'CLOSED'];
const APPLICATION_STATUSES = [
  'APPLIED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEWED',
  'OFFERED', 'HIRED', 'REJECTED', 'WITHDRAWN',
];
const SOURCES = ['CAREERS_PAGE', 'REFERRAL', 'AGENCY', 'WALK_IN', 'LINKEDIN', 'OTHER'];
const MODES = ['IN_PERSON', 'PHONE', 'VIDEO'];
const OUTCOMES = ['PENDING', 'PASSED', 'FAILED', 'NO_SHOW'];
const EMPLOYMENT = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN', 'CONSULTANT'];

/* --- Job postings ---------------------------------------------------------- */

const jobBase = {
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(180),
  description: z.string().trim().min(20, 'Describe the role in at least 20 characters').max(20000),
  requirements: optional(z.string().trim().max(20000)),
  summary: optional(z.string().trim().max(300)),

  departmentId: optional(uuid),
  designationId: optional(uuid),
  officeLocationId: optional(uuid),

  employmentType: z.enum(EMPLOYMENT).optional().default('FULL_TIME'),
  isRemote: z.boolean().optional().default(false),
  openings: z.coerce.number().int().min(1).max(999).optional().default(1),

  minExperienceYears: optional(z.coerce.number().int().min(0).max(60)),
  maxExperienceYears: optional(z.coerce.number().int().min(0).max(60)),
  minSalary: optional(money),
  maxSalary: optional(money),
  showSalary: z.boolean().optional().default(false),

  closingDate: optional(dateOnly),
};

const createJobSchema = z
  .object({
    ...jobBase,
    status: z.enum(['DRAFT', 'PUBLISHED']).optional().default('DRAFT'),
  })
  .refine(
    (d) =>
      d.minExperienceYears === undefined ||
      d.maxExperienceYears === undefined ||
      d.maxExperienceYears >= d.minExperienceYears,
    { message: 'Maximum experience cannot be below the minimum', path: ['maxExperienceYears'] }
  )
  .refine(
    (d) => d.minSalary === undefined || d.maxSalary === undefined || d.maxSalary >= d.minSalary,
    { message: 'Maximum salary cannot be below the minimum', path: ['maxSalary'] }
  );

const updateJobSchema = z
  .object({ ...jobBase, status: z.enum(JOB_STATUSES) })
  .partial()
  .refine((d) => Object.keys(d).length > 0, { message: 'Provide at least one field to update' });

const listJobsSchema = listQuery.extend({
  status: optional(z.enum(JOB_STATUSES)),
  departmentId: optional(uuid),
  employmentType: optional(z.enum(EMPLOYMENT)),
});

/* --- Applications ---------------------------------------------------------- */

/**
 * The public application form. Deliberately minimal — every extra required
 * field costs candidates, and HR can fill the rest in later.
 */
const applySchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required').max(80),
  lastName: z.string().trim().min(1, 'Last name is required').max(80),
  email,
  phone,
  resumeUrl: optional(z.string().trim().url('Enter a valid link to your CV').max(512)),
  coverLetter: optional(z.string().trim().max(5000)),
  linkedinUrl: optional(z.string().trim().url('Enter a valid LinkedIn URL').max(512)),
  portfolioUrl: optional(z.string().trim().url('Enter a valid URL').max(512)),
  currentCompany: optional(z.string().trim().max(160)),
  currentCtc: optional(money),
  expectedCtc: optional(money),
  noticePeriodDays: optional(z.coerce.number().int().min(0).max(365)),
  totalExperienceYears: optional(z.coerce.number().min(0).max(60)),
});

/** HR entering an application received off-platform. */
const createApplicationSchema = applySchema.extend({
  jobPostingId: uuid,
  source: z.enum(SOURCES).optional().default('OTHER'),
});

const listApplicationsSchema = listQuery.extend({
  status: optional(z.enum(APPLICATION_STATUSES)),
  jobPostingId: optional(uuid),
  source: optional(z.enum(SOURCES)),
});

const reviewApplicationSchema = z.object({
  rating: optional(z.coerce.number().int().min(1).max(5)),
  reviewNote: optional(z.string().trim().max(2000)),
});

const rejectSchema = z.object({
  rejectionReason: z
    .string()
    .trim()
    .min(5, 'Give a reason — it is recorded and can be sent to the candidate')
    .max(2000),
  /** Sends the candidate a rejection email. */
  notifyCandidate: z.boolean().optional().default(true),
});

/**
 * Hiring converts the candidate into an employee, so it needs everything the
 * employee record requires that the application doesn't already carry.
 */
const hireSchema = z.object({
  dateOfJoining: dateOnly,
  workEmail: email,
  departmentId: optional(uuid),
  designationId: optional(uuid),
  officeLocationId: optional(uuid),
  employmentType: z.enum(EMPLOYMENT).optional().default('FULL_TIME'),
  annualCtc: optional(money),
  createLogin: z.boolean().optional().default(true),
  sendWelcomeEmail: z.boolean().optional().default(true),
  notifyCandidate: z.boolean().optional().default(true),
});

/* --- Interviews ------------------------------------------------------------ */

const scheduleInterviewSchema = z
  .object({
    round: z.coerce.number().int().min(1).max(10).optional().default(1),
    title: optional(z.string().trim().max(160)),
    scheduledAt: z.coerce.date(),
    durationMinutes: z.coerce.number().int().min(5).max(480).optional().default(45),
    mode: z.enum(MODES).optional().default('IN_PERSON'),
    location: optional(z.string().trim().max(255)),
    meetingLink: optional(z.string().trim().url('Enter a valid meeting link').max(512)),
    interviewers: optional(z.string().trim().max(500)),
    /** Emails the candidate the invitation. */
    notifyCandidate: z.boolean().optional().default(true),
  })
  .refine((d) => d.scheduledAt > new Date(), {
    message: 'Interview must be scheduled in the future',
    path: ['scheduledAt'],
  })
  .refine((d) => d.mode !== 'VIDEO' || Boolean(d.meetingLink), {
    message: 'A video interview needs a meeting link',
    path: ['meetingLink'],
  })
  .refine((d) => d.mode !== 'IN_PERSON' || Boolean(d.location), {
    message: 'An in-person interview needs a location',
    path: ['location'],
  });

const interviewOutcomeSchema = z.object({
  outcome: z.enum(OUTCOMES),
  feedback: optional(z.string().trim().max(5000)),
  rating: optional(z.coerce.number().int().min(1).max(5)),
});

module.exports = {
  createJobSchema,
  updateJobSchema,
  listJobsSchema,
  applySchema,
  createApplicationSchema,
  listApplicationsSchema,
  reviewApplicationSchema,
  rejectSchema,
  hireSchema,
  scheduleInterviewSchema,
  interviewOutcomeSchema,
  JOB_STATUSES,
  APPLICATION_STATUSES,
  SOURCES,
  MODES,
  OUTCOMES,
};
