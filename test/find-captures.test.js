// tva
// Finding a capture by a part of its address (phase 0317): `url_contains` of
// GET /v1/captures and of MCP list_captures, and the rate limit that lists have.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, failCapture, listCaptures } from '../src/db.js';
import { cleanDb, seedApiKey, TEST_TENANT_KEY, TEST_TENANT_KEY_B } from './fixtures.js';

const URLS = [
  'https://www.bbc.com/',
  'https://www.bbc.com/News/World?page=2',
  'http://news.example.org/a_b/100%25',
  'https://xn--mnchen-3ya.de/stra%C3%9Fe',
  'https://example.net/www-bbc-com',
];
const id = (n) => 'cap_' + String(n).padStart(32, '0');

const get = (query, key = TEST_TENANT_KEY) => SELF.fetch(`https://worker.test/v1/captures?${new URLSearchParams(query)}`, {
  headers: { Authorization: `Bearer ${key}`, 'CF-Connecting-IP': '10.0.17.1' },
});
const urls = async (query, key) => (await (await get(query, key)).json()).data.map((c) => c.url).sort();

async function mcp(args) {
  const res = await SELF.fetch('https://worker.test/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${TEST_TENANT_KEY}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_captures', arguments: args } }),
  });
  return (await res.json()).result;
}

beforeEach(async () => {
  await cleanDb(env.DB);
  for (const { name } of (await env.KV.list({ prefix: 'rl:' })).keys) await env.KV.delete(name);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default', scopes: ['capture', 'read'] });
  await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: 'other', scopes: ['capture', 'read'] });
  for (const [i, url] of URLS.entries()) await createCapture(env.DB, id(i), url, '1.2.3.4', 'default');
  await createCapture(env.DB, id(99), 'https://www.bbc.com/of-somebody-else', '1.2.3.4', 'other');
});

describe('GET /v1/captures?url_contains=', () => {
  it('finds a part of the host or the path, in any case', async () => {
    expect(await urls({ url_contains: 'bbc.com' })).toEqual(URLS.slice(0, 2));
    expect(await urls({ url_contains: 'BBC' })).toEqual([URLS[4], ...URLS.slice(0, 2)]);
    expect(await urls({ url_contains: 'news' })).toEqual([URLS[2], URLS[1]]);
    expect(await urls({ url_contains: 'nothing-like-it' })).toEqual([]);
  });

  it('takes a pasted address with either scheme', async () => {
    expect(await urls({ url_contains: ' https://www.bbc.com/news ' })).toEqual([URLS[1]]);
    expect(await urls({ url_contains: 'https://news.example.org' })).toEqual([URLS[2]]);
  });

  it('does not match the scheme', async () => {
    expect(await urls({ url_contains: 'http' })).toEqual([]);
  });

  it('has no wildcards', async () => {
    expect(await urls({ url_contains: 'a_b/100%' })).toEqual([URLS[2]]);
    expect(await urls({ url_contains: 'bbc_com' })).toEqual([]);
    expect(await urls({ url_contains: '%' })).toEqual([URLS[2], URLS[3]].sort());
  });

  it('finds letters that an address stores encoded, in the host and in the path', async () => {
    expect(await urls({ url_contains: 'münchen' })).toEqual([URLS[3]]);
    expect(await urls({ url_contains: 'münchen.de/straße' })).toEqual([URLS[3]]);
    expect(await urls({ url_contains: 'straße' })).toEqual([URLS[3]]);
  });

  it('works together with the other filters, and the total counts the matches', async () => {
    await failCapture(env.DB, id(1), 'render timeout', true);
    const body = await (await get({ url_contains: 'bbc', status: 'failed' })).json();
    expect(body.data.map((c) => c.id)).toEqual([id(1)]);
    expect(body.pagination).toEqual({ total: 1, offset: 0, limit: 20, hasMore: false });
    expect((await (await get({ url_contains: 'bbc', limit: '2' })).json()).pagination).toEqual({ total: 3, offset: 0, limit: 2, hasMore: true });
  });

  it('finds only captures of the own account', async () => {
    expect(await urls({ url_contains: 'bbc.com' }, TEST_TENANT_KEY_B)).toEqual(['https://www.bbc.com/of-somebody-else']);
    expect(await urls({ url_contains: 'example' }, TEST_TENANT_KEY_B)).toEqual([]);
    expect((await listCaptures(env.DB, 'other', { url: 'https://' })).data.map((c) => c.url)).toEqual(['https://www.bbc.com/of-somebody-else']);
  });

  it.each([['nothing', ' '], ['more than a URL can have', 'a'.repeat(2049)]])('refuses %s', async (_, text) => {
    const res = await get({ url_contains: text });
    expect(res.status).toBe(400);
    expect((await res.json()).detail).toContain("'url_contains'");
  });

  it.each(['url_contains', 'url'])('reads the addresses from an index, not from the rows (%s)', async (filter) => {
    const statements = [];
    const db = {
      prepare(sql) { statements.push(sql); return env.DB.prepare(sql); },
      batch: (list) => env.DB.batch(list),
    };
    await listCaptures(db, 'default', { [filter]: 'https://bbc', status: 'failed' });
    expect(statements).toHaveLength(2);
    for (const sql of statements) {
      const plan = await env.DB.prepare('EXPLAIN QUERY PLAN ' + sql).bind(...Array(sql.split('?').length - 1).fill('x')).all();
      const steps = plan.results.map((r) => r.detail).join('\n');
      expect(steps).toMatch(/COVERING INDEX idx_captures_tenant_host_url \(tenant_id=\?\)/);
      expect(steps).not.toMatch(/SCAN captures/);
    }
  });
});

describe('MCP list_captures', () => {
  it('finds captures by a part of the address', async () => {
    const result = await mcp({ url_contains: 'BBC.com/news' });
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain('Found 1 capture(s) (1 total):');
    expect(result.content[0].text).toContain(URLS[1]);
  });
});

describe('the rate limit of GET /v1/captures', () => {
  it('is 30 a minute and does not use up captures', async () => {
    const answers = [];
    for (let i = 0; i < 31; i++) answers.push(await get({ limit: '1' }));
    const statuses = answers.map((r) => r.status);
    // A new minute can start in the middle of the test
    expect(statuses.filter((s) => s === 200).length).toBeGreaterThanOrEqual(30);
    expect(answers[0].headers.get('X-RateLimit-Limit')).toBe('30');
    const refused = await SELF.fetch('https://worker.test/v1/captures', {
      method: 'POST',
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY}`, 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.0.17.1' },
      body: JSON.stringify({ url: 'http://127.0.0.1/' }),
    });
    expect(refused.status).not.toBe(429);
    expect(refused.headers.get('X-RateLimit-Limit')).toBe('10');
  });
});
