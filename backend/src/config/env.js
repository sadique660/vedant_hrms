'use strict';

const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

/**
 * Reads an env var, falling back to `fallback`. Throws when a variable is
 * required and missing, so the process fails at boot instead of at first use.
 */
function read(key, { fallback, required = false } = {}) {
  const value = process.env[key];
  if (value === undefined || value === '') {
    if (required) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
    return fallback;
  }
  return value;
}

function readInt(key, fallback) {
  const raw = read(key);
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) {
    throw new Error(`Environment variable ${key} must be an integer, got "${raw}"`);
  }
  return parsed;
}

function readBool(key, fallback) {
  const raw = read(key);
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
}

function readList(key, fallback = []) {
  const raw = read(key);
  if (!raw) return fallback;
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Drops empties and repeats, keeping the order they were given in. */
function dedupe(values) {
  return [...new Set(values.filter(Boolean))];
}

/**
 * Browser origins allowed when CORS_ORIGINS is not set.
 *
 * The deployed web portal is listed by name rather than left to configuration.
 * Relying on an environment variable meant that forgetting it produced a bare
 * "blocked by CORS policy" in the browser and a working-looking server, and the
 * only way to tell the two apart was to read response headers by hand.
 *
 * These are specific known origins, not a wildcard: `credentials: true` is set
 * on the CORS middleware, so reflecting arbitrary origins would let any site
 * make authenticated requests with a signed-in user's refresh cookie.
 *
 * Setting CORS_ORIGINS replaces this list entirely.
 */
const DEFAULT_CORS_ORIGINS = [
  'http://localhost:3000',
  'https://vedant-hrms-1.onrender.com',
];

const nodeEnv = read('NODE_ENV', { fallback: 'development' });
const isProduction = nodeEnv === 'production';

// In production, refuse to start on the built-in dev secrets.
const DEV_ACCESS_SECRET = 'dev-access-secret-change-me';
const DEV_REFRESH_SECRET = 'dev-refresh-secret-change-me';

const env = {
  nodeEnv,
  isProduction,
  isTest: nodeEnv === 'test',

  port: readInt('PORT', 5000),
  apiPrefix: read('API_PREFIX', { fallback: '/api/v1' }),
  appName: read('APP_NAME', { fallback: 'VedantHR' }),
  appUrl: read('APP_URL', { fallback: 'http://localhost:5000' }),
  clientUrl: read('CLIENT_URL', { fallback: 'http://localhost:3000' }),

  databaseUrl: read('DATABASE_URL', { required: true }),

  jwt: {
    accessSecret: read('JWT_ACCESS_SECRET', {
      fallback: isProduction ? undefined : DEV_ACCESS_SECRET,
      required: isProduction,
    }),
    refreshSecret: read('JWT_REFRESH_SECRET', {
      fallback: isProduction ? undefined : DEV_REFRESH_SECRET,
      required: isProduction,
    }),
    accessExpiresIn: read('JWT_ACCESS_EXPIRES_IN', { fallback: '15m' }),
    refreshExpiresIn: read('JWT_REFRESH_EXPIRES_IN', { fallback: '7d' }),
    issuer: read('JWT_ISSUER', { fallback: 'vedanthr' }),
  },

  security: {
    bcryptRounds: readInt('BCRYPT_ROUNDS', 12),
    /**
     * Browser origins allowed to call this API.
     *
     * CLIENT_URL is always included: it is by definition the web app this API
     * exists to serve, and having to remember to repeat it in CORS_ORIGINS was
     * a trap - the deployed frontend got a bare "blocked by CORS policy" in the
     * browser with nothing on the server to explain it.
     */
    corsOrigins: dedupe([
      ...readList('CORS_ORIGINS', DEFAULT_CORS_ORIGINS),
      read('CLIENT_URL', { fallback: 'http://localhost:3000' }).replace(/\/$/, ''),
    ]),
    /// Consecutive failed logins before the account is temporarily locked.
    maxLoginAttempts: readInt('MAX_LOGIN_ATTEMPTS', 5),
    lockoutMinutes: readInt('LOCKOUT_MINUTES', 15),
    cookieSecure: readBool('COOKIE_SECURE', isProduction),
    cookieSameSite: read('COOKIE_SAMESITE', { fallback: 'lax' }),
    cookieDomain: read('COOKIE_DOMAIN'),
  },

  rateLimit: {
    windowMs: readInt('RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000),
    max: readInt('RATE_LIMIT_MAX', 300),
    authMax: readInt('RATE_LIMIT_AUTH_MAX', 10),
  },

  /**
   * Outbound email.
   *
   * Two sets of names are accepted. SMTP_* is what the deployment actually
   * uses and wins; MAIL_* is the original naming, kept so an existing
   * environment keeps working. Reading both here is a few lines; discovering
   * the mismatch is a welcome email that silently never arrives, with a
   * correctly-configured server and no error anywhere.
   */
  mail: {
    enabled: readBool('EMAIL_NOTIFICATIONS_ENABLED', null) ?? readBool('MAIL_ENABLED', false),
    host: read('SMTP_HOST') || read('MAIL_HOST'),
    port: readInt('SMTP_PORT', null) ?? readInt('MAIL_PORT', 587),
    /*
     * Port 465 is implicit TLS; 587 is STARTTLS, which nodemailer negotiates
     * with `secure: false`. Deriving it from the port removes a setting that is
     * easy to get wrong and produces a connection that simply hangs.
     */
    secure: readBool('SMTP_SECURE', null) ?? readBool('MAIL_SECURE', null) ??
      (readInt('SMTP_PORT', null) ?? readInt('MAIL_PORT', 587)) === 465,
    /*
     * Falls back to the sender address, because authenticating as the account
     * you send from is the ordinary case and omitting SMTP_USER is an easy
     * mistake with an ugly failure: nodemailer is handed no credentials at all,
     * the relay refuses, and the mail service reports "not sent" without ever
     * saying why.
     */
    user: read('SMTP_USER') || read('MAIL_USER') || read('SMTP_FROM_EMAIL'),
    password: read('SMTP_PASS') || read('MAIL_PASSWORD'),
    // SMTP_* wins here too, so the precedence is the same for every field.
    from: read('SMTP_FROM_EMAIL')
      ? `${read('SMTP_FROM_NAME', { fallback: 'VedantHR' })} <${read('SMTP_FROM_EMAIL')}>`
      : read('MAIL_FROM', { fallback: 'VedantHR <no-reply@vedanthr.local>' }),

    /*
     * Brevo's HTTP API, used in preference to SMTP whenever a key is present.
     *
     * Some hosts - Render's free instances among them - refuse outbound
     * connections on the SMTP ports, so perfectly good credentials time out
     * before the relay is ever reached. This sends over HTTPS instead, which
     * nothing blocks. SMTP stays the default, so local development and
     * self-hosted deployments are unchanged.
     */
    brevoKey: read('BREVO_API_KEY'),

    /** The sender Brevo shows, split because its API wants the parts apart. */
    fromEmail: read('SMTP_FROM_EMAIL') || read('MAIL_FROM_EMAIL'),
    fromName: read('SMTP_FROM_NAME', { fallback: 'VedantHR' }),
  },

  /**
   * Off-box image storage for selfies and profile photos.
   *
   * Unset means images are written to the server's own disk, which is correct
   * for a development machine and wrong for any host that recycles containers.
   * CLOUDINARY_URL carries all three values and the SDK reads it directly;
   * the separate names are accepted for environments that prefer them.
   */
  cloudinary: {
    url: read('CLOUDINARY_URL'),
    cloudName: read('CLOUDINARY_CLOUD_NAME'),
    apiKey: read('CLOUDINARY_API_KEY'),
    apiSecret: read('CLOUDINARY_API_SECRET'),
  },

  /**
   * Reverse geocoding for the field location trail.
   *
   * Unset means the feature is simply off: trails keep their coordinates and
   * show no addresses, exactly as before. The URL is a template so any
   * Nominatim-compatible provider works without a code change.
   *
   *   LocationIQ  https://us1.locationiq.com/v1/reverse?key={key}&lat={lat}&lon={lon}&format=json
   *   Nominatim   https://nominatim.openstreetmap.org/reverse?lat={lat}&lon={lon}&format=json
   *
   * Read the provider's usage policy before pointing this at them - OSM's
   * public Nominatim forbids bulk use and will block an app that ignores it.
   */
  geocoding: {
    url: read('GEOCODING_URL', { fallback: '' }),
    key: read('GEOCODING_KEY', { fallback: '' }),
    timeoutMs: Number(read('GEOCODING_TIMEOUT_MS', { fallback: '8000' })),
  },

  cron: {
    enabled: readBool('CRON_ENABLED', true),
    timezone: read('CRON_TIMEZONE', { fallback: 'Asia/Kolkata' }),
    birthdaySchedule: read('CRON_BIRTHDAY', { fallback: '0 9 * * *' }),
    /// Marks employees who never punched in as ABSENT for the previous day.
    autoAbsentSchedule: read('CRON_AUTO_ABSENT', { fallback: '30 0 * * *' }),
    leaveAccrualSchedule: read('CRON_LEAVE_ACCRUAL', { fallback: '0 1 1 * *' }),
    noticePublishSchedule: read('CRON_NOTICE_PUBLISH', { fallback: '*/10 * * * *' }),
    // Location history is the most sensitive thing stored, so it is aged out
    // nightly rather than kept until somebody remembers to prune it.
    trackingPurgeSchedule: read('CRON_TRACKING_PURGE', { fallback: '15 2 * * *' }),
  },

  upload: {
    dir: read('UPLOAD_DIR', { fallback: 'uploads' }),
    maxFileSizeMb: readInt('UPLOAD_MAX_FILE_SIZE_MB', 10),
    /// CVs are their own limit: the endpoint is public, so it stays tighter.
    maxResumeSizeMb: readInt('UPLOAD_MAX_RESUME_SIZE_MB', 5),
    /// Punch selfies are compressed on the device before upload.
    maxSelfieSizeMb: readInt('UPLOAD_MAX_SELFIE_SIZE_MB', 3),
    /// Profile photos, likewise resized on the device before upload.
    maxAvatarSizeMb: readInt('UPLOAD_MAX_AVATAR_SIZE_MB', 3),
  },

  logLevel: read('LOG_LEVEL', { fallback: isProduction ? 'info' : 'debug' }),
};

if (isProduction) {
  if (env.jwt.accessSecret === DEV_ACCESS_SECRET || env.jwt.refreshSecret === DEV_REFRESH_SECRET) {
    throw new Error('Refusing to start in production with the default development JWT secrets.');
  }
  if (env.jwt.accessSecret === env.jwt.refreshSecret) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different values.');
  }
}

module.exports = env;
