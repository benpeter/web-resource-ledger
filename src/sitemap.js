/**
 * Sitemap reading for bulk capture (phase 0130).
 *
 * readSitemap() fetches a sitemap, or a sitemap index and up to
 * MAX_CHILD_SITEMAPS of its child sitemaps, and returns up to MAX_SITEMAP_URLS
 * page URLs. Every fetch, including each redirect hop, goes through the same
 * validateUrl() check as captures, so a sitemap can't point WRL at a private
 * address.
 */
import { decodeEntities } from './html-entities.js';
import { validateUrl } from './url-validation.js';

export const MAX_SITEMAP_URLS = 200;
export const MAX_CHILD_SITEMAPS = 10;
export const MAX_SITEMAP_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 10_000;
const USER_AGENT = 'WebResourceLedger/1.0 (+https://webresourceledger.com)';

/**
 * The contents of the elements <name>...</name>, in upper or lower case. A search
 * for the two tags, not a regular expression: the file comes from any site, and an
 * expression that has to find the closing tag can take minutes for a small file.
 *
 * @param {string} xml
 * @param {string} lower  The same text with A-Z in lower case
 */
function* elements(xml, lower, name) {
  const open = `<${name}>`;
  const close = `</${name}>`;
  let start = lower.indexOf(open);
  while (start !== -1) {
    const end = lower.indexOf(close, start + open.length);
    if (end === -1) return;
    yield { text: xml.slice(start + open.length, end).trim(), lower: lower.slice(start + open.length, end).trim() };
    start = lower.indexOf(open, end + close.length);
  }
}

/** The address in a <loc>, which may be written as CDATA. */
function readLoc(text) {
  const cdata = text.startsWith('<![CDATA[') && text.endsWith(']]>');
  return (cdata ? text.slice(9, -3) : decodeEntities(text)).trim();
}

/**
 * Extract <loc> values. Namespaced locations such as <image:loc> don't match.
 * @returns {{ type: 'urlset'|'index'|'unknown', locs: string[], entries: Array<{ loc: string, lastmod: string|null }> }}
 */
export function parseSitemap(xml) {
  const type = /<sitemapindex[\s>]/i.test(xml) ? 'index' : /<urlset[\s>]/i.test(xml) ? 'urlset' : 'unknown';
  // Only A-Z: other letters can get longer in lower case, and the positions have to match
  const lower = xml.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const locs = [];
  for (const { text } of elements(xml, lower, 'loc')) {
    const loc = readLoc(text);
    if (loc) locs.push(loc);
  }
  const entries = [];
  for (const block of elements(xml, lower, 'url')) {
    const [loc] = elements(block.text, block.lower, 'loc');
    const value = loc ? readLoc(loc.text) : '';
    if (!value) continue;
    const [lastmod] = elements(block.text, block.lower, 'lastmod');
    entries.push({ loc: value, lastmod: lastmod ? parseLastmod(lastmod.text) : null });
  }
  return { type, locs, entries };
}

const LASTMOD_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LASTMOD_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * A sitemap <lastmod> (W3C datetime) as an ISO time in UTC, or null. A date
 * without a time counts from the start of that day in UTC.
 */
export function parseLastmod(raw) {
  const s = String(raw ?? '').trim();
  let iso = null;
  if (LASTMOD_DATE.test(s)) iso = `${s}T00:00:00Z`;
  else if (LASTMOD_TIME.test(s)) iso = s;
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function httpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** Read a body up to maxBytes; null when it is larger. */
async function readCapped(res, maxBytes) {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.byteLength; }
  return out;
}

async function fetchChecked(rawUrl, { fetchImpl, resolvers }) {
  let current = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = resolvers ? await validateUrl(current, resolvers) : await validateUrl(current);
    if (!check.ok) return { ok: false, status: 400, detail: `Sitemap URL refused: ${check.detail}` };

    let res;
    try {
      res = await fetchImpl(check.url, {
        redirect: 'manual',
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/xml, text/xml;q=0.9, */*;q=0.5' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch (err) {
      return { ok: false, status: 502, detail: `Could not fetch the sitemap: ${String(err?.message ?? err).slice(0, 120)}` };
    }

    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, check.url).href;
      continue;
    }
    if (!res.ok) return { ok: false, status: 502, detail: `The sitemap answered with HTTP ${res.status}` };

    const bytes = await readCapped(res, MAX_SITEMAP_BYTES);
    if (bytes === null) return { ok: false, status: 422, detail: 'The sitemap is larger than 5 MB' };
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
      return { ok: false, status: 422, detail: 'Compressed sitemaps (.xml.gz) are not supported; use the uncompressed sitemap' };
    }
    return { ok: true, url: check.url, text: new TextDecoder().decode(bytes) };
  }
  return { ok: false, status: 502, detail: 'The sitemap redirected too many times' };
}

/**
 * @param {string} rawUrl
 * @param {{ fetchImpl?: typeof fetch, resolvers?: { resolve4: Function, resolve6: Function }, maxUrls?: number, maxChildSitemaps?: number, stopAtMaxUrls?: boolean }} [opts]
 *   maxUrls and maxChildSitemaps raise the limits for site checks (phase 0224).
 *   stopAtMaxUrls: no more child sitemaps once there are maxUrls URLs, so a site
 *   can't fill the memory with URLs that only count for the total (phase 0292)
 *   files: the same URLs by the sitemap file that lists them
 * @returns {Promise<
 *   { ok: true, urls: string[], files: string[][], total: number, truncated: boolean, sitemapsRead: number } |
 *   { ok: false, status: number, detail: string }
 * >}
 */
export async function readSitemap(rawUrl, { fetchImpl = fetch, resolvers, maxUrls = MAX_SITEMAP_URLS, maxChildSitemaps = MAX_CHILD_SITEMAPS, stopAtMaxUrls = false } = {}) {
  const opts = { fetchImpl, resolvers };
  const first = await fetchChecked(rawUrl, opts);
  if (!first.ok) return first;

  const parsed = parseSitemap(first.text);
  if (parsed.type === 'unknown') {
    return { ok: false, status: 422, detail: 'That URL is not a sitemap (no <urlset> or <sitemapindex> found)' };
  }

  const urls = [];
  const lastmod = {};
  const files = [];
  const seen = new Set();
  let total = 0;
  let sitemapsRead = 1;
  let unread = 0;

  const add = (loc, mod = null) => {
    const u = httpUrl(loc);
    if (!u || seen.has(u)) return;
    seen.add(u);
    total++;
    if (urls.length < maxUrls) {
      urls.push(u);
      if (mod) lastmod[u] = mod;
    }
  };
  const addAll = (p) => {
    const mods = new Map(p.entries.map((e) => [e.loc, e.lastmod]));
    const start = urls.length;
    for (const loc of p.locs) add(loc, mods.get(loc) ?? null);
    files.push(urls.slice(start));
  };

  if (parsed.type === 'index') {
    for (const child of parsed.locs) {
      if (sitemapsRead - 1 >= maxChildSitemaps || (stopAtMaxUrls && urls.length >= maxUrls)) { unread++; continue; }
      const res = await fetchChecked(child, opts);
      sitemapsRead++;
      if (!res.ok) { unread++; continue; }
      addAll(parseSitemap(res.text));
    }
  } else {
    addAll(parsed);
  }

  return { ok: true, urls, files, lastmod, total, truncated: total > urls.length || unread > 0, sitemapsRead };
}
