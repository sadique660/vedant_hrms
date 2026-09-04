'use strict';

const { z } = require('zod');

const email = z
  .string({ required_error: 'Email is required' })
  .trim()
  .toLowerCase()
  .email('Enter a valid email address')
  .max(191);

const strongPassword = z
  .string({ required_error: 'Password is required' })
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[a-z]/, 'Password must contain a lowercase letter')
  .regex(/[A-Z]/, 'Password must contain an uppercase letter')
  .regex(/\d/, 'Password must contain a number');

/** Device fingerprint sent by the mobile app; all fields optional on web. */
const deviceInfo = z
  .object({
    deviceId: z.string().max(191).optional(),
    deviceModel: z.string().max(160).optional(),
    platform: z.string().max(40).optional(),
    osVersion: z.string().max(80).optional(),
    appVersion: z.string().max(40).optional(),
  })
  .optional();

const loginSchema = z.object({
  email,
  // Not strongPassword: an existing password predating the policy must still
  // be able to sign in (and then be forced to change it).
  password: z.string({ required_error: 'Password is required' }).min(1, 'Password is required'),
  rememberMe: z.boolean().optional().default(false),
  device: deviceInfo,
});

const refreshSchema = z.object({
  // Falls back to the httpOnly cookie when absent.
  refreshToken: z.string().min(10).optional(),
});

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: strongPassword,
    confirmPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'New password and confirmation do not match',
    path: ['confirmPassword'],
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must be different from the current one',
    path: ['newPassword'],
  });

const forgotPasswordSchema = z.object({ email });

const resetPasswordSchema = z
  .object({
    token: z.string().min(10, 'Reset token is required'),
    newPassword: strongPassword,
    confirmPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

module.exports = {
  loginSchema,
  refreshSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  strongPassword,
};
