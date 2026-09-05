'use strict';

const express = require('express');
const controller = require('./dashboard.controller');
const { adminOnly } = require('../../middleware/rbac');

const router = express.Router();

// Employee-facing summary. Declared BEFORE the adminOnly guard below, so a
// plain EMPLOYEE can reach it.
router.get('/me', controller.me);

// Anyone can see today's celebrations and send a colleague a wish - this is
// the one part of the dashboard that is deliberately not admin-only.
router.get('/occasions', controller.occasions);
router.post('/occasions/:employeeId/wish', controller.wish);

// Everything past this point is admin-only.
router.use(adminOnly);

router.get('/admin', controller.admin);
router.get('/stats', controller.stats);
router.get('/attendance-trend', controller.attendanceTrend);
router.get('/service-length', controller.serviceLength);
router.get('/pay-run', controller.payRun);
router.get('/employee-payroll', controller.employeePayroll);

module.exports = router;
