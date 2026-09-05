'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const path = require('path');

const env = require('./config/env');
const logger = require('./utils/logger');
const routes = require('./routes');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const { apiLimiter } = require('./middleware/rateLimiter');
const { prisma } = require('./config/prisma');
const storageService = require('./services/storage.service');

const app = express();

// Needed for correct req.ip behind a reverse proxy (nginx, Render, Railway).
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(
  helmet({
    // The API serves JSON and uploaded files, not HTML — CSP would only get in
    // the way of the separately-hosted Next.js frontend.
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin/non-browser callers (curl, server components, health
      // checks) and the mobile app, none of which send an Origin header.
      if (!origin) return callback(null, true);
      if (env.security.corsOrigins.includes(origin)) return callback(null, true);

      /**
       * A refused origin is logged with the list it was checked against.
       *
       * The browser only ever reports "no Access-Control-Allow-Origin header",
       * which says nothing about why. Without this line the deployed frontend
       * being missing from CORS_ORIGINS looks identical to the API being down,
       * and the only clue is in a console the operator cannot see.
       */
      logger.warn(
        `CORS refused origin "${origin}". Allowed: ${env.security.corsOrigins.join(', ') || '(none)'}. ` +
          'Add it to CORS_ORIGINS or set CLIENT_URL.'
      );

      /**
       * Refuse by omitting the header, not by throwing.
       *
       * Throwing here propagates into the error handler and answers with a 500,
       * so a configuration mistake reads in the browser as "the server is
       * broken" and fills the logs with server errors for what is really a
       * rejected origin. `false` lets the request proceed without the CORS
       * header, which is the honest answer: the browser blocks it, the server
       * stayed healthy.
       */
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  })
);

/**
 * Every preflight ends here, allowed or not.
 *
 * When the CORS layer declines an origin it calls next() rather than
 * responding, so the OPTIONS request carried on into the router and came back
 * as "401 Authentication token is missing" - which sends whoever is debugging
 * it hunting for a credentials problem that does not exist. A preflight carries
 * no credentials by design and must never reach authentication.
 *
 * A refused origin still gets 204 with no Access-Control-Allow-Origin header,
 * so the browser blocks the real request exactly as it should.
 */
app.options(/.*/, (_req, res) => res.sendStatus(204));

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(cookieParser());

if (!env.isTest) {
  app.use(
    morgan(env.isProduction ? 'combined' : 'dev', {
      stream: { write: (message) => logger.debug(message.trim()) },
      skip: (req) => req.path === '/health',
    })
  );
}

/**
 * Uploaded CVs come from unauthenticated strangers, so they are never rendered
 * inline: anything but a PDF is forced to download. Combined with helmet's
 * nosniff, that stops a file from being interpreted as markup by the browser.
 * Mounted before the general handler so the stricter rule wins.
 */
app.use(
  '/uploads/resumes',
  express.static(path.resolve(__dirname, '..', env.upload.dir, 'resumes'), {
    index: false,
    setHeaders(res, filePath) {
      if (!filePath.toLowerCase().endsWith('.pdf')) {
        res.setHeader('Content-Disposition', 'attachment');
      }
    },
  })
);

app.use('/uploads', express.static(path.resolve(__dirname, '..', env.upload.dir)));

/**
 * Employee profile photos, served from src/images/Display_Photo.
 *
 * `index: false` and `dotfiles: 'deny'` because this directory sits inside the
 * source tree: without them a request for a path that happens to be a folder
 * would list its contents, and the .gitkeep would be fetchable.
 */
app.use(
  '/images/Display_Photo',
  express.static(storageService.AVATAR_DIR, { index: false, dotfiles: 'deny' })
);

/**
 * Punch selfies. Same protections as the profile photos: no directory listing,
 * no dotfiles. These are the evidence behind an attendance record, so HR needs
 * to be able to open them - but nobody needs an index of every face on file.
 */
app.use(
  '/images/daily_selfies',
  express.static(storageService.SELFIE_DIR, { index: false, dotfiles: 'deny' })
);

app.get('/health', async (_req, res) => {
  let database = 'down';
  try {
    await prisma.$queryRaw`SELECT 1`;
    database = 'up';
  } catch {
    database = 'down';
  }

  const healthy = database === 'up';
  return res.status(healthy ? 200 : 503).json({
    success: healthy,
    message: healthy ? 'Healthy' : 'Degraded',
    data: {
      service: env.appName,
      environment: env.nodeEnv,
      database,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    },
  });
});

app.use(env.apiPrefix, apiLimiter, routes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
