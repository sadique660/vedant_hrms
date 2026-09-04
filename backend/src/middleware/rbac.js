'use strict';

const ApiError = require('../utils/ApiError');
const { ROLES, ROLE_RANK } = require('../config/constants');

/** Route guard: allow only the listed roles. */
function authorize(...allowedRoles) {
  const allowed = allowedRoles.flat();
  return function guard(req, _res, next) {
    if (!req.user) return next(ApiError.unauthorized());
    if (!allowed.includes(req.user.role)) {
      return next(
        ApiError.forbidden(
          `This action requires one of: ${allowed.join(', ')}. Your role is ${req.user.role}.`
        )
      );
    }
    return next();
  };
}

/** Allow the given role and anything above it in the hierarchy. */
function atLeast(minimumRole) {
  return function guard(req, _res, next) {
    if (!req.user) return next(ApiError.unauthorized());
    if (ROLE_RANK[req.user.role] < ROLE_RANK[minimumRole]) {
      return next(ApiError.forbidden(`This action requires at least the ${minimumRole} role`));
    }
    return next();
  };
}

const isAdmin = (user) => user && (user.role === ROLES.SUPER_ADMIN || user.role === ROLES.HR_ADMIN);

/**
 * Employees may only read their own record; admins may read anyone's.
 * `paramName` is the route param holding the target employee id.
 */
function selfOrAdmin(paramName = 'id') {
  return function guard(req, _res, next) {
    if (!req.user) return next(ApiError.unauthorized());
    if (isAdmin(req.user)) return next();

    const targetId = req.params[paramName];
    if (targetId === 'me' || targetId === req.user.employeeId) return next();

    return next(ApiError.forbidden('You can only access your own records'));
  };
}

const adminOnly = authorize(ROLES.SUPER_ADMIN, ROLES.HR_ADMIN);
const superAdminOnly = authorize(ROLES.SUPER_ADMIN);

module.exports = { authorize, atLeast, selfOrAdmin, isAdmin, adminOnly, superAdminOnly };
