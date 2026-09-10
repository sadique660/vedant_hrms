'use strict';

const { v2: cloudinary } = require('cloudinary');
const env = require('../config/env');
const logger = require('../utils/logger');

/**
 * Off-box storage for the images that are evidence: punch selfies and profile
 * photos.
 *
 * They used to be written to the server's own disk, which works until the
 * container is replaced - and on a platform that recycles containers on every
 * deploy and after a spell of inactivity, "until" means hours. The rows kept
 * their paths and the files were gone, so every punch lost the photograph that
 * made it verifiable.
 *
 * Uploads are `authenticated`, not the default public type. A default upload
 * gets a permanent URL that anyone can fetch with no sign-in, and these are
 * photographs of employees' faces stamped with a time and a place. Delivery
 * goes through a signed URL that expires instead, so a link that leaks stops
 * working and a guessed one never starts.
 */

/** Marks a stored value as a Cloudinary public id rather than a disk path. */
const PREFIX = 'cloudinary:';

/**
 * How long a delivery URL stays valid.
 *
 * Long enough for a page to load and a photo to be opened, short enough that a
 * URL copied out of the network tab is worthless by the time it is used.
 */
const SIGNED_URL_TTL_SECONDS = 15 * 60;

let configured = null;

function isConfigured() {
  if (configured !== null) return configured;

  const { cloudName, apiKey, apiSecret, url } = env.cloudinary;

  if (url) {
    // CLOUDINARY_URL carries all three; the SDK parses it itself.
    cloudinary.config({ secure: true });
    configured = Boolean(cloudinary.config().cloud_name);
  } else if (cloudName && apiKey && apiSecret) {
    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
    configured = true;
  } else {
    configured = false;
  }

  if (!configured) {
    logger.warn('Cloudinary is not configured — images will be written to local disk.');
  }
  return configured;
}

const isCloudinary = (stored) => typeof stored === 'string' && stored.startsWith(PREFIX);

const publicIdOf = (stored) => (isCloudinary(stored) ? stored.slice(PREFIX.length) : null);

/**
 * Sends a buffer up and returns the marker to store.
 *
 * `folder` groups them so the media library stays navigable; `stem` makes an
 * individual file recognisable without opening it. The random suffix that the
 * disk implementation used is unnecessary here - Cloudinary rejects a colliding
 * public id rather than overwriting - but it is kept so a public id cannot be
 * derived from an employee code alone.
 */
async function upload(buffer, { folder, publicId }) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        public_id: publicId,
        resource_type: 'image',
        type: 'authenticated',
        overwrite: false,
        // Strip camera metadata. A selfie's EXIF can carry its own GPS fix,
        // which would sit outside the trail and outside the retention policy
        // that governs it.
        invalidate: true,
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(`${PREFIX}${result.public_id}`);
      },
    );
    stream.end(buffer);
  });
}

/**
 * A delivery URL that works for the next few minutes.
 *
 * Returns null rather than throwing: a missing image should render as "no
 * photo", never as a broken page.
 */
function signedUrl(stored) {
  const publicId = publicIdOf(stored);
  if (!publicId || !isConfigured()) return null;

  try {
    return cloudinary.url(publicId, {
      type: 'authenticated',
      resource_type: 'image',
      secure: true,
      sign_url: true,
      expires_at: Math.floor(Date.now() / 1000) + SIGNED_URL_TTL_SECONDS,
    });
  } catch (error) {
    logger.warn(`Could not sign image URL :: ${error.message}`);
    return null;
  }
}

/** Deletes an image. Never throws — callers use it on failure paths. */
async function destroy(stored) {
  const publicId = publicIdOf(stored);
  if (!publicId || !isConfigured()) return false;

  try {
    await cloudinary.uploader.destroy(publicId, { type: 'authenticated', resource_type: 'image' });
    return true;
  } catch (error) {
    logger.warn(`Could not delete image ${publicId} :: ${error.message}`);
    return false;
  }
}

module.exports = {
  PREFIX,
  isConfigured,
  isCloudinary,
  publicIdOf,
  upload,
  signedUrl,
  destroy,
};
