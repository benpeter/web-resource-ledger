// tva
/*
 * search.js -- find captures by words on the page (phase 0338)
 *
 * D1 has an FTS5 index of the page texts, one entry per different text of an
 * account (migration 0041). It holds no copy of the text, so the words around a
 * match are read from the capture's text file in R2.
 *
 * - All words of a search have to be there, in any order. Words in quotation
 *   marks have to stand together. The last word can be the beginning of one.
 * - The tenant is in the index as a word of its own, and in every query.
 * - Triggers take a text out of the index when its last capture is deleted.
 *
 * Tests: test/search-text.test.js
 */

import { pageText, storedText } from './change-detection.js';
import { MAX_SEARCH_TEXT, indexText } from './search-index.js';
import { log } from './log.js';

export const MAX_SEARCH = 2048;
const MAX_TERMS = 32;
const MIN_PREFIX = 3;
const SNIPPET_BEFORE = 80;
const SNIPPET_AFTER = 160;
const SNIPPET_READS = 5;

const LETTER = /[\p{L}\p{N}]/u;

/**
 * What a part of an address looks like in a stored URL: lower case, without the
 * scheme, and with umlauts and the like encoded, as punycode in the host and as
 * UTF-8 in the path. Which of the two it is can't be known, so there can be two.
 *
 * @param {string} text  What the user typed or pasted
 * @returns {string[]}
 */
export function addressParts(text) {
  const part = text.trim().replace(/^https?:\/\//i, '');
  const parts = [part.replace(/[^\0-\x7f]+/g, encodeURIComponent)];
  if (parts[0] !== part && URL.canParse(`https://${part}`)) {
    parts.push(new URL(`https://${part}`).href.slice('https://'.length).replace(/\/$/, ''));
  }
  return parts.map((p) => p.toLowerCase());
}

/** One word that names the tenant in the index. */
const tenantWord = (tenantId) => 't' + [...new TextEncoder().encode(tenantId)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** The words and phrases of a search: { text, prefix }. */
function parseTerms(q) {
  const terms = [];
  // A control character, NUL above all, would end the query for FTS5
  for (const [, phrase, word] of q.replace(/\p{Cc}/gu, ' ').matchAll(/["“”„]([^"“”„]*)["“”]|([^\s"“”„]+)/g)) {
    const text = phrase ?? word;
    if (LETTER.test(text)) terms.push({ text, prefix: phrase === undefined });
  }
  // Only the last word can be unfinished, and one letter would find everything
  return terms.slice(0, MAX_TERMS).map(({ text, prefix }, i, all) => ({ text, prefix: prefix && i === all.length - 1 && text.length >= MIN_PREFIX }));
}

/**
 * The condition that finds the captures of a tenant whose address contains the
 * search, or whose page has its words. A withheld capture isn't found.
 *
 * @param {string} tenantId
 * @param {string} q
 * @returns {{ sql: string, params: string[] }}
 */
export function searchCondition(tenantId, q) {
  const parts = addressParts(q);
  const address = parts.map(() => "instr(lower(substr(url, instr(url, '://') + 3)), ?) > 0").join(' OR ');
  const terms = parseTerms(q);
  // Each term is an FTS5 string, so nothing in it is read as an operator
  const words = terms.map(({ text, prefix }) => `"${text.replaceAll('"', '')}"${prefix ? '*' : ''}`).join(' AND ');
  return {
    sql: `quarantined = 0 AND rowid IN (
      SELECT rowid FROM captures WHERE tenant_id = ? AND (${address})${terms.length === 0 ? '' : `
      UNION ALL
      SELECT c.rowid FROM search_index
        CROSS JOIN search_texts s ON s.id = search_index.rowid AND s.tenant_id = ?
        CROSS JOIN captures c ON c.tenant_id = s.tenant_id AND c.text_hash = s.text_hash
        WHERE search_index MATCH ?`})`,
    params: [tenantId, ...parts, ...(terms.length === 0 ? [] : [tenantId, `tenant : "${tenantWord(tenantId)}" AND text : (${words})`])],
  };
}

/** Lower case and without accents, each character still in its place. */
function fold(text) {
  return text.replace(/[^\0-\x7f]/gu, (c) => (c.length === 1 ? c.normalize('NFD')[0].toLowerCase()[0] : c)).toLowerCase();
}

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A term as the index matches it: whole words, anything but letters between them. */
function termPattern({ text, prefix }) {
  const words = fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(escapeRegExp);
  return new RegExp(`(?<![\\p{L}\\p{N}])${words.join('[^\\p{L}\\p{N}]+')}${prefix ? '[\\p{L}\\p{N}]*' : '(?![\\p{L}\\p{N}])'}`, 'u');
}

/** Whether a short text, such as a note, has all words of a search. */
export function hasAllWords(text, q) {
  const terms = parseTerms(q);
  const folded = fold(text);
  return terms.length > 0 && terms.every((term) => termPattern(term).test(folded));
}

/**
 * The first place in a page's text that has a word of the search.
 *
 * @param {string} text
 * @param {string} q
 * @returns {{ before: string, match: string, after: string } | null}
 */
export function snippetOf(text, q) {
  const folded = fold(text);
  const places = parseTerms(q).map((term) => termPattern(term).exec(folded)).filter(Boolean);
  if (places.length === 0) return null;
  const first = places.reduce((a, b) => (b.index < a.index ? b : a));
  const start = first.index;
  const end = start + first[0].length;
  let before = text.slice(Math.max(0, start - SNIPPET_BEFORE), start);
  let after = text.slice(end, end + SNIPPET_AFTER);
  if (start > SNIPPET_BEFORE) before = `…${before.slice(Math.max(0, before.indexOf(' ')))}`;
  if (end + SNIPPET_AFTER < text.length) after = `${after.includes(' ') ? after.slice(0, after.lastIndexOf(' ') + 1) : after}…`;
  return { before, match: text.slice(start, end), after };
}

/** What is wrong with a search, or null. */
export function searchError(q) {
  return q.trim() === '' || q.length > MAX_SEARCH ? `must be 1 to ${MAX_SEARCH} characters.` : null;
}

/**
 * The words around the match, for captures that a search found. A capture that
 * was found by its address only has none.
 *
 * @param {object} env
 * @param {object[]} records  captures as rowToCapture gives them
 * @param {string} q
 * @returns {Promise<Map<string, object>>} by capture ID
 */
export async function snippets(env, records, q) {
  const found = new Map();
  const todo = records.filter((record) => record.status === 'complete' && record.artifacts?.html);
  const next = async () => {
    for (let record = todo.shift(); record; record = todo.shift()) {
      const text = await storedText(env, record.artifacts);
      const snippet = text === null ? null : snippetOf(text.slice(0, MAX_SEARCH_TEXT), q);
      if (snippet) found.set(record.captureId, snippet);
    }
  };
  await Promise.all(Array.from({ length: SNIPPET_READS }, next));
  return found;
}

/**
 * The items of a case that a search finds: captures by address, page text or
 * note, and the owner's own files by address or note, as WRL does not have
 * their content. A withheld capture is found by its note only.
 *
 * @param {{ items: object[], files: object[] }} all  From listCaseItems and listCaseFiles
 * @returns {Promise<{ items: object[], files: object[], snippets: Map<string, object> }>}
 */
export async function searchCase(env, tenantId, caseId, { items, files }, q) {
  const { sql, params } = searchCondition(tenantId, q);
  const { results } = await env.DB.prepare(
    `SELECT id FROM captures WHERE tenant_id = ? AND id IN (SELECT capture_id FROM case_items WHERE case_id = ?) AND ${sql}`,
  ).bind(tenantId, caseId, ...params).all();
  const ids = new Set(results.map((row) => row.id));
  const found = items.filter((item) => ids.has(item.captureId) || hasAllWords(item.note, q));
  const address = q.trim().toLowerCase();
  return {
    items: found,
    files: files.filter(({ note, pageUrl }) => hasAllWords(note, q) || (pageUrl ?? '').toLowerCase().includes(address)),
    snippets: await snippets(env, found.filter((item) => ids.has(item.captureId)), q),
  };
}

const BACKFILL_CURSOR_KEY = 'backfill:search-text';
const DONE = 'done';

/**
 * The minute cron's backfill: up to `limit` captures from before phase 0338,
 * oldest first. Each gets its text stored as a file of its own, as new captures
 * have it, and goes into the index. A KV cursor moves past each capture once,
 * and says DONE at the end: from then on the backfill reads one KV key.
 *
 * @returns {Promise<number>} how many captures were looked at
 */
export async function backfillSearch(env, limit = 20) {
  const cursor = (await env.KV.get(BACKFILL_CURSOR_KEY)) ?? '|';
  if (cursor === DONE) return 0;
  const [afterAt, afterId] = cursor.split('|');
  const { results } = await env.DB.prepare(
    `SELECT id, created_at, artifacts FROM captures
     WHERE status = 'complete' AND text_hash IS NOT NULL AND json_extract(artifacts, '$.html') IS NOT NULL
       AND (created_at > ? OR (created_at = ? AND id > ?))
     ORDER BY created_at, id LIMIT ?`,
  ).bind(afterAt, afterAt, afterId, limit).all();
  for (const row of results) {
    try {
      await backfillOne(env, row.id, JSON.parse(row.artifacts));
    } catch (err) {
      await log(env, 4, 'capture', { event: 'search.backfill_fail', captureId: row.id, errorMessage: String(err?.message ?? '').slice(0, 256) });
    }
  }
  const last = results.at(-1);
  await env.KV.put(BACKFILL_CURSOR_KEY, last ? `${last.created_at}|${last.id}` : DONE);
  return results.length;
}

async function backfillOne(env, captureId, artifacts) {
  let text;
  if (artifacts.text) {
    text = await storedText(env, artifacts);
  } else {
    const html = await env.BUCKET.get(artifacts.html);
    if (!html) return; // its files are gone
    text = pageText(await html.text());
    const key = `captures/${captureId}/text.txt`;
    await env.BUCKET.put(key, text, { httpMetadata: { contentType: 'text/plain; charset=utf-8' } });
    const { meta } = await env.DB.prepare("UPDATE captures SET artifacts = json_set(artifacts, '$.text', ?) WHERE id = ?").bind(key, captureId).run();
    if (meta.changes === 0) { // deleted meanwhile
      await env.BUCKET.delete(key);
      return;
    }
  }
  if (text !== null) await indexText(env, captureId, text);
}
