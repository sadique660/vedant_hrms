'use strict';

const express = require('express');
const controller = require('./dashboard.controller');
const { adminOnly } = require('../../middleware/rbac');

const router = express.Router();

// Employee-facing summary. Declared BEFORE the adminOnly guard below, so a
// plain EMPLOYEE can reach it.
router.get('/me', controller.me);

// Everything past this point is admin-only.
router.use(adminOnly);

router.get('/admin', controller.admin);
router.get('/stats', controller.stats);
router.get('/attendance-trend', controller.attendanceTrend);
router.get('/service-length', controller.serviceLength);
router.get('/pay-run', controller.payRun);
router.get('/employee-payroll', controller.employeePayroll);
router.get('/occasions', controller.occasions);

module.exports = router;
