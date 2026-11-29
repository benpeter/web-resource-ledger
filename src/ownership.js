// tva
/*
 * ownership.js -- proof that an account controls a site (sites PR 13).
 *
 * The account gets a token for the site and puts it online, either in the
 * file https://{host}/.well-known/wrl-site-verification.txt or in a DNS TXT
 * record at _wrl.{host}. WRL fetches the file through the same URL check as
 * captures (no private addresses; redirects only on the same host) and reads
 * the TXT record through DNS over HTTPS.
 *
 * A verified site is checked again every 30 days, and daily after a miss;
 * three misses in a row drop the proof. A public page history needs it.
 */

import { validateUrl } from './url-validation.js';
import { hostOf } from './host.js';
import { log } from './log.js';
import { recordOwnershipCheck, listSitesDueForOwnershipRecheck, getSiteSettings } from './db.js';

export const OWNERSHIP_FILE_PATH = '/.well-known/wrl-site-verification.txt';
const DOH_URL = 'https://cloudflare-dns.com/dns-query';
const MAX_FILE_BYTES = 4096;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 10_000;
const USER_AGENT = 'WRL-Site-Verification/1.0 (+https://docs.webresourceledger.com/sites/)';
export const OWNERSHIP_MAX_FAILURES = 3;

/** A new token: wrl-site-verification= and 32 hex characters. */
export function newOwnershipToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return 'wrl-site-verification=' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const ownershipFileUrl = (host) => `https://${host}${OWNERSHIP_FILE_PATH}`;
/** The DNS name for the TXT record; a port is not part of it. */
export const ownershipDnsName = (host) => `_wrl.${host.replace(/:\d+$/, '')}`;

/** Fetches the verification file; { text } or { error }. */
async function fetchFile(host, { fetchImpl, resolvers }) {
  let current = ownershipFileUrl(host);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = resolvers ? await validateUrl(current, resolvers) : await validateUrl(current);
    if (!check.ok) return { error: `the file address was refused (${check.detail})` };
    let res;
    try {
      res = await fetchImpl(check.url, {
        redirect: 'manual',
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/plain, */*;q=0.5' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch (err) {
      return { error: `the file could not be fetched (${String(err?.message ?? err).slice(0, 120)})` };
    }
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      const next = new URL(location, check.url).href;
      if (hostOf(next) !== host) return { error: 'the file redirected to another host' };
      current = next;
      continue;
    }
    if (!res.ok) return { error: `the file answered with HTTP ${res.status}` };
    const text = (await res.text()).slice(0, MAX_FILE_BYTES);
    return { text };
  }
  return { error: 'the file redirected too many times' };
}

/** TXT record strings at the name, through DNS over HTTPS; { records } or { error }. */
async function fetchTxt(name, { fetchImpl }) {
  let res;
  try {
    res = await fetchImpl(`${DOH_URL}?name=${encodeURIComponent(name)}&type=TXT`, {
      headers: { Accept: 'application/dns-json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    return { error: `the DNS lookup failed (${String(err?.message ?? err).slice(0, 120)})` };
  }
  if (!res.ok) return { error: `the DNS lookup answered with HTTP ${res.status}` };
  let body;
  try { body = await res.json(); } catch { return { error: 'the DNS lookup gave no answer' }; }
  // A TXT record can be split into several quoted strings; join them.
  const records = (body?.Answer ?? [])
    .filter((a) => a.type === 16 && typeof a.data === 'string')
    .map((a) => (a.data.match(/"((?:[^"\\]|\\.)*)"/g) ?? [a.data]).map((s) => s.replace(/^"|"$/g, '')).join(''));
  return { records };
}

/**
 * Looks for the token in the file, then in the DNS record.
 * @returns {Promise<{ ok: true, method: 'file'|'dns' } | { ok: false, detail: string }>}
 */
export async function checkOwnership(host, token, { fetchImpl = fetch, resolvers } = {}) {
  const file = await fetchFile(host, { fetchImpl, resolvers });
  if (file.text !== undefined && file.text.includes(token)) return { ok: true, method: 'file' };
  const dns = await fetchTxt(ownershipDnsName(host), { fetchImpl });
  if (dns.records?.some((r) => r.trim() === token)) return { ok: true, method: 'dns' };
  const fileWhy = file.error ?? 'the file does not contain the token';
  const dnsWhy = dns.error ?? (dns.records?.length ? 'no TXT record there has the token' : 'there is no TXT record');
  return {
    ok: false,
    detail: `The token was not found. ${ownershipFileUrl(host)}: ${fileWhy}. ${ownershipDnsName(host)}: ${dnsWhy}.`,
  };
}

/**
 * Checks a site's token now and records the result.
 * @returns {Promise<object>} the site's ownership as the API shows it
 */
export async function verifySiteOwnership(env, site, deps = {}, now = new Date()) {
  const at = now.toISOString();
  const out = await checkOwnership(site.host, site.ownership.token, deps);
  await recordOwnershipCheck(env.DB, site.tenantId, site.host, at, out.ok, {
    method: out.ok ? out.method : null,
    error: out.ok ? null : out.detail,
    maxFailures: OWNERSHIP_MAX_FAILURES,
  });
  const after = await getSiteSettings(env.DB, site.tenantId, site.host);
  await log(env, out.ok ? 3 : 4, 'site', {
    event: out.ok ? 'site.ownership_found' : 'site.ownership_missing',
    tenantId: site.tenantId, host: site.host, method: out.ok ? out.method : undefined,
    status: after?.ownership?.status,
  });
  return publicOwnership(after);
}

/**
 * The minute cron's part: rechecks verified sites that are due.
 * @returns {Promise<string[]>} the hosts checked
 */
export async function runDueOwnershipRechecks(env, now = new Date(), deps = {}) {
  const due = await listSitesDueForOwnershipRecheck(env.DB, now);
  for (const site of due) await verifySiteOwnership(env, site, deps, now);
  return due.map((s) => s.host);
}

/** A site's ownership as the API shows it; null without a token. */
export function publicOwnership(site) {
  const o = site?.ownership;
  if (!o) return null;
  return {
    status: o.status,
    token: o.token,
    fileUrl: ownershipFileUrl(site.host),
    dnsName: ownershipDnsName(site.host),
    method: o.method,
    verifiedAt: o.verifiedAt,
    checkedAt: o.checkedAt,
    failures: o.failures,
    lastError: o.lastError,
  };
}
