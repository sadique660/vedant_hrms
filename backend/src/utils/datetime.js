'use strict';

const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const customParseFormat = require('dayjs/plugin/customParseFormat');
const isSameOrBefore = require('dayjs/plugin/isSameOrBefore');
const isSameOrAfter = require('dayjs/plugin/isSameOrAfter');

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(customParseFormat);
dayjs.extend(isSameOrBefore);
dayjs.extend(isSameOrAfter);

const DEFAULT_TZ = process.env.CRON_TIMEZONE || 'Asia/Kolkata';

/**
 * Prisma `@db.Date` columns round-trip as UTC midnight. Every date we write
 * must therefore be normalised, or "2026-07-27 18:30 IST" lands on the 27th in
 * one query and the 28th in another.
 */
function toDateOnly(value, tz = DEFAULT_TZ) {
  const d = value ? dayjs(value) : dayjs();
  const local = value instanceof Date || typeof value === 'string' ? dayjs.tz(d.format('YYYY-MM-DD'), tz) : d.tz(tz);
  return new Date(`${local.format('YYYY-MM-DD')}T00:00:00.000Z`);
}

/** Today's calendar date in the office timezone, as a UTC-midnight Date. */
function today(tz = DEFAULT_TZ) {
  return new Date(`${dayjs().tz(tz).format('YYYY-MM-DD')}T00:00:00.000Z`);
}

function startOfMonth(year, month) {
  return new Date(Date.UTC(year, month - 1, 1));
}

function endOfMonth(year, month) {
  // Day 0 of the next month is the last day of this one.
  return new Date(Date.UTC(year, month, 0));
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Inclusive list of UTC-midnight dates between two dates. */
function eachDateBetween(start, end) {
  const dates = [];
  const cursor = new Date(start);
  const last = new Date(end);
  while (cursor <= last) {
    dates.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

/** 0 = Sunday .. 6 = Saturday, read in UTC to match toDateOnly's normalisation. */
function dayOfWeek(date) {
  return new Date(date).getUTCDay();
}

/** Combines a UTC-midnight date with an "HH:mm" wall-clock time in `tz`. */
function combineDateAndTime(date, time, tz = DEFAULT_TZ) {
  const datePart = dayjs(date).utc().format('YYYY-MM-DD');
  return dayjs.tz(`${datePart} ${time}`, 'YYYY-MM-DD HH:mm', tz).toDate();
}

function minutesBetween(from, to) {
  return Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000));
}

function formatMinutesAsHours(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

/**
 * Age or tenure in whole years. Used for "length of service" buckets and for
 * leave types gated on minimum service.
 */
function yearsSince(date, reference = new Date()) {
  return dayjs(reference).diff(dayjs(date), 'year');
}

function monthsSince(date, reference = new Date()) {
  return dayjs(reference).diff(dayjs(date), 'month');
}

/** True when `date` falls on the same month/day as today, ignoring the year. */
function isSameMonthDay(date, reference = new Date()) {
  const a = dayjs(date).utc();
  const b = dayjs(reference).utc();
  return a.month() === b.month() && a.date() === b.date();
}

module.exports = {
  dayjs,
  DEFAULT_TZ,
  toDateOnly,
  today,
  startOfMonth,
  endOfMonth,
  daysInMonth,
  eachDateBetween,
  dayOfWeek,
  combineDateAndTime,
  minutesBetween,
  formatMinutesAsHours,
  yearsSince,
  monthsSince,
  isSameMonthDay,
};
