// tva
/*
 * reuse.js -- a capture call that returns a capture of the last hour instead of
 * making a new one (phase 0339): `reuseWithin` in POST /v1/captures,
 * `reuse_within` in the MCP tool capture_url. Off unless the call asks for it.
 *
 * Tests: test/reuse-capture.test.js
 */

import { addCaseItems, findRecentCapture } from './db.js';
import { checkUrlForm } from './url-validation.js';
import { DEFAULT_VIEWPORT } from './viewport.js';

export const MAX_REUSE_SECONDS = 3600;

/** @returns {{ ok: true, seconds: number|null } | { ok: false, detail: string }} */
export function parseReuseWithin(value) {
  if (value === undefined || value === null) return { ok: true, seconds: null };
  if (!Number.isInteger(value) || value < 1 || value > MAX_REUSE_SECONDS) {
    return { ok: false, detail: `Field 'reuseWithin' must be a whole number of seconds from 1 to ${MAX_REUSE_SECONDS}` };
  }
  return { ok: true, seconds: value };
}

/**
 * The capture to return for a call, or null when a new one is needed. It goes
 * into the case of the call.
 *
 * @param {object} env
 * @param {string} tenantId
 * @param {string} url  as the caller sent it
 * @param {{ seconds: number|null, viewport?: { width: number, height: number }, qualified?: boolean|null, caseId?: string|null }} wanted
 * @returns {Promise<object|null>} the record
 */
export async function reuseCapture(env, tenantId, url, { seconds, viewport = DEFAULT_VIEWPORT, qualified, caseId }) {
  if (!seconds) return null;
  const form = checkUrlForm(url);
  if (!form.ok) return null; // the check of a new capture says what is wrong
  const since = new Date(Date.now() - seconds * 1000).toISOString();
  const record = await findRecentCapture(env.DB, tenantId, form.url, { since, viewport, qualified: qualified === true });
  if (record && caseId) await addCaseItems(env.DB, tenantId, caseId, [record.captureId]);
  return record;
}
