// tva
/*
 * change-detection.js -- did a page change since its previous capture?
 *
 * Runs for every completed capture (sites, phase 0221), not only scheduled
 * ones: the previous capture is the latest complete capture of the same URL in
 * the same account. Besides the HTML, header and screenshot diffs it records a
 * text level: a SHA-256 of the page's text (pageText below), so a change of
 * markup, scripts or tracking parameters doesn't count as a new version.
 *
 * The rule is written out in site/content/sites.md so anyone can recompute a
 * hash from the HTML in a signed bundle. Changing it means a new hash prefix.
 *
 * Tests: test/change-detection.test.js
 */

import { diffHtml, diffHeaders, diffScreenshot, computeChangeSummary } from './diff.js';

const DROP_ELEMENTS = /<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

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
  return String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(DROP_ELEMENTS, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, ref) => {
      if (ref[0] === '#') {
        const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      return NAMED_ENTITIES[ref.toLowerCase()] ?? match;
    })
    .replace(/\s+/g, ' ')
    .trim();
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
  return `sha256:${await sha256Hex(new TextEncoder().encode(pageText(html)))}`;
}

/**
 * The text hash of a stored capture: of its rendered HTML, or of the file's
 * bytes for a fetch capture. Null when the artifact is gone.
 */
async function storedTextHash(env, artifacts) {
  if (artifacts?.resource) {
    const obj = await env.BUCKET.get(artifacts.resource);
    return obj ? `sha256:${await sha256Hex(await obj.arrayBuffer())}` : null;
  }
  if (artifacts?.html) {
    const obj = await env.BUCKET.get(artifacts.html);
    return obj ? textHash(await obj.text()) : null;
  }
  return null;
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

const parse = (json) => {
  try { return json ? JSON.parse(json) : null; } catch { return null; }
};

/**
 * Records the text hash of a completed capture and, when the account has an
 * earlier complete capture of the same URL, its change summary against that
 * capture: `{ changed, html, screenshot, headers, text: { changed },
 * previousCaptureId }`. A previous capture without a text hash gets one.
 *
 * @param {object} env  Worker env with DB and BUCKET
 * @param {string} captureId
 * @returns {Promise<object|null>} the change summary, or null for a first capture
 */
export async function detectChange(env, captureId) {
  const current = await env.DB.prepare(
    "SELECT id, tenant_id, url, host, created_at, artifacts FROM captures WHERE id = ? AND status = 'complete'",
  ).bind(captureId).first();
  if (!current) return null;
  const currentArtifacts = parse(current.artifacts);
  const hash = await storedTextHash(env, currentArtifacts);

  const previous = await env.DB.prepare(
    `SELECT id, artifacts, text_hash FROM captures
     WHERE tenant_id = ? AND host IS ? AND url = ? AND status = 'complete' AND created_at < ? AND id != ?
     ORDER BY created_at DESC LIMIT 1`,
  ).bind(current.tenant_id, current.host, current.url, current.created_at, captureId).first();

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
  const textChanged = hash && previousHash ? hash !== previousHash : null;
  if (textChanged !== null) summary.text = { changed: textChanged };
  summary.previousCaptureId = previous.id;

  await env.DB.prepare(
    'UPDATE captures SET text_hash = ?, text_changed = ?, change_summary = ? WHERE id = ?',
  ).bind(hash, textChanged === null ? null : textChanged ? 1 : 0, JSON.stringify(summary), captureId).run();
  return summary;
}
