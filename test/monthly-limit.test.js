// tva
// The monthly limit (phase 0365): the most an account wants to pay a month. Past
// it WRL stops as it does when the free captures are used up. Crawls are in
// test/crawl.test.js, the emails in test/limit-emails.test.js, the Billing page in
// test/ui-billing.test.js.

import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { capturesWithin } from '../src/pricing.js';
import { checkQuota, quotaRoom } from '../src/quotas.js';
import { computePeriod, getSchedule } from '../src/db.js';
import {
  cleanDb, createTestSession, seedApiKey, seedCapture, seedSchedule, seedUsageCounter, TEST_SCHEDULE_ID, TEST_TENANT_KEY, TEST_TENANT_KEY_B,
} from './fixtures.js';
import worker from '../src/index.js';

const PAID = '2026-11-01T00:00:00.000Z';
const cap = (n) => 'cap_' + String(n).padStart(32, '0');

let ip = 0;
const nextIp = () => `10.36.5.${++ip % 250}`;

/** A paying account with a limit in cents, and what it has used this month. */
async function account({ limit = null, captures = 0, qualified = 0, paid = true, accountQualified = false, tenantId = 'default' } = {}) {
  await env.DB.prepare(
    `INSERT INTO tenants (id, payment_method_added_at, monthly_limit_cents, eidas_qualified, config) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(id) DO UPDATE SET payment_method_added_at = ?2, monthly_limit_cents = ?3, eidas_qualified = ?4, config = ?5`,
  ).bind(tenantId, paid ? PAID : null, limit, accountQualified ? 1 : 0, '{"rateLimit":{"capture":{"limit":100,"period":60}}}').run();
  await env.DB.prepare('DELETE FROM usage_counters WHERE tenant_id = ?').bind(tenantId).run();
  await seedUsageCounter(env.DB, { tenantId, period: computePeriod(), captureCount: captures, eidasCaptureCount: qualified });
}

const pending = (n, tenantId = 'default') => Promise.all(Array.from({ length: n }, (_, i) => seedCapture(env.DB, cap(i + 1), { tenantId, status: 'pending' })));

function api(method, path, body, key = TEST_TENANT_KEY) {
  return SELF.fetch(`https://worker.test${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, 'CF-Connecting-IP': nextIp() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function mcp(name, args = {}) {
  const res = await SELF.fetch('https://worker.test/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${TEST_TENANT_KEY}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  const { result } = await res.json();
  return { error: result.isError === true, text: result.content[0].text };
}

beforeEach(async () => {
  await cleanDb(env.DB);
  for (const { name } of (await env.KV.list({ prefix: 'rl:' })).keys) await env.KV.delete(name);
  await seedApiKey(env.DB, TEST_TENANT_KEY);
});

afterEach(() => vi.restoreAllMocks());

describe('capturesWithin', () => {
  it.each([
    ['only the free ones', 0, 0, 0, false, 200],
    ['100 paid ones for EUR 5', 500, 0, 0, false, 300],
    ['what is left of EUR 5', 500, 290, 0, false, 10],
    ['nothing when it is used up', 500, 300, 0, false, 0],
    ['nothing when more was spent already', 100, 300, 0, false, 0],
    ['less than one capture left', 503, 300, 0, false, 0],
    ['past 10,000 a month at the lower price', 49350, 9990, 0, false, 110],
    ['with a qualified timestamp each, EUR 0.15', 100, 200, 50, true, 6],
    ['the 50 free qualified timestamps first', 250, 200, 0, true, 50],
  ])('%s', (_name, limit, captures, qualified, wanted, expected) => {
    expect(capturesWithin(limit, { captures, qualified }, wanted)).toBe(expected);
  });
});

describe('checkQuota with a monthly limit', () => {
  it('has no limit unless the account set one', async () => {
    await account({ captures: 90000 });
    expect(await checkQuota(env.DB, 'default')).toMatchObject({ allowed: true, monthlyLimit: null, cost: 3290, affordable: Infinity });
    expect((await quotaRoom(env.DB, 'default')).room).toBe(Infinity);
  });

  it('allows captures up to the limit and refuses the one that would cost more', async () => {
    await account({ limit: 500, captures: 299 });
    expect(await checkQuota(env.DB, 'default')).toMatchObject({ allowed: true, monthlyLimit: 5, cost: 4.95, affordable: 1 });
    expect(await checkQuota(env.DB, 'default', 2)).toMatchObject({ allowed: false, reason: 'monthly_limit', limit: 5, used: 4.95, left: 1, requested: 2, hasPaymentMethod: true });
    await account({ limit: 500, captures: 300 });
    expect(await checkQuota(env.DB, 'default')).toMatchObject({ allowed: false, reason: 'monthly_limit', limit: 5, used: 5, left: 0 });
  });

  it('counts captures in progress', async () => {
    await account({ limit: 500, captures: 297 });
    await pending(2);
    expect((await quotaRoom(env.DB, 'default')).room).toBe(1);
    await seedCapture(env.DB, cap(9), { tenantId: 'default', status: 'pending' });
    expect(await quotaRoom(env.DB, 'default')).toMatchObject({ room: 0, quota: { reason: 'monthly_limit', used: 5 } });
  });

  it('counts qualified timestamps, by the account setting or the choice for the capture', async () => {
    await account({ limit: 1000, captures: 200, qualified: 50 });
    expect((await quotaRoom(env.DB, 'default')).room).toBe(200);
    expect((await quotaRoom(env.DB, 'default', true)).room).toBe(66);
    await account({ limit: 1000, captures: 200, qualified: 50, accountQualified: true });
    expect((await quotaRoom(env.DB, 'default')).room).toBe(66);
    expect((await quotaRoom(env.DB, 'default', false)).room).toBe(200);
  });

  it('EUR 0 keeps the free captures', async () => {
    await account({ limit: 0, captures: 199 });
    expect((await quotaRoom(env.DB, 'default')).room).toBe(1);
  });

  it('does nothing to an account without a payment method, which pays nothing', async () => {
    await account({ limit: 0, captures: 200, paid: false });
    expect(await checkQuota(env.DB, 'default')).toMatchObject({ allowed: false, reason: 'payment_required' });
  });

  it("ignores another account's captures and limit", async () => {
    await account({ limit: 100, captures: 5000, tenantId: 'other' });
    await account({ captures: 5000 });
    expect((await checkQuota(env.DB, 'default')).allowed).toBe(true);
    expect((await checkQuota(env.DB, 'other')).allowed).toBe(false);
  });
});

describe('captures past the monthly limit', () => {
  const DETAIL = 'One more capture would cost more than your monthly limit of EUR 5.00 (EUR 5.00 used). Raise the limit on the Billing page of the dashboard, or wait for the new month. Resets ';

  it('refuses a capture, and says what to do', async () => {
    await account({ limit: 500, captures: 300 });
    const res = await api('POST', '/v1/captures', { url: 'https://example.com' });
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.detail).toBe(`${DETAIL}${body.quota.resetsAt}.`);
    expect(body).toMatchObject({ limitType: 'quota', quota: { limit: 5, used: 5, resource: 'cost' } });
    expect(res.headers.get('Retry-After')).toBe(new Date(body.quota.resetsAt).toUTCString());
  });

  it('refuses a capture that asks for a qualified timestamp when only a plain one fits', async () => {
    await account({ limit: 510, captures: 300, qualified: 50 });
    const ctx = createExecutionContext();
    const res = await worker.fetch(new Request('https://worker.test/v1/captures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TEST_TENANT_KEY}`, 'CF-Connecting-IP': nextIp() },
      body: JSON.stringify({ url: 'https://example.com', qualifiedTimestamp: true }),
    }), { ...env, QUALIFIED_TSA_URL: 'https://qtsa.test' }, ctx);
    await waitOnExecutionContext(ctx);
    expect(res.status).toBe(429);
    expect((await res.json()).quota).toMatchObject({ limit: 5.1, used: 5, resource: 'cost' });
  });

  it('refuses a batch that does not fit, and says how many would', async () => {
    await account({ limit: 500, captures: 297 });
    const res = await api('POST', '/v1/captures/batch', { urls: Array.from({ length: 5 }, (_, i) => ({ url: `https://example.com/${i}` })) });
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.detail).toBe('A batch of 5 captures would cost more than your monthly limit of EUR 5.00 (EUR 4.85 used). 3 more captures fit. Raise the limit on the Billing page of the dashboard, or send a smaller batch.');
    expect(body.quota).toMatchObject({ limit: 5, used: 4.85, requested: 5, resource: 'cost' });
  });

  it('refuses a file record, which counts as a capture', async () => {
    await account({ limit: 500, captures: 300 });
    const res = await api('POST', '/v1/records', { tool: 'other', files: [{ sha256: 'a'.repeat(64), bytes: 1 }] });
    expect(res.status).toBe(429);
    expect((await res.json()).quota.resource).toBe('cost');
  });

  it('refuses a new crawl', async () => {
    await account({ limit: 500, captures: 300 });
    const res = await api('POST', '/v1/crawls', { url: 'https://example.com/' });
    expect(res.status).toBe(429);
    expect((await res.json()).quota).toMatchObject({ limit: 5, used: 5, resource: 'cost' });
  });

  it('refuses the MCP tools with the same words', async () => {
    await account({ limit: 500, captures: 300 });
    const { error, text } = await mcp('capture_url', { url: 'https://example.com' });
    expect(error).toBe(true);
    expect(text).toContain(DETAIL);
    expect((await mcp('get_usage')).text).toMatch(/Monthly limit: +EUR 5\.00 \(EUR 5\.00 used\)/);
  });

  it('get_usage names no limit when there is none', async () => {
    await account({ captures: 300 });
    expect((await mcp('get_usage')).text).toMatch(/Monthly limit: +none/);
  });

  // validateUrl() asks for the address of the host over HTTPS. The test answers.
  function answerDns() {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.url ?? input);
      const type = url.searchParams.get('type');
      const name = url.searchParams.get('name');
      const question = { Status: 0, Question: [{ name, type: 1 }] };
      return Response.json(type === 'A' ? { ...question, Answer: [{ name, type: 1, TTL: 60, data: '93.184.216.34' }] } : question);
    });
  }

  async function capture(n) {
    const ctx = createExecutionContext();
    const res = await worker.fetch(new Request('https://worker.test/v1/captures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TEST_TENANT_KEY}`, 'CF-Connecting-IP': nextIp() },
      body: JSON.stringify({ url: `https://example.com/${n}` }),
    }), { ...env, CAPTURE_QUEUE: { async send() {} } }, ctx);
    await waitOnExecutionContext(ctx);
    return res.status;
  }

  it('one after the other: exactly as many as the limit pays for', async () => {
    answerDns();
    await account({ limit: 515, captures: 300 });
    const statuses = [];
    for (let n = 0; n < 5; n++) statuses.push(await capture(n));
    expect(statuses).toEqual([202, 202, 202, 429, 429]);
  });

  it('at the same moment: never more than were in flight, and none after them', async () => {
    answerDns();
    await account({ limit: 515, captures: 300 });
    const statuses = await Promise.all(Array.from({ length: 6 }, (_, n) => capture(n)));
    const accepted = statuses.filter((status) => status === 202).length;
    expect(accepted).toBeGreaterThanOrEqual(3);
    expect(accepted).toBeLessThanOrEqual(6);
    expect(await capture(9)).toBe(429);
  });
});

describe('schedules and the monthly limit', () => {
  const LIST = Array.from({ length: 100 }, (_, i) => `https://93.184.216.34/${i}`);
  const create = (body) => api('POST', '/v1/schedules', { name: 'List', cron: '0 0 * * *', urls: LIST, ...body });
  const patch = (body) => api('PATCH', `/v1/schedules/${TEST_SCHEDULE_ID}`, body);
  const count = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM schedules').first()).n;

  it('refuses a schedule that costs more, and names the amount', async () => {
    await account({ limit: 2000 });
    const res = await create();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      detail: 'This schedule costs about EUR 140.00 a month. Your monthly limit is EUR 20.00. Capture less often or fewer pages, or raise the limit on the Billing page of the dashboard.',
      limitType: 'monthly_limit',
      estimate: { monthlyLimit: 20, cost: { currency: 'EUR', amount: 140 } },
    });
    expect(await count()).toBe(0);
  });

  it('counts the other schedules, because together they reach the limit', async () => {
    await account({ limit: 15000 });
    expect((await create()).status).toBe(201);
    const res = await create({ name: 'Second', urls: LIST.slice(0, 10) });
    expect(res.status).toBe(409);
    expect((await res.json()).detail).toBe('This schedule costs about EUR 15.00 a month, and all your schedules together about EUR 155.00. Your monthly limit is EUR 150.00. Capture less often or fewer pages, or raise the limit on the Billing page of the dashboard.');
    expect(await count()).toBe(1);
  });

  it('says "at most" for a schedule that crawls', async () => {
    await account({ limit: 2000 });
    const res = await create({ urls: undefined, url: 'https://93.184.216.34/', crawl: { maxPages: 100 } });
    expect(res.status).toBe(409);
    expect((await res.json()).detail).toContain('This schedule costs at most EUR 140.00 a month.');
  });

  it('refuses a change that makes one too dear, and leaves it as it is', async () => {
    await account({ limit: 2000 });
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { cron: '0 0 * * *' });
    const res = await patch({ cron: '*/5 * * * *' });
    expect(res.status).toBe(409);
    expect((await res.json()).detail).toContain('This schedule costs about EUR 422.00 a month.');
    expect((await getSchedule(env.DB, TEST_SCHEDULE_ID, 'default')).cron).toBe('0 0 * * *');
  });

  it('takes a change that costs no more, also when all schedules are over the limit', async () => {
    await account({ limit: 100 });
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { cron: '*/5 * * * *' });
    expect((await patch({ name: 'New name' })).status).toBe(200);
    expect((await patch({ cron: '*/10 * * * *' })).status).toBe(200);
    expect((await patch({ paused: true })).status).toBe(200);
  });

  it('takes any schedule without a limit, and tells an account without a payment method nothing new', async () => {
    await account();
    const res = await create();
    expect(res.status).toBe(201);
    expect((await res.json()).estimate.monthlyLimit).toBeNull();
    await account({ limit: 0, paid: false });
    expect((await create({ name: 'Second' })).status).toBe(201);
  });

  it('refuses in MCP too, before it asks for max_cost_eur', async () => {
    await account({ limit: 2000 });
    const { error, text } = await mcp('create_schedule', { name: 'List', cron: '0 0 * * *', urls: LIST });
    expect(error).toBe(true);
    expect(text).toContain('This schedule costs about EUR 140.00 a month. Your monthly limit is EUR 20.00.');
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { cron: '0 0 * * *' });
    expect((await mcp('update_schedule', { schedule_id: TEST_SCHEDULE_ID, cron: '*/5 * * * *', max_cost_eur: 1000 })).text)
      .toContain('This schedule costs about EUR 422.00 a month. Your monthly limit is EUR 20.00.');
    expect(await count()).toBe(1);
  });

  it('a run past the limit is skipped, and the schedule goes on when there is room', async () => {
    const due = () => env.DB.prepare('UPDATE schedules SET next_run_at = ?').bind(new Date(Date.now() - 60000).toISOString()).run();
    const tick = async () => {
      const ctx = createExecutionContext();
      const now = Date.now();
      await worker.scheduled({ scheduledTime: now, cron: '*/1 * * * *', noRetry() {} }, { ...env, CAPTURE_QUEUE: { async sendBatch() {} } }, ctx);
      await waitOnExecutionContext(ctx);
      return env.DB.prepare('SELECT last_capture_status, next_run_at FROM schedules').first();
    };
    await account({ limit: 500, captures: 300 });
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { cron: '0 * * * *' });
    await due();
    const skipped = await tick();
    expect(skipped.last_capture_status).toBe('skipped');
    expect(Date.parse(skipped.next_run_at)).toBeGreaterThan(Date.now());

    // A new month: nothing is used
    await account({ limit: 500, captures: 0 });
    await due();
    await tick();
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM crawls WHERE schedule_id = ?').bind(TEST_SCHEDULE_ID).first()).n).toBe(1);
  });
});

describe('the setting', () => {
  let cookie;
  let tenantId;

  beforeEach(async () => {
    ({ cookie, tenantId } = await createTestSession(env.DB, env));
    await env.DB.prepare("UPDATE github_users SET tos_accepted_at = '2026-01-01T00:00:00.000Z', tos_version = '1.0'").run();
  });

  const session = (method, path, body) => SELF.fetch(`https://worker.test${path}`, {
    method,
    headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-WRL-CSRF': '1', 'CF-Connecting-IP': nextIp() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const settings = async (body) => {
    const res = await session('PATCH', '/v1/account/settings', body);
    return { status: res.status, json: await res.json() };
  };
  const stored = async () => (await env.DB.prepare('SELECT monthly_limit_cents AS cents FROM tenants WHERE id = ?').bind(tenantId).first()).cents;

  it('is empty at first, takes an amount and can be emptied again', async () => {
    expect(await (await session('GET', '/v1/account/settings')).json()).toMatchObject({ qualifiedTimestamps: false, monthlyLimit: null });
    expect(await settings({ monthlyLimit: 19.99 })).toMatchObject({ status: 200, json: { qualifiedTimestamps: false, monthlyLimit: 19.99 } });
    expect(await stored()).toBe(1999);
    expect(await (await session('GET', '/v1/account/settings')).json()).toMatchObject({ monthlyLimit: 19.99 });
    expect(await settings({ monthlyLimit: null })).toMatchObject({ status: 200, json: { monthlyLimit: null } });
    expect(await stored()).toBeNull();
  });

  it('leaves the other setting alone, in both directions', async () => {
    await settings({ qualifiedTimestamps: true });
    expect((await settings({ monthlyLimit: 0 })).json).toMatchObject({ qualifiedTimestamps: true, monthlyLimit: 0 });
    expect((await settings({ qualifiedTimestamps: false })).json).toMatchObject({ qualifiedTimestamps: false, monthlyLimit: 0 });
  });

  it.each([[-1], ['20'], [true], [19.999], [1000000.01], [{}]])('refuses %j', async (monthlyLimit) => {
    const { status, json } = await settings({ monthlyLimit });
    expect(status).toBe(400);
    expect(json.detail).toBe("Field 'monthlyLimit' must be an amount in euros from 0 to 1000000 with at most two decimals, or null for no limit");
    expect(await stored()).toBeNull();
  });

  it('is part of GET /v1/account/usage, with what counts toward it', async () => {
    const usage = async () => (await (await session('GET', '/v1/account/usage')).json()).billing.monthlyLimit;
    await account({ tenantId, captures: 250 });
    expect(await usage()).toBeNull();
    await account({ tenantId, limit: 500, captures: 250 });
    await pending(1, tenantId);
    expect(await usage()).toEqual({ amount: 5, currency: 'EUR', used: 2.55, reached: false });
    await account({ tenantId, limit: 500, captures: 400 });
    expect(await usage()).toEqual({ amount: 5, currency: 'EUR', used: 10.05, reached: true });
  });
});

describe('other accounts', () => {
  it("a key of another account doesn't see or feel this limit", async () => {
    await account({ limit: 0, captures: 5000 });
    await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: 'gh-2002' });
    await account({ tenantId: 'gh-2002', captures: 10 });
    const res = await api('GET', '/v1/account/usage', undefined, TEST_TENANT_KEY_B);
    expect((await res.json()).billing.monthlyLimit).toBeNull();
  });
});
