// tva
/*
 * change-watches.js -- the settings for change notifications (phase 0310).
 *
 * The code calls such a setting a watch. It belongs to a schedule, a site (host) or
 * a page (URL) and says which changes are reported, and whether an email goes out. For
 * one capture the most specific watch applies. src/change-notifications.js uses it to
 * report a change, src/change-emails.js to send the emails.
 *
 * Tests: test/change-notifications.test.js, test/page-change-emails.test.js
 */

import { jsonResponse, problemResponse } from './responses.js';
import { checkUrlForm } from './url-validation.js';
import { parseHost } from './host.js';
import { selectorRemover } from './consent-boxes.js';
import { deleteWatchStatements, getNotificationPreferences } from './db.js';
import { log } from './log.js';
import { verifyAuth, readBodyCapped } from './sites.js';

/** Settings one account can have. A list answer holds all of them. */
export const MAX_WATCHES = 5000;
const MAX_MIN_WORDS = 10_000;
const MAX_SELECTORS = 10;
const MAX_SELECTOR_CHARS = 200;
const MAX_BODY_BYTES = 16 * 1024;
/** How often the emails come. 'weekly' is stored as 'daily' with weekly = 1 (migration 0046). */
export const EMAIL_CHOICES = ['off', 'weekly', 'daily', 'immediate'];
const FIELDS = ['email', 'minWords', 'ignoreNumbers', 'ignoreHidden', 'ignoreSelectors', 'muted'];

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
  const { email, minWords, ignoreNumbers, ignoreHidden, ignoreSelectors, muted } = body;
  if (email !== undefined && !EMAIL_CHOICES.includes(email)) return fail(`Field '${prefix}email' must be 'off', 'weekly', 'daily' or 'immediate'`);
  if (minWords !== undefined && !(Number.isInteger(minWords) && minWords >= 1 && minWords <= MAX_MIN_WORDS)) {
    return fail(`Field '${prefix}minWords' must be a whole number from 1 to ${MAX_MIN_WORDS}`);
  }
  for (const [field, value] of Object.entries({ ignoreNumbers, ignoreHidden, muted })) {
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

const COLUMNS = "*, (SELECT name FROM schedules WHERE id = target AND scope = 'schedule') AS schedule_name";

function rowToWatch(row) {
  return {
    id: row.id,
    scope: row.scope,
    target: row.target,
    scheduleName: row.schedule_name,
    email: row.email === 'daily' && row.weekly ? 'weekly' : row.email,
    minWords: row.min_words,
    ignoreNumbers: Boolean(row.ignore_numbers),
    ignoreHidden: Boolean(row.ignore_hidden),
    ignoreSelectors: JSON.parse(row.ignore_selectors ?? '[]'),
    muted: Boolean(row.muted),
    lastChangeAt: row.last_change_at,
    createdAt: row.created_at,
  };
}

/**
 * What keeps the emails about changes from an account, or null when nothing does.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<'no_address'|'not_verified'|'unsubscribed'|null>}
 */
export async function emailBlocked(db, tenantId) {
  const prefs = await getNotificationPreferences(db, tenantId);
  if (!prefs?.email) return 'no_address';
  if (!prefs.emailVerified) return 'not_verified';
  return prefs.notifications.page_changes ? null : 'unsubscribed';
}

/** A watch as the API shows it. */
function publicWatch({ id, lastChangeAt, createdAt, ...watch }, blocked) {
  return { ...watch, emailBlocked: blocked, lastChangeAt, createdAt };
}

/** The watch of a schedule as the schedule shows it; null when it has none. */
export function scheduleWatch(watch, blocked) {
  if (!watch) return null;
  const { email, minWords, ignoreNumbers, ignoreHidden, ignoreSelectors } = watch;
  return { email, minWords, ignoreNumbers, ignoreHidden, ignoreSelectors, emailBlocked: blocked };
}

/**
 * Creates a watch, or changes the given fields of the one there is. Without emails
 * from now on, the changes that wait for one are not sent any more. For a page these
 * are the ones its schedule and its site found too, because its own watch goes first.
 * For a schedule they are also the new and gone pages of its runs. The week of a weekly
 * email starts when it is chosen.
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
  const columns = { email: 'email', weekly: 'weekly', minWords: 'min_words', ignoreNumbers: 'ignore_numbers', ignoreHidden: 'ignore_hidden', ignoreSelectors: 'ignore_selectors', muted: 'muted' };
  const weekly = fields.email === 'weekly';
  const stored = { ...fields, ...(fields.email && { email: weekly ? 'daily' : fields.email, weekly }) };
  const names = Object.keys(stored).map((field) => columns[field]);
  const values = Object.values(stored).map((value) => (Array.isArray(value) ? JSON.stringify(value) : typeof value === 'boolean' ? Number(value) : value));
  const list = (items) => items.map((item) => `, ${item}`).join('');
  const [, { results }] = await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
    db.prepare(
      `INSERT INTO change_watches (id, tenant_id, scope, target, created_at, updated_at, last_email_at${list(names)})
       SELECT ?1, ?2, ?3, ?4, ?5, ?5, ${weekly ? '?5' : 'NULL'}${list(names.map((_, i) => `?${i + 6}`))}
       WHERE (SELECT COUNT(*) FROM change_watches WHERE tenant_id = ?2 AND NOT (scope = ?3 AND target = ?4)) < ${MAX_WATCHES}
       ON CONFLICT (tenant_id, scope, target) DO UPDATE SET updated_at = excluded.updated_at,
         last_email_at = IIF(excluded.weekly > change_watches.weekly, excluded.updated_at, change_watches.last_email_at)${list(names.map((name) => `${name} = excluded.${name}`))}
       RETURNING ${COLUMNS}`,
    ).bind(`wat_${crypto.randomUUID().replace(/-/g, '')}`, tenantId, scope, target, now.toISOString(), ...values),
    db.prepare(
      `UPDATE change_events SET emailed_at = ?1
       WHERE emailed_at IS NULL AND (?3 != 'page' OR url = ?4)
         AND watch_id IN (SELECT id FROM change_watches WHERE tenant_id = ?2 AND (?3 = 'page' OR (scope = ?3 AND target = ?4)))
         AND EXISTS (SELECT 1 FROM change_watches WHERE tenant_id = ?2 AND scope = ?3 AND target = ?4 AND (email = 'off' OR muted = 1))`,
    ).bind(now.toISOString(), tenantId, scope, target),
    ...(scope === 'schedule' ? [db.prepare(
      `UPDATE crawls SET pages_notified_at = ?1 WHERE tenant_id = ?2 AND schedule_id = ?3 AND compared IS NOT NULL AND pages_notified_at IS NULL
         AND EXISTS (SELECT 1 FROM change_watches WHERE tenant_id = ?2 AND scope = 'schedule' AND target = ?3 AND email = 'off')`,
    ).bind(now.toISOString(), tenantId, target)] : []),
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
    `SELECT ${COLUMNS} FROM change_watches WHERE tenant_id = ?1 AND (?2 IS NULL OR scope = ?2) ORDER BY created_at, rowid`,
  ).bind(tenantId, scope).all();
  return results.map(rowToWatch);
}

export async function getWatch(db, tenantId, scope, target) {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM change_watches WHERE tenant_id = ? AND scope = ? AND target = ?`).bind(tenantId, scope, target).first();
  return row && rowToWatch(row);
}

/** Watches by their ids. */
export async function watchesById(db, ids) {
  const { results } = await db.prepare(`SELECT ${COLUMNS} FROM change_watches WHERE id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(ids)).all();
  return results.map(rowToWatch);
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
  return normalizeTarget(scope, target);
}

/**
 * The target of a watch in the form it is stored in.
 *
 * @returns {{ scope: string, target: string } | { detail: string }}
 */
export function normalizeTarget(scope, target) {
  if (scope === 'schedule') return { scope, target };
  if (scope === 'site') {
    const host = parseHost(target);
    return host ? { scope, target: host } : { detail: "The site must be a host name with an optional port, such as 'example.com'." };
  }
  const form = checkUrlForm(target);
  return form.ok ? { scope, target: form.url } : { detail: form.detail };
}

/**
 * Checks and saves the watch of a schedule, a site or a page, for the API and for MCP.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} scope
 * @param {string} target  From normalizeTarget
 * @param {object} body
 * @returns {Promise<{ ok: true, watch: object, blocked: string|null, fields: string[] } | { ok: false, status: number, detail: string }>}
 */
export async function putWatch(db, tenantId, scope, target, body) {
  const fail = (status, detail) => ({ ok: false, status, detail });
  const check = validateWatch(body, scope);
  if (!check.ok) return check;
  if (scope === 'schedule' && !await db.prepare('SELECT 1 FROM schedules WHERE id = ? AND tenant_id = ?').bind(target, tenantId).first()) {
    return fail(404, `Schedule '${target}' not found.`);
  }
  const watch = await saveWatch(db, tenantId, scope, target, check.fields);
  if (!watch) return fail(409, WATCHES_FULL);
  return { ok: true, watch, blocked: await emailBlocked(db, tenantId), fields: Object.keys(check.fields) };
}

function logRequest(env, ctx, auth, event, fields) {
  ctx.waitUntil(log(env, 3, 'change', { event, tenantId: auth.tenantId, authMethod: auth.authMethod, ...fields }) ?? Promise.resolve());
}

/** GET /v1/change-notifications */
export async function handleListWatches(request, env, ctx) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const [watches, blocked] = await Promise.all([listWatches(env.DB, auth.tenantId), emailBlocked(env.DB, auth.tenantId)]);
  logRequest(env, ctx, auth, 'change.settings_list', { count: watches.length, responseStatus: 200 });
  return jsonResponse({ data: watches.map((watch) => publicWatch(watch, blocked)), emailBlocked: blocked });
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
  const saved = await putWatch(env.DB, auth.tenantId, scope, target, body);
  if (!saved.ok) return problemResponse(saved.status, saved.detail);
  logRequest(env, ctx, auth, 'change.settings_saved', { scope, fields: saved.fields, responseStatus: 200 });
  return jsonResponse(publicWatch(saved.watch, saved.blocked));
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
