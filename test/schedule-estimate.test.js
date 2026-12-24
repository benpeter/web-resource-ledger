// tva
// What a schedule costs before it is saved (phase 0288): the number of runs in
// the next 30 days, the price, and POST /v1/schedules/estimate.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Cron } from 'croner';
import { runsInDays, estimateSchedule } from '../src/estimate.js';
import { computePeriod } from '../src/db.js';
import {
  seedApiKey, seedCapture, seedSchedule, seedTenantWithTier, seedUsageCounter, cleanDb,
  TEST_TENANT_KEY, TEST_SCHEDULE_ID,
} from './fixtures.js';

const NOW = new Date('2026-12-26T09:03:11.000Z');
const DAY = 24 * 60 * 60 * 1000;
const PAID = { paymentMethodAddedAt: '2026-11-01T00:00:00.000Z' };
const READ_ONLY_KEY = 'wrl_live_' + 'e'.repeat(43);
const NO_SCOPE_KEY = 'wrl_live_' + 'n'.repeat(43);
const FOREIGN_KEY = 'wrl_live_' + 'q'.repeat(43);

const estimate = (schedule, now = NOW) =>
  estimateSchedule(env.DB, 'default', { urlCount: 1, qualifiedTimestamp: null, ...schedule }, now);

let ip = 0;
function post(path, body, key = TEST_TENANT_KEY) {
  return SELF.fetch(`https://worker.test${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, 'CF-Connecting-IP': `10.28.8.${++ip % 250}` },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default', scopes: ['capture', 'read'] });
});

afterEach(() => cleanDb(env.DB));

describe('runsInDays', () => {
  it.each([
    ['* * * * *', 43200],
    ['*/5 * * * *', 8640],
    ['0 * * * *', 720],
    ['0 0 * * *', 30],
  ])('%s runs %i times in 30 days', (cron, runs) => {
    expect(runsInDays(cron, NOW, 30)).toBe(runs);
  });

  function stepThrough(cron, from, days) {
    const job = new Cron(cron, { legacyMode: false });
    let runs = 0;
    for (let at = job.nextRun(from); at && at.getTime() <= from.getTime() + days * DAY; at = job.nextRun(at)) runs++;
    return runs;
  }

  it.each([
    ['0 8 * * 1-5'], ['0 0 31 * *'], ['*/7 9-17 * * *'], ['0 0 1 1 *'], ['30 9 * * *'], ['0 0 L * *'], ['15 3 1-7 * 1'], ['3 9 26 * *'],
  ])('%s: the same number as stepping through all runs', (cron) => {
    for (const from of [NOW, new Date('2026-02-01T00:00:00.000Z'), new Date('2026-01-31T23:59:30.000Z'), new Date('2027-06-30T12:00:00.000Z')]) {
      expect(runsInDays(cron, from, 30)).toBe(stepThrough(cron, from, 30));
    }
  });
});

describe('estimateSchedule: price', () => {
  it.each([
    ['1 page, daily', 1, '0 0 * * *', 30, 0],
    ['1 page, hourly', 1, '0 * * * *', 720, 26],
    ['100 pages, daily', 100, '0 0 * * *', 3000, 140],
    ['1 page, every 5 minutes', 1, '*/5 * * * *', 8640, 422],
    ['1 page, every minute', 1, '* * * * *', 43200, 1652],
  ])('%s', async (_name, urlCount, cron, captures, amount) => {
    await seedTenantWithTier(env.DB, 'default', PAID);
    const result = await estimate({ urlCount, cron });
    expect(result).toMatchObject({
      days: 30,
      captures,
      atMost: false,
      cost: { currency: 'EUR', amount, qualifiedTimestamps: 0 },
      allSchedules: { captures, amount },
      hasPaymentMethod: true,
      freeCapturesLastUntil: null,
      notes: [],
    });
  });

  it('a second schedule costs the difference, not the price from zero', async () => {
    await seedTenantWithTier(env.DB, 'default', PAID);
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { cron: '0 * * * *' }); // 720 captures, 26.00
    const result = await estimate({ urlCount: 1, cron: '0 0 * * *' });
    expect(result.captures).toBe(30);
    expect(result.cost.amount).toBe(1.5);
    expect(result.allSchedules).toEqual({ captures: 750, amount: 27.5, atMost: false });
  });

  it('counts the pages of a list, leaves out paused schedules, other accounts and the schedule that is changed', async () => {
    await seedTenantWithTier(env.DB, 'default', PAID);
    const list = Array.from({ length: 7 }, (_, i) => `https://example.com/${i}`);
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { cron: '0 0 * * *', url: list[0], urls: list });
    await seedSchedule(env.DB, 'sch_' + '2'.repeat(32), { cron: '* * * * *', paused: 1 });
    await seedSchedule(env.DB, 'sch_' + '3'.repeat(32), { cron: '* * * * *', tenantId: 'someone-else' });
    await seedSchedule(env.DB, 'sch_' + '4'.repeat(32), { cron: '0 0 * * *' });

    expect((await estimate({ cron: '0 0 * * *' })).allSchedules.captures).toBe(7 * 30 + 30 + 30);
    expect((await estimate({ cron: '0 0 * * *', scheduleId: TEST_SCHEDULE_ID })).allSchedules.captures).toBe(30 + 30);
  });

  it('a paused schedule adds nothing', async () => {
    await seedTenantWithTier(env.DB, 'default', PAID);
    expect(await estimate({ cron: '* * * * *', paused: true })).toMatchObject({ runs: 0, captures: 0, cost: { amount: 0 }, nextRuns: [] });
  });
});

describe('estimateSchedule: qualified timestamps', () => {
  it('adds EUR 0.10 each after 50 a month to the amount, and names that part', async () => {
    await seedTenantWithTier(env.DB, 'default', PAID);
    const result = await estimate({ urlCount: 100, cron: '0 0 * * *', qualifiedTimestamp: true });
    expect(result.cost).toEqual({ currency: 'EUR', amount: 435, qualifiedTimestamps: 295 });
    expect(result.allSchedules.amount).toBe(435);
  });

  it("the schedule's choice beats the account setting in both directions", async () => {
    await seedTenantWithTier(env.DB, 'default', { ...PAID, eidasQualified: 1 });
    expect((await estimate({ urlCount: 100, cron: '0 0 * * *' })).cost.qualifiedTimestamps).toBe(295);
    expect((await estimate({ urlCount: 100, cron: '0 0 * * *', qualifiedTimestamp: false })).cost.qualifiedTimestamps).toBe(0);
  });

  it('shares the 50 free ones with the other schedules', async () => {
    await seedTenantWithTier(env.DB, 'default', PAID);
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { cron: '0 0 * * *' });
    await env.DB.prepare('UPDATE schedules SET qualified_timestamp = 1').run();
    expect((await estimate({ cron: '0 0 * * *', qualifiedTimestamp: true })).cost.qualifiedTimestamps).toBe(1); // 60 - 50
  });
});

describe('estimateSchedule: runs that take longer than the interval', () => {
  it('100 pages every 5 minutes: counts a run every 10 minutes and says so', async () => {
    const result = await estimate({ urlCount: 100, cron: '*/5 * * * *' });
    expect(result.minutesPerRun).toBe(10);
    expect(result.capturesPerRun).toBe(100);
    expect(result.runs).toBe(4320);
    expect(result.captures).toBe(432000);
    expect(result.notes).toEqual(['A run of 100 pages takes about 10 minutes, so it can start about every 10 minutes, not every 5.']);
  });

  it('10,000 pages every hour: names the time in hours', async () => {
    const result = await estimate({ urlCount: 10000, cron: '0 * * * *' });
    expect(result.minutesPerRun).toBe(1000);
    expect(result.runs).toBe(43); // each 17th hour
    expect(result.notes).toEqual(['A run of 10,000 pages takes about 16 hours 40 minutes, so it can start about every 16 hours 40 minutes, not every 60 minutes.']);
  });

  it('a list that fits needs no note', async () => {
    expect((await estimate({ urlCount: 100, cron: '*/10 * * * *' })).notes).toEqual([]);
    expect((await estimate({ urlCount: 10, cron: '* * * * *' })).notes).toEqual([]);
  });

  it("uses the account's own pace", async () => {
    await seedTenantWithTier(env.DB, 'default', { config: { rateLimit: { capture: { limit: 50 } } } });
    const result = await estimate({ urlCount: 100, cron: '*/5 * * * *' });
    expect(result.minutesPerRun).toBe(2);
    expect(result.runs).toBe(8640);
  });
});

describe('estimateSchedule: the free captures', () => {
  it('says how many are left, pending captures included, and until when they last', async () => {
    // 60 used: the example of the API reference
    await seedTenantWithTier(env.DB, 'default');
    await seedUsageCounter(env.DB, { tenantId: 'default', period: computePeriod(NOW), captureCount: 59 });
    await seedCapture(env.DB, 'cap_' + '1'.repeat(32), { status: 'pending' });
    const result = await estimate({ urlCount: 2, cron: '*/15 * * * *' });
    expect(result).toMatchObject({
      runs: 2880,
      captures: 5760,
      cost: { amount: 278 },
      free: { perMonth: 200, leftThisMonth: 140 },
      hasPaymentMethod: false,
      freeCapturesLastUntil: '2026-12-27T02:30:00.000Z',
    });
    expect(result.nextRuns).toEqual(['2026-12-26T09:15:00.000Z', '2026-12-26T09:30:00.000Z', '2026-12-26T09:45:00.000Z']);
  });

  it('is null when the captures of each month fit', async () => {
    expect((await estimate({ cron: '0 0 * * *' })).freeCapturesLastUntil).toBeNull();
    // 200 in each calendar month, but more than 200 in 30 days would not be a problem either
    expect((await estimate({ urlCount: 10, cron: '0 0 1-20 * *' })).freeCapturesLastUntil).toBeNull();
  });

  it('starts again with the new month', async () => {
    // December uses 134 of its 200, so the captures of January run out first
    expect((await estimate({ cron: '0 * * * *' })).freeCapturesLastUntil).toBe('2027-01-09T07:00:00.000Z');
  });

  it('counts the other schedules, which use the same free captures', async () => {
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { cron: '* * * * *' });
    expect((await estimate({ cron: '* * * * *' })).freeCapturesLastUntil).toBe('2026-12-26T10:43:00.000Z');
  });

  it('is the time of the estimate when nothing is left', async () => {
    await seedTenantWithTier(env.DB, 'default');
    await seedUsageCounter(env.DB, { tenantId: 'default', period: computePeriod(NOW), captureCount: 200 });
    const result = await estimate({ cron: '* * * * *' });
    expect(result.free.leftThisMonth).toBe(0);
    expect(result.freeCapturesLastUntil).toBe(NOW.toISOString());
  });
});

describe('POST /v1/schedules/estimate', () => {
  const PATH = '/v1/schedules/estimate';

  it('answers with the estimate and creates nothing', async () => {
    const res = await post(PATH, { url: 'https://93.184.216.34/', cron: '0 0 * * *' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ days: 30, runs: 30, captures: 30, cost: { currency: 'EUR', amount: 0 } });
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM schedules').first()).n).toBe(0);
  });

  it('takes a list, or only the number of its pages', async () => {
    const urls = Array.from({ length: 30 }, (_, i) => `https://93.184.216.34/${i}`);
    expect((await (await post(PATH, { urls, cron: '0 0 * * *' })).json()).capturesPerRun).toBe(30);
    expect((await (await post(PATH, { urlCount: 10000, cron: '0 0 * * *' })).json()).capturesPerRun).toBe(10000);
  });

  it('works with a key that may only read', async () => {
    await seedApiKey(env.DB, READ_ONLY_KEY, { tenantId: 'default', scopes: ['read'] });
    expect((await post(PATH, { urlCount: 1, cron: '0 0 * * *' }, READ_ONLY_KEY)).status).toBe(200);
    await seedApiKey(env.DB, NO_SCOPE_KEY, { tenantId: 'default', scopes: [] });
    expect((await post(PATH, { urlCount: 1, cron: '0 0 * * *' }, NO_SCOPE_KEY)).status).toBe(403);
  });

  it('estimates a change to a schedule: what is left out comes from the schedule', async () => {
    const urls = ['https://93.184.216.34/a', 'https://93.184.216.34/b'];
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { urls, cron: '0 0 * * *' });
    const body = await (await post(PATH, { scheduleId: TEST_SCHEDULE_ID, cron: '0 * * * *' })).json();
    expect(body).toMatchObject({ capturesPerRun: 2, captures: 1440, allSchedules: { captures: 1440 } });
  });

  it("answers 404 for another account's schedule", async () => {
    await seedApiKey(env.DB, FOREIGN_KEY, { tenantId: 'someone-else', scopes: ['read'] });
    await seedSchedule(env.DB, TEST_SCHEDULE_ID);
    expect((await post(PATH, { scheduleId: TEST_SCHEDULE_ID, cron: '0 * * * *' }, FOREIGN_KEY)).status).toBe(404);
  });

  it.each([
    [{ urlCount: 1 }, "Field 'cron' is required"],
    [{ cron: '0 0 * * *' }, "Field 'url', 'urls' or 'urlCount' is required"],
    [{ cron: '0 0 * * *', urlCount: 0 }, "Field 'urlCount' must be a whole number from 1 to 10000"],
    [{ cron: '0 0 * * *', urlCount: 10001 }, "Field 'urlCount' must be a whole number from 1 to 10000"],
    [{ cron: '0 0 * * *', urlCount: 2, url: 'https://93.184.216.34/' }, "Give one of 'url', 'urls' and 'urlCount'"],
    [{ cron: 'daily', urlCount: 1 }, 'Cron expression must have exactly 5 fields'],
    [{ cron: '0 0 * * *', urls: ['nonsense'] }, 'urls[0]: URL is not valid'],
    [{ cron: '0 0 * * *', urlCount: 1, paused: true }, "Unknown field(s): 'paused'"],
    [{ cron: '0 0 * * *', scheduleId: 'x' }, "Field 'scheduleId' must be a schedule ID"],
    ['[]', 'Request body must be a JSON object'],
  ])('answers 400 for %j', async (body, detail) => {
    const res = await post(PATH, body);
    expect(res.status).toBe(400);
    expect((await res.json()).detail).toContain(detail);
  });

  it('has a limit of its own: 60 a minute', async () => {
    const res = await post(PATH, { urlCount: 1, cron: '0 0 * * *' });
    expect(res.headers.get('X-RateLimit-Limit')).toBe('60');
    const windowId = Math.floor(Date.now() / 1000 / 60);
    for (const w of [windowId, windowId + 1]) await env.KV.put(`rl:default:estimate:${w}`, '60', { expirationTtl: 120 });
    const refused = await post(PATH, { urlCount: 1, cron: '0 0 * * *' });
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0);
    for (const w of [windowId, windowId + 1]) await env.KV.delete(`rl:default:estimate:${w}`);
  });
});

describe('the estimate in the answers of POST and PATCH /v1/schedules', () => {
  it('POST says what the new schedule costs', async () => {
    await seedTenantWithTier(env.DB, 'default', PAID);
    const res = await post('/v1/schedules', { url: 'https://93.184.216.34/', cron: '0 * * * *', name: 'x' });
    expect(res.status).toBe(201);
    expect((await res.json()).estimate).toMatchObject({ captures: 720, cost: { amount: 26 }, allSchedules: { captures: 720 } });
  });

  it('PATCH says what the changed schedule costs; nothing while it is paused', async () => {
    await seedTenantWithTier(env.DB, 'default', PAID);
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { cron: '0 0 * * *' });
    const patch = async (body) => (await SELF.fetch(`https://worker.test/v1/schedules/${TEST_SCHEDULE_ID}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TEST_TENANT_KEY}`, 'CF-Connecting-IP': `10.28.9.${++ip % 250}` },
      body: JSON.stringify(body),
    })).json();
    expect((await patch({ cron: '0 * * * *' })).estimate).toMatchObject({ captures: 720, cost: { amount: 26 } });
    expect((await patch({ paused: true })).estimate).toMatchObject({ captures: 0, cost: { amount: 0 } });
  });
});
