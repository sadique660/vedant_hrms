'use strict';

const { prisma } = require('../../config/prisma');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const { getPagination, getSorting } = require('../../utils/pagination');
const { generateEmployeeCode } = require('../../utils/codes');
const { hashPassword, generateTemporaryPassword } = require('../../utils/password');
const auditService = require('../../services/audit.service');
const mailService = require('../../services/mail.service');
const notificationService = require('../../services/notification.service');
const storageService = require('../../services/storage.service');

/**
 * Allowed pipeline moves. HIRED, REJECTED and WITHDRAWN are terminal — a
 * candidate who has been told "no" must not silently re-enter the funnel, and a
 * hire is already an employee.
 */
const PIPELINE = {
  APPLIED: ['SHORTLISTED', 'REJECTED', 'WITHDRAWN'],
  SHORTLISTED: ['INTERVIEW_SCHEDULED', 'OFFERED', 'REJECTED', 'WITHDRAWN'],
  INTERVIEW_SCHEDULED: ['INTERVIEWED', 'REJECTED', 'WITHDRAWN'],
  INTERVIEWED: ['INTERVIEW_SCHEDULED', 'OFFERED', 'REJECTED', 'WITHDRAWN'],
  OFFERED: ['HIRED', 'REJECTED', 'WITHDRAWN'],
  HIRED: [],
  REJECTED: [],
  WITHDRAWN: [],
};

function assertTransition(from, to) {
  /**
   * There is deliberately NO `from === to` shortcut.
   *
   * Treating a same-state move as a harmless no-op let HIRED → HIRED through,
   * so hiring a candidate twice created a second employee, re-pointed the
   * application's `hiredEmployeeId` at them and double-counted the vacancy.
   * The table below is the only authority: a terminal state lists no successors,
   * including itself.
   */
  const allowed = PIPELINE[from] || [];
  if (!allowed.includes(to)) {
    const pretty = (s) => s.replace(/_/g, ' ').toLowerCase();
    // "An applied application", not "A applied application".
    const article = /^[aeiou]/i.test(pretty(from)) ? 'An' : 'A';
    throw ApiError.badRequest(
      `${article} ${pretty(from)} application cannot move to ${pretty(to)}.` +
        (allowed.length === 0
          ? ' This application is closed.'
          : ` Allowed next steps: ${allowed.map(pretty).join(', ')}.`)
    );
  }
}

/* --- Reference codes ------------------------------------------------------- */

async function nextJobCode(tx, year = new Date().getFullYear()) {
  const scope = `JOB-${year}-`;
  const latest = await tx.jobPosting.findFirst({
    where: { code: { startsWith: scope } },
    orderBy: { code: 'desc' },
    select: { code: true },
  });
  const last = latest ? Number.parseInt(latest.code.slice(scope.length), 10) : 0;
  return `${scope}${String((Number.isNaN(last) ? 0 : last) + 1).padStart(3, '0')}`;
}

async function nextApplicationCode(tx, year = new Date().getFullYear()) {
  const scope = `APP-${year}-`;
  const latest = await tx.jobApplication.findFirst({
    where: { applicationCode: { startsWith: scope } },
    orderBy: { applicationCode: 'desc' },
    select: { applicationCode: true },
  });
  const last = latest ? Number.parseInt(latest.applicationCode.slice(scope.length), 10) : 0;
  return `${scope}${String((Number.isNaN(last) ? 0 : last) + 1).padStart(4, '0')}`;
}

/* --- Shaping --------------------------------------------------------------- */

const JOB_INCLUDE = {
  department: { select: { id: true, name: true } },
  designation: { select: { id: true, title: true } },
  officeLocation: { select: { id: true, name: true, city: true } },
  _count: { select: { applications: true } },
};

function shapeJob(job, { isPublic = false } = {}) {
  const { _count, minSalary, maxSalary, ...rest } = job;

  return {
    ...rest,
    // Salary is only exposed publicly when the poster opted in.
    minSalary: !isPublic || job.showSalary ? (minSalary === null ? null : Number(minSalary)) : null,
    maxSalary: !isPublic || job.showSalary ? (maxSalary === null ? null : Number(maxSalary)) : null,
    applicationCount: _count ? _count.applications : undefined,
    openingsRemaining: Math.max(0, job.openings - job.filledCount),
  };
}

function shapeApplication(application) {
  const { currentCtc, expectedCtc, totalExperienceYears, resumeUrl, ...rest } = application;
  return {
    ...rest,
    // Uploaded CVs are stored site-relative; links the candidate pasted are not.
    resumeUrl: storageService.toPublicUrl(resumeUrl),
    fullName: `${application.firstName} ${application.lastName}`,
    currentCtc: currentCtc === null ? null : Number(currentCtc),
    expectedCtc: expectedCtc === null ? null : Number(expectedCtc),
    totalExperienceYears:
      totalExperienceYears === null ? null : Number(totalExperienceYears),
  };
}

/* --- Public: careers ------------------------------------------------------- */

/** Only open, published, unexpired postings with vacancies left. */
function publicJobFilter() {
  const now = new Date();
  return {
    status: 'PUBLISHED',
    OR: [{ closingDate: null }, { closingDate: { gte: now } }],
  };
}

async function listPublicJobs() {
  const jobs = await prisma.jobPosting.findMany({
    where: publicJobFilter(),
    orderBy: [{ publishedAt: 'desc' }],
    include: JOB_INCLUDE,
  });

  return jobs
    .map((job) => shapeJob(job, { isPublic: true }))
    // A filled role stays published for the record but is not advertised.
    .filter((job) => job.openingsRemaining > 0)
    .map(({ applicationCount, ...job }) => job);
}

async function getPublicJob(id) {
  const job = await prisma.jobPosting.findFirst({
    where: { id, ...publicJobFilter() },
    include: JOB_INCLUDE,
  });

  if (!job) throw ApiError.notFound('This role is no longer open');

  const { applicationCount, ...shaped } = shapeJob(job, { isPublic: true });
  if (shaped.openingsRemaining <= 0) throw ApiError.notFound('This role is no longer open');
  return shaped;
}

/**
 * A candidate applying from the careers page. Unauthenticated, so it is
 * deliberately narrow: it can only ever create an APPLIED row against an open
 * posting, and never reads anything back beyond the new reference code.
 */
async function apply(jobPostingId, payload, req, resumeFile = null) {
  const job = await prisma.jobPosting.findFirst({
    where: { id: jobPostingId, ...publicJobFilter() },
  });
  if (!job) throw ApiError.notFound('This role is no longer accepting applications');
  if (job.openings - job.filledCount <= 0) {
    throw ApiError.conflict('All positions for this role have been filled');
  }

  const duplicate = await prisma.jobApplication.findUnique({
    where: { jobPostingId_email: { jobPostingId, email: payload.email } },
    select: { applicationCode: true },
  });
  if (duplicate) {
    throw ApiError.conflict(
      `You have already applied for this role (reference ${duplicate.applicationCode}).`
    );
  }

  /**
   * The CV is written only once every check above has passed, and an uploaded
   * file beats a pasted link. Writing earlier would leave a file on disk for
   * every closed role and every duplicate submission, on an endpoint anyone can
   * call.
   */
  let storedResumePath = null;
  if (resumeFile) {
    storedResumePath = await storageService.saveResume(resumeFile, payload);
  }

  let application;
  try {
    application = await prisma.$transaction(async (tx) => {
      return tx.jobApplication.create({
        data: {
          ...payload,
          resumeUrl: storedResumePath ?? payload.resumeUrl ?? null,
          jobPostingId,
          applicationCode: await nextApplicationCode(tx),
          source: 'CAREERS_PAGE',
          status: 'APPLIED',
          submittedIp: req ? req.ip : null,
        },
      });
    });
  } catch (error) {
    // No row means nothing points at the file — don't leave it behind.
    await storageService.removeUpload(storedResumePath);
    throw error;
  }

  // Best effort, outside the transaction — a mail failure must not lose the
  // application the candidate just submitted.
  mailService
    .sendApplicationReceived({
      to: application.email,
      fullName: `${application.firstName} ${application.lastName}`,
      jobTitle: job.title,
      applicationCode: application.applicationCode,
    })
    .catch((error) => logger.error(`Application ack email failed :: ${error.message}`));

  await notificationService.notifyAdmins({
    type: 'SYSTEM',
    title: 'New job application',
    message: `${application.firstName} ${application.lastName} applied for ${job.title}.`,
    actionUrl: `/applicants/${application.id}`,
    entityType: 'JobApplication',
    entityId: application.id,
  });

  logger.info(`Application ${application.applicationCode} received for "${job.title}"`);

  // Only the reference goes back — never the stored row.
  return {
    applicationCode: application.applicationCode,
    jobTitle: job.title,
    email: application.email,
  };
}

/* --- Admin: job postings --------------------------------------------------- */

async function listJobs(query) {
  const { page, limit, skip, take } = getPagination(query);
  const orderBy = getSorting(query, ['title', 'createdAt', 'publishedAt'], {
    createdAt: 'desc',
  });

  const where = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.departmentId ? { departmentId: query.departmentId } : {}),
    ...(query.employmentType ? { employmentType: query.employmentType } : {}),
    ...(query.search
      ? {
          OR: [
            { title: { contains: query.search, mode: 'insensitive' } },
            { code: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.jobPosting.findMany({ where, skip, take, orderBy, include: JOB_INCLUDE }),
    prisma.jobPosting.count({ where }),
  ]);

  return { items: items.map((job) => shapeJob(job)), total, page, limit };
}

async function getJob(id) {
  const job = await prisma.jobPosting.findUnique({
    where: { id },
    include: {
      ...JOB_INCLUDE,
      createdBy: { select: { id: true, email: true } },
    },
  });
  if (!job) throw ApiError.notFound('Job posting not found');

  // Pipeline counts, so the detail page can show the funnel.
  const grouped = await prisma.jobApplication.groupBy({
    by: ['status'],
    where: { jobPostingId: id },
    _count: { _all: true },
  });

  return {
    ...shapeJob(job),
    pipeline: Object.fromEntries(grouped.map((row) => [row.status, row._count._all])),
  };
}

async function createJob(payload, req) {
  const { status, ...data } = payload;

  const job = await prisma.$transaction(async (tx) => {
    return tx.jobPosting.create({
      data: {
        ...data,
        code: await nextJobCode(tx),
        status,
        publishedAt: status === 'PUBLISHED' ? new Date() : null,
        createdById: req.user.id,
      },
      include: JOB_INCLUDE,
    });
  });

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'JobPosting',
    entityId: job.id,
    description: `Created job "${job.title}" (${job.code}, ${status.toLowerCase()})`,
    newValues: { title: job.title, code: job.code, status, openings: job.openings },
  });

  return shapeJob(job);
}

async function updateJob(id, payload, req) {
  const before = await prisma.jobPosting.findUnique({ where: { id } });
  if (!before) throw ApiError.notFound('Job posting not found');

  // Publishing for the first time stamps publishedAt.
  const publishing = payload.status === 'PUBLISHED' && before.status !== 'PUBLISHED';

  const after = await prisma.jobPosting.update({
    where: { id },
    data: {
      ...payload,
      ...(publishing ? { publishedAt: before.publishedAt ?? new Date() } : {}),
    },
    include: JOB_INCLUDE,
  });

  await auditService.recordUpdate({
    req,
    entityType: 'JobPosting',
    entityId: id,
    description: `Updated job "${after.title}"`,
    before,
    after,
  });

  return shapeJob(after);
}

async function deleteJob(id, req) {
  const job = await prisma.jobPosting.findUnique({
    where: { id },
    include: { _count: { select: { applications: true } } },
  });
  if (!job) throw ApiError.notFound('Job posting not found');

  // Deleting would cascade away every application and its interview history.
  if (job._count.applications > 0) {
    throw ApiError.conflict(
      `"${job.title}" has ${job._count.applications} application(s). Close the posting instead — ` +
        'deleting it would destroy the candidates and their interview history.'
    );
  }

  await prisma.jobPosting.delete({ where: { id } });

  await auditService.record({
    req,
    action: 'DELETE',
    entityType: 'JobPosting',
    entityId: id,
    description: `Deleted job "${job.title}" (${job.code})`,
  });
}

/* --- Admin: applications --------------------------------------------------- */

const APPLICATION_INCLUDE = {
  jobPosting: {
    select: {
      id: true,
      title: true,
      code: true,
      department: { select: { name: true } },
      designation: { select: { id: true, title: true } },
      officeLocationId: true,
      employmentType: true,
    },
  },
  interviews: { orderBy: { round: 'asc' } },
  reviewedBy: { select: { id: true, email: true } },
  hiredEmployee: { select: { id: true, employeeCode: true } },
};

async function listApplications(query) {
  const { page, limit, skip, take } = getPagination(query);
  const orderBy = getSorting(query, ['appliedAt', 'rating', 'status'], { appliedAt: 'desc' });

  const where = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.jobPostingId ? { jobPostingId: query.jobPostingId } : {}),
    ...(query.source ? { source: query.source } : {}),
    ...(query.search
      ? {
          OR: [
            { firstName: { contains: query.search, mode: 'insensitive' } },
            { lastName: { contains: query.search, mode: 'insensitive' } },
            { email: { contains: query.search, mode: 'insensitive' } },
            { applicationCode: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total, grouped] = await Promise.all([
    prisma.jobApplication.findMany({
      where,
      skip,
      take,
      orderBy,
      include: APPLICATION_INCLUDE,
    }),
    prisma.jobApplication.count({ where }),
    // Counts across the whole funnel, ignoring the status filter.
    prisma.jobApplication.groupBy({
      by: ['status'],
      where: query.jobPostingId ? { jobPostingId: query.jobPostingId } : {},
      _count: { _all: true },
    }),
  ]);

  return {
    items: items.map(shapeApplication),
    total,
    page,
    limit,
    counts: Object.fromEntries(grouped.map((row) => [row.status, row._count._all])),
  };
}

async function getApplication(id) {
  const application = await prisma.jobApplication.findUnique({
    where: { id },
    include: APPLICATION_INCLUDE,
  });
  if (!application) throw ApiError.notFound('Application not found');
  return shapeApplication(application);
}

/** HR entering an application that arrived by email, referral or agency. */
async function createApplication(payload, req) {
  const { jobPostingId, source, ...data } = payload;

  const job = await prisma.jobPosting.findUnique({ where: { id: jobPostingId } });
  if (!job) throw ApiError.badRequest('The selected job posting does not exist');

  const duplicate = await prisma.jobApplication.findUnique({
    where: { jobPostingId_email: { jobPostingId, email: data.email } },
    select: { applicationCode: true },
  });
  if (duplicate) {
    throw ApiError.conflict(
      `${data.email} has already applied for this role (${duplicate.applicationCode}).`
    );
  }

  const application = await prisma.$transaction(async (tx) =>
    tx.jobApplication.create({
      data: {
        ...data,
        jobPostingId,
        source,
        applicationCode: await nextApplicationCode(tx),
      },
      include: APPLICATION_INCLUDE,
    })
  );

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'JobApplication',
    entityId: application.id,
    description: `Added application ${application.applicationCode} for "${job.title}"`,
  });

  return shapeApplication(application);
}

/** Moves an application along the pipeline, enforcing the state machine. */
async function moveTo(id, nextStatus, extra, req) {
  const application = await prisma.jobApplication.findUnique({
    where: { id },
    include: { jobPosting: { select: { title: true } } },
  });
  if (!application) throw ApiError.notFound('Application not found');

  assertTransition(application.status, nextStatus);

  const updated = await prisma.jobApplication.update({
    where: { id },
    data: {
      status: nextStatus,
      reviewedById: req.user.id,
      reviewedAt: new Date(),
      ...extra,
    },
    include: APPLICATION_INCLUDE,
  });

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'JobApplication',
    entityId: id,
    description:
      `${application.applicationCode} (${application.firstName} ${application.lastName}) ` +
      `moved ${application.status} → ${nextStatus} for "${application.jobPosting.title}"`,
    oldValues: { status: application.status },
    newValues: { status: nextStatus },
  });

  return shapeApplication(updated);
}

async function shortlist(id, payload, req) {
  return moveTo(id, 'SHORTLISTED', {
    rating: payload.rating,
    reviewNote: payload.reviewNote,
  }, req);
}

async function reject(id, payload, req) {
  const application = await prisma.jobApplication.findUnique({
    where: { id },
    include: { jobPosting: { select: { title: true } } },
  });
  if (!application) throw ApiError.notFound('Application not found');

  const updated = await moveTo(id, 'REJECTED', {
    rejectionReason: payload.rejectionReason,
  }, req);

  if (payload.notifyCandidate) {
    const result = await mailService.sendApplicationRejected({
      to: application.email,
      fullName: `${application.firstName} ${application.lastName}`,
      jobTitle: application.jobPosting.title,
      reason: payload.rejectionReason,
    });
    if (!result.sent) {
      logger.warn(
        `Rejection email not delivered to ${application.email} (${result.reason})`
      );
    }
    return { ...updated, emailSent: result.sent, emailReason: result.reason };
  }

  return { ...updated, emailSent: false, emailReason: 'NOT_REQUESTED' };
}

async function makeOffer(id, req) {
  const application = await prisma.jobApplication.findUnique({
    where: { id },
    include: { jobPosting: { select: { title: true } } },
  });
  if (!application) throw ApiError.notFound('Application not found');

  const updated = await moveTo(id, 'OFFERED', {}, req);

  const result = await mailService.sendOffer({
    to: application.email,
    fullName: `${application.firstName} ${application.lastName}`,
    jobTitle: application.jobPosting.title,
  });

  return { ...updated, emailSent: result.sent, emailReason: result.reason };
}

/* --- Interviews ------------------------------------------------------------ */

/**
 * Schedules a round and emails the invitation — the "call for interview" step.
 *
 * The email is awaited so the response can say truthfully whether the candidate
 * was actually told; a fire-and-forget send would let HR believe an invitation
 * went out when it silently failed.
 */
async function scheduleInterview(applicationId, payload, req) {
  const application = await prisma.jobApplication.findUnique({
    where: { id: applicationId },
    include: { jobPosting: { select: { title: true } } },
  });
  if (!application) throw ApiError.notFound('Application not found');

  if (['HIRED', 'REJECTED', 'WITHDRAWN'].includes(application.status)) {
    throw ApiError.badRequest(
      `Cannot schedule an interview for a ${application.status.toLowerCase()} application.`
    );
  }

  const { notifyCandidate, ...data } = payload;

  const duplicateRound = await prisma.interview.findFirst({
    where: { applicationId, round: data.round, outcome: 'PENDING' },
  });
  if (duplicateRound) {
    throw ApiError.conflict(
      `Round ${data.round} is already scheduled and awaiting an outcome. ` +
        'Record its result first, or use a later round number.'
    );
  }

  const interview = await prisma.interview.create({
    data: { ...data, applicationId, scheduledById: req.user.id },
  });

  // Advance the pipeline unless it is already past this point.
  if (['APPLIED', 'SHORTLISTED', 'INTERVIEWED'].includes(application.status)) {
    await prisma.jobApplication.update({
      where: { id: applicationId },
      data: { status: 'INTERVIEW_SCHEDULED' },
    });
  }

  let emailSent = false;
  let emailReason = 'NOT_REQUESTED';

  if (notifyCandidate) {
    const result = await mailService.sendInterviewInvitation({
      to: application.email,
      fullName: `${application.firstName} ${application.lastName}`,
      jobTitle: application.jobPosting.title,
      round: interview.round,
      scheduledAt: interview.scheduledAt,
      durationMinutes: interview.durationMinutes,
      mode: interview.mode,
      location: interview.location,
      meetingLink: interview.meetingLink,
      interviewers: interview.interviewers,
    });

    emailSent = result.sent;
    emailReason = result.reason;

    if (emailSent) {
      await prisma.interview.update({
        where: { id: interview.id },
        data: { invitationSentAt: new Date() },
      });
    } else {
      logger.warn(
        `Interview invitation not delivered to ${application.email} (${result.reason}) — ` +
          'the interview is scheduled but the candidate has NOT been told.'
      );
    }
  }

  await auditService.record({
    req,
    action: 'CREATE',
    entityType: 'Interview',
    entityId: interview.id,
    description:
      `Scheduled round ${interview.round} interview for ${application.applicationCode} ` +
      `(${application.firstName} ${application.lastName}) on ` +
      `${new Date(interview.scheduledAt).toISOString()}`,
  });

  return { interview, emailSent, emailReason, candidateEmail: application.email };
}

async function recordOutcome(interviewId, payload, req) {
  const interview = await prisma.interview.findUnique({
    where: { id: interviewId },
    include: { application: { select: { id: true, status: true, applicationCode: true } } },
  });
  if (!interview) throw ApiError.notFound('Interview not found');

  const updated = await prisma.interview.update({
    where: { id: interviewId },
    data: payload,
  });

  // A completed round moves the application to INTERVIEWED so HR can decide.
  if (
    payload.outcome !== 'PENDING' &&
    interview.application.status === 'INTERVIEW_SCHEDULED'
  ) {
    await prisma.jobApplication.update({
      where: { id: interview.application.id },
      data: { status: 'INTERVIEWED' },
    });
  }

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'Interview',
    entityId: interviewId,
    description:
      `Recorded round ${interview.round} outcome "${payload.outcome}" for ` +
      interview.application.applicationCode,
  });

  return updated;
}

/* --- Hiring ---------------------------------------------------------------- */

/**
 * Converts a candidate into an employee.
 *
 * Everything happens in one transaction: the employee, their login, their leave
 * balances, the posting's filled count and the application's terminal status.
 * A partial failure here would leave a "hired" candidate with no employee record.
 */
async function hire(applicationId, payload, req) {
  const application = await prisma.jobApplication.findUnique({
    where: { id: applicationId },
    include: { jobPosting: true },
  });
  if (!application) throw ApiError.notFound('Application not found');

  assertTransition(application.status, 'HIRED');

  const emailTaken = await prisma.user.count({ where: { email: payload.workEmail } });
  if (emailTaken) throw ApiError.conflict(`A login already exists for ${payload.workEmail}`);

  const employeeExists = await prisma.employee.count({
    where: { workEmail: payload.workEmail },
  });
  if (employeeExists) {
    throw ApiError.conflict(`An employee already uses ${payload.workEmail}`);
  }

  const job = application.jobPosting;
  const temporaryPassword = payload.createLogin ? generateTemporaryPassword() : null;
  const passwordHash = temporaryPassword ? await hashPassword(temporaryPassword) : null;

  const result = await prisma.$transaction(async (tx) => {
    const prefixSetting = await tx.setting.findUnique({
      where: { key: 'employee.code_prefix' },
    });

    const employee = await tx.employee.create({
      data: {
        employeeCode: await generateEmployeeCode(tx, {
          prefix: prefixSetting ? prefixSetting.value : 'VH',
          year: new Date().getFullYear(),
        }),
        firstName: application.firstName,
        lastName: application.lastName,
        workEmail: payload.workEmail,
        personalEmail: application.email,
        phone: application.phone,
        dateOfJoining: payload.dateOfJoining,
        employmentType: payload.employmentType,
        status: 'PROBATION',
        // Fall back to the posting's own department/designation/office.
        departmentId: payload.departmentId ?? job.departmentId,
        designationId: payload.designationId ?? job.designationId,
        officeLocationId: payload.officeLocationId ?? job.officeLocationId,
      },
    });

    if (payload.createLogin) {
      await tx.user.create({
        data: {
          email: payload.workEmail,
          passwordHash,
          role: 'EMPLOYEE',
          employeeId: employee.id,
          mustChangePassword: true,
        },
      });
    }

    if (payload.annualCtc) {
      const monthlyGross = Math.round(payload.annualCtc / 12);
      await tx.salaryStructure.create({
        data: {
          employeeId: employee.id,
          effectiveFrom: payload.dateOfJoining,
          annualCtc: payload.annualCtc,
          monthlyGross,
          basicSalary: Math.round(monthlyGross * 0.4),
          esiApplicable: monthlyGross <= 21000,
          isActive: true,
        },
      });
    }

    // Open this year's leave balances, matching the employee-create flow.
    const leaveTypes = await tx.leaveType.findMany({
      where: { isActive: true, annualQuota: { gt: 0 } },
    });
    const applicable = leaveTypes.filter((t) => !t.applicableGender);
    if (applicable.length > 0) {
      await tx.leaveBalance.createMany({
        data: applicable.map((type) => ({
          employeeId: employee.id,
          leaveTypeId: type.id,
          year: new Date().getUTCFullYear(),
          allocated: type.accrualType === 'MONTHLY' ? 0 : type.annualQuota,
        })),
        skipDuplicates: true,
      });
    }

    const updatedApplication = await tx.jobApplication.update({
      where: { id: applicationId },
      data: {
        status: 'HIRED',
        hiredEmployeeId: employee.id,
        reviewedById: req.user.id,
        reviewedAt: new Date(),
      },
    });

    await tx.jobPosting.update({
      where: { id: job.id },
      data: { filledCount: { increment: 1 } },
    });

    return { employee, application: updatedApplication };
  });

  await auditService.record({
    req,
    action: 'UPDATE',
    entityType: 'JobApplication',
    entityId: applicationId,
    description:
      `Hired ${application.firstName} ${application.lastName} (${application.applicationCode}) ` +
      `as ${result.employee.employeeCode} for "${job.title}"`,
    newValues: { employeeCode: result.employee.employeeCode, status: 'HIRED' },
  });

  // Same rule as employee creation: if the welcome email doesn't actually go
  // out, the temporary password comes back so HR can hand it over.
  let welcomeEmail = { sent: false, reason: 'NOT_REQUESTED' };
  if (payload.createLogin && payload.sendWelcomeEmail) {
    welcomeEmail = await mailService.sendWelcome({
      to: payload.workEmail,
      fullName: `${application.firstName} ${application.lastName}`,
      employeeCode: result.employee.employeeCode,
      temporaryPassword,
    });
  }

  if (payload.notifyCandidate) {
    mailService
      .sendOffer({
        to: application.email,
        fullName: `${application.firstName} ${application.lastName}`,
        jobTitle: job.title,
        dateOfJoining: payload.dateOfJoining,
      })
      .catch((error) => logger.error(`Offer email failed :: ${error.message}`));
  }

  const remaining = job.openings - (job.filledCount + 1);
  logger.info(
    `Hired ${result.employee.employeeCode} for "${job.title}" — ${remaining} opening(s) left`
  );

  return {
    employee: result.employee,
    application: shapeApplication(result.application),
    temporaryPassword:
      payload.createLogin && !welcomeEmail.sent ? temporaryPassword : undefined,
    welcomeEmailSent: welcomeEmail.sent,
    welcomeEmailReason: welcomeEmail.sent ? undefined : welcomeEmail.reason,
    openingsRemaining: Math.max(0, remaining),
  };
}

/* --- Stats ----------------------------------------------------------------- */

async function getStats() {
  const [openJobs, totalApplications, grouped, upcomingInterviews] = await Promise.all([
    prisma.jobPosting.count({ where: { status: 'PUBLISHED' } }),
    prisma.jobApplication.count(),
    prisma.jobApplication.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.interview.count({
      where: { scheduledAt: { gte: new Date() }, outcome: 'PENDING' },
    }),
  ]);

  const byStatus = Object.fromEntries(grouped.map((row) => [row.status, row._count._all]));

  return {
    openJobs,
    totalApplications,
    upcomingInterviews,
    byStatus,
    // "In play" — not yet hired, rejected or withdrawn.
    activeApplications:
      totalApplications -
      ((byStatus.HIRED || 0) + (byStatus.REJECTED || 0) + (byStatus.WITHDRAWN || 0)),
  };
}

module.exports = {
  listPublicJobs,
  getPublicJob,
  apply,
  listJobs,
  getJob,
  createJob,
  updateJob,
  deleteJob,
  listApplications,
  getApplication,
  createApplication,
  shortlist,
  reject,
  makeOffer,
  moveTo,
  scheduleInterview,
  recordOutcome,
  hire,
  getStats,
  PIPELINE,
};
