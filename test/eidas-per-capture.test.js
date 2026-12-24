// tva
// Qualified (eIDAS) timestamps chosen per capture, per schedule and per site
// (phase 0285). The account setting is the default. A choice that is set wins
// in both directions, and the more specific one wins: the capture's, then its
// schedule's or site's, then the account's. test/eidas-paths.test.js covers
// the account setting on its own.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import worker from '../src/index.js';
import { handleMcp } from '../src/mcp.js';
import { computePeriod, getSiteSettings } from '../src/db.js';
import { runDueSiteChecks } from '../src/site-check.js';
import { cleanDb, seedApiKey, seedUsageCounter } from './fixtures.js';

const KEY = 'wrl_live_' + 'q'.repeat(43);
const TENANT = 'eidas-choice';
// IP literals, so the URL check needs no DNS
const HOST = '93.184.216.34';
const URL_A = `https://${HOST}/`;
const URL_B = `https://${HOST}/pricing`;

let sent;
let testEnv;

beforeEach(async () => {
  await cleanDb(env.DB);
  const { keys } = await env.KV.list({ prefix: 'rl:' });
  for (const k of keys) await env.KV.delete(k.name);
  await seedApiKey(env.DB, KEY, { tenantId: TENANT, scopes: ['capture', 'read'] });
  sent = [];
  testEnv = {
    ...env,
    CAPTURE_QUEUE: {
      send: async (body) => { sent.push(body); },
      sendBatch: async (messages) => { sent.push(...messages.map((m) => m.body)); },
    },
  };
});

afterEach(async () => {
  await cleanDb(env.DB);
});

async function account(on) {
  await env.DB.prepare('UPDATE tenants SET eidas_qualified = ? WHERE id = ?').bind(on ? 1 : 0, TENANT).run();
}

async function rest(method, path, body, { key = KEY } = {}) {
  const ctx = createExecutionContext();
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.7' };
  if (key) headers.Authorization = `Bearer ${key}`;
  const res = await worker.fetch(new Request(`https://worker.test${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), testEnv, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function mcp(name, args) {
  const ctx = createExecutionContext();
  const res = await handleMcp(new Request('https://worker.test/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
      'Authorization': `Bearer ${KEY}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  }), testEnv, ctx);
  await waitOnExecutionContext(ctx);
  return (await res.json()).result;
}

const stamps = () => sent.map((m) => m.qualifiedTimestamps);
const withoutTsa = () => { testEnv = { ...testEnv, QUALIFIED_TSA_URL: undefined }; };
const captureCount = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM captures').first()).n;

describe('POST /v1/captures with qualifiedTimestamp', () => {
  it('true gets one although the account setting is off', async () => {
    expect((await rest('POST', '/v1/captures', { url: URL_A, qualifiedTimestamp: true })).status).toBe(202);
    expect(stamps()).toEqual([true]);
  });

  it('false skips it although the account setting is on', async () => {
    await account(true);
    expect((await rest('POST', '/v1/captures', { url: URL_A, qualifiedTimestamp: false })).status).toBe(202);
    expect(stamps()).toEqual([false]);
  });

  it('null and a missing field follow the account setting', async () => {
    await account(true);
    await rest('POST', '/v1/captures', { url: URL_A, qualifiedTimestamp: null });
    await rest('POST', '/v1/captures', { url: URL_B });
    expect(stamps()).toEqual([true, true]);
  });

  it('refuses anything but true, false or null', async () => {
    const res = await rest('POST', '/v1/captures', { url: URL_A, qualifiedTimestamp: 'yes' });
    expect(res.status).toBe(400);
    expect((await res.json()).detail).toBe("Field 'qualifiedTimestamp' must be true, false or null");
    expect(sent).toEqual([]);
  });

  it('true after the 50 free ones, without a payment method, gets one like the account setting does', async () => {
    await seedUsageCounter(env.DB, { tenantId: TENANT, period: computePeriod(), captureCount: 60, eidasCaptureCount: 60 });
    expect((await rest('POST', '/v1/captures', { url: URL_A, qualifiedTimestamp: true })).status).toBe(202);
    expect(stamps()).toEqual([true]);
  });

  it('true works with the legacy single key, which has no account setting', async () => {
    expect((await rest('POST', '/v1/captures', { url: URL_A, qualifiedTimestamp: true }, { key: 'test-api-key-for-vitest' })).status).toBe(202);
    expect(stamps()).toEqual([true]);
  });

  it('says so when the instance has no qualified timestamp authority', async () => {
    withoutTsa();
    const res = await rest('POST', '/v1/captures', { url: URL_A, qualifiedTimestamp: true });
    expect(res.status).toBe(503);
    expect((await res.json()).detail).toBe('Qualified timestamps are not configured');
    expect(await captureCount()).toBe(0);
    expect((await rest('POST', '/v1/captures', { url: URL_A, qualifiedTimestamp: false })).status).toBe(202);
  });
});

describe('POST /v1/captures/batch with qualifiedTimestamp', () => {
  const urls = [{ url: URL_A }, { url: URL_B }];

  it('true and false hold for the whole batch', async () => {
    expect((await rest('POST', '/v1/captures/batch', { urls, qualifiedTimestamp: true })).status).toBe(207);
    await account(true);
    expect((await rest('POST', '/v1/captures/batch', { urls, qualifiedTimestamp: false })).status).toBe(207);
    expect(stamps()).toEqual([true, true, false, false]);
  });

  it('refuses a bad value and a true that cannot be honoured, before any capture', async () => {
    expect((await rest('POST', '/v1/captures/batch', { urls, qualifiedTimestamp: 1 })).status).toBe(400);
    withoutTsa();
    expect((await rest('POST', '/v1/captures/batch', { urls, qualifiedTimestamp: true })).status).toBe(503);
    expect(await captureCount()).toBe(0);
  });
});

describe('schedules with qualifiedTimestamp', () => {
  const create = (fields = {}) => rest('POST', '/v1/schedules', { url: URL_A, name: 'eidas', cron: '0 * * * *', ...fields });

  async function runAll() {
    await env.DB.prepare('UPDATE schedules SET next_run_at = ?').bind(new Date(Date.now() - 60 * 1000).toISOString()).run();
    const ctx = createExecutionContext();
    await worker.scheduled({ scheduledTime: Date.now(), cron: '*/1 * * * *', noRetry() {} }, testEnv, ctx);
    await waitOnExecutionContext(ctx);
    return Object.fromEntries(sent.map((m) => [m.url, m.qualifiedTimestamps]));
  }

  it('is null without a choice, and stored as given, in every read', async () => {
    const plain = await (await create()).json();
    expect(plain.qualifiedTimestamp).toBeNull();
    const always = await (await create({ qualifiedTimestamp: true })).json();
    const never = await (await create({ qualifiedTimestamp: false })).json();
    expect([always.qualifiedTimestamp, never.qualifiedTimestamp]).toEqual([true, false]);
    expect((await (await rest('GET', `/v1/schedules/${never.id}`)).json()).qualifiedTimestamp).toBe(false);
    const list = await (await rest('GET', '/v1/schedules')).json();
    expect(Object.fromEntries(list.data.map((s) => [s.id, s.qualifiedTimestamp])))
      .toEqual({ [plain.id]: null, [always.id]: true, [never.id]: false });
  });

  it('PATCH changes it, null goes back to the account setting, other edits leave it alone', async () => {
    const { id } = await (await create()).json();
    const patch = async (body) => (await (await rest('PATCH', `/v1/schedules/${id}`, body)).json()).qualifiedTimestamp;
    expect(await patch({ qualifiedTimestamp: true })).toBe(true);
    expect(await patch({ name: 'renamed' })).toBe(true);
    expect(await patch({ qualifiedTimestamp: false })).toBe(false);
    expect(await patch({ qualifiedTimestamp: null })).toBeNull();
  });

  it('refuses a bad value and a true that cannot be honoured, on create and update', async () => {
    const { id } = await (await create()).json();
    expect((await create({ qualifiedTimestamp: 'always' })).status).toBe(400);
    expect((await rest('PATCH', `/v1/schedules/${id}`, { qualifiedTimestamp: 'always' })).status).toBe(400);
    withoutTsa();
    expect((await create({ qualifiedTimestamp: true })).status).toBe(503);
    expect((await rest('PATCH', `/v1/schedules/${id}`, { qualifiedTimestamp: true })).status).toBe(503);
  });

  it('runs each schedule by its own choice with the account setting off', async () => {
    await create({ url: `${URL_A}always`, qualifiedTimestamp: true });
    await create({ url: `${URL_A}never`, qualifiedTimestamp: false });
    await create({ url: `${URL_A}account` });
    expect(await runAll()).toEqual({ [`${URL_A}always`]: true, [`${URL_A}never`]: false, [`${URL_A}account`]: false });
  });

  it('runs each schedule by its own choice with the account setting on', async () => {
    await account(true);
    await create({ url: `${URL_A}always`, qualifiedTimestamp: true });
    await create({ url: `${URL_A}never`, qualifiedTimestamp: false });
    await create({ url: `${URL_A}account` });
    expect(await runAll()).toEqual({ [`${URL_A}always`]: true, [`${URL_A}never`]: false, [`${URL_A}account`]: true });
  });
});

describe('sites with qualifiedTimestamp', () => {
  const SITE = `/v1/sites/${HOST}`;
  const put = async (body) => (await (await rest('PUT', SITE, body)).json()).settings;
  const deps = {
    resolvers: { resolve4: async () => [HOST], resolve6: async () => [] },
    fetchImpl: async () => new Response(
      `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${URL_A}</loc></url></urlset>`,
      { headers: { 'Content-Type': 'application/xml' } },
    ),
  };

  async function runChecks() {
    const ctx = createExecutionContext();
    const ran = await runDueSiteChecks(testEnv, ctx, new Date(), deps);
    await waitOnExecutionContext(ctx);
    return ran;
  }

  async function hook(body) {
    const { hookUrl } = await (await rest('POST', `${SITE}/hook`)).json();
    return rest('POST', new URL(hookUrl).pathname, body, { key: null });
  }

  it('is null without a choice; PUT stores it, null goes back, other changes leave it alone', async () => {
    expect((await put({})).qualifiedTimestamp).toBeNull();
    expect((await put({ qualifiedTimestamp: true })).qualifiedTimestamp).toBe(true);
    expect((await put({ dailyCheck: false })).qualifiedTimestamp).toBe(true);
    expect((await (await rest('GET', SITE)).json()).settings.qualifiedTimestamp).toBe(true);
    expect((await put({ qualifiedTimestamp: false })).qualifiedTimestamp).toBe(false);
    expect((await put({ qualifiedTimestamp: null })).qualifiedTimestamp).toBeNull();
  });

  it('the first PUT of a site stores it too', async () => {
    expect((await put({ qualifiedTimestamp: false })).qualifiedTimestamp).toBe(false);
  });

  it('refuses a bad value and a true that cannot be honoured', async () => {
    expect((await rest('PUT', SITE, { qualifiedTimestamp: 'no' })).status).toBe(400);
    withoutTsa();
    expect((await rest('PUT', SITE, { qualifiedTimestamp: true })).status).toBe(503);
  });

  it('holds for the pages the publish hook names, which cannot choose themselves', async () => {
    await put({ qualifiedTimestamp: true });
    await hook({ urls: ['/a'], qualifiedTimestamp: false });
    await account(true);
    await put({ qualifiedTimestamp: false });
    await hook({ urls: ['/b'], qualifiedTimestamp: true });
    await put({ qualifiedTimestamp: null });
    await hook({ urls: ['/c'] });
    expect(stamps()).toEqual([true, false, true]);
  });

  it('holds for the pages a check captures', async () => {
    await put({ qualifiedTimestamp: true });
    expect((await rest('POST', `${SITE}/check`)).status).toBe(202);
    expect(await runChecks()).toEqual([HOST]);
    expect(stamps()).toEqual([true]);
  });

  it('POST check takes a choice for the pages it names', async () => {
    await put({ qualifiedTimestamp: true });
    expect((await rest('POST', `${SITE}/check`, { urls: ['/a'], qualifiedTimestamp: false })).status).toBe(202);
    expect((await rest('POST', `${SITE}/check`, { urls: ['/b'] })).status).toBe(202);
    expect(stamps()).toEqual([false, true]);
  });

  it('POST check takes a choice for the next check only', async () => {
    const res = await rest('POST', `${SITE}/check`, { qualifiedTimestamp: true });
    expect(await res.json()).toEqual({ site: HOST, mode: 'check', status: 'queued', qualifiedTimestamp: true });
    await runChecks();
    expect(stamps()).toEqual([true]);
    const site = await getSiteSettings(env.DB, TENANT, HOST);
    expect(site.checkRequestQualified).toBeNull();
    expect(site.qualifiedTimestamp).toBeNull();
  });

  it('POST check refuses a bad value and a true that cannot be honoured', async () => {
    expect((await rest('POST', `${SITE}/check`, { urls: ['/a'], qualifiedTimestamp: 'no' })).status).toBe(400);
    withoutTsa();
    expect((await rest('POST', `${SITE}/check`, { urls: ['/a'], qualifiedTimestamp: true })).status).toBe(503);
    expect((await rest('POST', `${SITE}/check`, { qualifiedTimestamp: true })).status).toBe(503);
    expect(sent).toEqual([]);
  });

  it('does not hold for a capture made outside its checks and its hook', async () => {
    await put({ qualifiedTimestamp: true });
    await rest('POST', '/v1/captures', { url: URL_A });
    expect(stamps()).toEqual([false]);
  });
});

describe('MCP tools with qualified_timestamp', () => {
  it('capture_url', async () => {
    await mcp('capture_url', { url: URL_A, qualified_timestamp: true });
    await account(true);
    await mcp('capture_url', { url: URL_A, qualified_timestamp: false });
    await mcp('capture_url', { url: URL_A, qualified_timestamp: null });
    expect(stamps()).toEqual([true, false, true]);
  });

  it('batch_capture', async () => {
    await mcp('batch_capture', { urls: [URL_A, URL_B], qualified_timestamp: true });
    expect(stamps()).toEqual([true, true]);
  });

  it('create_schedule, list_schedules and update_schedule', async () => {
    const created = await mcp('create_schedule', { url: URL_A, name: 'eidas', cron: '0 * * * *', qualified_timestamp: true });
    expect(created.content[0].text).toContain('eIDAS qualified ts: always');
    const id = created.content[0].text.match(/sch_[a-f0-9]{32}/)[0];
    expect((await mcp('list_schedules', {})).content[0].text).toContain('eIDAS qualified ts: always');
    const never = await mcp('update_schedule', { schedule_id: id, qualified_timestamp: false });
    expect(never.content[0].text).toContain('eIDAS qualified ts: never');
    const back = await mcp('update_schedule', { schedule_id: id, qualified_timestamp: null });
    expect(back.content[0].text).toContain('eIDAS qualified ts: account setting');
    expect((await (await rest('GET', `/v1/schedules/${id}`)).json()).qualifiedTimestamp).toBeNull();
  });

  it('check_site, for the pages it names and for the next check', async () => {
    await mcp('check_site', { host: HOST, urls: ['/a'], qualified_timestamp: true });
    expect(stamps()).toEqual([true]);
    expect((await mcp('check_site', { host: HOST, qualified_timestamp: true })).isError).toBeUndefined();
    const site = await getSiteSettings(env.DB, TENANT, HOST);
    expect(site.checkRequestQualified).toBe(true);
    expect(site.qualifiedTimestamp).toBeNull();
  });

  it('every one of them says so when the instance has no qualified timestamp authority', async () => {
    const id = (await (await rest('POST', '/v1/schedules', { url: URL_A, name: 'eidas', cron: '0 * * * *' })).json()).id;
    withoutTsa();
    const calls = [
      ['capture_url', { url: URL_A }],
      ['batch_capture', { urls: [URL_A] }],
      ['create_schedule', { url: URL_A, name: 'x', cron: '0 * * * *' }],
      ['update_schedule', { schedule_id: id }],
      ['check_site', { host: HOST }],
    ];
    for (const [name, args] of calls) {
      const result = await mcp(name, { ...args, qualified_timestamp: true });
      expect({ name, isError: result.isError, text: result.content[0].text })
        .toEqual({ name, isError: true, text: 'Qualified timestamps are not configured' });
    }
    expect(sent).toEqual([]);
  });
});
