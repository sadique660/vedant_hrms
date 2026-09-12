'use strict';

const express = require('express');
const { authenticate, requirePasswordChanged } = require('../middleware/auth');

const authRoutes = require('../modules/auth/auth.routes');
const dashboardRoutes = require('../modules/dashboard/dashboard.routes');
const employeeRoutes = require('../modules/employee/employee.routes');
const attendanceRoutes = require('../modules/attendance/attendance.routes');
const trackingRoutes = require('../modules/tracking/tracking.routes');
const leaveRoutes = require('../modules/leave/leave.routes');
const payrollRoutes = require('../modules/payroll/payroll.routes');
const noticeRoutes = require('../modules/notice/notice.routes');
const holidayRoutes = require('../modules/holiday/holiday.routes');
const celebrationRoutes = require('../modules/celebration/celebration.routes');
const settingsRoutes = require('../modules/settings/settings.routes');
const recruitmentRoutes = require('../modules/recruitment/recruitment.routes');
const departmentRoutes = require('../modules/department/department.routes');
const designationRoutes = require('../modules/designation/designation.routes');

const router = express.Router();

router.get('/', (_req, res) => {
  res.json({
    success: true,
    message: 'VedantHR API',
    data: {
      version: 'v1',
      modules: [
        'auth',
        'employees',
        'departments',
        'attendance',
        'tracking',
        'leave',
        'payroll',
        'notices',
        'holidays',
        'celebrations',
        'dashboard',
        'notifications',
        'reports',
        'settings',
        'audit-logs',
      ],
    },
  });
});

// Public (login, refresh, password reset).
router.use('/auth', authRoutes);
// Candidates have no account, so the careers endpoints stay unauthenticated.
router.use('/careers', recruitmentRoutes.publicRouter);

// Everything past this point needs a session, and a permanent password.
router.use(authenticate, requirePasswordChanged);

router.use('/dashboard', dashboardRoutes);
router.use('/employees', employeeRoutes);
router.use('/attendance', attendanceRoutes);
router.use('/tracking', trackingRoutes);
router.use('/leave', leaveRoutes);
router.use('/payroll', payrollRoutes);
router.use('/notices', noticeRoutes);
router.use('/holidays', holidayRoutes);
router.use('/celebrations', celebrationRoutes);
router.use('/settings', settingsRoutes);
router.use('/recruitment', recruitmentRoutes);
router.use('/departments', departmentRoutes);
router.use('/designations', designationRoutes);

module.exports = router;
