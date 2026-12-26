// tva
/*
 * change-detection.js -- did a page change since its previous capture?
 *
 * Runs for every completed capture (sites, phase 0221), not only scheduled
 * ones: the previous capture is the latest one of the same URL in the same
 * account that can be compared with it (src/page-version.js): a window of the
 * same size, and no refusal or login form. Besides the HTML, header and screenshot diffs it records a
 * text level: a SHA-256 of the page's text (pageText below), so a change of
 * markup, scripts or tracking parameters doesn't count as a new version.
 *
 * The rule is written out in site/content/sites.md so anyone can recompute a
 * hash from the HTML in a signed bundle. Changing it means a new hash prefix.
 *
 * Another hash is a change only if the text differs without the notices of consent
 * tools too (comparedText, phase 0361). Both texts are made from the stored HTML when
 * they are compared, so another rule for them needs no new hashes.
 *
 * Tests: test/change-detection.test.js, test/consent-notices.test.js
 */

import { textChange } from './changed-places.js';
import { CONSENT_BOXES, selectorRemover } from './consent-boxes.js';
import { diffHtml, diffHeaders, diffScreenshot, computeChangeSummary } from './diff.js';
import { markHidden, withoutMarks } from './hidden-text.js';
import { decodeEntities } from './html-entities.js';
import { indexText } from './search-index.js';
import { windowSql, showsPageSql } from './page-version.js';
import { log } from './log.js';

const DROP_ELEMENTS = /<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

/**
 * The text of an HTML page: comments and script, style, noscript and template
 * elements removed, every tag replaced by a space, the entities &amp; &lt;
 * &gt; &quot; &apos; &nbsp; and numeric references decoded, whitespace runs
 * collapsed to one space, trimmed.
 *
 * @param {string} html
 * @returns {string}
 */
export function pageText(html) {
  const text = String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(DROP_ELEMENTS, ' ')
    .replace(/<[^>]*>/g, ' ');
  return decodeEntities(text).replace(/\s+/g, ' ').trim();
}

/**
 * The text of a stored capture: its text artifact, or for a capture from before
 * phase 0335 the text of its HTML. Null for a file capture, and when the
 * artifact is gone.
 *
 * @param {object} env  Worker env with BUCKET
 * @param {object|null} artifacts  the capture's R2 keys
 * @returns {Promise<string|null>}
 */
export async function storedText(env, artifacts) {
  const obj = artifacts?.text ? await env.BUCKET.get(artifacts.text) : null;
  if (obj) return obj.text();
  const html = artifacts?.html ? await env.BUCKET.get(artifacts.html) : null;
  return html ? pageText(await html.text()) : null;
}

// A picture or data in an attribute. HTMLRewriter gives up on a tag of about 3 MB.
const LONG_VALUE = /="[^"]{10000,}"/g;

/**
 * The text of a stored page that counts for a change: pageText without the notices of
 * consent tools, and without the elements a setting ignores. `marked` is the same text
 * with marks around what the page hides (src/hidden-text.js), or null when WRL doesn't
 * know that: for a capture from before phase 0379, and when the note doesn't fit.
 * Null for a file capture, and when the HTML is gone.
 *
 * @param {object} env  Worker env with BUCKET
 * @param {object|null} artifacts  the capture's R2 keys
 * @param {string[]} [ignoreSelectors]
 * @returns {Promise<{ text: string, marked: string|null }|null>}
 */
export async function comparedText(env, artifacts, ignoreSelectors = []) {
  const [stored, note] = await Promise.all([artifacts?.html, artifacts?.hidden].map((key) => (key ? env.BUCKET.get(key) : null)));
  if (!stored) return null;
  const html = (await stored.text()).replace(LONG_VALUE, '=""');
  const rewriter = selectorRemover([...CONSENT_BOXES, ...ignoreSelectors]);
  const fits = note ? markHidden(rewriter, await note.json()) : () => false;
  const marked = pageText(await rewriter.transform(new Response(html)).text());
  if (note && !fits()) await log(env, 4, 'change', { event: 'change.hidden_note_misfit', key: artifacts.hidden });
  return { text: withoutMarks(marked), marked: fits() ? marked : null };
}

/** How the texts of two pages differ (textChange), both from comparedText. */
export function compareTexts(base, target, rules) {
  const marked = base.marked !== null && target.marked !== null ? { base: base.marked, target: target.marked } : null;
  return textChange(base.text, target.text, { ...rules, marked });
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * `sha256:` and the hex SHA-256 of pageText(html) in UTF-8.
 *
 * @param {string} html
 * @returns {Promise<string>}
 */
export async function textHash(html) {
  return hashOfText(pageText(html));
}

async function hashOfText(text) {
  return `sha256:${await sha256Hex(new TextEncoder().encode(text))}`;
}

/**
 * The text hash of a stored capture: of its rendered HTML, or of the file's
 * bytes for a fetch capture. Null when the artifact is gone.
 */
async function storedTextHash(env, artifacts) {
  return (await storedTextAndHash(env, artifacts)).hash;
}

/** The text and its hash. A file capture has a hash, but no text. */
async function storedTextAndHash(env, artifacts) {
  if (artifacts?.resource) {
    const obj = await env.BUCKET.get(artifacts.resource);
    return { text: null, hash: obj ? `sha256:${await sha256Hex(await obj.arrayBuffer())}` : null };
  }
  const text = await storedText(env, artifacts);
  return { text, hash: text === null ? null : await hashOfText(text) };
}

/** Makes a finished capture findable by the words on its page (phase 0338). */
async function makeFindable(env, captureId, text) {
  try {
    await indexText(env, captureId, text);
  } catch (err) {
    // The capture and its comparison are fine without it
    await log(env, 5, 'capture', { event: 'search.index_fail', captureId, errorMessage: String(err?.message ?? '').slice(0, 256) });
  }
}

async function storedHtmlDiff(env, base, target) {
  if (!base?.html || !target?.html) return { changed: false, stats: { additions: 0, deletions: 0 } };
  const [a, b] = await Promise.all([env.BUCKET.get(base.html), env.BUCKET.get(target.html)]);
  if (!a || !b) return { changed: false, stats: { additions: 0, deletions: 0 } };
  return diffHtml(await a.text(), await b.text());
}

async function storedHeaderDiff(env, base, target) {
  const empty = { changed: false, added: [], removed: [], modified: [], unchanged: 0 };
  if (!base?.headers || !target?.headers) return empty;
  const [a, b] = await Promise.all([env.BUCKET.get(base.headers), env.BUCKET.get(target.headers)]);
  if (!a || !b) return empty;
  return diffHeaders(await a.json(), await b.json());
}

async function storedScreenshotDiff(env, base, target) {
  if (!base?.screenshot || !target?.screenshot) return { changed: false, method: 'hash' };
  const [a, b] = await Promise.all([env.BUCKET.head(base.screenshot), env.BUCKET.head(target.screenshot)]);
  return diffScreenshot(a?.etag, b?.etag);
}

const STATUS = "CAST(json_extract(render, '$.httpStatus') AS INTEGER) AS http_status";

const parse = (json) => {
  try { return json ? JSON.parse(json) : null; } catch { return null; }
};

/**
 * Records the text hash of a completed capture and, when the account has an
 * earlier capture of the same URL that can be compared, its change summary against
 * that capture: `{ changed, html, screenshot, headers, text: { changed },
 * previousCaptureId }`. A previous capture without a text hash gets one. How the texts of
 * two pages differ is stored too, unless one of them is an error answer.
 *
 * @param {object} env  Worker env with DB and BUCKET
 * @param {string} captureId
 * @returns {Promise<object|null>} the change summary, or null when there is nothing to compare
 */
export async function detectChange(env, captureId) {
  const current = await env.DB.prepare(
    `SELECT id, tenant_id, url, host, created_at, artifacts, ${STATUS}, ${windowSql()} AS window_size, ${showsPageSql()} AS shows_page
     FROM captures WHERE id = ? AND status = 'complete'`,
  ).bind(captureId).first();
  if (!current) return null;
  const currentArtifacts = parse(current.artifacts);
  const { text, hash } = await storedTextAndHash(env, currentArtifacts);
  if (text !== null) {
    await env.DB.prepare('UPDATE captures SET text_hash = ? WHERE id = ?').bind(hash, captureId).run();
    await makeFindable(env, captureId, text);
  }

  const previous = current.shows_page && await env.DB.prepare(
    `SELECT id, artifacts, text_hash, ${STATUS} FROM captures
     WHERE tenant_id = ? AND host IS ? AND url = ? AND status = 'complete' AND created_at < ? AND id != ?
       AND ${windowSql()} = ? AND ${showsPageSql()}
     ORDER BY created_at DESC LIMIT 1`,
  ).bind(current.tenant_id, current.host, current.url, current.created_at, captureId, current.window_size).first();

  if (!previous) {
    await env.DB.prepare('UPDATE captures SET text_hash = ? WHERE id = ?').bind(hash, captureId).run();
    return null;
  }

  const previousArtifacts = parse(previous.artifacts);
  let previousHash = previous.text_hash;
  if (!previousHash) {
    previousHash = await storedTextHash(env, previousArtifacts);
    if (previousHash) {
      await env.DB.prepare('UPDATE captures SET text_hash = ? WHERE id = ? AND text_hash IS NULL').bind(previousHash, previous.id).run();
    }
  }

  const [htmlDiff, headerDiff, screenshotDiff] = await Promise.all([
    storedHtmlDiff(env, previousArtifacts, currentArtifacts),
    storedHeaderDiff(env, previousArtifacts, currentArtifacts),
    storedScreenshotDiff(env, previousArtifacts, currentArtifacts),
  ]);
  const summary = computeChangeSummary(htmlDiff, headerDiff, screenshotDiff);
  let textChanged = hash && previousHash ? hash !== previousHash : null;
  let places = null;
  if (textChanged) {
    const [before, now] = await Promise.all([previousArtifacts, currentArtifacts].map((artifacts) => comparedText(env, artifacts)));
    if (before !== null && now !== null) {
      const change = compareTexts(before, now);
      textChanged = change !== null;
      const isError = current.http_status >= 400 || previous.http_status >= 400;
      if (change && !isError) places = JSON.stringify({ previousCaptureId: previous.id, ...change });
    }
  }
  if (textChanged !== null) summary.text = { changed: textChanged };
  summary.previousCaptureId = previous.id;

  await env.DB.prepare(
    'UPDATE captures SET text_hash = ?, text_changed = ?, change_summary = ?, changed_places = ? WHERE id = ?',
  ).bind(hash, textChanged === null ? null : textChanged ? 1 : 0, JSON.stringify(summary), places, captureId).run();
  return summary;
}

/**
 * Whether two stored captures have the same text, apart from the notices of consent
 * tools. The settings for change notifications have no say in this, not even ignoreHidden:
 * it decides what goes into a case, and that keeps each version of a page. False when
 * one of them has no text hash.
 *
 * @param {object} env
 * @param {string} baseId
 * @param {string} targetId
 * @returns {Promise<boolean>}
 */
export async function sameText(env, baseId, targetId) {
  const { results } = await env.DB.prepare('SELECT id, text_hash, artifacts FROM captures WHERE id IN (?, ?)').bind(baseId, targetId).all();
  const [base, target] = [baseId, targetId].map((id) => results.find((row) => row.id === id));
  if (!base?.text_hash || !target?.text_hash) return false;
  if (base.text_hash === target.text_hash) return true;
  const [before, now] = await Promise.all([base, target].map(({ artifacts }) => comparedText(env, parse(artifacts))));
  return before !== null && before.text === now?.text;
}

/**
 * After a capture was deleted (phase 0355): the next one that shows the page in a
 * window of the same size was compared with it. It is compared again, with the one
 * before it, if there is any. Nothing was compared with a capture without the page.
 *
 * @param {object} env
 * @param {{ tenant_id: string, host: string|null, url: string, created_at: string, window_size: string, shows_page: number }} deleted
 */
export async function compareNext(env, deleted) {
  if (!deleted.shows_page) return;
  const next = await env.DB.prepare(
    `UPDATE captures SET text_changed = NULL, change_summary = NULL WHERE id = (
       SELECT id FROM captures
       WHERE tenant_id = ? AND host IS ? AND url = ? AND status = 'complete' AND created_at > ?
         AND ${windowSql()} = ? AND ${showsPageSql()}
       ORDER BY created_at LIMIT 1
     ) RETURNING id`,
  ).bind(deleted.tenant_id, deleted.host, deleted.url, deleted.created_at, deleted.window_size).first();
  if (next) await detectChange(env, next.id);
}

const BACKFILL_CURSOR_KEY = 'backfill:text-hash';

/**
 * The minute cron's backfill (sites PR 22): complete captures made before
 * change detection ran for every capture have no text hash. Hash up to
 * `limit` of them from their stored artifact, oldest first, and set
 * text_changed against the latest earlier capture of the same page that can be
 * compared and has a hash (one whose artifact is gone is skipped). A KV cursor
 * moves past captures whose artifact is gone, so they are tried once.
 *
 * @returns {Promise<number>} how many captures were looked at
 */
export async function backfillTextHashes(env, limit = 20) {
  const cursor = (await env.KV.get(BACKFILL_CURSOR_KEY)) ?? '|';
  const [afterAt, afterId] = cursor.split('|');
  const { results } = await env.DB.prepare(
    `SELECT id, tenant_id, host, url, created_at, artifacts, ${windowSql()} AS window_size, ${showsPageSql()} AS shows_page FROM captures
     WHERE status = 'complete' AND text_hash IS NULL
       AND (created_at > ? OR (created_at = ? AND id > ?))
     ORDER BY created_at, id LIMIT ?`,
  ).bind(afterAt, afterAt, afterId, limit).all();
  const rows = results ?? [];
  for (const c of rows) {
    let text = null;
    let hash = null;
    try {
      ({ text, hash } = await storedTextAndHash(env, parse(c.artifacts)));
    } catch {
      hash = null;
    }
    if (hash) {
      const previous = c.shows_page ? await env.DB.prepare(
        `SELECT text_hash FROM captures
         WHERE tenant_id = ? AND host IS ? AND url = ? AND status = 'complete' AND created_at < ? AND id != ?
           AND text_hash IS NOT NULL AND ${windowSql()} = ? AND ${showsPageSql()}
         ORDER BY created_at DESC LIMIT 1`,
      ).bind(c.tenant_id, c.host, c.url, c.created_at, c.id, c.window_size).first() : null;
      const changed = previous?.text_hash ? (previous.text_hash !== hash ? 1 : 0) : null;
      await env.DB.prepare(
        'UPDATE captures SET text_hash = ?, text_changed = COALESCE(text_changed, ?) WHERE id = ? AND text_hash IS NULL',
      ).bind(hash, changed, c.id).run();
      if (text !== null) await makeFindable(env, c.id, text);
    }
  }
  if (rows.length) {
    const last = rows[rows.length - 1];
    await env.KV.put(BACKFILL_CURSOR_KEY, `${last.created_at}|${last.id}`);
  }
  return rows.length;
}
