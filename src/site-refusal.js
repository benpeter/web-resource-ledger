// tva
/*
 * site-refusal.js -- did a site refuse WRL, and how long does it want to be left
 * alone (phase 0292, spec section 3.6)?
 *
 * A failed capture keeps only the message categorizeError() made for people, so
 * the refusals are recognised by that message. The test feeds the real errors
 * through categorizeError(), so a changed message fails there.
 *
 * Tests: test/site-refusal.test.js
 */

/** The statuses a site refuses a capture with. */
export const REFUSED_STATUS = new Set([401, 403, 429, 503]);
const ANSWERED = /^The site (?:answered HTTP |refused WRL's browser \(HTTP )(\d{3})/;
const NO_ANSWER = /^The site (did not respond|refused the connection)|^The site's address could not be found|^Could not resolve hostname/;
const BOT_CHECK = / (bot check|block page) instead of the page/;
const SLOW_DOWN_SECONDS = 10 * 60;
const MAX_SLOW_DOWN_SECONDS = 60 * 60;

/**
 * The HTTP status a site answered with, also when the capture failed.
 *
 * @param {{ httpStatus: number|null, error: string|null }} page
 * @returns {number|null}
 */
export function answeredStatus({ httpStatus, error }) {
  return httpStatus ?? (Number(ANSWERED.exec(error ?? '')?.[1]) || null);
}

/**
 * Whether the site refused the page: HTTP 401, 403, 429 or 503, a bot check, or
 * no answer.
 *
 * @param {{ httpStatus: number|null, error: string|null }} page
 * @returns {boolean}
 */
export function isRefusal(page) {
  return REFUSED_STATUS.has(answeredStatus(page)) || NO_ANSWER.test(page.error ?? '') || BOT_CHECK.test(page.error ?? '');
}

/**
 * How long WRL slows down after HTTP 429 or 503.
 *
 * @param {string|null|undefined} retryAfter  The Retry-After header: seconds or a date
 * @param {Date} now
 * @returns {number}  Seconds: what the site asks for, up to an hour, or 10 minutes
 */
export function slowDownSeconds(retryAfter, now) {
  const value = retryAfter?.trim() ?? '';
  const seconds = /^\d+$/.test(value) ? Number(value) : (Date.parse(value) - now.getTime()) / 1000;
  return seconds > 0 ? Math.min(MAX_SLOW_DOWN_SECONDS, Math.ceil(seconds)) : SLOW_DOWN_SECONDS;
}
