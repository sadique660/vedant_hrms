'use strict';

const multer = require('multer');
const path = require('path');
const ApiError = require('../utils/ApiError');
const env = require('../config/env');

/**
 * File uploads.
 *
 * Everything is held in memory and only written to disk once the surrounding
 * request has passed validation — see `storage.service.js`. Writing first would
 * leave an orphaned file behind every rejected form, and the CV endpoint is
 * unauthenticated, so anyone could fill the disk with failed submissions.
 */

/**
 * Extension AND mime type must both be on the list.
 *
 * Neither alone is enough: the extension is chosen by the uploader, and the
 * mime type is whatever their browser guessed. Requiring the pair means a
 * `.pdf` announced as `text/html` is refused.
 */
const RESUME_TYPES = {
  '.pdf': ['application/pdf'],
  '.doc': ['application/msword'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.rtf': ['application/rtf', 'text/rtf'],
};

const RESUME_EXTENSIONS = Object.keys(RESUME_TYPES);

function resumeFilter(_req, file, callback) {
  const extension = path.extname(file.originalname || '').toLowerCase();
  const allowedMimes = RESUME_TYPES[extension];

  if (!allowedMimes) {
    return callback(
      ApiError.badRequest(
        `${extension || 'That file type'} isn't accepted. Upload a ${RESUME_EXTENSIONS.join(', ')} file.`
      )
    );
  }

  if (!allowedMimes.includes(file.mimetype)) {
    return callback(
      ApiError.badRequest(
        `That file says it is ${file.mimetype}, which doesn't match its ${extension} extension.`
      )
    );
  }

  return callback(null, true);
}

const resumeUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: resumeFilter,
  limits: {
    fileSize: env.upload.maxResumeSizeMb * 1024 * 1024,
    files: 1,
    // Text fields are the application form itself; the cover letter is the long one.
    fieldSize: 64 * 1024,
  },
}).single('resume');

/**
 * Wraps multer so its own errors arrive as ApiError.
 *
 * Multer rejects with a `MulterError` rather than anything the error handler
 * recognises, which would surface a size overrun as an opaque 500.
 */
function uploadResume(req, res, next) {
  resumeUpload(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return next(
          ApiError.badRequest(
            `Your CV is larger than ${env.upload.maxResumeSizeMb} MB. Compress it or upload a PDF.`
          )
        );
      }
      if (error.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(ApiError.badRequest('Attach a single file under the field name "resume".'));
      }
      return next(ApiError.badRequest(`Upload failed: ${error.message}`));
    }
    return next(error);
  });
}

/* --- Images: punch selfies and profile photos ------------------------------- */

/**
 * Shared by both image uploads. Photos only, and small: the mobile app resizes
 * before uploading, so anything large arriving here is either a mistake or an
 * attempt to fill the disk one request at a time.
 *
 * The message names no particular feature, because the same filter guards a
 * punch selfie and a profile picture.
 */
const IMAGE_TYPES = {
  ".jpg": ["image/jpeg"],
  ".jpeg": ["image/jpeg"],
  ".png": ["image/png"],
  ".webp": ["image/webp"],
};

function imageFilter(_req, file, callback) {
  const extension = path.extname(file.originalname || "").toLowerCase();
  const allowed = IMAGE_TYPES[extension];
  if (!allowed) {
    return callback(
      ApiError.badRequest('That file is not an image. Upload a JPG, PNG or WEBP.')
    );
  }
  if (!allowed.includes(file.mimetype)) {
    return callback(
      ApiError.badRequest(
        `That file says it is ${file.mimetype}, which does not match its ${extension} extension.`
      )
    );
  }
  return callback(null, true);
}

const selfieUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: imageFilter,
  limits: { fileSize: env.upload.maxSelfieSizeMb * 1024 * 1024, files: 1 },
}).single("selfie");

function uploadSelfie(req, res, next) {
  selfieUpload(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return next(
          ApiError.badRequest(
            `That photo is larger than ${env.upload.maxSelfieSizeMb} MB.`
          )
        );
      }
      return next(ApiError.badRequest(`Upload failed: ${error.message}`));
    }
    return next(error);
  });
}

/* --- Profile photos -------------------------------------------------------- */

/**
 * A profile photo. Shares the selfie rules - the same image types, the same
 * extension-and-mime pairing - because the risk is identical: an unvalidated
 * upload served back from a public directory.
 */
const avatarUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: imageFilter,
  limits: { fileSize: env.upload.maxAvatarSizeMb * 1024 * 1024, files: 1 },
}).single('photo');

function uploadAvatar(req, res, next) {
  avatarUpload(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return next(
          ApiError.badRequest(
            `That photo is larger than ${env.upload.maxAvatarSizeMb} MB.`
          )
        );
      }
      if (error.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(ApiError.badRequest('Attach a single image under the field name "photo".'));
      }
      return next(ApiError.badRequest(`Upload failed: ${error.message}`));
    }
    return next(error);
  });
}

module.exports = { uploadResume, RESUME_EXTENSIONS, uploadSelfie, uploadAvatar };
