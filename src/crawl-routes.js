// tva
/*
 * crawl-routes.js -- the crawl API (phase 0292): start, estimate, list, read and cancel.
 *
 * POST /v1/crawls only writes the crawl. The minute cron captures its pages (crawls.js).
 * prepareCrawl(), startCrawl(), stopCrawl() and readBefore() also serve the MCP tools.
 *
 * Tests: test/crawl.test.js
 */

import { verifyApiKey } from './auth.js';
import { verifySession } from './session.js';
import { problemResponse, jsonResponse } from './responses.js';
import { log } from './log.js';
import { SCHEDULE_ID_RE, incrementUsage } from './db.js';
import { quotaRoom, accountRefusalDetail, quotaLimitDetail, limitReachedEmailData } from './quotas.js';
import { RATE_LIMITS } from './rate-limits.js';
import { checkCaptureRateLimit } from './capture-rate-limit.js';
import { rateLimitCounter } from './kv.js';
import { dispatchNotification } from './email-dispatch.js';
import { hostOf } from './host.js';
import { readBodyCapped } from './sites.js';
import { fetchRobots, parseRobots } from './robots.js';
import { crawlScope } from './crawl-urls.js';
import { validateCrawlSettings } from './crawl-settings.js';
import { checkCrawlCase } from './cases.js';
import { estimateCrawl } from './estimate.js';
import { createCrawl, cancelCrawl } from './crawls.js';
import { readSitemaps, sortLinks, startAllowed } from './crawl-discovery.js';
import { PAGE_REASONS } from './crawl-reasons.js';
import {
  CRAWL_STATUSES, PAGE_CHANGES, PAGE_STATES, accountPace, describeCrawls, getCrawlRow, hostPace, listCrawlPages, listCrawlRows, minutesFor, unverifiedHost,
} from './crawl-store.js';

const MAX_BODY_BYTES = 1024 * 1024;
const DEFAULT_CRAWLS = 50;
const MAX_CRAWLS = 100;
const DEFAULT_PAGES = 1000;
const MAX_PAGES = 5000;
// An estimate answers a person who waits: robots.txt and the sitemaps of the first
// hosts, and what could be read of them in this time
const ESTIMATE_HOSTS = 5;
const ESTIMATE_SITEMAP_MS = 15_000;
const BEFORE_RE = /^([^,]+)(?:,(crl_[a-f0-9]{32}))?$/;

async function verifyAuth(request, env, options) {
  if (request.headers.get('Cookie')?.includes('__Host-wrl_session')) {
    const session = await verifySession(request, env);
    if (session.ok) return { ok: true, tenantId: session.tenantId, authMethod: 'session', keyHashPrefix: null };
    if (session.response.status >= 500) return session;
  }
  return verifyApiKey(request, env, options);
}

/** POST /v1/crawls -- starts a crawl. */
export async function handleCreateCrawl(request, env, ctx, _match, deps = {}) {
  const checked = await checkRequest(request, env, ctx, 'capture');
  if (checked.response) return checked.response;
  const { tenantId, body } = checked;

  const { settings, estimate, refusal } = await prepareCrawl(env, ctx, tenantId, body, deps);
  if (refusal) return problemResponse(refusal.status, refusal.detail, refusal.headers, refusal.extra);
  const crawl = await startCrawl(env, ctx, tenantId, settings);
  return jsonResponse({ ...crawl, estimate }, 202, { 'Cache-Control': 'no-store' });
}

/**
 * Whether an account may start a crawl with these settings, and what it costs. Starts nothing.
 *
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {string} tenantId
 * @param {unknown} body  As for POST /v1/crawls
 * @param {{ resolvers?: object }} [deps]
 * @returns {Promise<{ settings: import('./crawl-settings.js').CrawlSettings, estimate: object } |
 *   { refusal: { status: number, detail: string, headers?: object, extra?: object } }>}
 */
export async function prepareCrawl(env, ctx, tenantId, body, deps) {
  const { room, quota } = await quotaRoom(env.DB, tenantId);
  if (room === 0) return { refusal: refuseWithoutRoom(env, ctx, tenantId, quota) };
  const { settings, refusal } = await checkSettings(body, env, tenantId, deps);
  if (refusal) return { refusal };
  return { settings, estimate: await estimateFor(env, tenantId, settings, new Map(), new Date()) };
}

/** Starts a crawl that prepareCrawl() allows. Returns it as the API shows it. */
export async function startCrawl(env, ctx, tenantId, { startUrls, robots, ...settings }) {
  const now = new Date();
  const { id } = await createCrawl(env.DB, { ...settings, tenantId, urls: startUrls, ignoreRobots: robots === 'ignore', now });
  ctx.waitUntil(log(env, 3, 'crawl', {
    event: 'crawl.started', crawlId: id, tenantId, scope: settings.scope, startPages: startUrls.length, maxPages: settings.maxPages,
  }) ?? Promise.resolve());
  const [crawl] = await describeCrawls(env, tenantId, [await getCrawlRow(env.DB, tenantId, id)], now);
  return crawl;
}

/** POST /v1/crawls/estimate -- what a crawl costs at most and how long it takes. Captures nothing. */
export async function handleEstimateCrawl(request, env, ctx, _match, deps = {}) {
  const checked = await checkRequest(request, env, ctx, 'crawl_estimate');
  if (checked.response) return checked.response;
  const { tenantId, body } = checked;
  const { settings, refusal } = await checkSettings(body, env, tenantId, deps);
  if (refusal) return problemResponse(refusal.status, refusal.detail, {}, refusal.extra);

  const isList = settings.scope === 'list';
  const origins = new Map(isList ? [] : settings.startUrls.map((url) => [hostOf(url), new URL(url).origin]));
  const hosts = await Promise.all([...origins].slice(0, ESTIMATE_HOSTS).map(async ([host, origin]) => {
    const file = await fetchRobots(origin, deps);
    if (!file.ok) return { host, status: file.status, startAllowed: null, crawlDelay: null, sitemaps: null };
    const { rules, crawlDelay, sitemaps } = parseRobots(file.text);
    return {
      host, status: file.status, startAllowed: startAllowed(settings.startUrls, host, rules), crawlDelay,
      sitemaps: sitemaps.length > 0 ? sitemaps : [`${origin}/sitemap.xml`],
    };
  }));
  const numbers = await estimateFor(env, tenantId, settings, new Map(hosts.map((host) => [host.host, host.crawlDelay])), new Date());
  return jsonResponse({
    ...numbers,
    sitemapPages: settings.sitemap ? await countSitemapPages(hosts, settings, deps) : null,
    robots: hosts.map(({ sitemaps: _, ...host }) => host),
  }, 200, { 'Cache-Control': 'no-store' });
}

/** GET /v1/crawls -- the crawls of the account, newest first. */
export async function handleListCrawls(request, env, _ctx, _match) {
  const auth = await verifyAuth(request, env, { requiredScope: 'read' });
  if (!auth.ok) return auth.response;

  const params = new URL(request.url).searchParams;
  const limit = readNumber(params.get('limit'), DEFAULT_CRAWLS, 1, MAX_CRAWLS);
  if (limit === null) return problemResponse(400, `Query parameter 'limit' must be a whole number from 1 to ${MAX_CRAWLS}.`);
  const status = params.get('status');
  if (status !== null && !CRAWL_STATUSES.includes(status)) {
    return problemResponse(400, `Query parameter 'status' must be one of ${CRAWL_STATUSES.join(', ')}.`);
  }
  const scheduleId = params.get('schedule_id');
  if (scheduleId !== null && !SCHEDULE_ID_RE.test(scheduleId)) {
    return problemResponse(400, "Query parameter 'schedule_id' must be a valid schedule ID (sch_ followed by 32 hex characters).");
  }
  let before = null;
  if (params.has('before')) {
    before = readBefore(params.get('before'));
    if (!before) return problemResponse(400, "Query parameter 'before' must be a valid ISO 8601 date, or the 'next' of the page before.");
  }

  return jsonResponse(await listCrawls(env, auth.tenantId, { scheduleId, status, before, limit }), 200, { 'Cache-Control': 'no-store' });
}

/** One page of the crawls of an account, with the `before` of the next one. The filter is that of listCrawlRows(). */
export async function listCrawls(env, tenantId, { limit, ...filter }) {
  const rows = await listCrawlRows(env.DB, tenantId, { ...filter, limit: limit + 1 });
  const data = await describeCrawls(env, tenantId, rows.slice(0, limit), new Date());
  const last = data.at(-1);
  return { data, next: rows.length > limit ? `${last.createdAt},${last.id}` : null };
}

/** The place in the list that `before` names, or null when it is wrong. */
export function readBefore(value) {
  const [, time, id = ''] = BEFORE_RE.exec(value) ?? [];
  return Number.isNaN(Date.parse(time)) ? null : { createdAt: new Date(time).toISOString(), id };
}

/** GET /v1/crawls/{id} */
export async function handleGetCrawl(request, env, _ctx, match) {
  const { row, tenantId, response } = await findCrawl(request, env, match, 'read');
  if (response) return response;
  const [crawl] = await describeCrawls(env, tenantId, [row], new Date());
  return jsonResponse(crawl, 200, { 'Cache-Control': 'no-store' });
}

/** GET /v1/crawls/{id}/pages -- the pages of a crawl in the order they were found. */
export async function handleListCrawlPages(request, env, _ctx, match) {
  const { row, response } = await findCrawl(request, env, match, 'read');
  if (response) return response;

  const params = new URL(request.url).searchParams;
  const state = params.get('state');
  if (state !== null && !PAGE_STATES.includes(state)) return problemResponse(400, `Query parameter 'state' must be one of ${PAGE_STATES.join(', ')}.`);
  const reason = params.get('reason');
  if (reason !== null && !PAGE_REASONS.includes(reason)) return problemResponse(400, `Query parameter 'reason' must be one of ${PAGE_REASONS.join(', ')}.`);
  const change = params.get('change');
  if (change !== null && !PAGE_CHANGES.includes(change)) return problemResponse(400, `Query parameter 'change' must be one of ${PAGE_CHANGES.join(', ')}.`);
  const limit = readNumber(params.get('limit'), DEFAULT_PAGES, 1, MAX_PAGES);
  if (limit === null) return problemResponse(400, `Query parameter 'limit' must be a whole number from 1 to ${MAX_PAGES}.`);
  const after = readNumber(params.get('after'), 0, 0, Number.MAX_SAFE_INTEGER);
  if (after === null) return problemResponse(400, "Query parameter 'after' must be the 'next' of the page before.");

  const rows = await listCrawlPages(env, row.id, { state, reason, change, after, limit: limit + 1 });
  const data = rows.slice(0, limit);
  return jsonResponse({ data, next: rows.length > limit ? data.at(-1).n : null }, 200, { 'Cache-Control': 'no-store' });
}

/** POST /v1/crawls/{id}/cancel -- pages that wait are left out, captures that have started finish. */
export async function handleCancelCrawl(request, env, ctx, match) {
  const { row, tenantId, response } = await findCrawl(request, env, match, 'capture');
  if (response) return response;
  const { crawl, detail } = await stopCrawl(env, ctx, tenantId, row.id);
  return crawl ? jsonResponse(crawl, 200, { 'Cache-Control': 'no-store' }) : problemResponse(409, detail);
}

/** Cancels a crawl of the account. Returns it, or a detail when it has already ended. */
export async function stopCrawl(env, ctx, tenantId, id) {
  const cancelled = await cancelCrawl(env.DB, id);
  const row = await getCrawlRow(env.DB, tenantId, id);
  if (!cancelled) return { detail: `This crawl has already ended (${row.shown_status}).` };
  ctx.waitUntil(log(env, 3, 'crawl', { event: 'crawl.cancelled', crawlId: id, tenantId }) ?? Promise.resolve());
  const [crawl] = await describeCrawls(env, tenantId, [row], new Date());
  return { crawl };
}

/** The crawl of the path. The crawl of another account answers as one that doesn't exist. */
async function findCrawl(request, env, match, requiredScope) {
  const auth = await verifyAuth(request, env, { requiredScope });
  if (!auth.ok) return { response: auth.response };
  const row = await getCrawlRow(env.DB, auth.tenantId, match[1]);
  return row ? { row, tenantId: auth.tenantId } : { response: problemResponse(404, 'Crawl not found') };
}

/** Key, rate limit and JSON body of the two POST routes that take settings. */
async function checkRequest(request, env, ctx, group) {
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) {
    return { response: problemResponse(415, 'Content-Type must be application/json') };
  }
  const auth = await verifyAuth(request, env, { requiredScope: 'capture' });
  if (!auth.ok) return { response: auth.response };
  const { tenantId } = auth;
  ctx.waitUntil(incrementUsage(env.DB, tenantId, { apiCalls: 1 }).catch((err) => log(env, 4, 'usage', {
    event: 'usage.increment_fail', tenantId, errorMessage: String(err?.message ?? '').slice(0, 128),
  })));

  const { limit, period } = RATE_LIMITS.crawl_estimate;
  const rl = group === 'capture'
    ? await checkCaptureRateLimit(env, auth, request.headers.get('CF-Connecting-IP') || 'unknown', 'capture')
    : { limit, ...(await rateLimitCounter(env.KV, tenantId, group, limit, period)) };
  if (rl.writePromise) ctx.waitUntil(rl.writePromise);
  if (rl.exceeded) {
    ctx.waitUntil(log(env, 4, 'security', { event: 'security.rate_limit', limiter: group === 'capture' ? 'capture_per_tenant' : group, tenantId, responseStatus: 429 }) ?? Promise.resolve());
    const retryAfter = String(rl.resetIn || 60);
    return {
      response: problemResponse(429, 'Per-tenant rate limit exceeded.', {
        'Retry-After': retryAfter,
        ...(rl.limit === undefined ? {} : { 'X-RateLimit-Limit': String(rl.limit), 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': retryAfter }),
      }, { limitType: 'tenant' }),
    };
  }

  const text = await readBodyCapped(request, MAX_BODY_BYTES);
  if (text === null) return { response: problemResponse(413, 'Request body is larger than 1 MB') };
  try {
    return { tenantId, body: JSON.parse(text) };
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return { response: problemResponse(400, 'Request body must be valid JSON') };
  }
}

async function checkSettings(body, env, tenantId, deps) {
  const check = await validateCrawlSettings(body, env, deps);
  if (!check.ok) return { refusal: check };
  const { settings } = check;
  if (settings.robots === 'ignore') {
    const foreign = await unverifiedHost(env.DB, tenantId, settings.startUrls);
    if (foreign) {
      return { refusal: { status: 403, detail: `Field 'robots' can be 'ignore' only for hosts you have verified. ${foreign} is not verified.` } };
    }
  }
  const caseCheck = await checkCrawlCase(env, tenantId, settings.caseId, settings.maxPages);
  if (!caseCheck.ok) {
    const { status, detail, limitType } = caseCheck;
    return { refusal: { status, detail, extra: limitType && { limitType } } };
  }
  return { settings };
}

function refuseWithoutRoom(env, ctx, tenantId, quota) {
  const refusal = quota.reason === 'tenant_not_found' ? 'This API key belongs to no account, so it can\'t start a crawl.' : accountRefusalDetail(quota);
  ctx.waitUntil(log(env, 4, 'security', {
    event: refusal ? 'security.account_refused' : 'security.quota_exceeded', tenantId, reason: quota.reason, responseStatus: refusal ? 403 : 429,
  }) ?? Promise.resolve());
  if (refusal) return { status: 403, detail: refusal };
  const limitEmail = limitReachedEmailData(env, quota);
  if (limitEmail) ctx.waitUntil(dispatchNotification(env, tenantId, 'limit_reached', limitEmail));
  return {
    status: 429,
    detail: quotaLimitDetail(quota),
    headers: { 'Retry-After': new Date(quota.resetsAt).toUTCString() },
    extra: {
      limitType: 'quota',
      quota: { limit: quota.limit, used: quota.used, resource: quota.reason === 'storage_limit' ? 'storage' : 'captures', resetsAt: quota.resetsAt },
    },
  };
}

/**
 * @param {object} env
 * @param {string} tenantId
 * @param {import('./crawl-settings.js').CrawlSettings} settings
 * @param {Map<string, number|null>} crawlDelays  Per host, as far as robots.txt was read
 * @param {Date} now
 */
async function estimateFor(env, tenantId, settings, crawlDelays, now) {
  const isList = settings.scope === 'list';
  const account = await accountPace(env.DB, tenantId);
  const starts = Map.groupBy(settings.startUrls, hostOf);
  const hosts = [...starts].map(([host, urls]) => {
    const { limit, seconds } = hostPace({ ownHost: account.ownHosts.has(host), crawlDelay: crawlDelays.get(host) ?? null }, now);
    return { pages: isList ? urls.length : settings.maxPages / starts.size, perMinute: (limit * 60) / seconds };
  });
  return estimateCrawl(env.DB, tenantId, {
    captures: settings.maxPages, atMost: !isList, minutes: minutesFor(hosts, account.perMinute), qualifiedTimestamp: settings.qualifiedTimestamp,
  });
}

/** The pages in scope that the sitemaps list, or null when none can be read. */
async function countSitemapPages(hosts, settings, deps) {
  const deadline = AbortSignal.timeout(ESTIMATE_SITEMAP_MS);
  const fetchImpl = (url, init) => (deps.fetchImpl ?? fetch)(url, { ...init, signal: AbortSignal.any([init.signal, deadline]) });
  const sitemaps = await readSitemaps(hosts.flatMap((host) => host.sitemaps ?? []), { ...deps, fetchImpl });
  return sitemaps.ok ? sortLinks(sitemaps.urls, crawlScope(settings)).pages.length : null;
}

/** A whole number of a query, its default, or null when it is wrong. */
function readNumber(value, fallback, min, max) {
  if (value === null) return fallback;
  const number = Number(value);
  return /^\d+$/.test(value) && number >= min && number <= max ? number : null;
}
