'use strict';

const cron = require('node-cron');
const env = require('../config/env');
const logger = require('../utils/logger');

const registered = [];

/**
 * Wraps a job so an exception is logged rather than crashing the scheduler,
 * and skips a tick if the previous run is still going.
 */
function schedule(name, expression, handler) {
  if (!cron.validate(expression)) {
    logger.error(`Invalid cron expression for job "${name}": ${expression}`);
    return;
  }

  let running = false;

  const task = cron.schedule(
    expression,
    async () => {
      if (running) {
        logger.warn(`Job "${name}" skipped — previous run still in progress`);
        return;
      }
      running = true;
      const startedAt = Date.now();
      try {
        logger.info(`Job "${name}" started`);
        const result = await handler();
        logger.info(`Job "${name}" finished in ${Date.now() - startedAt}ms${result ? ` :: ${result}` : ''}`);
      } catch (error) {
        logger.error(`Job "${name}" failed :: ${error.stack}`);
      } finally {
        running = false;
      }
    },
    { scheduled: true, timezone: env.cron.timezone }
  );

  registered.push({ name, expression, task });
  logger.info(`Scheduled job "${name}" :: ${expression} (${env.cron.timezone})`);
}

function startJobs() {
  logger.info('Starting scheduled jobs...');

  // Required here rather than at module load, so a broken job file surfaces as
  // a scheduling error instead of preventing the API from booting.
  const attendanceJobs = require('./attendance.job');
  const leaveService = require('../modules/leave/leave.service');

  schedule('auto-absent', env.cron.autoAbsentSchedule, attendanceJobs.markYesterdayAbsentees);
  schedule('close-stale-checkins', env.cron.autoAbsentSchedule, attendanceJobs.closeStaleCheckIns);

  // Credits monthly-accrual leave types on the 1st of each month.
  schedule('leave-accrual', env.cron.leaveAccrualSchedule, async () => {
    const result = await leaveService.accrueMonthly();
    return `${result.updated} balance(s) updated for ${result.year}-${String(result.month).padStart(2, '0')}`;
  });

  // Publishes scheduled notices and archives expired ones.
  const noticeService = require('../modules/notice/notice.service');
  schedule('notice-publish', env.cron.noticePublishSchedule, async () => {
    const result = await noticeService.processScheduled();
    return `${result.published} published, ${result.archived} archived`;
  });

  // Ages out location trails past the retention window.
  const trackingService = require('../modules/tracking/tracking.service');
  schedule('tracking-purge', env.cron.trackingPurgeSchedule, async () => {
    const result = await trackingService.purgeExpired();
    return `${result.deleted} expired position(s) deleted`;
  });

  logger.info(`${registered.length} job(s) scheduled`);
}

function stopJobs() {
  registered.forEach(({ name, task }) => {
    task.stop();
    logger.info(`Stopped job "${name}"`);
  });
}

module.exports = { startJobs, stopJobs, schedule, registered };
