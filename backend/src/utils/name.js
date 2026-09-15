'use strict';

/**
 * An employee's name, as it should read everywhere.
 *
 * It existed as `${firstName} ${lastName}` written out by hand in two dozen
 * places, so a middle name could be recorded and then appeared nowhere at all —
 * saved correctly and invisible, which reads as the field being broken.
 *
 * One function instead, because the next time the rule changes — a preferred
 * name, a title — twenty-five copies will not all be found.
 *
 * Blank parts are dropped rather than left as double spaces, and a missing
 * employee gives an empty string instead of "undefined undefined".
 */
function fullName(employee) {
  if (!employee) return '';

  return [employee.firstName, employee.middleName, employee.lastName]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(' ');
}

module.exports = { fullName };
