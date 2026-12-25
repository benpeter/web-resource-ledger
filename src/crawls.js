// tva
/*
 * crawls.js -- the run engine (phase 0287), and since phase 0292 the crawler.
 *
 * A crawl is one run over a set of pages. Its pages wait in D1 (crawl_pages),
 * not in the capture queue, and each tick of the minute cron starts as many as
 * the account's pace, its quota, the host of the page and the free slots allow.
 * So a long list can't hold up another account or a small schedule.
 *
 * There are two kinds. A list (scope 'list') captures the pages it was given. The
 * others start from a few pages and grow while they run (src/crawl-discovery.js).
 * POST /v1/crawls and the runs of schedules (src/scheduler.js) make both.
 *
 * State of a page: queued -> capturing -> captured | failed, or left_out with a
 * reason. A page is claimed in the same transaction that creates its capture, and
 * the claim checks the limits again, so ticks that overlap can't start a page
 * twice or more pages than allowed.
 */

import { addCaseItemIfRoomStatements, computePeriod, NOT_STARTED, failCapture, getTenantConfig } from './db.js';
import { reportFailedCapture } from './capture-failure.js';
import { quotaRoom } from './quotas.js';
import { sendLimitEmail } from './limit-emails.js';
import { getEffectiveLimit } from './rate-limits.js';
import { checkUrl } from './threat-check.js';
import { hostOf } from './host.js';
import { urlKey } from './crawl-urls.js';
import { resolveOnce } from './url-validation.js';
import { answeredStatus, isRefusal, slowDownSeconds } from './site-refusal.js';
import { prepareCrawls, readLateLinks, refusedAddress } from './crawl-discovery.js';
import { sendWaitingEmail } from './crawl-emails.js';
import { compareRuns } from './crawl-compare.js';
import { signCrawlList } from './crawl-manifest.js';
import {
  ACTIVE_CRAWLS, PAGES_BY_STATE, UNCHECKED, HOST_STARTS_PER_MINUTE, MAX_CRAWL_MS, MAX_WAIT_MS, hostPace, hostPath, jsonChunks, mergeHosts,
} from './crawl-store.js';
import { log } from './log.js';

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;

// Captures that crawls and schedules run at the same time, over all accounts. The
// capture queue has 30 consumers (wrangler.toml), so 10 stay free for captures
// that a person starts. Staging sets the variable RUN_SLOTS to 2.
const RUN_SLOTS = 20;
// Starts of the last 50 s count toward the pace. Less than the minute between two
// ticks, so that a tick that comes a little early still gets its starts.
const START_WINDOW_MS = 50 * SECOND_MS;
// The starts of one tick are spread over this time
const SPREAD_SECONDS = 55;
// All attempts of a capture are over within an hour (src/stale-captures.js)
const CAPTURE_TIMEOUT_MS = 90 * MINUTE_MS;
// Read per tick: the crawls of an account that have waited longest, and the first pages of a crawl
const CRAWLS_PER_ACCOUNT = 50;
const PAGES_PER_CRAWL = 200;
const QUEUE_BATCH_SIZE = 100;
const BACKLOG_MS = 30 * MINUTE_MS;
// A site that refuses this many pages in a row is left alone
const REFUSALS_IN_A_ROW = 5;
// A capture reports a 429 at most 90 minutes after its start, and a host slows down for at most an hour
const SLOW_DOWN_SEEN_MS = 150 * MINUTE_MS;

// The pages that are being captured, over all accounts
const CAPTURING = `(SELECT id, tenant_id FROM ${ACTIVE_CRAWLS}) c
  CROSS JOIN crawl_pages p INDEXED BY idx_crawl_pages_state ON p.crawl_id = c.id AND p.state = 'capturing'`;
// What a crawl has used up of its page limit
const STARTED = "(SELECT COUNT(*) FROM crawl_pages s INDEXED BY idx_crawl_pages_state WHERE s.crawl_id = crawls.id AND s.state IN ('capturing', 'captured', 'failed'))";
// When a crawl last started a page. Its captures are the only index by time.
const LAST_START = `(SELECT p.started_at FROM captures cap INDEXED BY idx_captures_crawl JOIN crawl_pages p ON p.capture_id = cap.id
  WHERE cap.crawl_id = crawls.id ORDER BY cap.created_at DESC LIMIT 1)`;
// Nothing more to find: all links and the sitemaps are read. Lists have neither.
const ALL_READ = `(scope = 'list' OR (
  NOT EXISTS (SELECT 1 FROM crawl_pages r INDEXED BY idx_crawl_pages_state WHERE r.crawl_id = crawls.id AND r.state = 'captured' AND r.links_read = 0)
  AND NOT EXISTS (SELECT 1 FROM json_each(crawls.hosts) h WHERE json_extract(h.value, '$.sitemapDue') = 1)))`;

/**
 * Creates a crawl and its pages in one transaction.
 *
 * @param {D1Database} db
 * @param {object} crawl
 * @param {string} crawl.tenantId
 * @param {string|null} [crawl.scheduleId]  null: started by a person
 * @param {'list'|'host'|'subdomains'} crawl.scope
 * @param {string[]} crawl.urls  The pages to capture, in order, or the pages to start from
 * @param {boolean|null} [crawl.qualifiedTimestamp]  null follows the account setting
 * @param {Date} crawl.now
 * @param {string|null} [crawl.name]
 * @param {string|null} [crawl.pathPrefix]
 * @param {number|null} [crawl.maxDepth]
 * @param {number} [crawl.maxPages]  Required, except for a list: its limit is the number of its pages
 * @param {boolean} [crawl.sitemap]
 * @param {boolean} [crawl.ignoreRobots]  On the start hosts, while the account owns them
 * @param {string|null} [crawl.caseId]  The case its captures go into; the caller has checked it
 * @returns {Promise<{ id: string, pages: number }>}
 */
export async function createCrawl(db, {
  tenantId, scheduleId = null, scope, urls, qualifiedTimestamp = null, now,
  name = null, pathPrefix = null, maxDepth = null, maxPages, sitemap = false, ignoreRobots = false, caseId = null,
}) {
  const id = 'crl_' + crypto.randomUUID().replace(/-/g, '');
  const at = now.toISOString();
  const isList = scope === 'list';
  // In a list the user named each address, so the address itself is its key
  const seen = new Set();
  const unique = urls.filter((url) => {
    const page = isList ? url : urlKey(url);
    return !seen.has(page) && seen.add(page);
  });
  const hosts = {};
  if (!isList) {
    for (const url of unique) hosts[hostOf(url)] ??= { start: 1, origin: new URL(url).origin, ...(sitemap ? { sitemapDue: 1 } : {}) };
  }
  const statements = [
    db.prepare(
      `INSERT INTO crawls (id, tenant_id, schedule_id, name, scope, start_urls, path_prefix, max_depth, max_pages, use_sitemap, ignore_robots,
                           qualified_timestamp, hosts, manifest_state, case_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id, tenantId, scheduleId, name, scope, isList ? null : JSON.stringify(unique), pathPrefix, maxDepth,
      isList ? unique.length : maxPages, Number(sitemap), Number(ignoreRobots),
      qualifiedTimestamp === null ? null : Number(qualifiedTimestamp), isList ? null : JSON.stringify(hosts),
      // Runs of a list schedule get no manifest and are deleted after 30 days (retention.js).
      // The others keep their pages, and say so from the start.
      scheduleId && isList ? null : 'due', caseId, at,
    ),
  ];
  let before = 0;
  for (const { json, size } of jsonChunks(unique.map((url) => ({ url, host: hostOf(url), ...(isList ? {} : { key: urlKey(url) }) })))) {
    statements.push(db.prepare(
      `INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, found_by)
       SELECT ?1, ?3 + key + 1, json_extract(value, '$.url'), COALESCE(json_extract(value, '$.key'), json_extract(value, '$.url')), json_extract(value, '$.host'), 'start'
       FROM json_each(?2)`,
    ).bind(id, json, before));
    before += size;
  }
  if (scheduleId) {
    statements.push(db.prepare('UPDATE schedules SET last_run_at = ?, updated_at = ? WHERE id = ?').bind(at, at, scheduleId));
  }
  await db.batch(statements);
  return { id, pages: unique.length };
}

/**
 * Cancels a crawl: pages that wait are left out, pages that have started finish.
 *
 * @param {D1Database} db
 * @param {string} id
 * @returns {Promise<boolean>}  false when it has already ended
 */
export async function cancelCrawl(db, id) {
  const [cancelled] = await db.batch([
    db.prepare("UPDATE crawls SET end_reason = 'cancelled' WHERE id = ? AND status IN ('running', 'waiting') AND end_reason IS NULL").bind(id),
    db.prepare(
      `UPDATE crawl_pages SET state = 'left_out', reason = 'cancelled'
       WHERE crawl_id = ?1 AND state = 'queued' AND EXISTS (SELECT 1 FROM crawls WHERE id = ?1 AND end_reason = 'cancelled')`,
    ).bind(id),
  ]);
  return cancelled.meta.changes === 1;
}

/**
 * One tick: takes over the results of captures, finds pages, starts pages, ends crawls.
 *
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {Date} now  The time of the tick, not the clock: a tick that runs twice
 *   then sees its own starts, and the next one is a minute later
 * @param {{ fetchImpl?: typeof fetch, resolvers?: { resolve4: Function, resolve6: Function } }} [deps]
 */
export async function advanceCrawls(env, ctx, now, deps = {}) {
  const active = await env.DB.prepare(`SELECT 1 FROM ${ACTIVE_CRAWLS} LIMIT 1`).first();
  if (active) await advanceActive(env, ctx, now, deps);
  await compareRuns(env, ctx, now);
  await signCrawlList(env, ctx, now);
}

async function advanceActive(env, ctx, now, deps) {
  await heedAnswers(env, ctx, await settlePages(env.DB, now), now);
  await readLateLinks(env, ctx, now);
  // The operator's switch if a crawl causes trouble: nothing starts, nothing is lost
  if (env.CRAWLS_PAUSED !== '1') {
    await resumeCrawls(env, now);
    await prepareCrawls(env, ctx, now, deps);
    await startPages(env, ctx, now, deps);
  }
  await finishCrawls(env, ctx, now);
}

/**
 * Pages whose capture ended, pages that never heard back, and crawls that ran or
 * waited too long.
 *
 * @returns {Promise<{ crawl_id: string, host: string, capture_id: string, state: string, http_status: number|null }[]>}
 *   The pages whose capture ended since the last tick
 */
async function settlePages(db, now) {
  const before = (ms) => new Date(now.getTime() - ms).toISOString();
  const [settled] = await db.batch([
    db.prepare(
      `UPDATE ${PAGES_BY_STATE}
       SET state = CASE c.status WHEN 'complete' THEN 'captured' ELSE 'failed' END,
           http_status = CAST(json_extract(c.render, '$.httpStatus') AS INTEGER),
           final_url = json_extract(c.render, '$.finalUrl')
       FROM captures c
       WHERE c.id = crawl_pages.capture_id AND c.status <> 'pending'
         AND crawl_pages.state = 'capturing'
         AND crawl_pages.crawl_id IN (SELECT id FROM ${ACTIVE_CRAWLS})
       RETURNING crawl_id, host, capture_id, state, http_status`,
    ),
    db.prepare(
      `UPDATE ${PAGES_BY_STATE} SET state = 'failed', reason = 'no_result'
       WHERE state = 'capturing' AND started_at < ? AND crawl_id IN (SELECT id FROM ${ACTIVE_CRAWLS})`,
    ).bind(before(CAPTURE_TIMEOUT_MS)),
    // First, because a crawl that waits is as old as one that ran too long
    ...leaveOut(db, "status = 'waiting' AND waiting_since < ?2", 'quota', before(MAX_WAIT_MS)),
    // The time a crawl waited does not count: waiting_since stays when it goes on
    ...leaveOut(db, 'created_at < ?2 AND waiting_since IS NULL', 'time_limit', before(MAX_CRAWL_MS)),
    ...leaveOut(db, 'created_at < ?2', 'time_limit', before(MAX_CRAWL_MS + MAX_WAIT_MS)),
  ]);
  return settled.results;
}

/** What sites say about the load: slows a host down after HTTP 429 or 503, and stops after five refusals in a row. */
async function heedAnswers(env, ctx, settled, now) {
  const suspects = settled.filter((page) => page.state === 'failed' || [401, 403, 429, 503].includes(page.http_status));
  if (suspects.length === 0) return;
  const { results } = await env.DB.prepare(
    `SELECT id, error, json_extract(artifacts, '$.headers') AS headers FROM captures WHERE id IN (SELECT value FROM json_each(?))`,
  ).bind(JSON.stringify(suspects.map((page) => page.capture_id))).all();
  const captures = new Map(results.map((row) => [row.id, row]));

  const refusals = new Map();
  for (const page of suspects) {
    const { error = null, headers = null } = captures.get(page.capture_id) ?? {};
    const answer = { httpStatus: page.http_status, error };
    if (!isRefusal(answer)) continue;
    const key = `${page.crawl_id} ${page.host}`;
    const refusal = refusals.get(key) ?? { crawlId: page.crawl_id, host: page.host, slowSeconds: 0 };
    if ([429, 503].includes(answeredStatus(answer))) {
      refusal.slowSeconds = Math.max(refusal.slowSeconds, slowDownSeconds(await retryAfter(env, ctx, headers), now));
    }
    refusals.set(key, refusal);
  }

  for (const { crawlId, host, slowSeconds } of refusals.values()) {
    try {
      if (slowSeconds > 0) {
        const slowUntil = new Date(now.getTime() + slowSeconds * SECOND_MS).toISOString();
        await mergeHosts(env.DB, crawlId, { [host]: { slowUntil } }).run();
        ctx.waitUntil(log(env, 3, 'crawl', { event: 'crawl.host_slowed', crawlId, host, slowSeconds }) ?? Promise.resolve());
      }
      await stopAtHost(env, ctx, crawlId, host);
    } catch (err) {
      ctx.waitUntil(log(env, 5, 'crawl', {
        event: 'crawl.refusal_error', crawlId, host, errorMessage: String(err?.message ?? '').slice(0, 128),
      }) ?? Promise.resolve());
    }
  }
}

/** The Retry-After header of a stored capture, or null. */
async function retryAfter(env, ctx, key) {
  if (!key) return null;
  try {
    const stored = await (await env.BUCKET.get(key))?.json();
    return stored?.headers?.['retry-after'] ?? null;
  } catch (err) {
    // The host slows down for the standard time
    ctx.waitUntil(log(env, 4, 'crawl', { event: 'crawl.retry_after_error', errorMessage: String(err?.message ?? '').slice(0, 128) }) ?? Promise.resolve());
    return null;
  }
}

/**
 * Leaves a host alone when it refused the last five pages of a crawl. Not for a schedule
 * with a list: its user watches these pages, and an error page is a result.
 */
async function stopAtHost(env, ctx, crawlId, host) {
  const { results } = await env.DB.prepare(
    `SELECT p.http_status AS httpStatus, cap.error FROM crawl_pages p
     JOIN crawls c ON c.id = p.crawl_id AND (c.schedule_id IS NULL OR c.scope <> 'list') AND c.end_reason IS NULL
     LEFT JOIN captures cap ON cap.id = p.capture_id
     WHERE p.crawl_id = ? AND p.host = ? AND p.state IN ('captured', 'failed') AND p.started_at IS NOT NULL
     ORDER BY p.started_at DESC, p.depth DESC, p.n DESC LIMIT ${REFUSALS_IN_A_ROW}`,
  ).bind(crawlId, host).all();
  if (results.length < REFUSALS_IN_A_ROW || !results.every(isRefusal)) return;

  const httpStatus = answeredStatus(results[0]);
  await env.DB.batch([
    mergeHosts(env.DB, crawlId, { [host]: { refused: { httpStatus }, sitemapDue: null } }),
    env.DB.prepare(
      "UPDATE crawl_pages SET state = 'left_out', reason = 'site_refused' WHERE crawl_id = ? AND state = 'queued' AND host = ?",
    ).bind(crawlId, host),
    // No host is left: nothing waits, and no page of another host can still bring links
    env.DB.prepare(
      `UPDATE crawls SET end_reason = 'site_refused'
       WHERE id = ?1 AND end_reason IS NULL
         AND EXISTS (SELECT 1 FROM crawl_pages WHERE crawl_id = ?1 AND state = 'left_out' AND reason = 'site_refused')
         AND NOT EXISTS (SELECT 1 FROM crawl_pages WHERE crawl_id = ?1 AND host <> ?2
                         AND (state IN ('queued', 'capturing') OR (crawls.scope <> 'list' AND state = 'captured' AND links_read = 0)))
         AND NOT EXISTS (SELECT 1 FROM json_each(crawls.hosts) h WHERE json_extract(h.value, '$.sitemapDue') = 1)`,
    ).bind(crawlId, host),
  ]);
  ctx.waitUntil(log(env, 3, 'crawl', { event: 'crawl.host_refused', crawlId, host, httpStatus }) ?? Promise.resolve());
}

/** Crawls that waited for new captures go on when there are some. */
async function resumeCrawls(env, now) {
  const { results } = await env.DB.prepare(
    `SELECT tenant_id AS tenantId, MAX(qualified_timestamp) AS qualified FROM ${ACTIVE_CRAWLS} AND status = 'waiting' AND end_reason IS NULL GROUP BY tenant_id`,
  ).all();
  for (const { tenantId, qualified } of results) {
    const { room, quota } = await quotaRoom(env.DB, tenantId, qualified === 1 ? true : null);
    if (room > 0) {
      await env.DB.prepare("UPDATE crawls SET status = 'running' WHERE tenant_id = ? AND status = 'waiting' AND end_reason IS NULL").bind(tenantId).run();
    } else if (!isOutOfQuota(quota)) {
      await env.DB.batch(leaveOut(env.DB, 'tenant_id = ?2', 'account', tenantId));
    }
  }
}

const isOutOfQuota = (quota) => ['payment_required', 'capture_limit', 'storage_limit', 'monthly_limit'].includes(quota.reason);

/**
 * Statements that leave out the queued pages of the active crawls that match, with a
 * reason that becomes the end reason of the crawl. Pages that have started finish.
 *
 * @param {D1Database} db
 * @param {string} where  Condition on crawls, with the value as ?2
 * @param {string} reason
 * @param {string} value
 * @returns {D1PreparedStatement[]}
 */
function leaveOut(db, where, reason, value) {
  // A list without waiting pages is done. A crawl that follows links could still find some.
  const unfinished = "end_reason IS NULL AND (scope <> 'list' OR EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = crawls.id AND p.state = 'queued'))";
  return [
    db.prepare(
      `UPDATE crawls SET end_reason = ?1
       WHERE id IN (SELECT id FROM ${ACTIVE_CRAWLS} AND ${where} AND ${unfinished})`,
    ).bind(reason, value),
    db.prepare(
      `UPDATE ${PAGES_BY_STATE} SET state = 'left_out', reason = ?1
       WHERE state = 'queued' AND crawl_id IN (SELECT id FROM ${ACTIVE_CRAWLS} AND ${where})`,
    ).bind(reason, value),
  ];
}

async function startPages(env, ctx, now, { resolvers }) {
  const { accounts, capturing } = await loadAccounts(env, ctx, now);
  if (accounts.length === 0) return;

  const slots = Number.parseInt(env.RUN_SLOTS ?? '', 10) || RUN_SLOTS;
  const hostStarts = await applyHostPace(env.DB, accounts, now);
  const { starts, held } = choosePages({
    accounts,
    free: slots - capturing,
    now,
    hostStarts,
  });

  const tick = { now, slots, dns: resolveOnce(resolvers) };
  const messages = [];
  for (const { account, crawl, page } of starts) {
    try {
      const body = await startPage(env, ctx, account, crawl, page, tick);
      if (!body) continue;
      account.started += 1;
      messages.push({ body, page });
    } catch (err) {
      await failPage(env, ctx, crawl, page, err);
    }
  }
  await sendMessages(env, ctx, spreadStarts(messages));

  for (const account of accounts) {
    if (account.room - account.started <= 0) await pauseWithoutRoom(env, ctx, account, now);
  }
  if (held.length > 0) reportBacklog(env, ctx, held, now);
}

/**
 * Spreads the starts of a tick over the minute. Pages of a host that asked for a
 * delay keep that distance, whatever else starts in this tick.
 */
function spreadStarts(messages) {
  const perHost = new Map();
  return messages.map(({ body, page }, i) => {
    const before = perHost.get(page.host) ?? 0;
    perHost.set(page.host, before + 1);
    const delaySeconds = Math.floor(page.crawlDelay ? Math.min(SPREAD_SECONDS, before * page.crawlDelay) : (i * SPREAD_SECONDS) / messages.length);
    return { body, ...(delaySeconds > 0 ? { delaySeconds } : {}) };
  });
}

/** One page must not stop the others, and must not come back each minute. */
async function failPage(env, ctx, crawl, page, err) {
  const report = (reason, error) => ctx.waitUntil(log(env, 5, 'crawl', {
    event: 'crawl.page_error', crawlId: crawl.id, tenantId: crawl.tenantId, page: page.n, reason,
    errorMessage: String(error?.message ?? '').slice(0, 128),
  }) ?? Promise.resolve());
  report('start', err);
  try {
    await env.DB.prepare(
      "UPDATE crawl_pages SET state = 'failed', reason = 'not_started' WHERE crawl_id = ? AND n = ? AND state = 'queued'",
    ).bind(crawl.id, page.n).run();
  } catch (dbErr) {
    // The database is out of reach: the page stays queued and the next tick tries again
    report('record', dbErr);
  }
}

/**
 * The accounts with pages to start, with what is left for each in this tick and the
 * first queued pages of its crawls, and the number of slots in use.
 */
async function loadAccounts(env, ctx, now) {
  const [crawls, capturing] = await env.DB.batch([
    env.DB.prepare(
      `SELECT * FROM (
         SELECT *, COALESCE(lastStart, createdAt) AS since,
                -- Of two that wait since the same tick, the one that got no start in it goes first
                ROW_NUMBER() OVER (PARTITION BY tenantId ORDER BY COALESCE(lastStart, createdAt), lastStart IS NOT NULL, createdAt, id) AS rn
         FROM (
           SELECT id, tenant_id AS tenantId, schedule_id AS scheduleId, case_id AS caseId, scope, qualified_timestamp AS qualifiedTimestamp, hosts,
                  max_pages - ${STARTED} AS left, created_at AS createdAt, ${LAST_START} AS lastStart
           FROM ${ACTIVE_CRAWLS} AND status = 'running' AND max_pages > ${STARTED}
             AND EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = crawls.id AND p.state = 'queued')
         )
       ) WHERE rn <= ${CRAWLS_PER_ACCOUNT}
       ORDER BY since, lastStart IS NOT NULL, createdAt, id`,
    ),
    env.DB.prepare(
      `SELECT c.tenant_id AS tenantId, c.id AS crawlId, COUNT(*) AS n, SUM(p.started_at > ?) AS recent
       FROM ${CAPTURING}
       GROUP BY c.tenant_id, c.id`,
    ).bind(new Date(now.getTime() - START_WINDOW_MS).toISOString()),
  ]);

  const byTenant = new Map();
  for (const crawl of crawls.results) {
    if (!byTenant.has(crawl.tenantId)) byTenant.set(crawl.tenantId, []);
    byTenant.get(crawl.tenantId).push(crawl);
  }
  const sum = (rows, column) => rows.reduce((n, row) => n + row[column], 0);

  const accounts = [];
  for (const [tenantId, list] of byTenant) {
    try {
      // With one crawl that asks for qualified timestamps, the monthly limit counts them for
      // every page. The other crawls may then stop up to EUR 0.10 early, and none goes over it.
      const qualified = list.some((crawl) => crawl.qualifiedTimestamp === 1) ? true : null;
      const { room, quota } = await quotaRoom(env.DB, tenantId, qualified);
      const pace = getEffectiveLimit(await getTenantConfig(env.DB, tenantId), 'capture');
      const pacePerMinute = Math.max(1, Math.floor((pace.limit * 60) / pace.period));
      const mine = capturing.results.filter((r) => r.tenantId === tenantId);
      const left = Math.min(pacePerMinute - sum(mine, 'recent'), room);
      accounts.push({
        tenantId, qualified, room, quota, left, perTick: pacePerMinute, started: 0, running: sum(mine, 'n'),
        ...(left > 0 ? await loadPages(env.DB, tenantId, list.map((crawl) => ({ ...crawl, running: sum(mine.filter((r) => r.crawlId === crawl.id), 'n') }))) : { crawls: [] }),
      });
    } catch (err) {
      // The other accounts go on
      ctx.waitUntil(log(env, 5, 'crawl', {
        event: 'crawl.account_error', tenantId, errorMessage: String(err?.message ?? '').slice(0, 128),
      }) ?? Promise.resolve());
    }
  }
  return { accounts, capturing: sum(capturing.results, 'n') };
}

/**
 * The first queued pages of each crawl that were checked, with whether the account has
 * verified the host. And since when the account waits for a start: its last one can be
 * of a run that has ended.
 */
async function loadPages(db, tenantId, crawls) {
  const [owned, last, ...pages] = await db.batch([
    db.prepare('SELECT host FROM site_ownership WHERE tenant_id = ? AND confirmed_at IS NOT NULL AND ended_at IS NULL').bind(tenantId),
    db.prepare(
      `SELECT p.started_at AS at FROM captures cap INDEXED BY idx_captures_tenant_created JOIN crawl_pages p ON p.capture_id = cap.id
       WHERE cap.tenant_id = ? AND cap.created_at > ? ORDER BY cap.created_at DESC LIMIT 1`,
    ).bind(tenantId, new Date(Date.now() - HOUR_MS).toISOString()),
    ...crawls.map((crawl) => db.prepare(
      `SELECT n, url, host FROM crawl_pages WHERE crawl_id = ? AND state = 'queued' AND reason IS NOT '${UNCHECKED}' ORDER BY depth, n LIMIT ${PAGES_PER_CRAWL}`,
    ).bind(crawl.id)),
  ]);
  const ownHosts = new Set(owned.results.map((r) => r.host));
  const oldest = crawls.reduce((at, crawl) => (crawl.createdAt < at ? crawl.createdAt : at), crawls[0].createdAt);
  const lastStart = last.results[0]?.at ?? '';
  return {
    since: lastStart > oldest ? lastStart : oldest,
    crawls: crawls.map((crawl, i) => ({
      ...crawl,
      pages: pages[i].results.map((page) => ({ ...page, ownHost: ownHosts.has(page.host) })),
    })),
  };
}

/**
 * Gives each page the pace of its host: 10 starts a minute over all accounts, fewer
 * when robots.txt asks for a delay, one after HTTP 429 or 503.
 *
 * @returns {Promise<Map<string, number>>}  Page starts of the last minute per host, over all accounts
 */
async function applyHostPace(db, accounts, now) {
  const crawls = accounts.flatMap((a) => a.crawls);
  const hosts = JSON.stringify([...new Set(crawls.flatMap((c) => c.pages.map((p) => p.host)))]);
  const before = (ms) => new Date(now.getTime() - ms).toISOString();
  const [starts, slow] = await db.batch([
    db.prepare(
      `SELECT host, SUM(started_at > ?) AS n, MAX(started_at) AS last FROM crawl_pages
       WHERE host IN (SELECT value FROM json_each(?)) AND started_at > ?
       GROUP BY host`,
    ).bind(before(START_WINDOW_MS), hosts, before(HOUR_MS)),
    // Each crawl notes when a site asked it to slow down. It counts for all crawls, also after this one ended.
    db.prepare(
      `SELECT seen.host, MAX(json_extract(c.hosts, '$."' || seen.host || '".slowUntil')) AS until
       FROM (SELECT DISTINCT host, crawl_id FROM crawl_pages
             WHERE host IN (SELECT value FROM json_each(?)) AND started_at > ?) seen
       JOIN crawls c ON c.id = seen.crawl_id AND c.hosts IS NOT NULL
       GROUP BY seen.host`,
    ).bind(hosts, before(SLOW_DOWN_SEEN_MS)),
  ]);
  const slowUntil = new Map(slow.results.map((r) => [r.host, r.until]));
  const last = new Map(starts.results.map((r) => [r.host, Date.parse(r.last)]));
  for (const crawl of crawls) {
    const known = JSON.parse(crawl.hosts ?? '{}');
    for (const page of crawl.pages) {
      const crawlDelay = page.ownHost ? null : (known[page.host]?.robots?.crawlDelay ?? null);
      const { limit, seconds } = hostPace({ ownHost: page.ownHost, slowUntil: slowUntil.get(page.host) ?? null, crawlDelay }, now);
      page.crawlDelay = crawlDelay;
      page.hostLimit = limit;
      // A tick can come a little early, as with START_WINDOW_MS
      page.hostWindowMs = seconds * SECOND_MS - (MINUTE_MS - START_WINDOW_MS);
      if (seconds > 60 && last.get(page.host) > now.getTime() - page.hostWindowMs) page.hostLimit = 0;
    }
  }
  return new Map(starts.results.map((r) => [r.host, r.n]));
}

/**
 * Who gets the next start: the one with the fewest captures in progress, then the one
 * that has waited longest. So slow pages can't take all slots, and nobody is passed
 * over for good, whatever the minute is and however few slots are free.
 */
const nextInTurn = (all) => all.reduce((a, b) => (b.running < a.running || (b.running === a.running && b.since < a.since) ? b : a));

/**
 * Chooses the pages that start now, one at a time: an account, one of its crawls, and
 * of that crawl the first page whose host has a free start.
 *
 * @param {object} input
 * @param {{ tenantId: string, left: number, running?: number, since?: string, crawls: { id: string, left?: number, running?: number, since?: string, pages: { n: number, host: string, ownHost?: boolean, hostLimit?: number }[] }[] }[]} input.accounts
 *   left: pages the account, or the crawl, may start now. running: its captures in progress.
 *   since: its last start, or when it came. pages: the queued pages, first ones first.
 *   hostLimit: starts a minute the host takes.
 * @param {number} input.free  Free slots, for all accounts together
 * @param {Date} input.now
 * @param {Map<string, number>} [input.hostStarts]  Starts in the last minute per host
 * @returns {{ starts: { account: object, crawl: object, page: object }[], held: object[] }}
 *   held: crawls that got no start and would have had one with more free slots
 */
export function choosePages({ accounts, free, now, hostStarts = new Map() }) {
  const perHost = new Map(hostStarts);
  const startable = (page) => (perHost.get(page.host) ?? 0) < (page.hostLimit ?? (page.ownHost ? Infinity : HOST_STARTS_PER_MINUTE));
  const turnOf = ({ running = 0, since = '' }) => ({ running, since });
  const start = (entry) => {
    entry.running += 1;
    entry.started += 1;
    entry.since = now.toISOString();
  };
  let open = accounts.map((account) => ({
    ...turnOf(account),
    account,
    started: 0,
    crawls: account.crawls.map((crawl) => ({ ...turnOf(crawl), crawl, pages: [...crawl.pages], started: 0 })),
  })).filter((entry) => entry.account.left > 0);

  const starts = [];
  while (starts.length < free && open.length > 0) {
    const entry = nextInTurn(open);
    const crawls = entry.crawls.filter(({ crawl, started, pages }) => started < (crawl.left ?? Infinity) && pages.some(startable));
    if (crawls.length > 0) {
      const chosen = nextInTurn(crawls);
      const [page] = chosen.pages.splice(chosen.pages.findIndex(startable), 1);
      starts.push({ account: entry.account, crawl: chosen.crawl, page });
      perHost.set(page.host, (perHost.get(page.host) ?? 0) + 1);
      start(entry);
      start(chosen);
    }
    if (crawls.length === 0 || entry.started >= entry.account.left) open = open.filter((other) => other !== entry);
  }

  const held = open.flatMap((entry) => entry.crawls.filter((c) => c.started === 0 && c.pages.some(startable)).map((c) => c.crawl));
  return { starts, held };
}

/**
 * Claims one page and creates its capture.
 *
 * @returns {Promise<object|null>} The body of the queue message, or null if the page doesn't start
 */
async function startPage(env, ctx, account, crawl, page, { now, slots, dns }) {
  const { tenantId, quota } = account;
  const leaveOutPage = (reason) => env.DB.prepare(
    "UPDATE crawl_pages SET state = 'left_out', reason = ? WHERE crawl_id = ? AND n = ? AND state = 'queued'",
  ).bind(reason, crawl.id, page.n).run();
  // SECURITY: right before the start, because DNS can change after the page was found.
  // The addresses of a list were named by the user. The queue consumer checks all of them once more.
  const refused = crawl.scope === 'list' ? null : await refusedAddress(page.url, dns);
  if (refused) {
    await leaveOutPage(refused);
    return null;
  }
  const threat = await checkUrl(page.url, env);
  if (!threat.safe) {
    ctx.waitUntil((crawl.scheduleId
      ? log(env, 4, 'schedule', { event: 'schedule.blocked_threat', scheduleId: crawl.scheduleId, tenantId, url: page.url, threatTypes: threat.threatTypes })
      : log(env, 4, 'crawl', { event: 'crawl.blocked_threat', crawlId: crawl.id, tenantId, url: page.url, threatTypes: threat.threatTypes })
    ) ?? Promise.resolve());
    await leaveOutPage('unsafe');
    return null;
  }

  const captureId = 'cap_' + crypto.randomUUID().replace(/-/g, '');
  const clock = Date.now();
  // Only an account with a limit needs the count. It is part of the claim, because
  // another tick or a capture by hand can use up the room after quotaRoom() read it.
  // A capture that ended seconds ago may not be in usage_counters yet, so it counts
  // here as well. If a page doesn't start for that reason, the next tick takes it.
  // The other limits are part of it too: another tick can have started pages since.
  const limit = account.room === Infinity ? null : quota.captureCount + quota.pendingCount + account.room;
  const [claim] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE crawl_pages SET state = 'capturing', capture_id = ?1, started_at = ?2
       WHERE crawl_id = ?3 AND n = ?4 AND state = 'queued'
         AND (?5 IS NULL OR ?5 >
           COALESCE((SELECT capture_count FROM usage_counters WHERE tenant_id = ?6 AND period = ?7), 0)
           + (SELECT COUNT(*) FROM captures WHERE tenant_id = ?6 AND status = 'pending')
           + (SELECT COUNT(*) FROM captures WHERE tenant_id = ?6 AND status = 'complete' AND created_at > ?8 AND completed_at > ?9))
         AND EXISTS (SELECT 1 FROM crawls WHERE id = ?3 AND max_pages > ${STARTED})
         AND (?10 IS NULL OR ?10 > (SELECT COUNT(*) FROM crawl_pages h WHERE h.host = ?11 AND h.started_at > ?12))
         AND ?13 > (SELECT COUNT(*) FROM ${CAPTURING})
         AND ?14 > (SELECT COUNT(*) FROM ${CAPTURING} WHERE c.tenant_id = ?6 AND p.started_at > ?15)`,
    ).bind(captureId, now.toISOString(), crawl.id, page.n, limit, tenantId, computePeriod(),
      new Date(clock - CAPTURE_TIMEOUT_MS).toISOString(), new Date(clock - 5 * SECOND_MS).toISOString(),
      page.hostLimit === Infinity ? null : page.hostLimit, page.host, new Date(now.getTime() - page.hostWindowMs).toISOString(),
      slots, account.perTick, new Date(now.getTime() - START_WINDOW_MS).toISOString()),
    env.DB.prepare(
      `INSERT INTO captures (id, tenant_id, url, host, status, created_at, schedule_id, source, crawl_id)
       SELECT p.capture_id, c.tenant_id, p.url, p.host, 'pending', ?2, c.schedule_id, IIF(c.schedule_id IS NULL, 'crawl', NULL), c.id
       FROM crawl_pages p JOIN crawls c ON c.id = p.crawl_id
       WHERE p.crawl_id = ?3 AND p.n = ?4 AND p.capture_id = ?1`,
    ).bind(captureId, new Date(clock).toISOString(), crawl.id, page.n),
    // The status badge of the schedule follows its last capture (syncScheduleStatusStatement)
    env.DB.prepare(
      `UPDATE schedules SET last_capture_id = ?1, last_capture_status = 'pending'
       WHERE id = (SELECT schedule_id FROM captures WHERE id = ?1)`,
    ).bind(captureId),
    // A capture of a schedule goes in when it is done, if the page has changed (addWatchedCapture)
    ...(crawl.caseId && !crawl.scheduleId ? addCaseItemIfRoomStatements(env.DB, tenantId, crawl.caseId, captureId, new Date(clock).toISOString()) : []),
  ]);
  if (claim.meta.changes === 0) return null;

  if (crawl.scheduleId) {
    ctx.waitUntil(log(env, 3, 'schedule', {
      event: 'schedule.execute', scheduleId: crawl.scheduleId, tenantId, url: page.url, captureId, crawlId: crawl.id,
    }) ?? Promise.resolve());
  }
  return {
    captureId,
    url: page.url,
    ip: null,
    tenantId,
    cip: crawl.scheduleId ? 'cron' : 'crawl',
    scheduleId: crawl.scheduleId,
    crawlId: crawl.id,
    enqueuedAt: clock,
    // The crawl's own choice, else the account setting (phase 0285)
    qualifiedTimestamps: crawl.qualifiedTimestamp === null ? (quota.eidasQualified ?? false) : crawl.qualifiedTimestamp === 1,
  };
}

async function sendMessages(env, ctx, messages) {
  for (let i = 0; i < messages.length; i += QUEUE_BATCH_SIZE) {
    const chunk = messages.slice(i, i + QUEUE_BATCH_SIZE);
    try {
      await env.CAPTURE_QUEUE.sendBatch(chunk);
    } catch (err) {
      ctx.waitUntil(log(env, 5, 'crawl', {
        event: 'crawl.enqueue_fail', messageCount: chunk.length, errorMessage: String(err?.message ?? '').slice(0, 128),
      }) ?? Promise.resolve());
      // Without a message nothing would end these captures for a day
      for (const { body } of chunk) {
        await failCapture(env.DB, body.captureId, NOT_STARTED, true);
        ctx.waitUntil(reportFailedCapture(env, body.captureId));
      }
    }
  }
}

/**
 * The account has no captures left. Runs of schedules end, because the next run comes
 * anyway. The other crawls wait. An account that may not capture at all has neither.
 */
async function pauseWithoutRoom(env, ctx, account, now) {
  const { tenantId } = account;
  // Read again: the pages started in this tick are pending captures now
  const { room, quota } = await quotaRoom(env.DB, tenantId, account.qualified);
  if (room > 0) return;
  if (!isOutOfQuota(quota)) {
    await env.DB.batch(leaveOut(env.DB, 'tenant_id = ?2', 'account', tenantId));
    return;
  }
  // A crawl without a page that waits, or at its page limit, may be done without another capture
  const needsMore = `max_pages > ${STARTED} AND EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = crawls.id AND p.state = 'queued')`;
  const [ended, , waiting] = await env.DB.batch([
    ...leaveOut(env.DB, `tenant_id = ?2 AND schedule_id IS NOT NULL AND (scope = 'list' OR (${needsMore}))`, 'quota', tenantId),
    env.DB.prepare(
      `UPDATE crawls SET status = 'waiting', waiting_since = ?2, notified_at = COALESCE(notified_at, ?2)
       WHERE id IN (SELECT id FROM ${ACTIVE_CRAWLS} AND status = 'running' AND tenant_id = ?1 AND end_reason IS NULL AND schedule_id IS NULL AND ${needsMore})
       RETURNING id, notified_at = ?2 AS first`,
    ).bind(tenantId, now.toISOString()),
  ]);
  let told = false;
  for (const { id, first } of waiting.results) {
    ctx.waitUntil(log(env, 3, 'crawl', { event: 'crawl.waiting', crawlId: id, tenantId, reason: quota.reason }) ?? Promise.resolve());
    if (first) told = (await sendWaitingEmail(env, ctx, { id, tenantId }, quota, now)) || told;
  }
  // An email about the crawl says that the limit is reached, so one is enough
  if (told || (ended.meta.changes === 0 && waiting.results.length === 0)) return;
  await sendLimitEmail(env, tenantId, quota);
}

/** Says when work waits for the system, not for the pace of an account: the sign to raise RUN_SLOTS. */
function reportBacklog(env, ctx, held, now) {
  const waitedMs = now.getTime() - Math.min(...held.map((crawl) => Date.parse(crawl.since)));
  if (waitedMs <= BACKLOG_MS) return;
  ctx.waitUntil(log(env, 4, 'crawl', {
    event: 'crawl.backlog', waitedMinutes: Math.round(waitedMs / MINUTE_MS), crawls: held.length,
  }) ?? Promise.resolve());
}

/** Ends the crawls without a page that waits or is being captured, and with nothing left to read. */
async function finishCrawls(env, ctx, now) {
  // The page limit is reached and all links are read: the pages that still wait are left out
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE crawls SET end_reason = 'page_limit'
       WHERE id IN (SELECT id FROM ${ACTIVE_CRAWLS} AND scope <> 'list' AND end_reason IS NULL AND max_pages <= ${STARTED} AND ${ALL_READ}
                      AND EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = crawls.id AND p.state = 'queued')
                      AND NOT EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = crawls.id
                                      AND (p.state = 'capturing' OR (p.state = 'queued' AND p.reason = '${UNCHECKED}'))))`,
    ),
    env.DB.prepare(
      `UPDATE ${PAGES_BY_STATE} SET state = 'left_out', reason = 'page_limit'
       WHERE state = 'queued' AND crawl_id IN (SELECT id FROM ${ACTIVE_CRAWLS} AND end_reason = 'page_limit')`,
    ),
  ]);
  const { results } = await env.DB.prepare(
    `UPDATE crawls
     SET status = CASE WHEN end_reason IS NULL OR end_reason = 'page_limit' THEN 'complete' WHEN end_reason = 'cancelled' THEN 'cancelled' ELSE 'stopped' END,
         end_reason = COALESCE(end_reason, 'all_pages_done'),
         finished_at = ?,
         counts = json_patch(
           (SELECT json_object('found', COUNT(*), 'queued', 0, 'capturing', 0, 'captured', SUM(state = 'captured'),
                               'failed', SUM(state = 'failed'), 'leftOut', SUM(state = 'left_out'))
            FROM crawl_pages WHERE crawl_id = crawls.id),
           -- Runs of a schedule with a list are read through lastRun, which has no reasons
           IIF(manifest_state IS NULL, '{}', json_object('reasons', json(
             (SELECT json_group_object(reason, pages)
              FROM (SELECT reason, COUNT(*) AS pages FROM crawl_pages WHERE crawl_id = crawls.id AND state = 'left_out' GROUP BY reason))))))
     WHERE id IN (SELECT id FROM ${ACTIVE_CRAWLS} AND (end_reason IS NOT NULL OR ${ALL_READ}))
       AND NOT EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = crawls.id AND p.state IN ('queued', 'capturing'))
     RETURNING id, tenant_id, schedule_id, status, end_reason, counts, created_at`,
  ).bind(now.toISOString()).all();

  for (const crawl of results) {
    const counts = JSON.parse(crawl.counts);
    if (crawl.schedule_id && crawl.status !== 'cancelled' && counts.captured + counts.failed === 0) {
      await markRunWithoutCaptures(env.DB, crawl);
    }
    ctx.waitUntil(log(env, 3, 'crawl', {
      event: 'crawl.finished',
      crawlId: crawl.id,
      tenantId: crawl.tenant_id,
      scheduleId: crawl.schedule_id,
      status: crawl.status,
      endReason: crawl.end_reason,
      pages: counts.found,
      captured: counts.captured,
      failed: counts.failed,
      leftOut: counts.leftOut,
      durationMs: now.getTime() - Date.parse(crawl.created_at),
    }) ?? Promise.resolve());
  }
}

/** The badge of a schedule whose run captured nothing: Blocked if Web Risk lists a page, else Skipped. */
async function markRunWithoutCaptures(db, crawl) {
  await db.prepare(
    `UPDATE schedules
     SET last_capture_id = NULL,
         last_capture_status = IIF(EXISTS (SELECT 1 FROM crawl_pages WHERE crawl_id = ?1 AND reason = 'unsafe'), 'blocked', 'skipped')
     WHERE id = ?2`,
  ).bind(crawl.id, crawl.schedule_id).run();
}
