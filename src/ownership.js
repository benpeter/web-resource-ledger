// tva
/*
 * ownership.js -- proof that an account controls a host (sites PR 13, PR 14).
 *
 * The account gets a token (wrlv_ and 43 base64url characters) for the host
 * and puts it on a line of its own in
 * https://{host}/.well-known/wrl-site-verification.txt, or as the value of a
 * TXT record at _wrl.{host}. WRL fetches the file through the same URL check
 * as captures (no private addresses, redirects only on the same host) and
 * reads the TXT record through DNS over HTTPS (Cloudflare, then Google).
 *
 * States: pending (no check has found the token), confirmed, failing
 * (confirmed earlier, one or two 30-day checks missed it), ended (three in a
 * row). A 30-day check whose method gets no answer is tried again a day later
 * and counts only after 7 days without one. A check the owner starts never
 * counts a miss; when it finds the token it confirms, also after `ended`.
 */

import { validateUrl } from './url-validation.js';
import { hostOf } from './host.js';
import { log } from './log.js';
import { getSiteOwnership, updateSiteOwnership, listOwnershipDue } from './db.js';
import { dispatchNotification } from './email-dispatch.js';

export const OWNERSHIP_FILE_PATH = '/.well-known/wrl-site-verification.txt';
export const OWNERSHIP_MAX_FAILED_CHECKS = 3;
export const OWNERSHIP_CHECKS_PER_HOUR = 10;
export const MAX_OWNERSHIP_HOSTS = 10;
const RESOLVERS = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve'];
const MAX_FILE_BYTES = 64 * 1024;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 10_000;
const USER_AGENT = 'WebResourceLedger/1.0 (+https://webresourceledger.com)';
const DAY = 24 * 60 * 60 * 1000;
const RECHECK_DAYS = 30;
const UNREACHABLE_COUNTS_AFTER_DAYS = 7;
/** Reasons that are an answer about the token; the others mean "couldn't ask". */
const DEFINITE = new Set(['not_found', 'http_status', 'no_token', 'html_page', 'redirect_other_host', 'too_large', 'no_record']);

/** A new token: wrlv_ and 43 base64url characters (32 random bytes). */
export function newOwnershipToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return 'wrlv_' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const ownershipFileUrl = (host) => `https://${host}${OWNERSHIP_FILE_PATH}`;
export const ownershipDnsName = (host) => `_wrl.${host}`;

/** Reads a body up to max bytes; null when it is larger. */
async function readCapped(res, max) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.byteLength; }
  return new TextDecoder().decode(out);
}

/**
 * Looks for the token in the file.
 * @returns {Promise<{ method: 'file', reason: string, detail: string }>}
 */
export async function checkFile(host, token, { fetchImpl = fetch, resolvers } = {}) {
  const result = (reason, detail) => ({ method: 'file', reason, detail });
  const start = ownershipFileUrl(host);
  let current = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = resolvers ? await validateUrl(current, resolvers) : await validateUrl(current);
    if (!check.ok) return result('unreachable', `WRL could not use the address ${current}: ${check.detail}`);
    let res;
    try {
      res = await fetchImpl(check.url, {
        redirect: 'manual',
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/plain, */*;q=0.5' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch (err) {
      return result('unreachable', `${start} could not be reached: ${String(err?.message ?? err).slice(0, 120)}`);
    }
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      const next = new URL(location, check.url);
      if (hostOf(next.href) !== host || next.protocol !== 'https:') {
        return result('redirect_other_host', `${start} redirects to ${next.host}.`);
      }
      current = next.href;
      continue;
    }
    if (res.status === 404 || res.status === 410) return result('not_found', `${start} answered with HTTP ${res.status}.`);
    if (res.status === 403 || res.status === 429) return result('blocked', `${start} answered with HTTP ${res.status}: a firewall or bot protection may have refused WRL.`);
    if (res.status !== 200) return result('http_status', `${start} answered with HTTP ${res.status}.`);
    const text = await readCapped(res, MAX_FILE_BYTES);
    if (text === null) return result('too_large', `${start} is larger than 64 KB.`);
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim());
    if (lines.includes(token)) return result('found', `The token is in ${start}.`);
    if ((res.headers.get('content-type') ?? '').includes('text/html')) {
      return result('html_page', `${start} answered with a web page, not the file.`);
    }
    return result('no_token', `${start} does not have the token on a line of its own.`);
  }
  return result('http_status', `${start} redirected more than ${MAX_REDIRECTS} times.`);
}

/** The TXT values of a DNS-over-HTTPS JSON answer, quotes removed, split strings joined. */
function txtValues(body) {
  return (body?.Answer ?? [])
    .filter((a) => a.type === 16 && typeof a.data === 'string')
    .map((a) => {
      const parts = a.data.match(/"((?:[^"\\]|\\.)*)"/g);
      return parts ? parts.map((p) => p.slice(1, -1)).join('') : a.data;
    });
}

/**
 * Looks for the token in the TXT records at _wrl.{host}.
 * @returns {Promise<{ method: 'dns', reason: string, detail: string }>}
 */
export async function checkDns(host, token, { fetchImpl = fetch } = {}) {
  const name = ownershipDnsName(host);
  const result = (reason, detail) => ({ method: 'dns', reason, detail });
  for (const resolver of RESOLVERS) {
    let body;
    try {
      const res = await fetchImpl(`${resolver}?name=${encodeURIComponent(name)}&type=TXT`, {
        headers: { Accept: 'application/dns-json' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) continue;
      body = await res.json();
    } catch {
      continue;
    }
    if (body?.Status === 3) return result('no_record', `No TXT record at ${name}.`);
    if (body?.Status !== 0) continue;
    const values = txtValues(body);
    if (values.length === 0) return result('no_record', `No TXT record at ${name}.`);
    if (values.some((v) => v.trim() === token)) return result('found', `The token is in the TXT record at ${name}.`);
    return result('no_token', `The TXT record at ${name} has another value: ${values[0].slice(0, 60)}`);
  }
  return result('dns_error', `The DNS lookup of ${name} failed.`);
}

/** Runs the methods in order and stops at the first that finds the token. */
async function runChecks(host, token, methods, deps) {
  const results = [];
  for (const m of methods) {
    const r = m === 'file' ? await checkFile(host, token, deps) : await checkDns(host, token, deps);
    results.push(r);
    if (r.reason === 'found') break;
  }
  return results;
}

/**
 * The column values after a check.
 * @param {object} rec  the record before
 * @param {Array} results
 * @param {Date} now
 * @param {'owner'|'scheduled'} kind
 */
function nextState(rec, results, now, kind) {
  const at = now.toISOString();
  const found = results.find((r) => r.reason === 'found');
  const fields = {
    last_checked_at: at,
    last_check: JSON.stringify({ at, ok: Boolean(found), results }),
  };
  if (found) {
    return {
      ...fields,
      method: found.method,
      confirmed_at: rec.status === 'confirmed' || rec.status === 'failing' ? rec.confirmedAt : at,
      last_found_at: at,
      next_check_at: new Date(now.getTime() + RECHECK_DAYS * DAY).toISOString(),
      failed_checks: 0,
      unreachable_since: null,
      ended_at: null,
    };
  }
  if (kind === 'owner') return fields;

  // A 30-day check that missed: does the method that confirmed last give an answer?
  const last = results.find((r) => r.method === rec.method) ?? results[0];
  let count = DEFINITE.has(last.reason);
  let unreachableSince = null;
  if (!count) {
    unreachableSince = rec.unreachableSince ?? at;
    count = now.getTime() - new Date(unreachableSince).getTime() >= UNREACHABLE_COUNTS_AFTER_DAYS * DAY;
    if (!count) {
      return { ...fields, unreachable_since: unreachableSince, next_check_at: new Date(now.getTime() + DAY).toISOString() };
    }
  }
  const failed = rec.failedChecks + 1;
  if (failed >= OWNERSHIP_MAX_FAILED_CHECKS) {
    return {
      ...fields, failed_checks: failed, unreachable_since: null, next_check_at: null,
      ended_at: at, confirmed_at: null, public_enabled: 0,
    };
  }
  return {
    ...fields, failed_checks: failed, unreachable_since: null,
    next_check_at: new Date(now.getTime() + RECHECK_DAYS * DAY).toISOString(),
  };
}

/**
 * Checks a host now and records the result.
 * @param {object} rec  from getSiteOwnership
 * @param {{ method?: 'file'|'dns', deps?: object, now?: Date, kind?: 'owner'|'scheduled' }} [opts]
 * @returns {Promise<object>} the record after the check, as the API shows it
 */
export async function verifySiteOwnership(env, rec, { method, deps = {}, now = new Date(), kind = 'owner' } = {}) {
  let methods = ['file', 'dns'];
  if (method) methods = [method];
  else if (kind === 'scheduled' && rec.method === 'dns') methods = ['dns', 'file'];
  const results = await runChecks(rec.host, rec.token, methods, deps);
  await updateSiteOwnership(env.DB, rec.tenantId, rec.host, nextState(rec, results, now, kind));
  const after = await getSiteOwnership(env.DB, rec.tenantId, rec.host);
  await log(env, 3, 'site', {
    event: 'site.ownership_check', tenantId: rec.tenantId, host: rec.host, kind,
    found: results.some((r) => r.reason === 'found'), reasons: results.map((r) => `${r.method}:${r.reason}`).join(','),
    status: after?.status,
  });
  if (kind === 'scheduled' && after && after.failedChecks > rec.failedChecks) {
    await notifyOwnershipMiss(env, rec, after, results);
  }
  return publicOwnership(after);
}

/**
 * The "Site ownership" email (sites PR 16) after a 30-day check that counted
 * a miss: check 1 or 2 of 3, or the end of the verification. Never throws.
 */
async function notifyOwnershipMiss(env, rec, after, results) {
  const counted = results.find((r) => r.method === rec.method) ?? results[0];
  const base = (env.VERIFICATION_BASE_URL ?? 'https://api.webresourceledger.com').replace(/\/$/, '');
  await dispatchNotification(env, rec.tenantId, 'site_ownership', {
    host: rec.host,
    kind: after.status === 'ended' ? 'ended' : 'failed',
    check: after.failedChecks,
    checkedAt: after.lastCheckedAt,
    nextCheckAt: after.nextCheckAt,
    results: results.map((r) => (r === counted && !DEFINITE.has(r.reason) ? { ...r, afterDays: UNREACHABLE_COUNTS_AFTER_DAYS } : r)),
    fileUrl: ownershipFileUrl(rec.host),
    dnsName: ownershipDnsName(rec.host),
    siteUrl: `${base}/ui#/sites/${rec.host}/settings`,
  });
}

/**
 * The cron's part: the 30-day checks that are due, at most 20 a run.
 * @returns {Promise<string[]>} the hosts checked
 */
export async function runDueOwnershipRechecks(env, now = new Date(), deps = {}) {
  const due = await listOwnershipDue(env.DB, now, 20);
  for (const rec of due) await verifySiteOwnership(env, rec, { deps, now, kind: 'scheduled' });
  return due.map((r) => r.host);
}

/** The stored record (with tenantId, host and unreachableSince); null without one. */
export const getOwnership = getSiteOwnership;

export function publicOwnership(rec) {
  if (!rec) return null;
  return {
    status: rec.status,
    token: rec.token,
    file: { url: ownershipFileUrl(rec.host), content: rec.token },
    dns: { name: ownershipDnsName(rec.host), type: 'TXT', value: rec.token },
    method: rec.method,
    confirmedAt: rec.confirmedAt,
    lastFoundAt: rec.lastFoundAt,
    lastCheckedAt: rec.lastCheckedAt,
    nextCheckAt: rec.nextCheckAt,
    failedChecks: rec.failedChecks,
    lastCheck: rec.lastCheck,
    unreachableSince: rec.unreachableSince ?? null,
    endedAt: rec.endedAt,
  };
}
