// tva
/*
 * change-watches.js -- the settings for change notifications (phase 0310).
 *
 * The code calls such a setting a watch. It belongs to a schedule, a site (host) or
 * a page (URL) and says which changes are reported. For one capture the most specific
 * watch applies. src/change-notifications.js uses it to report a change.
 *
 * Tests: test/change-notifications.test.js
 */

import { jsonResponse, problemResponse } from './responses.js';
import { checkUrlForm } from './url-validation.js';
import { parseHost } from './host.js';
import { deleteWatchStatements } from './db.js';
import { log } from './log.js';
import { verifyAuth, readBodyCapped } from './sites.js';

/** Settings one account can have. A list answer holds all of them. */
export const MAX_WATCHES = 5000;
const MAX_MIN_WORDS = 10_000;
const MAX_SELECTORS = 10;
const MAX_SELECTOR_CHARS = 200;
const MAX_BODY_BYTES = 16 * 1024;
const FIELDS = ['minWords', 'ignoreNumbers', 'ignoreSelectors', 'muted'];

/** An HTMLRewriter that removes the elements the selectors match. Throws on a selector it doesn't support. */
export function selectorRemover(selectors) {
  return selectors.reduce((rewriter, selector) => rewriter.on(selector, { element(el) { el.remove(); } }), new HTMLRewriter());
}

function isSupported(selector) {
  try {
    selectorRemover([selector]);
    return true;
  } catch {
    // HTMLRewriter supports only a part of CSS, and throws a parser error for the rest
    return false;
  }
}

/**
 * Checks the fields of a watch. Those the body leaves out are left out here too.
 *
 * @param {unknown} body
 * @param {string} scope
 * @param {string} [prefix]  Goes before the field names in error messages
 * @returns {{ ok: true, fields: object } | { ok: false, status: 400, detail: string }}
 */
export function validateWatch(body, scope, prefix = '') {
  const fail = (detail) => ({ ok: false, status: 400, detail });
  const unknown = Object.keys(body).filter((field) => !FIELDS.includes(field));
  if (unknown.length > 0) {
    return fail(`Unknown field(s): ${unknown.map((field) => `'${prefix}${field}'`).join(', ')}. Allowed fields: ${FIELDS.join(', ')}`);
  }
  const { minWords, ignoreNumbers, ignoreSelectors, muted } = body;
  if (minWords !== undefined && !(Number.isInteger(minWords) && minWords >= 1 && minWords <= MAX_MIN_WORDS)) {
    return fail(`Field '${prefix}minWords' must be a whole number from 1 to ${MAX_MIN_WORDS}`);
  }
  for (const [field, value] of Object.entries({ ignoreNumbers, muted })) {
    if (value !== undefined && typeof value !== 'boolean') return fail(`Field '${prefix}${field}' must be true or false`);
  }
  if (muted && scope !== 'page') return fail(`Field '${prefix}muted' applies to a page only`);
  if (ignoreSelectors !== undefined) {
    if (!Array.isArray(ignoreSelectors) || ignoreSelectors.length > MAX_SELECTORS || ignoreSelectors.some((s) => typeof s !== 'string')) {
      return fail(`Field '${prefix}ignoreSelectors' must be an array of at most ${MAX_SELECTORS} CSS selectors`);
    }
    for (const [i, selector] of ignoreSelectors.entries()) {
      if (selector.length > MAX_SELECTOR_CHARS) return fail(`Field '${prefix}ignoreSelectors[${i}]' is longer than ${MAX_SELECTOR_CHARS} characters`);
      if (!isSupported(selector)) return fail(`Field '${prefix}ignoreSelectors[${i}]' is not a CSS selector WRL supports: ${selector}`);
    }
  }
  return { ok: true, fields: { ...body } };
}

function rowToWatch(row) {
  return {
    id: row.id,
    scope: row.scope,
    target: row.target,
    minWords: row.min_words,
    ignoreNumbers: Boolean(row.ignore_numbers),
    ignoreSelectors: JSON.parse(row.ignore_selectors ?? '[]'),
    muted: Boolean(row.muted),
    lastChangeAt: row.last_change_at,
    createdAt: row.created_at,
  };
}

/** A watch as the API shows it. */
function publicWatch({ id, ...watch }) {
  return watch;
}

/** The watch of a schedule as the schedule shows it; null when it has none. */
export function scheduleWatch(watch) {
  if (!watch) return null;
  const { minWords, ignoreNumbers, ignoreSelectors } = watch;
  return { minWords, ignoreNumbers, ignoreSelectors };
}

/**
 * Creates a watch, or changes the given fields of the one there is.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {'schedule'|'site'|'page'} scope
 * @param {string} target  Schedule id, host, or URL
 * @param {object} fields  From validateWatch
 * @param {Date} [now]
 * @returns {Promise<object|null>} the watch, or null when the account has MAX_WATCHES others
 */
export async function saveWatch(db, tenantId, scope, target, fields, now = new Date()) {
  const columns = { minWords: 'min_words', ignoreNumbers: 'ignore_numbers', ignoreSelectors: 'ignore_selectors', muted: 'muted' };
  const names = Object.keys(fields).map((field) => columns[field]);
  const values = Object.values(fields).map((value) => (Array.isArray(value) ? JSON.stringify(value) : Number(value)));
  const list = (items) => items.map((item) => `, ${item}`).join('');
  const [, { results }] = await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
    db.prepare(
      `INSERT INTO change_watches (id, tenant_id, scope, target, created_at, updated_at${list(names)})
       SELECT ?1, ?2, ?3, ?4, ?5, ?5${list(names.map((_, i) => `?${i + 6}`))}
       WHERE (SELECT COUNT(*) FROM change_watches WHERE tenant_id = ?2 AND NOT (scope = ?3 AND target = ?4)) < ${MAX_WATCHES}
       ON CONFLICT (tenant_id, scope, target) DO UPDATE SET updated_at = excluded.updated_at${list(names.map((name) => `${name} = excluded.${name}`))}
       RETURNING *`,
    ).bind(`wat_${crypto.randomUUID().replace(/-/g, '')}`, tenantId, scope, target, now.toISOString(), ...values),
  ]);
  return results.length > 0 ? rowToWatch(results[0]) : null;
}

export const WATCHES_FULL = `Your account has settings for ${MAX_WATCHES} schedules, sites and pages. Delete one first.`;

/** @returns {Promise<boolean>} whether there was one */
export async function deleteWatch(db, tenantId, scope, target) {
  const [, { meta }] = await db.batch(deleteWatchStatements(db, tenantId, scope, target));
  return meta.changes > 0;
}

/** The watches of an account in the order they were made, or only those of one scope. */
export async function listWatches(db, tenantId, scope = null) {
  const { results } = await db.prepare(
    'SELECT * FROM change_watches WHERE tenant_id = ?1 AND (?2 IS NULL OR scope = ?2) ORDER BY created_at, rowid',
  ).bind(tenantId, scope).all();
  return results.map(rowToWatch);
}

export async function getWatch(db, tenantId, scope, target) {
  const row = await db.prepare('SELECT * FROM change_watches WHERE tenant_id = ? AND scope = ? AND target = ?').bind(tenantId, scope, target).first();
  return row && rowToWatch(row);
}

/**
 * The watch that applies to a capture: that of its page, else of its schedule, else of its site.
 *
 * @param {D1Database} db
 * @param {{ tenant_id: string, url: string, schedule_id: string|null, host: string }} capture
 */
export async function findWatch(db, capture) {
  const row = await db.prepare(
    `SELECT * FROM change_watches
     WHERE tenant_id = ?1 AND (scope, target) IN (VALUES ('page', ?2), ('schedule', ?3), ('site', ?4))
     ORDER BY scope = 'page' DESC, scope = 'schedule' DESC LIMIT 1`,
  ).bind(capture.tenant_id, capture.url, capture.schedule_id, capture.host).first();
  return row && rowToWatch(row);
}

// ---------------------------------------------------------------------------
// /v1/change-notifications
// ---------------------------------------------------------------------------

/** The scope and target a path names, in the form they are stored in. */
function parseTarget(request, [, scope, raw]) {
  if (scope === 'page' && new URL(request.url).search) {
    return { detail: "The page address in the path must be URL-encoded, with '%3F' for '?'" };
  }
  let target;
  try {
    target = decodeURIComponent(raw);
  } catch {
    // Not a valid percent-encoding, such as %E0%A4%A
    return { detail: 'The target in the path is not URL-encoded correctly' };
  }
  if (scope === 'schedule') return { scope, target };
  if (scope === 'site') {
    const host = parseHost(target);
    return host ? { scope, target: host } : { detail: "The site must be a host name with an optional port, such as 'example.com'." };
  }
  const form = checkUrlForm(target);
  return form.ok ? { scope, target: form.url } : { detail: form.detail };
}

function logRequest(env, ctx, auth, event, fields) {
  ctx.waitUntil(log(env, 3, 'change', { event, tenantId: auth.tenantId, authMethod: auth.authMethod, ...fields }) ?? Promise.resolve());
}

/** GET /v1/change-notifications */
export async function handleListWatches(request, env, ctx) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const watches = await listWatches(env.DB, auth.tenantId);
  logRequest(env, ctx, auth, 'change.settings_list', { count: watches.length, responseStatus: 200 });
  return jsonResponse({ data: watches.map(publicWatch) });
}

/** PUT /v1/change-notifications/{scope}/{target} */
export async function handlePutWatch(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const { scope, target, detail } = parseTarget(request, match);
  if (detail) return problemResponse(400, detail);

  const text = await readBodyCapped(request, MAX_BODY_BYTES);
  if (text === null) return problemResponse(413, 'Request body is larger than 16 KB');
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return problemResponse(400, 'Request body must be valid JSON');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return problemResponse(400, 'Request body must be a JSON object');
  const check = validateWatch(body, scope);
  if (!check.ok) return problemResponse(check.status, check.detail);

  if (scope === 'schedule') {
    const schedule = await env.DB.prepare('SELECT 1 FROM schedules WHERE id = ? AND tenant_id = ?').bind(target, auth.tenantId).first();
    if (!schedule) return problemResponse(404, `Schedule '${target}' not found.`);
  }
  const watch = await saveWatch(env.DB, auth.tenantId, scope, target, check.fields);
  if (!watch) return problemResponse(409, WATCHES_FULL);
  logRequest(env, ctx, auth, 'change.settings_saved', { scope, fields: Object.keys(check.fields), responseStatus: 200 });
  return jsonResponse(publicWatch(watch));
}

/** DELETE /v1/change-notifications/{scope}/{target} */
export async function handleDeleteWatch(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const { scope, target, detail } = parseTarget(request, match);
  if (detail) return problemResponse(400, detail);
  if (!await deleteWatch(env.DB, auth.tenantId, scope, target)) {
    return problemResponse(404, `No change notifications are set for this ${scope}.`);
  }
  logRequest(env, ctx, auth, 'change.settings_deleted', { scope, responseStatus: 200 });
  return jsonResponse({ scope, target, deleted: true });
}
