// tva
/**
 * Two complete captures next to each other, for the API and the MCP tool
 * diff_captures.
 *
 * A part that WRL does not compare has `compared: false` (phase 0372): the headers
 * when they were recorded in different ways, HTML and text over their limits, and
 * what one of the captures does not have, as a captured file has no text. Its
 * `changed` then only says whether WRL knows that the two are not the same.
 *
 * Tests: test/compare.test.js
 */

import { storedText } from './change-detection.js';
import { computeChangeSummary, diffHeaders, diffHtml, diffScreenshot, diffText } from './diff.js';
import { log } from './log.js';

export const SECTIONS = ['html', 'screenshot', 'headers', 'text'];
// Both are in memory at once
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const NO_HTML_DIFF = { stats: { additions: 0, deletions: 0 }, hunks: [] };
const NO_TEXT_DIFF = { stats: { addedWords: 0, removedWords: 0 }, segments: [] };

/**
 * @param {object} env
 * @param {object} base    A complete capture record
 * @param {object} target  A complete capture record
 * @param {string[]} [sections]
 * @returns {Promise<{ summary: object, html?: object, screenshot?: object, headers?: object, text?: object }>}
 */
export async function compareCaptures(env, base, target, sections = SECTIONS) {
  const compare = { html: compareHtml, screenshot: compareScreenshot, headers: compareHeaders, text: compareText };
  const parts = {};
  for (const name of SECTIONS) {
    if (sections.includes(name)) parts[name] = await compare[name](env, base, target);
  }
  const { changed, ...summary } = computeChangeSummary(parts.html, parts.headers, parts.screenshot);
  if (parts.text) summary.text = { changed: parts.text.changed, ...(parts.text.compared === false ? { compared: false } : {}) };
  return { summary: { changed: changed || Boolean(parts.text?.changed), sections: summary }, ...parts };
}

/** Size and ETag of a file of both captures, null where there is none. */
function heads(env, base, target, name) {
  return Promise.all([base, target].map(({ artifacts }) => (artifacts?.[name] ? env.BUCKET.head(artifacts[name]) : null)));
}

async function compareHtml(env, base, target) {
  const [a, b] = await heads(env, base, target, 'html');
  if (!a || !b) return { changed: Boolean(a || b), compared: false, truncated: false, ...NO_HTML_DIFF };
  if (a.etag === b.etag) return { changed: false, truncated: false, ...NO_HTML_DIFF };
  if (Math.max(a.size, b.size) > MAX_HTML_BYTES) return { changed: true, compared: false, truncated: true, ...NO_HTML_DIFF };
  const [baseHtml, targetHtml] = await Promise.all([base, target].map(async ({ artifacts }) => (await env.BUCKET.get(artifacts.html)).text()));
  return diffHtml(baseHtml, targetHtml);
}

async function compareScreenshot(env, base, target) {
  const [a, b] = await heads(env, base, target, 'screenshot');
  return { ...diffScreenshot(a?.etag, b?.etag), ...(a && b ? {} : { compared: false }) };
}

async function compareHeaders(env, base, target) {
  const [a, b] = await Promise.all([base, target].map(async ({ captureId, artifacts }) => {
    const stored = artifacts?.headers ? await env.BUCKET.get(artifacts.headers) : null;
    try {
      return stored && JSON.parse(await stored.text());
    } catch (err) {
      await log(env, 4, 'capture', { event: 'capture.diff_headers_parse_fail', captureId, errorMessage: String(err?.message ?? '').slice(0, 128) });
      return null;
    }
  }));
  return diffHeaders(a, b);
}

async function compareText(env, base, target) {
  // One after the other: without a text file each is read from up to 15 MB of HTML
  const baseText = await storedText(env, base.artifacts);
  const targetText = await storedText(env, target.artifacts);
  if (baseText !== null && targetText !== null) {
    const diff = diffText(baseText, targetText);
    // Over its limit diffText has no segments
    return diff.truncated && diff.segments.length === 0 ? { ...diff, compared: false } : diff;
  }
  const [a, b] = await heads(env, base, target, 'resource');
  if (a && a.etag === b?.etag) return { changed: false, truncated: false, ...NO_TEXT_DIFF };
  return { changed: Boolean(a || b) || baseText !== targetText, compared: false, truncated: false, ...NO_TEXT_DIFF };
}

/**
 * Why a part has `compared: false`, for MCP and the dashboard. The dashboard takes
 * the source of this function (ui-diff.js), so it uses nothing from outside.
 *
 * @param {'text'|'HTML'|'screenshot'} name
 * @param {{ changed: boolean, truncated?: boolean }} part
 * @returns {string}
 */
export function whyNotCompared(name, { changed, truncated }) {
  const limit = name === 'HTML' ? 'larger than 2 MB' : 'longer than 500,000 characters';
  const reason = truncated ? `the ${name} of one of the captures is ${limit}` : `one of the captures has no ${name}`;
  return `not compared, because ${reason}.${changed ? ' The two are not the same.' : ''}`;
}
