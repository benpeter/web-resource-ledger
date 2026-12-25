// tva
// The run engine under schedules (phase 0287): a due schedule becomes a crawl
// with its pages in D1, and each tick of the minute cron starts as many pages
// as the account's pace, its quota, the host and the free slots allow.
//
// The ticks run through worker.scheduled(), against the real D1 schema. The
// queue is a stub, because the test Worker has no consumers: finish() plays the
// part of the consumer and ends the captures that are pending.

import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import worker from '../src/index.js';
import { createCrawl, advanceCrawls, choosePages } from '../src/crawls.js';
import { quotaRoom, checkQuota, FREE_CAPTURE_LIMIT } from '../src/quotas.js';
import { computePeriod, deleteSchedule, getDueSchedules, updateSchedule } from '../src/db.js';
import {
  seedApiKey, seedCapture, seedSchedule, seedUsageCounter, seedWebhook, cleanDb, TEST_TENANT_KEY, TEST_SCHEDULE_ID,
} from './fixtures.js';

const OTHER_KEY = 'wrl_live_' + 'b'.repeat(43);
const SECOND_SCHEDULE_ID = 'sch_' + 'd'.repeat(32);
const MINUTE = 60 * 1000;
// Fixed, so that no test runs into a full hour, where the hourly schedules are due again
const T0 = Date.parse('2026-06-10T10:10:00.000Z');

const urlsOn = (host, count) => Array.from({ length: count }, (_, i) => `https://${host}/page-${i + 1}`);

let sent;
let emails;
let testEnv;

function makeEnv(extra = {}) {
  return {
    ...env,
    CAPTURE_QUEUE: { async sendBatch(messages) { sent.push(...messages); }, async send(body) { sent.push({ body }); } },
    EMAIL_QUEUE: { async send(body) { emails.push(body); }, async sendBatch(messages) { emails.push(...messages.map((m) => m.body)); } },
    ...extra,
  };
}

async function tick(minute = 0, tickEnv = testEnv) {
  const ctx = createExecutionContext();
  await worker.scheduled({ scheduledTime: T0 + minute * MINUTE, cron: '*/1 * * * *', noRetry() {} }, tickEnv, ctx);
  await waitOnExecutionContext(ctx);
}

/** Ends all pending captures, as the queue consumer would. */
async function finish(status = 'complete') {
  await env.DB.prepare(
    `UPDATE captures SET status = ?1, completed_at = ?2, render = '{"httpStatus":200}' WHERE status = 'pending'`,
  ).bind(status, new Date(T0).toISOString()).run();
}

const pages = async (where = '1 = 1') =>
  (await env.DB.prepare(`SELECT * FROM crawl_pages WHERE ${where} ORDER BY crawl_id, n`).all()).results;
const crawls = async () => (await env.DB.prepare('SELECT * FROM crawls ORDER BY created_at, id').all()).results;
const captures = async () => (await env.DB.prepare('SELECT * FROM captures ORDER BY rowid').all()).results;
const count = async (sql, ...args) => (await env.DB.prepare(sql).bind(...args).first()).n;
const scheduleRow = (id = TEST_SCHEDULE_ID) => env.DB.prepare('SELECT * FROM schedules WHERE id = ?').bind(id).first();
const states = async () => Object.fromEntries(
  (await env.DB.prepare('SELECT state, COUNT(*) AS n FROM crawl_pages GROUP BY state').all()).results.map((r) => [r.state, r.n]),
);

const seedDue = (id, fields = {}) =>
  seedSchedule(env.DB, id, { cron: '* * * * *', nextRunAt: new Date(T0).toISOString(), ...fields });

const useCaptures = (tenantId, captureCount) =>
  seedUsageCounter(env.DB, { tenantId, period: computePeriod(), captureCount });

beforeEach(async () => {
  sent = [];
  emails = [];
  testEnv = makeEnv();
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default', scopes: ['capture', 'read'] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a due schedule', () => {
  it('starts its captures in the same tick, with the schedule and the crawl', async () => {
    const urls = urlsOn('example.com', 3);
    await seedDue(TEST_SCHEDULE_ID, { urls, cron: '0 * * * *' });
    await tick();

    const [crawl] = await crawls();
    expect(crawl.id).toMatch(/^crl_[a-f0-9]{32}$/);
    expect(crawl).toMatchObject({
      tenant_id: 'default', schedule_id: TEST_SCHEDULE_ID, scope: 'list', max_pages: 3, status: 'running', end_reason: null,
    });
    const rows = await captures();
    expect(rows.map((c) => c.url)).toEqual(urls);
    for (const row of rows) {
      expect(row).toMatchObject({
        status: 'pending', tenant_id: 'default', host: 'example.com', schedule_id: TEST_SCHEDULE_ID, crawl_id: crawl.id, source: null, ip: null,
      });
    }
    expect(sent.map((m) => m.body)).toEqual(rows.map((c) => expect.objectContaining({
      captureId: c.id, url: c.url, tenantId: 'default', cip: 'cron', scheduleId: TEST_SCHEDULE_ID, crawlId: crawl.id, qualifiedTimestamps: false,
    })));
    expect((await pages()).map((p) => [p.n, p.state, p.capture_id, p.found_by])).toEqual(rows.map((c, i) => [i + 1, 'capturing', c.id, 'start']));

    const schedule = await scheduleRow();
    expect(schedule.last_capture_id).toBe(rows[2].id);
    expect(schedule.last_capture_status).toBe('pending');
    expect(schedule.last_run_at).not.toBeNull();
    expect(Date.parse(schedule.next_run_at)).toBeGreaterThan(T0);
  });

  it('spreads the starts of a tick over the minute', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 10), cron: '0 * * * *' });
    await tick();
    const delays = sent.map((m) => m.delaySeconds ?? 0);
    expect(delays[0]).toBe(0);
    expect(delays[9]).toBeGreaterThan(40);
    expect(delays[9]).toBeLessThan(60);
    expect([...delays].sort((a, b) => a - b)).toEqual(delays);
  });

  it('passes the choice of qualified timestamps to every capture of the run', async () => {
    await env.DB.prepare("UPDATE tenants SET eidas_qualified = 1 WHERE id = 'default'").run();
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('off.example', 12), cron: '0 * * * *' });
    await env.DB.prepare('UPDATE schedules SET qualified_timestamp = 0 WHERE id = ?').bind(TEST_SCHEDULE_ID).run();
    await tick(0);
    await finish();
    await tick(1);
    expect(sent.map((m) => m.body.qualifiedTimestamps)).toEqual(Array(12).fill(false));

    sent = [];
    await seedDue(SECOND_SCHEDULE_ID, { url: 'https://account.example/', cron: '0 * * * *' });
    await tick(2);
    expect(sent.map((m) => m.body.qualifiedTimestamps)).toEqual([true]);
  });

  it('starts 25 pages at 10 a minute in three ticks', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 25), cron: '0 * * * *' });
    const starts = [];
    for (let minute = 0; minute < 4; minute++) {
      const before = sent.length;
      await tick(minute);
      starts.push(sent.length - before);
      await finish();
    }
    expect(starts).toEqual([10, 10, 5, 0]);
    expect(sent.map((m) => m.body.url)).toEqual(urlsOn('example.com', 25));
    expect(await crawls()).toMatchObject([{ status: 'complete', end_reason: 'all_pages_done' }]);
    expect(JSON.parse((await crawls())[0].counts)).toEqual({ found: 25, queued: 0, capturing: 0, captured: 25, failed: 0, leftOut: 0 });
    expect((await crawls())[0].finished_at).toBe(new Date(T0 + 3 * MINUTE).toISOString());
  });
});

describe('many due schedules', () => {
  // An account can have any number of schedules since phase 0288, and each may be a long list
  it('accounts take turns, so one with many schedules cannot hold up another', async () => {
    const id = (n) => 'sch_' + String(n).padStart(32, '0');
    const at = (seconds) => new Date(T0 - seconds * 1000).toISOString();
    for (let n = 1; n <= 6; n++) await seedDue(id(n), { nextRunAt: at(100 - n) });
    await seedDue(id(7), { tenantId: 'someone-else', nextRunAt: at(10) });
    await seedDue(id(8), { tenantId: 'someone-else', nextRunAt: at(5) });
    const due = await getDueSchedules(env.DB, new Date(T0).toISOString(), 4);
    expect(due.map((s) => s.id)).toEqual([id(1), id(7), id(2), id(8)]);
  });

  it('a run has all pages of a long list', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 3000), cron: '0 0 1 1 *' });
    await tick(0);
    expect((await crawls())[0].max_pages).toBe(3000);
    expect(await states()).toEqual({ capturing: 10, queued: 2990 });
  });
});

describe('a run that is still going when the next is due', () => {
  it('skips the next run while pages wait to be started', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 15) });
    await tick(0);
    const dueNext = (await scheduleRow()).next_run_at;
    expect(dueNext).toBe(new Date(T0 + MINUTE).toISOString());
    const lastRunAt = (await scheduleRow()).last_run_at;
    // Nothing finished yet, and 5 pages are waiting
    await tick(1);
    const rows = await crawls();
    expect(rows.length).toBe(1);
    expect(rows[0].skipped_starts).toBe(1);
    expect((await scheduleRow()).next_run_at).toBe(new Date(T0 + 2 * MINUTE).toISOString());
    expect((await scheduleRow()).last_run_at).toBe(lastRunAt);
  });

  it('starts the next run when all pages have started, finished or not', async () => {
    await seedDue(TEST_SCHEDULE_ID, { url: 'https://example.com/status' });
    await tick(0);
    await tick(1);
    const rows = await crawls();
    expect(rows.length).toBe(2);
    expect(rows.map((c) => c.skipped_starts)).toEqual([0, 0]);
    expect((await captures()).length).toBe(2);
  });
});

describe('the quota', () => {
  const verifyEmail = () => env.DB.prepare(
    "INSERT INTO notification_preferences (tenant_id, email, email_verified, email_source) VALUES ('default', 'user@example.com', 1, 'manual')",
  ).run();

  it('captures the first pages that fit, leaves the rest out and sends one email', async () => {
    await verifyEmail();
    await useCaptures('default', FREE_CAPTURE_LIMIT - 5);
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 8), cron: '0 * * * *' });
    await tick(0);
    expect(sent.map((m) => m.body.url)).toEqual(urlsOn('example.com', 5));
    expect((await pages("state = 'left_out'")).map((p) => [p.n, p.reason])).toEqual([[6, 'quota'], [7, 'quota'], [8, 'quota']]);
    expect((await crawls())[0].status).toBe('running');
    expect(emails.filter((m) => m.notificationType === 'limit_reached').length).toBe(1);

    await finish();
    await env.DB.prepare('UPDATE usage_counters SET capture_count = ?').bind(FREE_CAPTURE_LIMIT).run();
    await tick(1);
    expect(await crawls()).toMatchObject([{ status: 'stopped', end_reason: 'quota' }]);
    expect(JSON.parse((await crawls())[0].counts)).toEqual({ found: 8, queued: 0, capturing: 0, captured: 5, failed: 0, leftOut: 3 });
    expect((await scheduleRow()).last_capture_status).not.toBe('skipped');
    expect(emails.filter((m) => m.notificationType === 'limit_reached').length).toBe(1);
  });

  it('skips a run when nothing fits', async () => {
    await useCaptures('default', FREE_CAPTURE_LIMIT);
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 3), cron: '0 * * * *' });
    await tick();
    expect(await crawls()).toEqual([]);
    expect(await captures()).toEqual([]);
    const schedule = await scheduleRow();
    expect(schedule.last_capture_status).toBe('skipped');
    expect(schedule.last_capture_id).toBeNull();
    expect(Date.parse(schedule.next_run_at)).toBeGreaterThan(T0);
  });

  it('sends one email when several schedules find no quota in the same tick', async () => {
    await verifyEmail();
    await useCaptures('default', FREE_CAPTURE_LIMIT);
    await seedDue(TEST_SCHEDULE_ID, { cron: '0 * * * *' });
    await seedDue(SECOND_SCHEDULE_ID, { cron: '0 * * * *' });
    await tick();
    expect(emails.length).toBe(1);
  });

  it('counts pending captures as used', async () => {
    await useCaptures('default', 190);
    expect((await quotaRoom(env.DB, 'default')).room).toBe(10);
    for (let i = 0; i < 7; i++) {
      await seedCapture(env.DB, 'cap_' + String(i).repeat(32), { status: 'pending' });
    }
    expect((await quotaRoom(env.DB, 'default')).room).toBe(3);
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 5), cron: '0 * * * *' });
    await tick();
    expect(sent.length).toBe(3);
    // Pending captures use up the room, so the refusal says so
    expect(await quotaRoom(env.DB, 'default')).toMatchObject({
      room: 0, quota: { allowed: false, reason: 'payment_required', used: 200, limit: 200 },
    });
    // A single capture by hand is still checked against completed captures only
    expect((await checkQuota(env.DB, 'default')).allowed).toBe(true);
  });

  it('has no limit with a payment method', async () => {
    await env.DB.prepare("UPDATE tenants SET payment_method_added_at = '2026-01-01T00:00:00Z' WHERE id = 'default'").run();
    await useCaptures('default', 5000);
    expect((await quotaRoom(env.DB, 'default')).room).toBe(Infinity);
  });

  it('never starts more pages than fit, also when two ticks overlap', async () => {
    await useCaptures('default', FREE_CAPTURE_LIMIT - 5);
    for (const [id, host] of [[TEST_SCHEDULE_ID, 'a.example'], [SECOND_SCHEDULE_ID, 'b.example']]) {
      await seedDue(id, { urls: urlsOn(host, 9), cron: '0 * * * *' });
    }
    // Ticks of two different minutes, which take the two runs in different order
    await Promise.all([tick(0), tick(1), tick(2)]);
    expect((await captures()).length).toBe(5);
    expect(sent.length).toBe(5);
  });

  it('ends the run when the account gets blocked or is being deleted', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 15), cron: '0 * * * *' });
    await tick(0);
    await env.DB.prepare("UPDATE tenants SET deletion_requested_at = ? WHERE id = 'default'").bind(new Date().toISOString()).run();
    await finish();
    await tick(1);
    expect(sent.length).toBe(10);
    expect(await crawls()).toMatchObject([{ status: 'stopped', end_reason: 'account' }]);
    expect(await states()).toEqual({ captured: 10, left_out: 5 });
  });
});

describe('sharing the starts', () => {
  it('gives two accounts turns', async () => {
    await seedApiKey(env.DB, OTHER_KEY, { tenantId: 'other', scopes: ['capture', 'read'] });
    await env.DB.prepare(`UPDATE tenants SET config = '{"rateLimit":{"capture":{"limit":100,"period":60}}}'`).run();
    // Many hosts, so that only the slots limit the starts
    const list = (name) => Array.from({ length: 100 }, (_, i) => `https://${name}-${i}.example/`);
    await seedDue(TEST_SCHEDULE_ID, { urls: list('one'), cron: '0 * * * *' });
    await seedDue(SECOND_SCHEDULE_ID, { urls: list('two'), cron: '0 * * * *', tenantId: 'other' });
    await tick();
    expect(sent.length).toBe(20);
    expect(sent.filter((m) => m.body.tenantId === 'default').length).toBe(10);
    // All 20 slots are taken until a capture ends
    await tick(1);
    expect(sent.length).toBe(20);
  });

  it('starts a list of one page while a list of 1,000 is running', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('big.example', 1000), cron: '0 * * * *' });
    await tick(0);
    await finish();
    await seedDue(SECOND_SCHEDULE_ID, { url: 'https://small.example/', cron: '0 * * * *', nextRunAt: new Date(T0 + MINUTE).toISOString() });
    await tick(1);
    expect(sent.slice(10).map((m) => m.body.url)).toContain('https://small.example/');
    expect(sent.length).toBe(20);
  });

  it('starts at most 10 pages of one host a minute, over all accounts', async () => {
    await seedApiKey(env.DB, OTHER_KEY, { tenantId: 'other', scopes: ['capture', 'read'] });
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('shared.example', 10), cron: '0 * * * *' });
    await seedDue(SECOND_SCHEDULE_ID, { urls: [...urlsOn('shared.example', 10), 'https://free.example/'], cron: '0 * * * *', tenantId: 'other' });
    await tick(0);
    expect(sent.filter((m) => m.body.url.includes('shared.example')).length).toBe(10);
    // The page on another host starts, although it is last in its list
    expect(sent.map((m) => m.body.url)).toContain('https://free.example/');
    await finish();
    await tick(1);
    expect(sent.length).toBe(21);
  });

  it('leaves hosts the account has verified to the pace of the account', async () => {
    await env.DB.prepare(`UPDATE tenants SET config = '{"rateLimit":{"capture":{"limit":15,"period":60}}}' WHERE id = 'default'`).run();
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO site_ownership (tenant_id, host, token, confirmed_at, created_at, updated_at) VALUES ('default', 'mine.example', 'wrlv_x', ?1, ?1, ?1)",
    ).bind(now).run();
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('mine.example', 30), cron: '0 * * * *' });
    await tick(0);
    expect(sent.length).toBe(15);
  });

  it('uses no more slots than RUN_SLOTS', async () => {
    testEnv = makeEnv({ RUN_SLOTS: '2' });
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 5), cron: '0 * * * *' });
    await tick(0);
    expect(sent.length).toBe(2);
    await tick(1);
    expect(sent.length).toBe(2);
    await finish();
    await tick(2);
    expect(sent.length).toBe(4);
  });
});

describe('choosePages', () => {
  const page = (n, host = 'example.com') => ({ n, host });
  const now = new Date(T0);
  const account = (tenantId, left, ...lists) => ({
    tenantId, left, crawls: lists.map((list, i) => ({ id: `${tenantId}-${i + 1}`, pages: list })),
  });
  const chosen = (result) => result.starts.map((s) => `${s.crawl.id}:${s.page.n}`);

  it('takes accounts, and the crawls of an account, in turn', () => {
    const accounts = [
      account('a', 10, [page(1), page(2), page(3)], [page(1, 'b.example')]),
      account('c', 10, [page(1, 'c.example'), page(2, 'c.example')]),
    ];
    expect(chosen(choosePages({ accounts, free: 4, now }))).toEqual(['a-1:1', 'c-1:1', 'a-2:1', 'c-1:2']);
  });

  it('begins with the fewest captures in progress, then with the longest wait', () => {
    const accounts = [
      { ...account('a', 10, [page(1)]), running: 1, since: '2026-06-10T10:00' },
      { ...account('b', 10, [page(1, 'b.example')], [page(1, 'b.example')]), running: 0, since: '2026-06-10T10:09' },
      { ...account('c', 10, [page(1, 'c.example')]), running: 0, since: '2026-06-10T10:08' },
    ];
    Object.assign(accounts[1].crawls[0], { running: 0, since: '2026-06-10T10:09' });
    Object.assign(accounts[1].crawls[1], { running: 0, since: '2026-06-10T10:05' });
    expect(chosen(choosePages({ accounts, free: 4, now }))).toEqual(['c-1:1', 'b-2:1', 'a-1:1', 'b-1:1']);
  });

  it('stops at what is left for the account and at the free slots', () => {
    expect(chosen(choosePages({ accounts: [account('a', 2, [page(1), page(2), page(3)])], free: 20, now }))).toEqual(['a-1:1', 'a-1:2']);
    expect(chosen(choosePages({ accounts: [account('a', 20, [page(1)])], free: 0, now }))).toEqual([]);
  });

  it('takes the first page whose host has a free start', () => {
    const accounts = [account('a', 5, [page(1, 'full.example'), page(2, 'near.example'), page(3, 'near.example'), page(4, 'ok.example')])];
    const hostStarts = new Map([['full.example', 10], ['near.example', 9]]);
    expect(chosen(choosePages({ accounts, free: 20, now, hostStarts }))).toEqual(['a-1:2', 'a-1:4']);
  });

  it('names the crawls that could have started a page if a slot had been free', () => {
    const accounts = [
      account('a', 5, [page(1), page(2)]),
      account('b', 5, [page(1, 'b.example')]),
      account('c', 0, [page(1, 'c.example')]),
    ];
    const result = choosePages({ accounts, free: 1, now });
    expect(chosen(result)).toEqual(['a-1:1']);
    expect(result.held.map((c) => c.id)).toEqual(['b-1']);
  });
});

describe('when things go wrong', () => {
  it('starts each page once when two ticks run at the same time', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 8), cron: '0 * * * *' });
    await Promise.all([tick(0), tick(0)]);
    expect((await crawls()).length).toBe(1);
    expect((await captures()).length).toBe(8);
    expect(new Set(sent.map((m) => m.body.url)).size).toBe(8);
    expect(sent.length).toBe(8);
  });

  it('starts each page once when two ticks have read the same waiting pages', async () => {
    await createCrawl(env.DB, { tenantId: 'default', scope: 'list', urls: urlsOn('example.com', 8), now: new Date(T0) });
    // Both ticks have chosen their pages before the first one claims any
    let arrived = 0;
    let open;
    const both = new Promise((resolve) => { open = resolve; });
    testEnv = makeEnv({ GOOGLE_WEB_RISK_API_KEY: 'test-key' });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      if (++arrived === 2) open();
      await both;
      return Response.json({});
    });
    const ctx = createExecutionContext();
    await Promise.all([advanceCrawls(testEnv, ctx, new Date(T0)), advanceCrawls(testEnv, ctx, new Date(T0))]);
    await waitOnExecutionContext(ctx);
    expect((await captures()).length).toBe(8);
    expect(sent.map((m) => m.body.url).sort()).toEqual(urlsOn('example.com', 8).sort());
    // Every message belongs to the capture its page points to
    const byPage = new Map((await pages()).map((p) => [p.url, p.capture_id]));
    for (const { body } of sent) expect(body.captureId).toBe(byPage.get(body.url));
  });

  it('does not go over the pace when the same tick runs twice', async () => {
    // Each page on its own host, so that only the pace of the account limits the starts
    await seedDue(TEST_SCHEDULE_ID, { urls: Array.from({ length: 30 }, (_, i) => `https://h${i}.example/`), cron: '0 * * * *' });
    await tick(0);
    await tick(0);
    expect(sent.length).toBe(10);
  });

  it('fails a page whose capture never reports back after 90 minutes, and ends the run', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 2), cron: '0 0 1 * *' });
    await tick(0);
    const [first] = await captures();
    await env.DB.prepare("UPDATE captures SET status = 'complete' WHERE id = ?").bind(first.id).run();
    await tick(89);
    expect(await states()).toEqual({ captured: 1, capturing: 1 });
    await tick(91);
    expect((await pages("state = 'failed'")).map((p) => p.reason)).toEqual(['no_result']);
    expect(await crawls()).toMatchObject([{ status: 'complete', end_reason: 'all_pages_done' }]);
  });

  it('goes on after an error in one page', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: [...urlsOn('example.com', 2), 'https://example.com/boom', 'https://example.com/last'], cron: '0 * * * *' });
    await env.DB.prepare(
      "CREATE TRIGGER boom BEFORE INSERT ON captures WHEN NEW.url LIKE '%/boom' BEGIN SELECT RAISE(ABORT, 'boom'); END",
    ).run();
    try {
      await tick(0);
    } finally {
      await env.DB.prepare('DROP TRIGGER boom').run();
    }
    expect(sent.map((m) => m.body.url)).toEqual([...urlsOn('example.com', 2), 'https://example.com/last']);
    expect((await pages("state = 'failed'")).map((p) => [p.n, p.reason])).toEqual([[3, 'not_started']]);
    await finish();
    await tick(1);
    expect(await crawls()).toMatchObject([{ status: 'complete' }]);
  });

  it('goes on after an error in one schedule', async () => {
    await seedDue(TEST_SCHEDULE_ID, { url: 'https://boom.example/', cron: '0 * * * *', nextRunAt: new Date(T0 - MINUTE).toISOString() });
    await seedDue(SECOND_SCHEDULE_ID, { url: 'https://fine.example/', cron: '0 * * * *' });
    await env.DB.prepare(
      "CREATE TRIGGER boom BEFORE INSERT ON crawl_pages WHEN NEW.host = 'boom.example' BEGIN SELECT RAISE(ABORT, 'boom'); END",
    ).run();
    try {
      await tick(0);
    } finally {
      await env.DB.prepare('DROP TRIGGER boom').run();
    }
    expect(sent.map((m) => m.body.url)).toEqual(['https://fine.example/']);
    // The crawl and its pages are one transaction, and the schedule moved on
    expect((await crawls()).length).toBe(1);
    expect(Date.parse((await scheduleRow()).next_run_at)).toBeGreaterThan(T0);
  });

  it('fails the captures the queue did not take', async () => {
    const hooks = [];
    testEnv = makeEnv({
      CAPTURE_QUEUE: { async sendBatch() { throw new Error('queue is down'); } },
      WEBHOOK_QUEUE: { async send(body) { hooks.push(body); }, async sendBatch(messages) { hooks.push(...messages); } },
    });
    await seedWebhook(env.DB, 'whk_' + 'a'.repeat(32), { tenantId: 'default' });
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 2), cron: '0 * * * *' });
    await tick(0);
    expect(hooks.length).toBe(2);
    expect((await captures()).map((c) => [c.status, c.error])).toEqual(Array(2).fill(['failed', 'WRL could not start this capture, because of a fault at WRL']));
    await tick(1);
    expect(await crawls()).toMatchObject([{ status: 'complete' }]);
    expect(await states()).toEqual({ failed: 2 });
    expect((await scheduleRow()).last_capture_status).toBe('failed');
  });

  it('starts no page while CRAWLS_PAUSED is 1, and goes on afterwards', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 3), cron: '0 * * * *' });
    await tick(0, makeEnv({ CRAWLS_PAUSED: '1' }));
    expect(sent).toEqual([]);
    expect(await states()).toEqual({ queued: 3 });
    await tick(1);
    expect(sent.length).toBe(3);
  });

  it('ends a run after 7 days', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 12), cron: '0 0 1 1 *' });
    await tick(0);
    await finish();
    await tick(7 * 24 * 60 + 1);
    expect(sent.length).toBe(10);
    expect(await crawls()).toMatchObject([{ status: 'stopped', end_reason: 'time_limit' }]);
    expect((await pages("state = 'left_out'")).map((p) => p.reason)).toEqual(['time_limit', 'time_limit']);
  });

  it('leaves out addresses that Web Risk lists, and shows a run without any other page as blocked', async () => {
    testEnv = makeEnv({ GOOGLE_WEB_RISK_API_KEY: 'test-key' });
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input?.url ?? input);
      if (!url.startsWith('https://webrisk.googleapis.com/')) return realFetch(input, init);
      return Response.json(url.includes('bad.example') ? { threat: { threatTypes: ['MALWARE'] } } : {});
    });
    await seedDue(TEST_SCHEDULE_ID, { urls: ['https://bad.example/', 'https://good.example/'], cron: '0 * * * *' });
    await seedDue(SECOND_SCHEDULE_ID, { url: 'https://bad.example/', cron: '0 * * * *' });
    await tick(0);
    expect(sent.map((m) => m.body.url)).toEqual(['https://good.example/']);
    expect((await pages("state = 'left_out'")).map((p) => p.reason)).toEqual(['unsafe', 'unsafe']);
    expect(await scheduleRow(SECOND_SCHEDULE_ID)).toMatchObject({ last_capture_id: null, last_capture_status: 'blocked' });
    expect((await scheduleRow()).last_capture_status).toBe('pending');
  });
});

describe('deleting and pausing', () => {
  it('deleting a schedule cancels its run and keeps the captures', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 15), cron: '0 * * * *' });
    await tick(0);
    expect(await deleteSchedule(env.DB, TEST_SCHEDULE_ID, 'default')).toEqual({ deleted: true });
    expect((await pages("state = 'left_out'")).map((p) => p.reason)).toEqual(Array(5).fill('cancelled'));
    await finish();
    await tick(1);
    expect(sent.length).toBe(10);
    expect(await crawls()).toMatchObject([{ status: 'cancelled', end_reason: 'cancelled', schedule_id: null }]);
    expect(await count("SELECT COUNT(*) AS n FROM captures WHERE status = 'complete' AND schedule_id IS NULL")).toBe(10);
  });

  it('pausing a schedule stops the pages that have not started', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 15), cron: '0 * * * *' });
    await tick(0);
    await updateSchedule(env.DB, TEST_SCHEDULE_ID, 'default', { paused: true });
    await finish();
    await tick(1);
    expect(sent.length).toBe(10);
    expect(await crawls()).toMatchObject([{ status: 'cancelled', schedule_id: TEST_SCHEDULE_ID }]);
  });

  it('other changes to a schedule leave its run alone', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 15), cron: '0 * * * *' });
    await tick(0);
    await updateSchedule(env.DB, TEST_SCHEDULE_ID, 'default', { name: 'New name', paused: false });
    await finish();
    await tick(1);
    expect(sent.length).toBe(15);
  });
});

describe('the cost of a tick', () => {
  it('never reads all runs or all pages', async () => {
    // A schedule that runs every minute adds 43,200 rows a month to each table
    const seen = new Map();
    const db = new Proxy(env.DB, {
      get(target, key) {
        if (key !== 'prepare') return typeof target[key] === 'function' ? target[key].bind(target) : target[key];
        return (sql) => {
          const statement = target.prepare(sql);
          const bind = statement.bind.bind(statement);
          seen.set(sql, []);
          statement.bind = (...args) => { seen.set(sql, args); return bind(...args); };
          return statement;
        };
      },
    });
    testEnv = makeEnv({ DB: db, RUN_SLOTS: '4' });
    await useCaptures('default', FREE_CAPTURE_LIMIT - 5);
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 9) });
    await tick(0);
    await tick(1);
    await finish();
    await tick(2);
    await finish();
    await tick(3);

    // These three hold only what waits: for its pages, its signed list, its email
    const scans = [];
    for (const [sql, args] of seen) {
      if (!/\bcrawls\b|\bcrawl_pages\b/.test(sql)) continue;
      const plan = (await env.DB.prepare('EXPLAIN QUERY PLAN ' + sql).bind(...args).all()).results.map((r) => r.detail);
      scans.push(...plan.filter((step) => /^SCAN (crawls|crawl_pages|captures|schedules|[cpr])\b/.test(step) && !/idx_crawls_active|idx_crawls_list|idx_crawls_untold/.test(step)));
    }
    expect(seen.size).toBeGreaterThan(15);
    expect(scans).toEqual([]);
  });
});

describe('createCrawl', () => {
  it('stores 10,000 pages in the order of the list', async () => {
    const urls = urlsOn('example.com', 10_000);
    const crawl = await createCrawl(env.DB, { tenantId: 'default', scope: 'list', urls, now: new Date(T0) });
    expect(await count('SELECT COUNT(*) AS n FROM crawl_pages WHERE crawl_id = ?', crawl.id)).toBe(10_000);
    for (const n of [1, 2500, 2501, 10_000]) {
      expect((await env.DB.prepare('SELECT * FROM crawl_pages WHERE crawl_id = ? AND n = ?').bind(crawl.id, n).first()))
        .toMatchObject({ url: urls[n - 1], url_key: urls[n - 1], host: 'example.com', depth: 0, state: 'queued' });
    }
  });

  it('stores long addresses, whose JSON would not fit into one value of 2 MB', async () => {
    const urls = Array.from({ length: 1500 }, (_, i) => `https://example.com/${String(i).padStart(4, '0')}/${'x'.repeat(2000)}`);
    const crawl = await createCrawl(env.DB, { tenantId: 'default', scope: 'list', urls, now: new Date(T0) });
    const rows = (await env.DB.prepare('SELECT n, url FROM crawl_pages WHERE crawl_id = ? ORDER BY n').bind(crawl.id).all()).results;
    expect(rows.map((r) => r.n)).toEqual(urls.map((_, i) => i + 1));
    expect(rows.map((r) => r.url)).toEqual(urls);
  });

  it('takes an address that is in the list twice only once', async () => {
    const crawl = await createCrawl(env.DB, {
      tenantId: 'default', scope: 'list', urls: ['https://example.com/a', 'https://example.com/b', 'https://example.com/a'], now: new Date(T0),
    });
    expect((await pages(`crawl_id = '${crawl.id}'`)).map((p) => [p.n, p.url])).toEqual([[1, 'https://example.com/a'], [2, 'https://example.com/b']]);
    expect((await crawls())[0].max_pages).toBe(2);
  });
});

describe('lastRun in the schedule', () => {
  let ip = 0;
  const get = async (path) => (await SELF.fetch(`https://worker.test${path}`, {
    headers: { Authorization: `Bearer ${TEST_TENANT_KEY}`, 'CF-Connecting-IP': `10.28.7.${++ip}` },
  })).json();

  it('is null before the first run', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 3) });
    expect((await get(`/v1/schedules/${TEST_SCHEDULE_ID}`)).lastRun).toBeNull();
    expect((await get('/v1/schedules')).data[0].lastRun).toBeNull();
  });

  it('counts the pages while the run goes, and afterwards', async () => {
    await seedDue(TEST_SCHEDULE_ID, { urls: urlsOn('example.com', 15) });
    await tick(0);
    await tick(1);
    const crawlId = (await crawls())[0].id;
    const running = (await get(`/v1/schedules/${TEST_SCHEDULE_ID}`)).lastRun;
    expect(running).toEqual({
      crawlId,
      status: 'running',
      startedAt: new Date(T0).toISOString(),
      finishedAt: null,
      counts: { found: 15, queued: 0, capturing: 15, captured: 0, failed: 0, leftOut: 0 },
      endReason: null,
      changed: 0,
      compared: null,
      skippedStarts: 1,
    });

    await env.DB.prepare('UPDATE schedules SET paused = 1').run();
    await env.DB.prepare(`UPDATE captures SET text_changed = 1 WHERE url IN ('https://example.com/page-1', 'https://example.com/page-2')`).run();
    await finish();
    await tick(2);
    const done = (await get('/v1/schedules')).data[0].lastRun;
    expect(done).toMatchObject({
      crawlId,
      status: 'complete',
      endReason: 'all_pages_done',
      finishedAt: new Date(T0 + 2 * MINUTE).toISOString(),
      counts: { found: 15, queued: 0, capturing: 0, captured: 15, failed: 0, leftOut: 0 },
      changed: 2,
    });
  });

  it('is the newest of several runs', async () => {
    await seedDue(TEST_SCHEDULE_ID, { url: 'https://example.com/' });
    await tick(0);
    await tick(1);
    const newest = (await crawls())[1].id;
    expect((await get(`/v1/schedules/${TEST_SCHEDULE_ID}`)).lastRun.crawlId).toBe(newest);
  });
});

describe('log events', () => {
  it('says when a run waits for free slots for more than 30 minutes', async () => {
    const logged = [];
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input?.url ?? input);
      if (!url.startsWith('https://logs.example/')) return realFetch(input, init);
      logged.push(String(init?.body ?? ''));
      return new Response('{}');
    });
    testEnv = makeEnv({ RUN_SLOTS: '1', CORALOGIX_SEND_KEY: 'k', CORALOGIX_ENDPOINT: 'https://logs.example/logs' });
    const events = (name) => logged.filter((body) => body.includes(name)).length;
    await seedDue(TEST_SCHEDULE_ID, { url: 'https://slow.example/', cron: '0 0 1 1 *' });
    await tick(0);
    await seedDue(SECOND_SCHEDULE_ID, { url: 'https://waits.example/', cron: '0 0 1 1 *' });
    await tick(1);
    expect(events('crawl.started')).toBe(2);
    expect(events('crawl.backlog')).toBe(0);
    await tick(33);
    expect(events('crawl.backlog')).toBe(1);
    await finish();
    await tick(34);
    expect(events('crawl.finished')).toBe(1);
  });
});
