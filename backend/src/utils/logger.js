'use strict';

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

const COLORS = {
  error: '\x1b[31m',
  warn: '\x1b[33m',
  info: '\x1b[36m',
  debug: '\x1b[90m',
  reset: '\x1b[0m',
};

// Read the level directly from process.env rather than ../config/env, because
// config/env requires this module — going through it would be a cycle.
const configuredLevel = (process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug')).toLowerCase();
const threshold = LEVELS[configuredLevel] ?? LEVELS.info;
const useColor = process.stdout.isTTY && process.env.NO_COLOR === undefined;

function write(level, args) {
  if (LEVELS[level] > threshold) return;

  const timestamp = new Date().toISOString();
  const label = level.toUpperCase().padEnd(5);
  const prefix = useColor
    ? `${COLORS[level]}${timestamp} ${label}${COLORS.reset}`
    : `${timestamp} ${label}`;

  const stream = level === 'error' ? console.error : console.log;
  stream(prefix, ...args);
}

module.exports = {
  error: (...args) => write('error', args),
  warn: (...args) => write('warn', args),
  info: (...args) => write('info', args),
  debug: (...args) => write('debug', args),
};
