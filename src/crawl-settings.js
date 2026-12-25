// tva
/*
 * crawl-settings.js -- checks the settings of a crawl (spec section 3.1), the
 * same ones for starting a crawl and for its estimate.
 *
 * Tests: test/crawl-settings.test.js
 */

import { checkUrlForm, checkHost } from './url-validation.js';
import { parseQualifiedTimestamp } from './qualified-timestamp.js';
import { urlKey, cleanPathPrefix } from './crawl-urls.js';
import { NAME_RE } from './schedules.js';

export const MAX_CRAWL_PAGES = 10_000;
export const DEFAULT_CRAWL_PAGES = 100;
export const MAX_START_URLS = 100;
const MAX_PATH_PREFIX_CHARS = 1024;
// Hosts looked up when a crawl starts, as for a schedule (schedules.js). The tick and
// the queue consumer check every address again before its capture.
const MAX_HOSTS_CHECKED = 100;

/** What only a crawl that follows links has. */
const LINK_FIELDS = ['pathPrefix', 'maxDepth', 'maxPages', 'sitemap', 'robots'];
const FIELDS = ['url', 'urls', 'scope', ...LINK_FIELDS, 'qualifiedTimestamp', 'name', 'caseId'];

const isWhole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

/**
 * @typedef {object} CrawlSettings
 * @property {string|null} name
 * @property {'host'|'subdomains'|'list'} scope
 * @property {string[]} startUrls  The pages of a list, or where the crawl starts
 * @property {string|null} pathPrefix
 * @property {number|null} maxDepth
 * @property {number} maxPages  For a list, the number of its pages
 * @property {boolean} sitemap
 * @property {'respect'|'ignore'} robots
 * @property {boolean|null} qualifiedTimestamp  null follows the account
 * @property {unknown} caseId  As sent: checkCrawlCase (cases.js) checks it
 */

/**
 * @param {unknown} body
 * @param {object} env
 * @param {{ resolvers?: { resolve4: Function, resolve6: Function } }} [deps]
 * @returns {Promise<{ ok: true, settings: CrawlSettings } | { ok: false, status: number, detail: string }>}
 */
export async function validateCrawlSettings(body, env, { resolvers } = {}) {
  const fail = (detail, status = 400) => ({ ok: false, status, detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('Request body must be a JSON object');
  const has = (field) => Object.hasOwn(body, field);

  const unknown = unknownFields(body, FIELDS);
  if (unknown) return fail(unknown);

  const { scope = 'host', name = null } = body;
  if (!['host', 'subdomains', 'list'].includes(scope)) return fail("Field 'scope' must be 'host', 'subdomains' or 'list'");
  const isList = scope === 'list';
  const extra = isList ? LINK_FIELDS.find(has) : undefined;
  if (extra) return fail(`Field '${extra}' does not apply when scope is 'list'`);
  const links = checkLinkFields(body);
  if (!links.ok) return links;
  if (name !== null && (typeof name !== 'string' || !NAME_RE.test(name))) {
    return fail("Field 'name' must be 1-128 characters using letters, digits, spaces, and _ . : -");
  }
  const qualified = parseQualifiedTimestamp(body.qualifiedTimestamp, env);
  if (!qualified.ok) return qualified;

  // Last, because it asks DNS
  if (has('url') && has('urls')) return fail("Give either 'url' or 'urls', not both");
  if (!has('url') && !has('urls')) return fail("Field 'url' or 'urls' is required");
  const start = await checkAddresses(body, isList ? MAX_CRAWL_PAGES : MAX_START_URLS, resolvers);
  if (!start.ok) return start;
  // In a list the user named each address, so only the same address twice is one page
  const seen = new Set();
  const startUrls = start.urls.filter((url) => {
    const page = isList ? url : urlKey(url);
    return !seen.has(page) && seen.add(page);
  });

  return {
    ok: true,
    settings: {
      name,
      scope,
      startUrls,
      ...links.fields,
      ...(isList ? { maxPages: startUrls.length, sitemap: false } : {}),
      qualifiedTimestamp: qualified.value,
      caseId: body.caseId ?? null,
    },
  };
}

/**
 * Checks the crawl of a schedule: the settings of a crawl without its addresses, which
 * are those of the schedule.
 *
 * @param {unknown} value
 * @returns {{ ok: true, value: object|null|undefined } | { ok: false, status: number, detail: string }}
 *   value: the settings with their defaults, null for a schedule that captures its list, undefined when not given
 */
export function parseScheduleCrawl(value) {
  const fail = (detail) => ({ ok: false, status: 400, detail });
  if (value === undefined || value === null) return { ok: true, value };
  if (typeof value !== 'object' || Array.isArray(value)) return fail("Field 'crawl' must be an object or null");
  const unknown = unknownFields(value, ['scope', ...LINK_FIELDS], 'crawl.');
  if (unknown) return fail(unknown);
  const { scope = 'host' } = value;
  if (scope !== 'host' && scope !== 'subdomains') return fail("Field 'crawl.scope' must be 'host' or 'subdomains'");
  const links = checkLinkFields(value, 'crawl.');
  return links.ok ? { ok: true, value: { scope, ...links.fields } } : links;
}

function unknownFields(body, allowed, prefix = '') {
  const unknown = Object.keys(body).filter((field) => !allowed.includes(field));
  return unknown.length === 0 ? null
    : `Unknown field(s): ${unknown.map((f) => `'${prefix}${f}'`).join(', ')}. Allowed fields: ${allowed.map((f) => prefix + f).join(', ')}`;
}

/** The settings of a crawl that follows links, checked and with their defaults. */
function checkLinkFields(body, prefix = '') {
  const fail = (field, rule) => ({ ok: false, status: 400, detail: `Field '${prefix}${field}' must ${rule}` });
  const { pathPrefix = null, maxDepth = null, maxPages = DEFAULT_CRAWL_PAGES, sitemap = true, robots = 'respect' } = body;
  if (pathPrefix !== null) {
    if (typeof pathPrefix !== 'string' || !pathPrefix.startsWith('/')) return fail('pathPrefix', "start with '/'");
    if (pathPrefix.length > MAX_PATH_PREFIX_CHARS) return fail('pathPrefix', `have at most ${MAX_PATH_PREFIX_CHARS} characters`);
  }
  if (maxDepth !== null && !isWhole(maxDepth, 1, Number.MAX_SAFE_INTEGER)) return fail('maxDepth', 'be a whole number of 1 or more, or null');
  if (!isWhole(maxPages, 1, MAX_CRAWL_PAGES)) return fail('maxPages', `be a whole number from 1 to ${MAX_CRAWL_PAGES}`);
  if (typeof sitemap !== 'boolean') return fail('sitemap', 'be true or false');
  if (robots !== 'respect' && robots !== 'ignore') return fail('robots', "be 'respect' or 'ignore'");
  return { ok: true, fields: { pathPrefix: pathPrefix === null ? null : cleanPathPrefix(pathPrefix), maxDepth, maxPages, sitemap, robots } };
}

/** The addresses of a body. The form of each is checked, and the DNS of the first hosts. */
async function checkAddresses(body, max, resolvers) {
  const fail = (detail, status = 400) => ({ ok: false, status, detail });
  const one = Object.hasOwn(body, 'url');
  if (one && typeof body.url !== 'string') return fail("Field 'url' must be a string");
  if (!one && (!Array.isArray(body.urls) || !isWhole(body.urls.length, 1, max))) {
    return fail(`Field 'urls' must be an array of 1 to ${max} URLs`);
  }
  const given = one ? [body.url] : body.urls;
  const bad = given.findIndex((url) => typeof url !== 'string');
  if (bad !== -1) return fail(`Field 'urls[${bad}]' must be a string`);

  // SECURITY: WRL reads robots.txt and the sitemap only of hosts that start addresses
  // name. At most 100 of those exist, so each of them is looked up here.
  const refused = (i, { status, detail }) => fail(one ? detail : `urls[${i}]: ${detail}`, status);
  const urls = [];
  const hosts = new Map(); // host name -> place of its first address
  for (const [i, raw] of given.entries()) {
    const form = checkUrlForm(raw);
    if (!form.ok) return refused(i, form);
    urls.push(form.url);
    if (!form.ip && !hosts.has(form.hostname)) hosts.set(form.hostname, i);
  }
  const checks = await Promise.all([...hosts].slice(0, MAX_HOSTS_CHECKED).map(async ([hostname, i]) => [i, await checkHost(hostname, resolvers)]));
  const failed = checks.find(([, check]) => !check.ok);
  return failed ? refused(...failed) : { ok: true, urls };
}
