// tva
/*
 * robots.js -- robots.txt for crawls (spec section 3.5, RFC 9309).
 *
 * A single capture is a person naming one page, and WRL doesn't read robots.txt
 * for it. In a crawl WRL chooses the pages, so a crawl follows it.
 *
 * The file comes from the site that is crawled, so nothing in it is trusted:
 * every redirect goes through validateUrl(), at most MAX_ROBOTS_BYTES are read,
 * and patterns are matched by the loop in matches(), which counts its steps,
 * never by a regular expression built from them.
 *
 * Tests: test/robots.test.js
 */

import { validateUrl, UNRESOLVED_HOST } from './url-validation.js';

/** The name a group in robots.txt has to have for WRL, also in the User-Agent WRL sends. */
export const CRAWLER_NAME = 'WebResourceLedger';
export const USER_AGENT = `${CRAWLER_NAME}/1.0 (+https://webresourceledger.com)`;
export const MAX_ROBOTS_BYTES = 500 * 1024;
export const MAX_CRAWL_DELAY_SECONDS = 3600;
const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_SITEMAP_LINES = 50;
// Steps the matcher may take for one address over all rules. An ordinary file
// of 5,000 patterns with * needs about 300,000.
const MAX_MATCH_STEPS = 2_000_000;

/**
 * What a robots.txt says to WRL: the rules of the groups that name it, or of
 * the * groups when none does, longest first and Allow before Disallow.
 *
 * @param {string} text
 * @returns {{ rules: Array<{ allow: boolean, pattern: string }>, crawlDelay: number|null, sitemaps: string[] }}
 */
export function parseRobots(text) {
  const named = { found: false, rules: [], delay: null };
  const any = { found: false, rules: [], delay: null };
  const sitemaps = new Set();
  // The groups the current lines belong to. A group starts at the first
  // User-agent line after a rule; other lines don't end the list of names.
  let current = new Set();
  let sawRule = true;

  for (const line of text.replace(/^\ufeff/, '').split(/\r\n|\r|\n/)) {
    const content = line.split('#', 1)[0];
    const colon = content.indexOf(':');
    if (colon === -1) continue;
    const field = content.slice(0, colon).trim().toLowerCase();
    const value = content.slice(colon + 1).trim();

    if (field === 'user-agent') {
      if (sawRule) current = new Set();
      sawRule = false;
      if (value.startsWith('*')) current.add(any);
      else if (/^[a-z_-]*/i.exec(value)[0].toLowerCase() === CRAWLER_NAME.toLowerCase()) current.add(named);
      for (const group of current) group.found = true;
    } else if (field === 'allow' || field === 'disallow') {
      sawRule = true;
      if (!value) continue; // "Disallow:" forbids nothing
      const rule = { allow: field === 'allow', pattern: normalize(value) };
      for (const group of current) group.rules.push(rule);
    } else if (field === 'crawl-delay') {
      const seconds = Number(value);
      if (seconds > 0) {
        for (const group of current) group.delay = Math.min(MAX_CRAWL_DELAY_SECONDS, Math.max(seconds, group.delay ?? 0));
      }
    } else if (field === 'sitemap' && sitemaps.size < MAX_SITEMAP_LINES && /^https?:\/\//i.test(value) && URL.canParse(value)) {
      sitemaps.add(new URL(value).href);
    }
  }

  const group = named.found ? named : any;
  const rules = group.rules.sort((a, b) => b.pattern.length - a.pattern.length || Number(b.allow) - Number(a.allow));
  return { rules, crawlDelay: group.delay, sitemaps: [...sitemaps] };
}

/**
 * Whether the rules let WRL crawl an address. The longest matching rule
 * decides. Rules that take more than MAX_MATCH_STEPS to compare count as "no".
 *
 * @param {{ rules: Array<{ allow: boolean, pattern: string }> }} robots  from parseRobots()
 * @param {string} address
 * @param {{ steps: number }} [shared]  Steps left for many addresses together; this one is taken off
 * @returns {boolean|null}  null when the shared steps ran out: ask again later
 */
export function robotsAllows({ rules }, address, shared = { steps: Infinity }) {
  const { pathname, search } = new URL(address);
  const path = normalize(pathname + search);
  const start = Math.min(MAX_MATCH_STEPS, shared.steps);
  const budget = { steps: start };
  let verdict = true;
  for (const { allow, pattern } of rules) {
    const matched = matches(pattern, path, budget);
    if (budget.steps < 0) {
      verdict = start < MAX_MATCH_STEPS ? null : false;
      break;
    }
    if (matched) {
      verdict = allow;
      break;
    }
  }
  shared.steps -= start - Math.max(0, budget.steps);
  return verdict;
}

/**
 * Whether a pattern matches the start of a path. * stands for any characters,
 * $ at the end for the end of the path. Goes back to the last * only, so the
 * steps are at most path times pattern.
 */
function matches(pattern, path, budget) {
  const toEnd = pattern.endsWith('$');
  const glob = toEnd ? pattern.slice(0, -1) : `${pattern}*`;
  let p = 0;
  let g = 0;
  let star = -1;
  let starAt = 0;
  while (p < path.length) {
    if (--budget.steps < 0) return false;
    if (glob[g] === '*') {
      star = g++;
      starAt = p;
      if (g === glob.length) return true;
    } else if (g < glob.length && glob[g] === path[p]) {
      g++;
      p++;
    } else if (star !== -1) {
      g = star + 1;
      p = ++starAt;
    } else {
      return false;
    }
  }
  while (glob[g] === '*') g++;
  return g === glob.length;
}

/**
 * One way of writing a path (RFC 9309, section 2.2.2): characters outside
 * ASCII percent-encoded, encoded letters, digits and -._~ decoded, the other
 * codes in upper case.
 */
function normalize(path) {
  return path.replace(/%[0-9a-f]{2}|[^\x21-\x7e]/giu, (part) => {
    if (part[0] !== '%') return encodeURIComponent(part.isWellFormed() ? part : '\ufffd');
    const char = String.fromCharCode(parseInt(part.slice(1), 16));
    return /[a-z0-9\-._~]/i.test(char) ? char : part.toUpperCase();
  });
}

/**
 * Reads the robots.txt of an origin.
 *
 * `ok: true` with the text to go by: the file, or '' when the site has none
 * (4xx, or more than five redirects). `ok: false` when the site gave no answer
 * to go by (5xx, network error, a redirect WRL doesn't follow): nothing on the
 * host may be crawled, and the caller tries again. `refused` says that WRL
 * doesn't go to this host at all, because its address is not public.
 *
 * @param {string} origin  e.g. https://example.com
 * @param {{ fetchImpl?: typeof fetch, resolvers?: { resolve4: Function, resolve6: Function } }} [deps]
 * @returns {Promise<{ ok: true, status: number, text: string, sha256: string|null } | { ok: false, status: number|null, detail: string, refused?: boolean }>}
 */
export async function fetchRobots(origin, { fetchImpl = fetch, resolvers } = {}) {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  let address = `${origin}/robots.txt`;
  let status = null;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      // SECURITY: each hop, so a redirect can't lead WRL to a private address
      const check = resolvers ? await validateUrl(address, resolvers) : await validateUrl(address);
      if (!check.ok) return { ok: false, status: null, detail: check.detail, refused: hop === 0 && check.detail !== UNRESOLVED_HOST };
      const res = await fetchImpl(check.url, {
        redirect: 'manual',
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/plain, */*;q=0.5' },
        signal,
      });
      status = res.status;
      if (status >= 500) {
        await res.body?.cancel();
        return { ok: false, status, detail: `robots.txt answered with HTTP ${status}` };
      }
      const location = res.headers.get('location');
      if (status >= 300 && status < 400 && location && URL.canParse(location, check.url)) {
        await res.body?.cancel();
        address = new URL(location, check.url).href;
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel();
        return { ok: true, status, text: '', sha256: null };
      }
      const bytes = await readStart(res, MAX_ROBOTS_BYTES);
      return { ok: true, status, text: wholeLines(bytes), sha256: await sha256(bytes) };
    }
    return { ok: true, status, text: '', sha256: null };
  } catch (err) {
    // Network error, time-out or a body that broke off: the caller logs it
    return { ok: false, status, detail: String(err?.message ?? err).slice(0, 120) };
  }
}

/** The first maxBytes of a body. */
async function readStart(res, maxBytes) {
  const out = new Uint8Array(maxBytes);
  let size = 0;
  const reader = res.body?.getReader();
  while (reader && size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) return out.subarray(0, size);
    const part = value.subarray(0, maxBytes - size);
    out.set(part, size);
    size += part.byteLength;
  }
  await reader?.cancel();
  return out.subarray(0, size);
}

/** The text of the bytes, without the last line when the file was cut there: half a rule is another rule. */
function wholeLines(bytes) {
  const text = new TextDecoder().decode(bytes);
  return bytes.byteLength < MAX_ROBOTS_BYTES ? text : text.slice(0, Math.max(0, text.lastIndexOf('\n')));
}

async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return `sha256:${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
