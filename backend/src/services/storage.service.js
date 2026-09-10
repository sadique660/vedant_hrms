'use strict';

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');
const logger = require('../utils/logger');
const cloud = require('./cloudinary.service');

/**
 * Local disk storage for uploaded files.
 *
 * Paths are stored in the database as site-relative (`/uploads/resumes/x.pdf`)
 * and only turned into absolute URLs when they leave the API. Storing the full
 * URL would strand every existing link the day `APP_URL` changes — moving to a
 * real domain, or to S3.
 */

const UPLOAD_ROOT = path.resolve(__dirname, '..', '..', env.upload.dir);
const RESUME_DIR = path.join(UPLOAD_ROOT, 'resumes');
const RESUME_PREFIX = '/uploads/resumes/';
/**
 * Punch selfies, alongside the profile photos under src/.
 *
 * Unlike a profile photo these accumulate: one or two per employee per working
 * day, kept as the evidence behind an attendance record. Nothing prunes them
 * yet - see the note on retention in the README.
 */
const SELFIE_DIR = path.resolve(__dirname, '..', 'images', 'daily_selfies');
const SELFIE_PREFIX = '/images/daily_selfies/';

/** Where punch selfies used to live; existing attendance rows still point here. */
const LEGACY_SELFIE_DIR = path.join(UPLOAD_ROOT, 'selfies');
const LEGACY_SELFIE_PREFIX = '/uploads/selfies/';

/**
 * Profile photos live under src/, unlike the other uploads.
 *
 * The URL mirrors the folder exactly, so a file on disk and the link that
 * serves it are the same string and neither has to be guessed from the other.
 */
const AVATAR_DIR = path.resolve(__dirname, '..', 'images', 'Display_Photo');
const AVATAR_PREFIX = '/images/Display_Photo/';

/**
 * Where profile photos used to live.
 *
 * Photos already uploaded have this path recorded against the employee, and
 * those rows are not rewritten by moving the folder - so the old location stays
 * readable and deletable rather than leaving people with a broken avatar and an
 * orphaned file nothing points at.
 */
const LEGACY_AVATAR_DIR = path.join(UPLOAD_ROOT, 'avatars');
const LEGACY_AVATAR_PREFIX = '/uploads/avatars/';

/** Keeps a human-readable stem without letting the uploader dictate the path. */
function slugify(value, fallback = 'candidate') {
  const slug = String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || fallback;
}

/**
 * Writes a CV and returns its site-relative path.
 *
 * The stored name is `<slug>-<random>.<ext>`: the slug is only there so HR can
 * tell a folder of downloads apart, and the random suffix is what actually
 * makes the name unique and unguessable. `originalName` never reaches the
 * filesystem — a name like `../../.env` would otherwise escape the directory.
 */
async function saveResume(file, { firstName, lastName } = {}) {
  const extension = path.extname(file.originalname || '').toLowerCase();
  const stem = slugify(`${firstName || ''}-${lastName || ''}`);
  const filename = `${stem}-${crypto.randomBytes(8).toString('hex')}${extension}`;

  await fs.mkdir(RESUME_DIR, { recursive: true });
  await fs.writeFile(path.join(RESUME_DIR, filename), file.buffer);

  return `${RESUME_PREFIX}${filename}`;
}

/**
 * Writes a punch selfie and returns its site-relative path.
 *
 * Named after the employee and the punch so a folder of them is navigable,
 * with a random suffix so one punch cannot overwrite another and the URL
 * cannot be guessed from an employee code.
 */
async function saveSelfie(file, { employeeCode, punchType } = {}) {
  const extension = path.extname(file.originalname || '').toLowerCase() || '.jpg';
  const stem = slugify(`${employeeCode || 'punch'}-${punchType || 'in'}`, 'punch');
  const filename = `${stem}-${crypto.randomBytes(6).toString('hex')}${extension}`;

  /*
   * Off-box when it is configured, disk when it is not.
   *
   * Not a fallback on failure - a failed upload throws, because a punch whose
   * photograph silently went nowhere is worse than a punch that was refused.
   * This is a choice made once at boot, so a developer with no credentials
   * keeps working exactly as before.
   */
  if (cloud.isConfigured()) {
    return cloud.upload(file.buffer, {
      folder: 'vedanthr/daily_selfies',
      publicId: path.parse(filename).name,
    });
  }

  await fs.mkdir(SELFIE_DIR, { recursive: true });
  await fs.writeFile(path.join(SELFIE_DIR, filename), file.buffer);

  return `${SELFIE_PREFIX}${filename}`;
}

/**
 * Writes a profile photo and returns its site-relative path.
 *
 * The random suffix matters more here than elsewhere: a predictable name like
 * "vh-2023-0002.jpg" would let anyone who knows an employee code fetch that
 * person's photo straight off the uploads directory, which is served without
 * authentication.
 */
async function saveAvatar(file, { employeeCode } = {}) {
  const extension = path.extname(file.originalname || '').toLowerCase() || '.jpg';
  const stem = slugify(employeeCode, 'employee');
  const filename = `${stem}-${crypto.randomBytes(8).toString('hex')}${extension}`;

  if (cloud.isConfigured()) {
    return cloud.upload(file.buffer, {
      folder: 'vedanthr/display_photos',
      publicId: path.parse(filename).name,
    });
  }

  await fs.mkdir(AVATAR_DIR, { recursive: true });
  await fs.writeFile(path.join(AVATAR_DIR, filename), file.buffer);

  return `${AVATAR_PREFIX}${filename}`;
}

/**
 * Removes a previously stored upload. Never throws — this is called on the
 * failure path, where a second error would mask the first.
 */
async function removeUpload(relativePath) {
  if (cloud.isCloudinary(relativePath)) {
    await cloud.destroy(relativePath);
    return;
  }

  const dir = !relativePath
    ? null
    : relativePath.startsWith(RESUME_PREFIX)
      ? RESUME_DIR
      : relativePath.startsWith(SELFIE_PREFIX)
        ? SELFIE_DIR
        : relativePath.startsWith(AVATAR_PREFIX)
          ? AVATAR_DIR
          : // Files written before the folders moved are still cleaned up.
            relativePath.startsWith(LEGACY_AVATAR_PREFIX)
            ? LEGACY_AVATAR_DIR
            : relativePath.startsWith(LEGACY_SELFIE_PREFIX)
              ? LEGACY_SELFIE_DIR
              : null;
  if (!dir) return;

  const filename = path.basename(relativePath);
  try {
    await fs.unlink(path.join(dir, filename));
  } catch (error) {
    if (error.code !== 'ENOENT') {
      logger.warn(`Could not remove upload ${relativePath}: ${error.message}`);
    }
  }
}

/**
 * Site-relative paths become absolute on the way out; external links pass
 * through untouched.
 *
 * The host comes from the request that asked for it, not from APP_URL. A phone
 * reaches this API on the LAN address, and handing it back a
 * "http://localhost:5000/..." link produces a photo it can never load, because
 * localhost on a phone is the phone. APP_URL stays as the fallback for callers
 * with no request to hand, such as email templates.
 */
function toPublicUrl(stored, req) {
  if (!stored) return null;

  /*
   * Signed on every read, never stored. A signed URL expires, so persisting one
   * would hand out links that work today and 404 next week - and the row would
   * look corrupted rather than merely stale.
   */
  if (cloud.isCloudinary(stored)) return cloud.signedUrl(stored);

  if (/^https?:\/\//i.test(stored)) return stored;

  const host = req && typeof req.get === 'function' ? req.get('host') : null;
  const origin = host ? `${req.protocol}://${host}` : env.appUrl.replace(/\/$/, '');

  return `${origin}${stored}`;
}

/**
 * Renders a stored media value for a client, or null.
 *
 * The short name is deliberate: this has to be applied at every point that
 * emits a photoUrl or a selfieUrl, and something verbose invites being left
 * out. Stored values are markers or disk paths, never URLs a browser can use,
 * so anything skipping this reaches the client unusable.
 */
function mediaUrl(stored, req) {
  return toPublicUrl(stored, req);
}

module.exports = {
  mediaUrl,
  saveResume,
  saveSelfie,
  saveAvatar,
  removeUpload,
  toPublicUrl,
  RESUME_DIR,
  RESUME_PREFIX,
  SELFIE_DIR,
  SELFIE_PREFIX,
  AVATAR_DIR,
  AVATAR_PREFIX,
  LEGACY_AVATAR_DIR,
  LEGACY_AVATAR_PREFIX,
  LEGACY_SELFIE_DIR,
  LEGACY_SELFIE_PREFIX,
};
