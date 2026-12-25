// tva
/*
 * change-notifications.js -- reports that a page changed (phase 0310).
 *
 * Runs for each finished capture, after detectChange (src/change-detection.js). It
 * compares the capture with the version of the page that was reported last, so small
 * steps add up, and reports three kinds of change:
 *   text   the text differs
 *   error  the page answers with an error now: 404 and 410 at once, any other error
 *          when two captures in a row show one, because those often pass
 *   back   the page answers below 400 again
 *
 * Only captures in a window of the same size are compared (phase 0350), and a page
 * that showed only a login form is left out.
 *
 * A change goes into change_events if a setting covers the page (src/change-watches.js),
 * from where src/change-emails.js sends it, and to the webhooks that take
 * capture.changed, which need no setting.
 *
 * Tests: test/change-notifications.test.js, test/integration/change-notifications.test.js
 */

import { getActiveWebhooksForEvent } from './db.js';
import { pageText } from './change-detection.js';
import { diffText } from './diff.js';
import { findWatch, selectorRemover } from './change-watches.js';
import { buildChangePayload, enqueueWebhooks } from './webhook-dispatch.js';
import { hostOf } from './host.js';
import { windowSql } from './page-version.js';
import { log } from './log.js';

const EVENT = 'capture.changed';
const NO_WATCH = { minWords: 1, ignoreNumbers: false, ignoreSelectors: [] };

// A page that was replaced entirely would use all of diffText's time, on each capture
const DIFF_SECONDS = 1;
const EXCERPT_CHARS = 160;
// Words shown before and after the place that differs
const CONTEXT_WORDS = 6;
const CONTEXT_CHARS = 40;
// Changes with at most this many equal words between them are one place
const NEAR_WORDS = 3;

const STATUS = "CAST(json_extract(render, '$.httpStatus') AS INTEGER)";
const COLUMNS = `id, tenant_id, url, host, schedule_id, crawl_id, created_at, text_hash, artifacts, ${STATUS} AS http_status, ${windowSql()} AS window_size`;
// The captures that count as a version of a page. The text of a partial one may be cut off.
const VERSIONS = "status = 'complete' AND quarantined = 0 AND render_quality IS NOT 'partial' AND json_extract(render, '$.loginWall') IS NOT 'form'";
const OF_PAGE = `FROM captures WHERE tenant_id = ?1 AND host IS ?2 AND url = ?3 AND ${windowSql()} = ?4 AND ${VERSIONS}`;

const isError = (capture) => capture.http_status >= 400;
const isGone = (capture) => capture.http_status === 404 || capture.http_status === 410;
const isTemporary = (capture) => isError(capture) && !isGone(capture);
const STEADY = `(${STATUS} IS NULL OR ${STATUS} < 400 OR ${STATUS} IN (404, 410))`;

/**
 * Reports a capture that shows a change.
 *
 * @param {object} env
 * @param {string} captureId
 * @returns {Promise<object|null>} the change, or null when there is none to report
 */
export async function reportChange(env, captureId) {
  const capture = await env.DB.prepare(`SELECT ${COLUMNS} FROM captures WHERE id = ? AND ${VERSIONS}`).bind(captureId).first();
  if (!capture) return null;
  const watch = await findWatch(env.DB, capture);
  if (watch?.muted) return null;
  const webhooks = await getActiveWebhooksForEvent(env.DB, capture.tenant_id, EVENT);
  if (!watch && webhooks.length === 0) return null;

  const change = await findChange(env, capture, watch);
  if (!change || (watch && !await recordChange(env.DB, watch, capture, change, new Date()))) return null;

  if (webhooks.length > 0) {
    await enqueueWebhooks(env, capture.tenant_id, webhooks, EVENT, buildChangePayload(capture, change, env), captureId);
  }
  await log(env, 3, 'change', {
    event: 'change.reported', captureId, tenantId: capture.tenant_id, kind: change.kind, scope: watch?.scope ?? null,
    addedWords: change.addedWords, removedWords: change.removedWords,
  });
  return change;
}

async function findChange(env, capture, watch) {
  const { results: before } = await pageQuery(env.DB, capture, 'created_at < ?5 AND id != ?6 ORDER BY created_at DESC LIMIT 2', capture.created_at, capture.id).all();
  const known = await knownVersion(env.DB, capture, watch, before);
  if (!known) return null;

  if (isError(capture)) {
    if (isError(known) || !(isGone(capture) || isError(before[0]))) return null;
    return { kind: 'error', previousCaptureId: known.id, previousHttpStatus: known.http_status, addedWords: null, removedWords: null, before: null, after: null };
  }
  const rules = watch ?? NO_WATCH;
  if (!isError(known)) {
    const difference = await textDifference(env, known, capture, rules);
    if (!difference || (difference.addedWords !== null && Math.max(difference.addedWords, difference.removedWords) < rules.minWords)) return null;
    return { kind: 'text', previousCaptureId: known.id, previousHttpStatus: known.http_status, ...difference };
  }
  // What changed since the version before the error, if there was one
  const last = await pageQuery(env.DB, capture, `created_at < ?5 AND (${STATUS} IS NULL OR ${STATUS} < 400) ORDER BY created_at DESC LIMIT 1`, known.created_at).first();
  const difference = last && await textDifference(env, last, capture, rules);
  return {
    kind: 'back', previousCaptureId: (last ?? known).id, previousHttpStatus: known.http_status,
    ...(difference || { addedWords: 0, removedWords: 0, before: null, after: null }),
  };
}

/** Of the captures that can be compared with this one. `rest` starts at ?5. */
function pageQuery(db, { tenant_id, host, url, window_size }, rest, ...args) {
  return db.prepare(`SELECT ${COLUMNS} ${OF_PAGE} AND ${rest}`).bind(tenant_id, host, url, window_size, ...args);
}

/**
 * The version to compare with: the one the last report was about. Without a report it
 * is the last version from before the setting was made, else the first one after it.
 * A single error that is neither 404 nor 410 is not a version, because it was not reported.
 */
async function knownVersion(db, capture, watch, [previous, beforePrevious]) {
  if (!previous) return null;
  if (watch) {
    const reported = await db.prepare(
      `SELECT e.capture_id FROM change_events e LEFT JOIN captures c ON c.id = e.capture_id
       WHERE e.watch_id = ? AND e.url = ? AND (c.id IS NULL OR ${windowSql('c')} = ?)
       ORDER BY e.created_at DESC, e.rowid DESC LIMIT 1`,
    ).bind(watch.id, capture.url, capture.window_size).first('capture_id');
    if (!reported) {
      return await pageQuery(db, capture, `created_at <= ?5 AND ${STEADY} ORDER BY created_at DESC LIMIT 1`, watch.createdAt).first()
        ?? await pageQuery(db, capture, `created_at > ?5 AND created_at < ?6 AND ${STEADY} ORDER BY created_at LIMIT 1`, watch.createdAt, capture.created_at).first();
    }
    const version = await pageQuery(db, capture, 'id = ?5', reported).first();
    // A capture can finish after a later one, whose report covers it. A deleted one falls through.
    if (version) return version.created_at < capture.created_at ? version : null;
  }
  if (!isTemporary(previous)) return previous;
  if (!beforePrevious) return null;
  return isError(beforePrevious) ? previous : beforePrevious;
}

/**
 * How the text of a page differs between two captures, for a page that changed several
 * times in one email.
 *
 * @param {object} env
 * @param {string} baseId
 * @param {string} targetId
 * @param {{ ignoreNumbers: boolean, ignoreSelectors: string[] }} rules
 * @returns {Promise<object|null|undefined>} null when the text is the same, undefined
 *   when there is no version to compare with: it was deleted, or the page showed an error
 */
export async function compareVersions(env, baseId, targetId, rules) {
  const { results } = await env.DB.prepare(`SELECT ${COLUMNS} FROM captures WHERE id IN (?, ?) AND ${VERSIONS}`).bind(baseId, targetId).all();
  const [base, target] = [baseId, targetId].map((id) => results.find((capture) => capture.id === id));
  if (!base || !target || isError(base) || isError(target)) return undefined;
  return textDifference(env, base, target, rules);
}

const RESTLESS_CAPTURES = 5;

/**
 * Which of the pages showed another text in each of their last RESTLESS_CAPTURES captures.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {Array<{ watchId: string, url: string }>} pages
 * @returns {Promise<Set<number>>} their places in the list
 */
export async function restlessPages(db, tenantId, pages) {
  const { results } = await db.prepare(
    `SELECT key FROM json_each(?1) WHERE (
       SELECT COUNT(*) FROM change_events
       WHERE watch_id = json_extract(value, '$.watchId') AND kind = 'text' AND capture_id IN (
         SELECT id FROM captures
         WHERE tenant_id = ?2 AND host IS json_extract(value, '$.host') AND url = json_extract(value, '$.url') AND ${VERSIONS}
         ORDER BY created_at DESC LIMIT ${RESTLESS_CAPTURES}
       )
     ) = ${RESTLESS_CAPTURES}`,
  ).bind(JSON.stringify(pages.map((page) => ({ ...page, host: hostOf(page.url) }))), tenantId).all();
  return new Set(results.map(({ key }) => key));
}

/**
 * How the text of two captures differs, or null when it doesn't. The words are null
 * when they can't be counted: for a file, and for a text over the limit of diffText.
 */
async function textDifference(env, base, target, { ignoreNumbers, ignoreSelectors }) {
  if (base.text_hash && base.text_hash === target.text_hash) return null;
  const [baseText, targetText] = await Promise.all([base, target].map((capture) => storedText(env, capture, ignoreSelectors)));
  const uncounted = { addedWords: null, removedWords: null, before: null, after: null };
  if (baseText === null || targetText === null) return base.text_hash && target.text_hash ? uncounted : null;

  const [a, b] = ignoreNumbers ? [withoutNumbers(baseText), withoutNumbers(targetText)] : [baseText, targetText];
  const { changed, stats, segments } = diffText(a, b, { seconds: DIFF_SECONDS });
  if (!changed) return null;
  // Over its size limit diffText counts nothing
  if (stats.addedWords === 0 && stats.removedWords === 0) return uncounted;
  return { ...stats, ...excerpts(a, b, baseText, targetText, segments) };
}

/** The text of a page capture; null for a file, or when the HTML is gone. */
async function storedText(env, capture, ignoreSelectors) {
  const key = JSON.parse(capture.artifacts ?? '{}').html;
  const object = key ? await env.BUCKET.get(key) : null;
  if (!object) return null;
  const html = await object.text();
  if (ignoreSelectors.length === 0) return pageText(html);
  return pageText(await selectorRemover(ignoreSelectors).transform(new Response(html)).text());
}

// "12:01", "1,204.50" and "26.12.2026" are one number each. No spaces are added or
// removed, so a word keeps its place in the text.
const withoutNumbers = (text) => text.replace(/\p{Nd}+(?:[.,:]\p{Nd}+)*/gu, '0');

const countWords = (text) => text.split(' ').filter(Boolean).length;

/**
 * The first place that differs, before and after, with a few words around it. The
 * places come from the compared texts, the words from the texts as they are on the
 * page: with ignoreNumbers the compared texts have no real numbers.
 */
function excerpts(a, b, baseText, targetText, segments) {
  const [aWords, bWords] = [a.split(' '), b.split(' ')];
  let start = 0;
  while (aWords[start] === bWords[start] && start < aWords.length) start++;
  let removed = 0;
  let added = 0;
  const isChange = ({ op }) => op === 'delete' || op === 'insert';
  // diffText leaves out segments over 100 KB, so there may be no change among them
  const first = segments.findIndex(isChange);
  for (const segment of first === -1 ? [] : segments.slice(first)) {
    const { op, text } = segment;
    const words = op === 'skip' ? Infinity : countWords(text);
    if (!isChange(segment) && words > NEAR_WORDS) break;
    if (op !== 'insert') removed += words;
    if (op !== 'delete') added += words;
  }
  const [baseWords, targetWords] = [baseText.split(' '), targetText.split(' ')];
  let same = 0;
  while (same < baseWords[start]?.length && baseWords[start][same] === targetWords[start]?.[same]) same++;
  return { before: excerpt(baseWords, start, removed, same), after: excerpt(targetWords, start, added, same) };
}

/**
 * At most EXCERPT_CHARS characters of a text around its words start to start + count.
 *
 * @param {string[]} words
 * @param {number} start
 * @param {number} count
 * @param {number} same  Characters at the start of the first word that did not change
 */
function excerpt(words, start, count, same) {
  const from = Math.max(0, start - CONTEXT_WORDS);
  const to = start + count + CONTEXT_WORDS;
  // A text in Chinese or Japanese has few spaces, so a word can be a whole paragraph
  const change = words.slice(from, start).reduce((chars, word) => chars + word.length + 1, same);
  const skipped = change > 2 * CONTEXT_CHARS ? change - CONTEXT_CHARS : 0;
  const place = words.slice(from, to).join(' ').slice(skipped, skipped + 3 * EXCERPT_CHARS).toWellFormed();
  const text = (skipped > 0 ? '…' : from > 0 ? '… ' : '') + withoutAddresses(place);
  const room = EXCERPT_CHARS - ' …'.length;
  if (text.length <= room) return to < words.length ? `${text} …` : text;
  const lastSpace = text.lastIndexOf(' ', room);
  return `${text.slice(0, lastSpace > room - CONTEXT_CHARS ? lastSpace : room).toWellFormed()} …`;
}

const ADDRESS = /(?:\p{L}[\p{L}\p{N}+.-]*:\/\/|www\.)\S+|(?:[\p{L}\p{N}._%+-]+@)?(?:[\p{L}\p{N}-]+\.)+(?:\p{Ll}{2,}|\p{Lu}{2,})(?![\p{L}\p{N}])(?::\d+)?(?:[/?#]\S*)?/gu;

/** The text comes from someone else's page, and mail programs turn addresses into links. */
const withoutAddresses = (text) => text.replace(ADDRESS, '[link]');

/**
 * Stores the change. The watch must still be there, and a capture is reported once.
 *
 * @returns {Promise<boolean>} whether it was stored
 */
async function recordChange(db, watch, capture, change, now) {
  const at = now.toISOString();
  const [{ meta }] = await db.batch([
    db.prepare(
      `INSERT OR IGNORE INTO change_events
         (id, tenant_id, watch_id, capture_id, previous_capture_id, crawl_id, url, kind, added_words, removed_words,
          before_text, after_text, http_status, previous_status, created_at, emailed_at)
       SELECT ?1, tenant_id, id, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, IIF(email = 'off', ?14, NULL)
       FROM change_watches WHERE id = ?2`,
    ).bind(
      `chg_${crypto.randomUUID().replace(/-/g, '')}`, watch.id, capture.id, change.previousCaptureId, capture.crawl_id, capture.url,
      change.kind, change.addedWords, change.removedWords, change.before, change.after, capture.http_status, change.previousHttpStatus, at,
    ),
    db.prepare('UPDATE change_watches SET last_change_at = ? WHERE id = ?').bind(at, watch.id),
  ]);
  return meta.changes > 0;
}
