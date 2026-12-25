// tva
/*
 * names.js -- the names people give their schedules, crawls, API keys and
 * webhooks: any text on one line. Every place that shows one escapes it.
 *
 * Tests: test/names.test.js
 */

const MAX_NAME_LENGTH = 128;
// Control characters, and the two separators that end a line in Unicode
const NOT_ONE_LINE_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

export const NAME_ERROR = `Field 'name' must be 1 to ${MAX_NAME_LENGTH} characters on one line`;

/** @param {unknown} value */
export function isName(value) {
  return typeof value === 'string' && value.trim() !== ''
    && [...value].length <= MAX_NAME_LENGTH && !NOT_ONE_LINE_RE.test(value);
}

/**
 * A name for the logs, which take only a fixed set of characters (log.js).
 *
 * @param {string|null|undefined} name
 */
export function nameForLog(name) {
  return name?.replace(/[^a-zA-Z0-9 _.:-]/g, '_') ?? null;
}
