'use strict';

const { ZodError } = require('zod');
const ApiError = require('../utils/ApiError');

/**
 * Validates and REPLACES req.body/query/params with the parsed result, so
 * handlers receive coerced, stripped values rather than raw strings.
 *
 * Usage: validate({ body: createEmployeeSchema, query: listQuerySchema })
 */
function validate(schemas) {
  return function middleware(req, _res, next) {
    try {
      for (const source of ['body', 'query', 'params']) {
        const schema = schemas[source];
        if (!schema) continue;

        const parsed = schema.parse(req[source]);

        // Express 5 makes req.query a getter, so assigning to it throws.
        // Defining the property directly works on both Express 4 and 5.
        Object.defineProperty(req, source, {
          value: parsed,
          writable: true,
          configurable: true,
          enumerable: true,
        });
      }
      return next();
    } catch (error) {
      if (error instanceof ZodError) {
        const details = error.errors.map((issue) => ({
          field: issue.path.join('.') || '(root)',
          message: issue.message,
          code: issue.code,
        }));
        return next(ApiError.badRequest('Validation failed', { code: 'VALIDATION_ERROR', details }));
      }
      return next(error);
    }
  };
}

module.exports = validate;
