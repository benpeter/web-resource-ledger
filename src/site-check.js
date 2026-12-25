// tva
/*
 * site-check.js -- capture on publish and site checks (sites, phase 0224).
 *
 * A site's settings (sites table) say where its sitemap is, whether WRL checks
 * it daily and how many captures one check may start. Three things start
 * captures for a site:
 *
 *   - the publish hook (POST /v1/hooks/site/{token}) or POST
 *     /v1/sites/{host}/check with URLs in the body: those pages, now;
 *   - the same without URLs: a request for a check, run by the minute cron at
 *     most once per site per 5 minutes;
 *   - the daily check, when it is on.
 *
 * A check reads the sitemap and captures the pages of the site that have no
 * capture yet, then the pages whose <lastmod> is later than their latest
 * capture, up to the cap. A hook call can also name edited pages.
 *
 * Captures go through the same steps as a scheduled capture: quota, URL
 * validation, threat check, a pending row, a queue message. They are paced at
 * the account's capture rate with queue delays, so a large first run doesn't
 * hold up other accounts.
 *
 * Tests: test/site-check.test.js
 */

import { dispatchSiteCheckWebhooks } from './webhook-dispatch.js';
import { dispatchNotification } from './email-dispatch.js';
import {
  createCapture, getTenantConfig, recordSiteCheck, listSitesDueForCheck,
  listLatestCaptureTimes, listLastTries, listRecentlyCapturedUrls, setSiteRunReport, listSiteRunReports, countCaptureStatuses } from './db.js';
import { quotaRoom } from './quotas.js';
import { validateUrl } from './url-validation.js';
import { checkUrl } from './threat-check.js';
import { readSitemap } from './sitemap.js';
import { getEffectiveLimit } from './rate-limits.js';
import { hostOf } from './host.js';
import { log } from './log.js';

export const MAX_SITES = 10;
export const MAX_SITES_WITH_PAYMENT_METHOD = 100;
export const MAX_HOOK_URLS = 100;
/** The most a single check may capture when a call sets maxCaptures, as for maxCapturesPerCheck. */
export const MAX_CHECK_CAPTURES = 1000;
export const MAX_HOOK_BODY_BYTES = 256 * 1024;
export const HOOK_CALLS_PER_HOUR = 60;
export const MAX_CHECK_SITEMAP_URLS = 5000;
export const MAX_CHECK_CHILD_SITEMAPS = 50;
const RECENT_MS = 2 * 60 * 1000;
const MAX_QUEUE_DELAY_SECONDS = 12 * 60 * 60;
const QUEUE_BATCH_SIZE = 100;

// Pages with one date in the sitemap (phase 0353) get their turn once in 30 days
const STAMPED_DAYS = 30;
const MIN_STAMPED = 5;
// Less than a day, so that a daily check that runs a little early still counts
const STAMPED_PAUSE_MS = 20 * 60 * 60 * 1000;
// Checks still to do after this long wait for the next tick, a minute later
const TICK_MS = 30 * 1000;

/** SHA-256 hex of a hook token: what the sites table stores. */
export async function hashHookToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A new hook token: 'wrlh_' and 43 base64url characters (32 random bytes). */
export function newHookToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return 'wrlh_' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const isAddress = (line) => line.startsWith('/') || /^https?:\/\//i.test(line);

/** What is wrong with a JSON body that means to name pages and doesn't; null when nothing is. */
function hookBodyError(body, host) {
  const example = `{"urls": ["https://${host}/pricing"]}`;
  for (const field of ['urls', 'urlList']) {
    if (body[field] !== undefined && body[field] !== null && !Array.isArray(body[field])) return `'${field}' must be a list, such as ${example}.`;
  }
  // Netlify's deploy message has a url of its own, so only a body with nothing else is a mistake.
  const fields = Object.keys(body).filter((k) => k !== 'maxCaptures' && k !== 'qualifiedTimestamp');
  if (fields.length === 1 && fields[0] === 'url') return `WRL doesn't read 'url'. Send a list under 'urls', also for one page: ${example}.`;
  return null;
}

/**
 * The URLs a hook call names: `{"urls": [...]}`, `{"urlList": [...]}` (the
 * IndexNow field) or one URL per line, when at least one line is a path or an
 * http(s) URL; the other lines are rejected (phase 0351). Paths are resolved
 * against the site. Any other body (a deploy notification, "status: done",
 * nothing) names none: `urls` is null and the call asks for a check.
 *
 * With readOptions a JSON body can also have maxCaptures (without URLs) and
 * qualifiedTimestamp, which comes back as sent.
 *
 * @param {string} text  The request body
 * @param {string} host  The site
 * @returns {{ urls: string[]|null, rejected: Array<{url: string, reason: string}>, error?: string, maxCaptures?: number, qualifiedTimestamp?: unknown }}
 */
export function parseHookBody(text, host, { readOptions = true } = {}) {
  let list = null;
  let isText = false;
  let maxCaptures;
  const options = {};
  const trimmed = (text ?? '').trim();
  if (trimmed.startsWith('{')) {
    let body = {};
    try {
      body = JSON.parse(trimmed);
    } catch {
      // Not JSON after all: like any other text, it asks for a check.
    }
    const error = hookBodyError(body, host);
    if (error) return { urls: null, rejected: [], error };
    list = body.urls ?? body.urlList ?? null;
    if (!list && readOptions && 'maxCaptures' in body) maxCaptures = body.maxCaptures;
    if (readOptions && 'qualifiedTimestamp' in body) options.qualifiedTimestamp = body.qualifiedTimestamp;
  } else if (trimmed && !trimmed.startsWith('[') && !trimmed.startsWith('<')) {
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    // Sites PR 33: only paths and http(s) URLs are addresses, so a body such
    // as "status: done" asks for a check instead of being rejected.
    isText = lines.some(isAddress);
    if (isText) list = lines;
  }
  if (list === null && maxCaptures !== undefined) {
    // sites PR 17: a cap for this one check, e.g. a site's first run.
    if (!Number.isInteger(maxCaptures) || maxCaptures < 1 || maxCaptures > MAX_CHECK_CAPTURES) {
      return { urls: null, rejected: [], error: `maxCaptures must be a whole number between 1 and 1,000.` };
    }
    return { urls: null, rejected: [], maxCaptures, ...options };
  }
  if (list === null) return { urls: null, rejected: [], ...options };
  if (list.length > MAX_HOOK_URLS) return { urls: null, rejected: [], error: `A call can name at most ${MAX_HOOK_URLS} URLs.` };

  const urls = [];
  const rejected = [];
  const seen = new Set();
  for (const raw of list) {
    if (typeof raw !== 'string') {
      rejected.push({ url: JSON.stringify(raw), reason: 'not text' });
      continue;
    }
    if (!raw.trim()) {
      // Resolved against the site it would be the home page
      rejected.push({ url: raw, reason: 'empty' });
      continue;
    }
    if (isText && !isAddress(raw)) {
      rejected.push({ url: raw, reason: "not a path starting with '/' or an http(s) URL" });
      continue;
    }
    let u;
    try {
      u = new URL(raw, `https://${host}`);
    } catch {
      rejected.push({ url: raw, reason: 'not a URL' });
      continue;
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
      rejected.push({ url: raw, reason: 'not an http or https URL' });
      continue;
    }
    if (hostOf(u.href) !== host) {
      rejected.push({ url: raw, reason: `not on ${host}` });
      continue;
    }
    u.hash = '';
    if (!seen.has(u.href)) {
      seen.add(u.href);
      urls.push(u.href);
    }
  }
  return { urls, rejected, ...options };
}

function quotaReason(quota) {
  switch (quota.reason) {
    case 'capture_limit':
    case 'payment_required':
      return 'monthly capture quota used up';
    case 'storage_limit':
      return 'storage quota used up';
    case 'monthly_limit':
      return 'monthly limit reached';
    case 'deletion_requested':
      return 'account scheduled for deletion';
    case 'billing_blocked':
      return 'account blocked for non-payment';
    default:
      return 'quota check failed';
  }
}

/**
 * Captures pages of one site for an account. Skips URLs with a pending capture
 * or one made in the last 2 minutes; captures as many as the quota allows and
 * lists the rest; paces the queue messages at the account's capture rate.
 *
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {{ tenantId: string, host: string, urls: string[], source: 'publish'|'check', delaySeconds?: number, qualifiedTimestamp?: boolean|null }} job
 *   qualifiedTimestamp: the call's or the site's choice; null follows the account setting
 * @param {{ resolvers?: object }} [deps]  DNS resolvers for validateUrl (tests)
 * @returns {Promise<{ accepted: Array<{url: string, id: string}>, skipped: object[], rejected: object[], leftOut: object[] }>}
 */
export async function capturePages(env, ctx, { tenantId, host, urls, source, delaySeconds = 0, qualifiedTimestamp = null }, deps = {}) {
  const result = { accepted: [], skipped: [], rejected: [], leftOut: [] };
  if (urls.length === 0) return result;

  const recent = await listRecentlyCapturedUrls(env.DB, tenantId, host, urls, new Date(Date.now() - RECENT_MS).toISOString());
  let todo = [];
  for (const url of urls) {
    if (recent.has(url)) result.skipped.push({ url, reason: 'captured less than 2 minutes ago' });
    else todo.push(url);
  }
  if (todo.length === 0) return result;

  const { room, quota } = await quotaRoom(env.DB, tenantId, qualifiedTimestamp);
  if (room < todo.length) {
    // With some room left, only the number of captures or their cost can be the reason
    const reason = quotaReason(quota.allowed ? { reason: room === quota.affordable ? 'monthly_limit' : 'capture_limit' } : quota);
    for (const url of todo.slice(room)) result.leftOut.push({ url, reason });
    todo = todo.slice(0, room);
    if (todo.length === 0) return result;
  }

  const rate = getEffectiveLimit(await getTenantConfig(env.DB, tenantId), 'capture');
  const perMinute = Math.max(1, Math.floor(rate.limit * 60 / rate.period));
  const messages = [];
  for (const url of todo) {
    const check = deps.resolvers ? await validateUrl(url, deps.resolvers) : await validateUrl(url);
    if (!check.ok) {
      result.rejected.push({ url, reason: check.detail ?? 'URL refused' });
      continue;
    }
    const threat = await checkUrl(check.url, env).catch(() => ({ safe: true, degraded: true }));
    if (!threat.safe) {
      result.rejected.push({ url, reason: 'flagged by content security screening' });
      continue;
    }
    const captureId = 'cap_' + crypto.randomUUID().replace(/-/g, '');
    await createCapture(env.DB, captureId, check.url, null, tenantId, null, source);
    const pace = Math.floor(messages.length / perMinute) * 60;
    const delay = Math.min(MAX_QUEUE_DELAY_SECONDS, delaySeconds + pace);
    messages.push({
      body: {
        captureId,
        url: check.url,
        ip: check.ip ?? null,
        tenantId,
        cip: 'site',
        enqueuedAt: Date.now(),
        qualifiedTimestamps: qualifiedTimestamp ?? quota.eidasQualified ?? false,
      },
      ...(delay > 0 ? { delaySeconds: delay } : {}),
    });
    result.accepted.push({ url: check.url, id: captureId });
  }

  for (let i = 0; i < messages.length; i += QUEUE_BATCH_SIZE) {
    await env.CAPTURE_QUEUE.sendBatch(messages.slice(i, i + QUEUE_BATCH_SIZE));
  }
  ctx.waitUntil(log(env, 3, 'site', {
    event: 'site.capture',
    tenantId,
    host,
    source,
    accepted: result.accepted.length,
    skipped: result.skipped.length,
    rejected: result.rejected.length,
    leftOut: result.leftOut.length,
  }) ?? Promise.resolve());
  return result;
}

/**
 * Reads a site's sitemap the way a check does (50 child sitemaps, 5,000 URLs,
 * only the site's host) and counts its pages, without capturing anything or
 * creating settings (sites PR 32). Add a site quotes its first run from it.
 *
 * @returns {Promise<{ ok: true, body: object } | { ok: false, status: number, detail: string }>}
 */
export async function previewSiteSitemap(env, tenantId, host, sitemapUrl, deps = {}) {
  const read = await readSitemap(sitemapUrl, {
    fetchImpl: deps.fetchImpl,
    resolvers: deps.resolvers,
    maxUrls: MAX_CHECK_SITEMAP_URLS,
    maxChildSitemaps: MAX_CHECK_CHILD_SITEMAPS,
  });
  if (!read.ok) return { ok: false, status: read.status, detail: read.detail };
  const onSite = read.urls.filter((u) => hostOf(u) === host);
  const lastmod = read.lastmod ?? {};
  const latest = await listLatestCaptureTimes(env.DB, tenantId, host);
  // The host name most of the other URLs are on (sites PR 42), so Add a site
  // can offer it when the owner typed example.com and the sitemap lists www.
  const others = {};
  for (const u of read.urls) {
    const h = hostOf(u);
    if (h && h !== host) others[h] = (others[h] ?? 0) + 1;
  }
  const topOtherHost = Object.keys(others).sort((a, b) => others[b] - others[a] || (a < b ? -1 : 1))[0] ?? null;
  return {
    ok: true,
    body: {
      host,
      sitemapUrl,
      pages: onSite.length,
      newPages: onSite.filter((u) => !latest.has(u)).length,
      withLastmod: onSite.filter((u) => lastmod[u]).length,
      otherHosts: read.urls.length - onSite.length,
      topOtherHost,
      truncated: Boolean(read.truncated),
    },
  };
}

/**
 * The pages whose date says nothing, because most pages of a sitemap file have the
 * same one: a site generator that stamps all pages with the build time, a shop that
 * stamps its products, which are in a file of their own, with the current time. A
 * commit that edits a dozen of 60 pages is not such a stamp. Left out are dates
 * older than all captures of their pages, because none of these pages is due.
 *
 * @param {string[]} pages  Of one sitemap file
 * @param {Record<string, string>} lastmod
 * @param {Map<string, string>} latest  Latest capture by page
 * @returns {string[]}
 */
function stampedPages(pages, lastmod, latest) {
  const byDate = Map.groupBy(pages.filter((url) => lastmod[url]), (url) => lastmod[url]);
  const [date, group] = [...byDate].find(([, urls]) => urls.length >= MIN_STAMPED && urls.length * 2 > pages.length) ?? [];
  return group?.some((url) => date > latest.get(url)) ? group : [];
}

/**
 * Runs one check of a site: reads the sitemap, captures the pages of the site
 * without a capture yet and those changed since (by <lastmod>), up to the cap,
 * and stores the result on the site. New pages go by the length of their address,
 * so that a small cap takes the home page and the main pages, not the first posts
 * in the sitemap.
 *
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {object} site  From getSiteSettings / listSitesDueForCheck
 * @param {{ resolvers?: object, fetchImpl?: typeof fetch }} [deps]
 * @param {string} [at]  When the check counts as run (the cron tick); now by default
 */
export async function runSiteCheck(env, ctx, site, deps = {}, at = new Date().toISOString()) {
  const result = { at, sitemapUrl: site.sitemapUrl };
  const read = await readSitemap(site.sitemapUrl, {
    fetchImpl: deps.fetchImpl,
    resolvers: deps.resolvers,
    maxUrls: MAX_CHECK_SITEMAP_URLS,
    maxChildSitemaps: MAX_CHECK_CHILD_SITEMAPS,
  });
  if (!read.ok) {
    result.error = read.detail;
    const failures = await recordSiteCheck(env.DB, site.tenantId, site.host, at, result, site.checkRequestMax ?? null, site.checkRequestQualified ?? null);
    if (failures >= SITEMAP_FAILURES_BEFORE_EMAIL) {
      ctx.waitUntil(notifySiteCheckProblems(env, site, {
        problem: 'sitemap', sitemapUrl: site.sitemapUrl, error: read.detail, failures,
      }));
    }
    ctx.waitUntil(log(env, 4, 'site', { event: 'site.check_fail', tenantId: site.tenantId, host: site.host, detail: read.detail }) ?? Promise.resolve());
    ctx.waitUntil(dispatchSiteCheckWebhooks(env, site.tenantId, site.host, result));
    return result;
  }

  const onSite = read.urls.filter((u) => hostOf(u) === site.host);
  const lastmod = read.lastmod ?? {};
  const latest = await listLatestCaptureTimes(env.DB, site.tenantId, site.host);
  const fresh = onSite.filter((u) => !latest.has(u)).sort((a, b) => a.length - b.length);
  const stamped = read.files.flatMap((urls) => stampedPages(urls.filter((u) => hostOf(u) === site.host), lastmod, latest));
  const isStamped = new Set(stamped);
  const isDue = (u) => latest.has(u) && lastmod[u] > latest.get(u);
  // Changed: the sitemap's lastmod is later than the latest capture (sites PR 9).
  const changed = onSite
    .filter((u) => isDue(u) && !isStamped.has(u))
    .sort((a, b) => (lastmod[a] < lastmod[b] ? 1 : lastmod[a] > lastmod[b] ? -1 : 0));
  // Pages on record the sitemap doesn't list (sites PR 36): removed, renamed
  // or captured by hand, also when their captures all failed (sites PR 37).
  // Unknown when the sitemap was cut off.
  const listed = new Set(onSite);
  const tried = await listLastTries(env.DB, site.tenantId, site.host);
  const notInSitemap = read.truncated ? null : [...tried.keys()].filter((u) => !listed.has(u)).sort();
  // A cap set for this one check (sites PR 17) wins over the site's cap.
  const cap = site.checkRequestMax ?? site.maxCapturesPerCheck;

  // Of the stamped pages a few a day, those last tried longest ago first. By the
  // last try and not the last capture, or a page that keeps failing would take the
  // turn of the others every day.
  const wanted = [...fresh, ...changed];
  let stampedAt = site.lastCheck?.stampedAt ?? null;
  const pausedUntil = stampedAt ? Date.parse(stampedAt) + STAMPED_PAUSE_MS : 0;
  if (stamped.length > 0 && wanted.length < cap && Date.parse(at) >= pausedUntil) {
    const share = Math.min(Math.ceil(stamped.length / STAMPED_DAYS), cap - wanted.length);
    const longestAgo = stamped.filter(isDue).sort((a, b) => (tried.get(a) < tried.get(b) ? -1 : tried.get(a) > tried.get(b) ? 1 : 0));
    wanted.push(...longestAgo.slice(0, share));
    stampedAt = at;
  }
  const job = await capturePages(env, ctx, {
    tenantId: site.tenantId,
    host: site.host,
    urls: wanted.slice(0, cap),
    source: 'check',
    // A choice made for this one check wins over the site's (phase 0285).
    qualifiedTimestamp: site.checkRequestQualified ?? site.qualifiedTimestamp,
  }, deps);

  Object.assign(result, {
    pagesRead: onSite.length,
    otherHosts: read.urls.length - onSite.length,
    sitemapTruncated: read.truncated,
    withLastmod: onSite.filter((u) => lastmod[u]).length,
    newPages: fresh.length,
    changedPages: changed.length,
    stampedPages: stamped.length,
    stampedAt,
    allStamped: stamped.length * 2 > onSite.length,
    captured: job.accepted.length,
    leftOut: [
      ...job.leftOut,
      ...wanted.slice(cap).map((url) => ({ url, reason: `over the limit of ${cap} captures per check` })),
    ].slice(0, 100),
    leftOutCount: job.leftOut.length + Math.max(0, wanted.length - cap),
    rejected: job.rejected.slice(0, 100),
    notInSitemap: notInSitemap ? notInSitemap.slice(0, 100) : null,
    notInSitemapCount: notInSitemap ? notInSitemap.length : null,
  });
  await recordSiteCheck(env.DB, site.tenantId, site.host, at, result, site.checkRequestMax ?? null, site.checkRequestQualified ?? null);
  // A check with its own cap is a first run: report on it when it is done (sites PR 19).
  if (site.checkRequestMax && job.accepted.length > 0) {
    await setSiteRunReport(env.DB, site.tenantId, site.host, { at, ids: job.accepted.map((c) => c.id) });
  }
  if (result.leftOutCount > 0) {
    ctx.waitUntil(notifySiteCheckProblems(env, site, {
      problem: 'left_out', leftOutCount: result.leftOutCount, reasons: countReasons(result.leftOut),
    }));
  }
  ctx.waitUntil(dispatchSiteCheckWebhooks(env, site.tenantId, site.host, result));
  return result;
}

/** How long a first run may take before WRL reports what finished by then. */
const RUN_REPORT_WAIT_MS = 24 * 60 * 60 * 1000;

/**
 * The minute cron's part for first runs (sites PR 19): once none of a run's
 * captures is pending, or 24 hours after it started, send the "First run"
 * email and drop the report. At most 10 sites a tick.
 */
export async function runSiteRunReports(env, ctx, now = new Date()) {
  const due = await listSiteRunReports(env.DB, 10);
  const base = (env.VERIFICATION_BASE_URL ?? 'https://api.webresourceledger.com').replace(/\/$/, '');
  for (const { tenantId, host, report } of due) {
    const ids = Array.isArray(report?.ids) ? report.ids : [];
    const counts = ids.length ? await countCaptureStatuses(env.DB, tenantId, ids) : { complete: 0, failed: 0, pending: 0 };
    const timedOut = now.getTime() - new Date(report?.at ?? 0).getTime() >= RUN_REPORT_WAIT_MS;
    if (counts.pending > 0 && !timedOut) continue;
    await setSiteRunReport(env.DB, tenantId, host, null);
    if (ids.length === 0) continue;
    await dispatchNotification(env, tenantId, 'site_first_run', {
      host,
      started: ids.length,
      captured: counts.complete,
      failed: counts.failed,
      unfinished: counts.pending,
      siteUrl: `${base}/ui#/sites/${host}`,
    });
  }
}

/** Checks in a row that could not read the sitemap before the owner hears of it. */
const SITEMAP_FAILURES_BEFORE_EMAIL = 3;

/** [{reason, count}] of the left-out pages listed, most common first. */
function countReasons(leftOut) {
  const counts = new Map();
  for (const { reason } of leftOut) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return [...counts].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
}

/**
 * The "Site check problems" email (sites PR 11): at most once a month per
 * site, through the tenant's switch for it. Never throws.
 */
function notifySiteCheckProblems(env, site, data) {
  const base = (env.VERIFICATION_BASE_URL ?? 'https://api.webresourceledger.com').replace(/\/$/, '');
  return dispatchNotification(env, site.tenantId, 'site_check_problems', {
    host: site.host,
    siteUrl: `${base}/ui#/sites/${site.host}`,
    ...data,
  }, { dedupKey: `site_check_problems:${site.host}` });
}

/**
 * The minute cron's part: runs the checks that are due (requested and not
 * served, at most one per site per 5 minutes; daily checks after 24 hours).
 * They run one after another, so that two sites of an account don't both count on
 * the same last captures of its quota.
 *
 * @returns {Promise<string[]>} the hosts checked
 */
export async function runDueSiteChecks(env, ctx, now = new Date(), deps = {}) {
  const due = await listSitesDueForCheck(env.DB, now);
  const ran = [];
  const started = Date.now();
  for (const site of due) {
    if (Date.now() - started > TICK_MS) break;
    try {
      // The 5-minute and 24-hour rules count from the cron tick.
      await runSiteCheck(env, ctx, site, deps, now.toISOString());
      ran.push(site.host);
    } catch (err) {
      ctx.waitUntil(log(env, 5, 'site', { event: 'site.check_error', tenantId: site.tenantId, host: site.host, errorMessage: String(err?.message ?? '').slice(0, 128) }) ?? Promise.resolve());
    }
  }
  return ran;
}
