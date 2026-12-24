// tva
/*
 * crawls.js -- the run engine (phase 0287).
 *
 * A crawl is one run over a set of pages. Its pages wait in D1 (crawl_pages),
 * not in the capture queue, and each tick of the minute cron starts as many as
 * the account's pace, its quota, the host of the page and the free slots allow.
 * So a long list can't hold up another account or a small schedule.
 *
 * Today only schedules create crawls: src/scheduler.js makes one for each run,
 * with scope 'list'.
 *
 * State of a page: queued -> capturing -> captured | failed, or left_out with a
 * reason. A page is claimed in the same transaction that creates its capture, so
 * two ticks that overlap can't start it twice.
 */

import { computePeriod, failCapture, getTenantConfig } from './db.js';
import { reportFailedCapture } from './capture-failure.js';
import { quotaRoom, limitReachedEmailData } from './quotas.js';
import { getEffectiveLimit } from './rate-limits.js';
import { dispatchNotification } from './email-dispatch.js';
import { checkUrl } from './threat-check.js';
import { hostOf } from './host.js';
import { log } from './log.js';

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;

// Captures that crawls and schedules run at the same time, over all accounts. The
// capture queue has 30 consumers (wrangler.toml), so 10 stay free for captures
// that a person starts. Staging sets the variable RUN_SLOTS to 2.
const RUN_SLOTS = 20;
// Page starts per host and minute, over all accounts
const HOST_STARTS_PER_MINUTE = 10;
// Starts of the last 50 s count toward the pace. Less than the minute between two
// ticks, so that a tick that comes a little early still gets its starts.
const START_WINDOW_MS = 50 * SECOND_MS;
// The starts of one tick are spread over this time
const SPREAD_SECONDS = 55;
// All attempts of a capture are over within an hour (src/stale-captures.js)
const CAPTURE_TIMEOUT_MS = 90 * MINUTE_MS;
const MAX_CRAWL_MS = 7 * DAY_MS;
// Read per tick: the oldest crawls of an account, and the first pages of a crawl
const CRAWLS_PER_ACCOUNT = 50;
const PAGES_PER_CRAWL = 200;
// One D1 value holds at most 2 MB
const PAGES_PER_INSERT = 2500;
const JSON_CHARS_PER_INSERT = 1_000_000;
const QUEUE_BATCH_SIZE = 100;
const BACKLOG_MS = 30 * MINUTE_MS;

// These statements run every minute, and a schedule that runs every minute adds 43,200
// ended runs a month. So the indexes are named: SQLite would read all runs or all pages.
const ACTIVE_CRAWLS = "crawls INDEXED BY idx_crawls_active WHERE status IN ('running', 'waiting')";
const PAGES_BY_STATE = 'crawl_pages INDEXED BY idx_crawl_pages_state';

/**
 * Creates a crawl and its pages in one transaction.
 *
 * @param {D1Database} db
 * @param {{ tenantId: string, scheduleId?: string|null, scope: string, urls: string[], qualifiedTimestamp?: boolean|null, now: Date }} crawl
 *   urls: the pages to capture, in order. qualifiedTimestamp: null follows the account setting.
 * @returns {Promise<{ id: string, pages: number }>}
 */
export async function createCrawl(db, { tenantId, scheduleId = null, scope, urls, qualifiedTimestamp = null, now }) {
  const id = 'crl_' + crypto.randomUUID().replace(/-/g, '');
  const at = now.toISOString();
  const unique = [...new Set(urls)];
  const statements = [
    db.prepare(
      `INSERT INTO crawls (id, tenant_id, schedule_id, scope, max_pages, qualified_timestamp, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, tenantId, scheduleId, scope, unique.length, qualifiedTimestamp === null ? null : Number(qualifiedTimestamp), at),
  ];
  let before = 0;
  for (const chunk of pageChunks(unique)) {
    // In a list the user named each address, so the address itself is its key
    statements.push(db.prepare(
      `INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, found_by)
       SELECT ?1, ?3 + key + 1, json_extract(value, '$.url'), json_extract(value, '$.url'), json_extract(value, '$.host'), 'start'
       FROM json_each(?2)`,
    ).bind(id, JSON.stringify(chunk), before));
    before += chunk.length;
  }
  if (scheduleId) {
    statements.push(db.prepare('UPDATE schedules SET last_run_at = ?, updated_at = ? WHERE id = ?').bind(at, at, scheduleId));
  }
  await db.batch(statements);
  return { id, pages: unique.length };
}

function pageChunks(urls) {
  const chunks = [];
  let chars = Infinity;
  for (const url of urls) {
    const page = { url, host: hostOf(url) };
    const size = url.length + page.host.length;
    if (chars + size > JSON_CHARS_PER_INSERT || chunks.at(-1).length === PAGES_PER_INSERT) {
      chunks.push([]);
      chars = 0;
    }
    chunks.at(-1).push(page);
    chars += size;
  }
  return chunks;
}

/**
 * One tick: takes over the results of captures, starts pages, ends crawls.
 *
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {Date} now  The time of the tick, not the clock: a tick that runs twice
 *   then sees its own starts, and the next one is a minute later
 */
export async function advanceCrawls(env, ctx, now) {
  const active = await env.DB.prepare(`SELECT 1 FROM ${ACTIVE_CRAWLS} LIMIT 1`).first();
  if (!active) return;
  await settlePages(env.DB, now);
  // The operator's switch if a crawl causes trouble: nothing starts, nothing is lost
  if (env.CRAWLS_PAUSED !== '1') await startPages(env, ctx, now);
  await finishCrawls(env, ctx, now);
}

/** Pages whose capture ended, pages that never heard back, and crawls that ran too long. */
async function settlePages(db, now) {
  const timedOut = new Date(now.getTime() - CAPTURE_TIMEOUT_MS).toISOString();
  const tooOld = new Date(now.getTime() - MAX_CRAWL_MS).toISOString();
  await db.batch([
    db.prepare(
      `UPDATE ${PAGES_BY_STATE}
       SET state = CASE c.status WHEN 'complete' THEN 'captured' ELSE 'failed' END,
           http_status = CAST(json_extract(c.render, '$.httpStatus') AS INTEGER)
       FROM captures c
       WHERE c.id = crawl_pages.capture_id AND c.status <> 'pending'
         AND crawl_pages.state = 'capturing'
         AND crawl_pages.crawl_id IN (SELECT id FROM ${ACTIVE_CRAWLS})`,
    ),
    db.prepare(
      `UPDATE ${PAGES_BY_STATE} SET state = 'failed', reason = 'no_result'
       WHERE state = 'capturing' AND started_at < ? AND crawl_id IN (SELECT id FROM ${ACTIVE_CRAWLS})`,
    ).bind(timedOut),
    ...leaveOut(db, 'created_at < ?2', 'time_limit', tooOld),
  ]);
}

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
  const waiting = "EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = crawls.id AND p.state = 'queued')";
  return [
    db.prepare(
      `UPDATE crawls SET end_reason = ?1
       WHERE id IN (SELECT id FROM ${ACTIVE_CRAWLS} AND ${where} AND ${waiting})`,
    ).bind(reason, value),
    db.prepare(
      `UPDATE ${PAGES_BY_STATE} SET state = 'left_out', reason = ?1
       WHERE state = 'queued' AND crawl_id IN (SELECT id FROM ${ACTIVE_CRAWLS} AND ${where})`,
    ).bind(reason, value),
  ];
}

async function startPages(env, ctx, now) {
  const { accounts, capturing } = await loadAccounts(env, ctx, now);
  if (accounts.length === 0) return;

  const slots = Number.parseInt(env.RUN_SLOTS ?? '', 10) || RUN_SLOTS;
  const { starts, held } = choosePages({
    accounts,
    free: slots - capturing,
    // Which account goes first moves on each minute, so nothing has to be stored
    turn: Math.floor(now.getTime() / MINUTE_MS),
    hostStarts: await countHostStarts(env.DB, accounts, now),
  });

  const messages = [];
  for (const { account, crawl, page } of starts) {
    try {
      const body = await startPage(env, ctx, account, crawl, page, now);
      if (!body) continue;
      account.started += 1;
      const delaySeconds = Math.floor((messages.length * SPREAD_SECONDS) / starts.length);
      messages.push({ body, ...(delaySeconds > 0 ? { delaySeconds } : {}) });
    } catch (err) {
      await failPage(env, ctx, crawl, page, err);
    }
  }
  await sendMessages(env, ctx, messages);

  for (const account of accounts) {
    if (account.room - account.started <= 0) await endRunsWithoutRoom(env, account);
  }
  if (held.length > 0) await reportBacklog(env, ctx, held, now);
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
  const [crawls, running] = await env.DB.batch([
    env.DB.prepare(
      `SELECT id, tenantId, scheduleId, qualifiedTimestamp, createdAt FROM (
         SELECT id, tenant_id AS tenantId, schedule_id AS scheduleId, qualified_timestamp AS qualifiedTimestamp, created_at AS createdAt,
                ROW_NUMBER() OVER (PARTITION BY tenant_id ORDER BY created_at, id) AS rn
         FROM ${ACTIVE_CRAWLS} AND status = 'running'
           AND EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = crawls.id AND p.state = 'queued')
       ) WHERE rn <= ${CRAWLS_PER_ACCOUNT}
       ORDER BY createdAt, id`,
    ),
    env.DB.prepare(
      `SELECT c.tenant_id AS tenantId, COUNT(*) AS n, SUM(p.started_at > ?) AS recent
       FROM (SELECT id, tenant_id FROM ${ACTIVE_CRAWLS}) c
       CROSS JOIN crawl_pages p INDEXED BY idx_crawl_pages_state ON p.crawl_id = c.id AND p.state = 'capturing'
       GROUP BY c.tenant_id`,
    ).bind(new Date(now.getTime() - START_WINDOW_MS).toISOString()),
  ]);

  const byTenant = new Map();
  for (const crawl of crawls.results) {
    if (!byTenant.has(crawl.tenantId)) byTenant.set(crawl.tenantId, []);
    byTenant.get(crawl.tenantId).push(crawl);
  }
  const recentStarts = new Map(running.results.map((r) => [r.tenantId, r.recent]));

  const accounts = [];
  for (const [tenantId, list] of byTenant) {
    try {
      const { room, quota } = await quotaRoom(env.DB, tenantId);
      const pace = getEffectiveLimit(await getTenantConfig(env.DB, tenantId), 'capture');
      const perTick = Math.max(1, Math.floor((pace.limit * 60) / pace.period)) - (recentStarts.get(tenantId) ?? 0);
      const left = Math.min(perTick, room);
      accounts.push({ tenantId, room, quota, left, started: 0, crawls: left > 0 ? await loadPages(env.DB, tenantId, list) : [] });
    } catch (err) {
      // The other accounts go on
      ctx.waitUntil(log(env, 5, 'crawl', {
        event: 'crawl.account_error', tenantId, errorMessage: String(err?.message ?? '').slice(0, 128),
      }) ?? Promise.resolve());
    }
  }
  return { accounts, capturing: running.results.reduce((n, r) => n + r.n, 0) };
}

/** The first queued pages of each crawl, with whether the account has verified the host. */
async function loadPages(db, tenantId, crawls) {
  const [owned, ...pages] = await db.batch([
    db.prepare('SELECT host FROM site_ownership WHERE tenant_id = ? AND confirmed_at IS NOT NULL AND ended_at IS NULL').bind(tenantId),
    ...crawls.map((crawl) => db.prepare(
      `SELECT n, url, host FROM crawl_pages WHERE crawl_id = ? AND state = 'queued' ORDER BY depth, n LIMIT ${PAGES_PER_CRAWL}`,
    ).bind(crawl.id)),
  ]);
  const ownHosts = new Set(owned.results.map((r) => r.host));
  return crawls.map((crawl, i) => ({
    ...crawl,
    pages: pages[i].results.map((page) => ({ ...page, ownHost: ownHosts.has(page.host) })),
  }));
}

/** Page starts of the last minute per host, over all accounts. */
async function countHostStarts(db, accounts, now) {
  const hosts = new Set(accounts.flatMap((a) => a.crawls.flatMap((c) => c.pages.map((p) => p.host))));
  const { results } = await db.prepare(
    `SELECT host, COUNT(*) AS n FROM crawl_pages
     WHERE host IN (SELECT value FROM json_each(?)) AND started_at > ?
     GROUP BY host`,
  ).bind(JSON.stringify([...hosts]), new Date(now.getTime() - START_WINDOW_MS).toISOString()).all();
  return new Map(results.map((r) => [r.host, r.n]));
}

/**
 * Chooses the pages that start now. Accounts take turns, one page at a time, and so
 * do the crawls of an account. Of a crawl it takes the first page whose host has a
 * free start.
 *
 * @param {object} input
 * @param {{ tenantId: string, left: number, crawls: { id: string, pages: { n: number, host: string, ownHost?: boolean }[] }[] }[]} input.accounts
 *   left: pages the account may start now. pages: the queued pages, first ones first.
 * @param {number} input.free  Free slots, for all accounts together
 * @param {number} input.turn  A number that grows by 1 each tick: who goes first
 * @param {Map<string, number>} [input.hostStarts]  Starts in the last minute per host
 * @returns {{ starts: { account: object, crawl: object, page: object }[], held: object[] }}
 *   held: crawls that got no start and would have had one with more free slots
 */
export function choosePages({ accounts, free, turn, hostStarts = new Map() }) {
  const perHost = new Map(hostStarts);
  const startable = (page) => page.ownHost || (perHost.get(page.host) ?? 0) < HOST_STARTS_PER_MINUTE;
  const queue = accounts.map((account) => ({
    account,
    left: account.left,
    next: turn % Math.max(1, account.crawls.length),
    crawls: account.crawls.map((crawl) => ({ crawl, pages: [...crawl.pages], started: 0 })),
  }));

  // The next page of an account, or null. The crawl after the one that had the last turn goes first.
  const take = (entry) => {
    for (let i = 0; i < entry.crawls.length; i++) {
      const at = (entry.next + i) % entry.crawls.length;
      const pages = entry.crawls[at].pages;
      const index = pages.findIndex(startable);
      if (index === -1) continue;
      entry.next = at + 1;
      entry.crawls[at].started += 1;
      return { account: entry.account, crawl: entry.crawls[at].crawl, page: pages.splice(index, 1)[0] };
    }
    return null;
  };

  const starts = [];
  const open = queue.filter((entry) => entry.left > 0);
  let at = turn % Math.max(1, open.length);
  while (starts.length < free && open.length > 0) {
    at %= open.length;
    const start = take(open[at]);
    if (start) {
      starts.push(start);
      perHost.set(start.page.host, (perHost.get(start.page.host) ?? 0) + 1);
      open[at].left -= 1;
    }
    if (start && open[at].left > 0) at += 1;
    else open.splice(at, 1);
  }

  const held = open.flatMap((entry) => entry.crawls.filter((c) => c.started === 0 && c.pages.some(startable)).map((c) => c.crawl));
  return { starts, held };
}

/**
 * Claims one page and creates its capture.
 *
 * @returns {Promise<object|null>} The body of the queue message, or null if the page doesn't start
 */
async function startPage(env, ctx, account, crawl, page, now) {
  const { tenantId, quota } = account;
  const threat = await checkUrl(page.url, env);
  if (!threat.safe) {
    ctx.waitUntil(log(env, 4, 'schedule', {
      event: 'schedule.blocked_threat', scheduleId: crawl.scheduleId, tenantId, url: page.url, threatTypes: threat.threatTypes,
    }) ?? Promise.resolve());
    await env.DB.prepare(
      "UPDATE crawl_pages SET state = 'left_out', reason = 'unsafe' WHERE crawl_id = ? AND n = ? AND state = 'queued'",
    ).bind(crawl.id, page.n).run();
    return null;
  }

  const captureId = 'cap_' + crypto.randomUUID().replace(/-/g, '');
  const clock = Date.now();
  // Only an account with a limit needs the count. It is part of the claim, because
  // another tick or a capture by hand can use up the room after quotaRoom() read it.
  // A capture that ended seconds ago may not be in usage_counters yet, so it counts
  // here as well. If a page doesn't start for that reason, the next tick takes it.
  const limit = account.room === Infinity ? null : quota.quota.capturesPerMonth;
  const [claim] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE crawl_pages SET state = 'capturing', capture_id = ?1, started_at = ?2
       WHERE crawl_id = ?3 AND n = ?4 AND state = 'queued'
         AND (?5 IS NULL OR ?5 >
           COALESCE((SELECT capture_count FROM usage_counters WHERE tenant_id = ?6 AND period = ?7), 0)
           + (SELECT COUNT(*) FROM captures WHERE tenant_id = ?6 AND status = 'pending')
           + (SELECT COUNT(*) FROM captures WHERE tenant_id = ?6 AND status = 'complete' AND created_at > ?8 AND completed_at > ?9))`,
    ).bind(captureId, now.toISOString(), crawl.id, page.n, limit, tenantId, computePeriod(),
      new Date(clock - CAPTURE_TIMEOUT_MS).toISOString(), new Date(clock - 5 * SECOND_MS).toISOString()),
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
        await failCapture(env.DB, body.captureId, 'Queue dispatch failed', true);
        ctx.waitUntil(reportFailedCapture(env, body.captureId));
      }
    }
  }
}

/** Runs of schedules don't wait for new captures: the next run comes anyway. */
async function endRunsWithoutRoom(env, account) {
  const { tenantId } = account;
  // Read again: the pages started in this tick are pending captures now
  const { room, quota } = await quotaRoom(env.DB, tenantId);
  if (room > 0) return;
  const reason = quota.reason === 'payment_required' || quota.reason === 'capture_limit' || quota.reason === 'storage_limit' ? 'quota' : 'account';
  const [ended] = await env.DB.batch(
    leaveOut(env.DB, 'tenant_id = ?2 AND schedule_id IS NOT NULL', reason, tenantId),
  );
  if (ended.meta.changes === 0) return;
  const limitEmail = limitReachedEmailData(env, quota);
  if (limitEmail) await dispatchNotification(env, tenantId, 'limit_reached', limitEmail);
}

/** Says when work waits for the system, not for the pace of an account: the sign to raise RUN_SLOTS. */
async function reportBacklog(env, ctx, held, now) {
  const { since } = await env.DB.prepare(
    `SELECT MIN(COALESCE((SELECT MAX(started_at) FROM crawl_pages WHERE crawl_id = crawls.id), created_at)) AS since
     FROM crawls WHERE id IN (SELECT value FROM json_each(?))`,
  ).bind(JSON.stringify(held.map((c) => c.id))).first();
  const waitedMs = now.getTime() - Date.parse(since);
  if (waitedMs <= BACKLOG_MS) return;
  ctx.waitUntil(log(env, 4, 'crawl', {
    event: 'crawl.backlog', waitedMinutes: Math.round(waitedMs / MINUTE_MS), crawls: held.length,
  }) ?? Promise.resolve());
}

/** Ends the crawls without a page that waits or is being captured. */
async function finishCrawls(env, ctx, now) {
  const { results } = await env.DB.prepare(
    `UPDATE crawls
     SET status = CASE WHEN end_reason IS NULL THEN 'complete' WHEN end_reason = 'cancelled' THEN 'cancelled' ELSE 'stopped' END,
         end_reason = COALESCE(end_reason, 'all_pages_done'),
         finished_at = ?,
         counts = (SELECT json_object('found', COUNT(*), 'queued', 0, 'capturing', 0, 'captured', SUM(state = 'captured'),
                                      'failed', SUM(state = 'failed'), 'leftOut', SUM(state = 'left_out'))
                   FROM crawl_pages WHERE crawl_id = crawls.id)
     WHERE id IN (SELECT id FROM ${ACTIVE_CRAWLS})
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
