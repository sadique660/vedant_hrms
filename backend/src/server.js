'use strict';

const app = require('./app');
const env = require('./config/env');
const logger = require('./utils/logger');
const { connectDatabase, disconnectDatabase } = require('./config/prisma');

let server;

async function start() {
  try {
    await connectDatabase();

    server = app.listen(env.port, () => {
      logger.info(`${env.appName} API listening on http://localhost:${env.port}`);
      logger.info(`Environment: ${env.nodeEnv} | API base: ${env.apiPrefix}`);
    });

    if (env.cron.enabled && !env.isTest) {
      // Required lazily so a scheduler bug can't stop the API from serving.
      require('./jobs').startJobs();
    }
  } catch (error) {
    logger.error(`Failed to start server :: ${error.message}`);
    process.exit(1);
  }
}

/** Stops accepting connections, drains in-flight requests, then closes the DB. */
async function shutdown(signal) {
  logger.info(`${signal} received, shutting down gracefully...`);

  const forceExit = setTimeout(() => {
    logger.error('Graceful shutdown timed out after 10s, forcing exit');
    process.exit(1);
  }, 10000);
  forceExit.unref();

  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      logger.info('HTTP server closed');
    }
    await disconnectDatabase();
    clearTimeout(forceExit);
    process.exit(0);
  } catch (error) {
    logger.error(`Error during shutdown :: ${error.message}`);
    process.exit(1);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error(`Unhandled promise rejection :: ${reason instanceof Error ? reason.stack : reason}`);
});

process.on('uncaughtException', (error) => {
  // The process is in an unknown state after this; log and let it die.
  logger.error(`Uncaught exception :: ${error.stack}`);
  process.exit(1);
});

start();
