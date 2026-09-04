'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const service = require('./recruitment.service');
const schemas = require('./recruitment.validation');
const validate = require('../../middleware/validate');
const { adminOnly } = require('../../middleware/rbac');
const { uploadResume } = require('../../middleware/upload');
const asyncHandler = require('../../utils/asyncHandler');
const { sendSuccess, sendCreated, sendPaginated } = require('../../utils/response');
const { idParam } = require('../../utils/validators');

const router = express.Router();

/* --- Admin: job postings --------------------------------------------------- */

router.get(
  '/jobs',
  adminOnly,
  validate({ query: schemas.listJobsSchema }),
  asyncHandler(async (req, res) => {
    const { items, total, page, limit } = await service.listJobs(req.query);
    return sendPaginated(res, { message: 'Job postings loaded', data: items, page, limit, total });
  })
);

router.post(
  '/jobs',
  adminOnly,
  validate({ body: schemas.createJobSchema }),
  asyncHandler(async (req, res) => {
    const job = await service.createJob(req.body, req);
    return sendCreated(res, {
      message:
        job.status === 'PUBLISHED'
          ? `"${job.title}" is now live on the careers page`
          : 'Job saved as a draft',
      data: job,
    });
  })
);

router.get(
  '/jobs/:id',
  adminOnly,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, { message: 'Job loaded', data: await service.getJob(req.params.id) });
  })
);

router.put(
  '/jobs/:id',
  adminOnly,
  validate({ params: idParam, body: schemas.updateJobSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Job updated',
      data: await service.updateJob(req.params.id, req.body, req),
    });
  })
);

router.delete(
  '/jobs/:id',
  adminOnly,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    await service.deleteJob(req.params.id, req);
    return sendSuccess(res, { message: 'Job posting deleted' });
  })
);

/* --- Admin: applications --------------------------------------------------- */

router.get(
  '/applications',
  adminOnly,
  validate({ query: schemas.listApplicationsSchema }),
  asyncHandler(async (req, res) => {
    const { items, total, page, limit, counts } = await service.listApplications(req.query);
    return sendPaginated(res, {
      message: 'Applications loaded',
      data: { items, counts },
      page,
      limit,
      total,
    });
  })
);

router.post(
  '/applications',
  adminOnly,
  validate({ body: schemas.createApplicationSchema }),
  asyncHandler(async (req, res) => {
    return sendCreated(res, {
      message: 'Application added',
      data: await service.createApplication(req.body, req),
    });
  })
);

router.get(
  '/applications/:id',
  adminOnly,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Application loaded',
      data: await service.getApplication(req.params.id),
    });
  })
);

router.put(
  '/applications/:id/shortlist',
  adminOnly,
  validate({ params: idParam, body: schemas.reviewApplicationSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Candidate shortlisted',
      data: await service.shortlist(req.params.id, req.body, req),
    });
  })
);

router.put(
  '/applications/:id/reject',
  adminOnly,
  validate({ params: idParam, body: schemas.rejectSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.reject(req.params.id, req.body, req);
    return sendSuccess(res, {
      message: result.emailSent
        ? 'Application rejected and the candidate has been notified'
        : 'Application rejected — the candidate was NOT emailed',
      data: result,
    });
  })
);

router.put(
  '/applications/:id/offer',
  adminOnly,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const result = await service.makeOffer(req.params.id, req);
    return sendSuccess(res, {
      message: result.emailSent ? 'Offer sent to the candidate' : 'Offer recorded — email not sent',
      data: result,
    });
  })
);

router.post(
  '/applications/:id/hire',
  adminOnly,
  validate({ params: idParam, body: schemas.hireSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.hire(req.params.id, req.body, req);
    return sendCreated(res, {
      message: `Hired — employee ${result.employee.employeeCode} created`,
      data: result,
    });
  })
);

/* --- Interviews ------------------------------------------------------------ */

router.post(
  '/applications/:id/interviews',
  adminOnly,
  validate({ params: idParam, body: schemas.scheduleInterviewSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.scheduleInterview(req.params.id, req.body, req);
    return sendCreated(res, {
      message: result.emailSent
        ? `Interview scheduled — invitation sent to ${result.candidateEmail}`
        : 'Interview scheduled — the candidate has NOT been emailed',
      data: result,
    });
  })
);

router.put(
  '/interviews/:id/outcome',
  adminOnly,
  validate({ params: idParam, body: schemas.interviewOutcomeSchema }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Interview outcome recorded',
      data: await service.recordOutcome(req.params.id, req.body, req),
    });
  })
);

router.get(
  '/stats',
  adminOnly,
  asyncHandler(async (_req, res) => {
    return sendSuccess(res, { message: 'Recruitment stats loaded', data: await service.getStats() });
  })
);

module.exports = router;

/* --- Public careers router ------------------------------------------------- */

/**
 * Mounted OUTSIDE the authenticated router — candidates have no account.
 *
 * Kept deliberately small: list open roles, read one, submit an application.
 * Nothing here can read another candidate's data or anything about staff.
 */
const publicRouter = express.Router();

/** Applications are the only unauthenticated write in the system. */
const applyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many applications from this address. Try again later.',
    code: 'TOO_MANY_REQUESTS',
  },
});

const browseLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
});

publicRouter.get(
  '/jobs',
  browseLimiter,
  asyncHandler(async (_req, res) => {
    return sendSuccess(res, {
      message: 'Open roles loaded',
      data: await service.listPublicJobs(),
    });
  })
);

publicRouter.get(
  '/jobs/:id',
  browseLimiter,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, {
      message: 'Role loaded',
      data: await service.getPublicJob(req.params.id),
    });
  })
);

/**
 * Accepts either `application/json` or `multipart/form-data` with a `resume`
 * file. `uploadResume` is a no-op on a JSON body, so one route serves both and
 * the validation below sees the same fields either way.
 */
publicRouter.post(
  '/jobs/:id/apply',
  applyLimiter,
  uploadResume,
  validate({ params: idParam, body: schemas.applySchema }),
  asyncHandler(async (req, res) => {
    const result = await service.apply(req.params.id, req.body, req, req.file);
    return sendCreated(res, {
      message: `Application received — your reference is ${result.applicationCode}`,
      data: result,
    });
  })
);

module.exports.publicRouter = publicRouter;
