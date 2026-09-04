'use strict';

const { PrismaClient } = require('@prisma/client');
const env = require('./env');
const logger = require('../utils/logger');

const prisma = new PrismaClient({
  log: env.isProduction
    ? [{ emit: 'event', level: 'error' }, { emit: 'event', level: 'warn' }]
    : [
        { emit: 'event', level: 'query' },
        { emit: 'event', level: 'error' },
        { emit: 'event', level: 'warn' },
      ],
});

prisma.$on('error', (e) => logger.error(`[prisma] ${e.message}`));
prisma.$on('warn', (e) => logger.warn(`[prisma] ${e.message}`));

if (!env.isProduction) {
  prisma.$on('query', (e) => {
    // Only surface slow queries; full query logging drowns the dev console.
    if (e.duration >= 200) {
      logger.debug(`[prisma] slow query ${e.duration}ms :: ${e.query}`);
    }
  });
}

async function connectDatabase() {
  await prisma.$connect();
  const [{ db, ver }] = await prisma.$queryRaw`
    SELECT current_database() AS db, current_setting('server_version') AS ver
  `;
  logger.info(`Database connected :: ${db} (PostgreSQL ${ver})`);
}

async function disconnectDatabase() {
  await prisma.$disconnect();
  logger.info('Database disconnected');
}

module.exports = { prisma, connectDatabase, disconnectDatabase };
