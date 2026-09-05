'use strict';

const service = require('./dashboard.service');
const asyncHandler = require('../../utils/asyncHandler');
const { sendSuccess, sendCreated } = require('../../utils/response');

const ApiError = require('../../utils/ApiError');

const admin = asyncHandler(async (req, res) => {
  const data = await service.getAdminDashboard(req.user.id);
  return sendSuccess(res, { message: 'Dashboard loaded', data });
});

const me = asyncHandler(async (req, res) => {
  if (!req.user.employeeId) {
    throw ApiError.badRequest(
      'Your account is not linked to an employee record, so there is nothing to show here.'
    );
  }
  const data = await service.getEmployeeDashboard(req.user.id, req.user.employeeId);
  if (!data) throw ApiError.notFound('Employee record not found');
  return sendSuccess(res, { message: 'Dashboard loaded', data });
});

const stats = asyncHandler(async (_req, res) => {
  return sendSuccess(res, { message: 'Stats loaded', data: await service.getStats() });
});

const attendanceTrend = asyncHandler(async (req, res) => {
  const days = Math.min(90, Math.max(1, Number.parseInt(req.query.days, 10) || 7));
  return sendSuccess(res, {
    message: 'Attendance trend loaded',
    data: await service.getAttendanceTrend(days),
  });
});

const serviceLength = asyncHandler(async (_req, res) => {
  return sendSuccess(res, {
    message: 'Length of service loaded',
    data: await service.getServiceLength(),
  });
});

const payRun = asyncHandler(async (_req, res) => {
  return sendSuccess(res, { message: 'Pay run loaded', data: await service.getLatestPayRun() });
});

const employeePayroll = asyncHandler(async (req, res) => {
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
  return sendSuccess(res, {
    message: 'Employee payroll loaded',
    data: await service.getEmployeePayroll({ limit, search: req.query.search }),
  });
});

const occasions = asyncHandler(async (req, res) => {
  const days = Math.min(60, Math.max(0, Number.parseInt(req.query.days, 10) || 7));
  return sendSuccess(res, {
    message: 'Upcoming occasions loaded',
    data: await service.getUpcomingOccasions(days, req.user.id),
  });
});

const wish = asyncHandler(async (req, res) => {
  const result = await service.sendWish(
    {
      recipientId: req.params.employeeId,
      senderUserId: req.user.id,
      occasion: req.body.occasion === 'WORK_ANNIVERSARY' ? 'WORK_ANNIVERSARY' : 'BIRTHDAY',
      message: typeof req.body.message === 'string' ? req.body.message.slice(0, 500) : null,
    },
    req
  );
  return sendCreated(res, { message: 'Your wish has been sent', data: result });
});

module.exports = {
  admin,
  me,
  stats,
  attendanceTrend,
  serviceLength,
  payRun,
  employeePayroll,
  occasions,
  wish,
};
