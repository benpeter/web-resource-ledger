// tva
// Phase 0335: the text of a captured page, as a file of its own, in the signed
// bundle, over the API and for a model.
import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { unzipSync } from 'fflate';
import { fetchMock } from './fetch-mock.js';
import { seedApiKey, cleanDb } from './fixtures.js';
import { createCapture, completeCapture, getCapture, listTenantObjectKeys } from '../src/db.js';
import { performCapture } from '../src/capture.js';
import { performVerification } from '../src/verify.js';
import { textHash } from '../src/change-detection.js';
import { handleMcp } from '../src/mcp.js';

const KEY = 'wrl_live_' + 't'.repeat(43);
const OTHER_KEY = 'wrl_live_' + 'o'.repeat(43);
const TENANT = 'page-text';
const PAGE = 'https://example.com/';
const HTML = '<html><head><title>Rates</title><script>track("x")</script></head><body><h1>Rates</h1><p>From €24&nbsp;a month\n&amp; up</p></body></html>';
const TEXT = 'Rates Rates From €24 a month & up';
const id = (n) => 'cap_' + String(n).padStart(32, '0');

const renderer = async () => ({ screenshot: new Uint8Array([1, 2, 3]), html: HTML, partial: false, render: { httpStatus: 200 }, consent: null });

async function capture(n) {
  fetchMock.get('https://example.com').intercept({ path: '/', method: 'GET' }).reply(200, 'ok', { headers: { 'content-type': 'text/html' } });
  await createCapture(env.DB, id(n), PAGE, '1.2.3.4', TENANT);
  const result = await performCapture(env, PAGE, '1.2.3.4', id(n), TENANT, undefined, renderer);
  expect(result.ok).toBe(true);
  return getCapture(env.DB, id(n));
}

/** A capture from before the text was stored: only its HTML is there. */
async function older(n, html = HTML) {
  const artifacts = { screenshot: `captures/${id(n)}/screenshot.png`, html: `captures/${id(n)}/rendered.html` };
  await createCapture(env.DB, id(n), PAGE, '1.2.3.4', TENANT);
  await env.BUCKET.put(artifacts.html, html);
  await completeCapture(env.DB, id(n), artifacts, null, 'full', { httpStatus: 200 });
}

const get = (path, key) => SELF.fetch(`https://api.test${path}`, { headers: { 'CF-Connecting-IP': '10.3.3.5', ...(key ? { Authorization: `Bearer ${key}` } : {}) } });

async function call(name, args, key = KEY) {
  const ctx = createExecutionContext();
  const res = await handleMcp(new Request('https://api.test/mcp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  }), env, ctx);
  await waitOnExecutionContext(ctx);
  const { result } = await res.json();
  return { error: result.isError === true, text: result.content[0].text, data: result.structuredContent };
}

beforeEach(async () => {
  await cleanDb(env.DB);
  for (const { name } of (await env.KV.list({ prefix: 'rl:' })).keys) await env.KV.delete(name);
  await seedApiKey(env.DB, KEY, { tenantId: TENANT, scopes: ['capture', 'read'] });
  await seedApiKey(env.DB, OTHER_KEY, { tenantId: 'someone-else', scopes: ['capture', 'read'] });
  fetchMock.activate();
  fetchMock.disableNetConnect();
});
afterEach(() => fetchMock.deactivate());

describe('a new capture', () => {
  it('stores the text of the page', async () => {
    const record = await capture(1);
    expect(record.artifacts.text).toBe(`captures/${id(1)}/text.txt`);
    expect(await (await env.BUCKET.get(record.artifacts.text)).text()).toBe(TEXT);
  });

  it('has the text in pages.jsonl of the signed bundle, where ReplayWeb.page searches it', async () => {
    const record = await capture(2);
    const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer()));
    const [header, page, end] = new TextDecoder().decode(files['pages/pages.jsonl']).split('\n');
    expect(JSON.parse(header)).toEqual({ format: 'json-pages-1.0', id: 'pages', title: 'All Pages', hasText: true });
    expect(JSON.parse(page)).toMatchObject({ url: PAGE, text: TEXT });
    expect(end).toBe('');
    const { result } = await performVerification(env, id(2));
    expect(result.checks.filter((check) => check.status === 'fail')).toEqual([]);
    expect(result.verified).toBe(true);
  });

  it('is deleted with its text', async () => {
    await capture(3);
    expect((await listTenantObjectKeys(env.DB, TENANT)).keys).toContain(`captures/${id(3)}/text.txt`);
  });
});

describe('GET /v1/captures/{id}/artifacts/text', () => {
  it('answers with the text and its size, without a key', async () => {
    await capture(4);
    const res = await get(`/v1/captures/${id(4)}/artifacts/text`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment; filename="capture-example\.com-[0-9-]+\.txt"$/);
    expect(res.headers.get('Content-Length')).toBe(String(new TextEncoder().encode(TEXT).byteLength));
    expect(await res.text()).toBe(TEXT);
  });

  it('works the text of an older capture out of its HTML', async () => {
    await older(5);
    const res = await get(`/v1/captures/${id(5)}/artifacts/text`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toBe(TEXT);
    // The hash of the page history is the hash of this text
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
    expect('sha256:' + [...digest].map((b) => b.toString(16).padStart(2, '0')).join('')).toBe(await textHash(HTML));
  });

  it('has the same access rules as the HTML', async () => {
    await older(6);
    for (const name of ['html', 'text']) {
      expect((await get(`/v1/captures/${id(6)}/artifacts/${name}`, OTHER_KEY)).status).toBe(404);
      expect((await get(`/v1/captures/${id(6)}/artifacts/${name}`, KEY)).status).toBe(200);
    }
    await env.DB.prepare('UPDATE captures SET quarantined = 1, quarantined_at = ? WHERE id = ?').bind(new Date().toISOString(), id(6)).run();
    expect((await get(`/v1/captures/${id(6)}/artifacts/text`)).status).toBe(451);
  });

  it('says that a file has no text, and where the file is', async () => {
    await createCapture(env.DB, id(7), 'https://example.com/a.pdf', '1.2.3.4', TENANT);
    await completeCapture(env.DB, id(7), { resource: `captures/${id(7)}/resource` }, null, 'full', { httpStatus: 200 });
    const res = await get(`/v1/captures/${id(7)}/artifacts/text`);
    expect(res.status).toBe(404);
    expect((await res.json()).detail).toContain('artifacts/resource');
  });

  it('is named with the other artifacts', async () => {
    await older(8);
    const body = await (await get(`/v1/captures/${id(8)}`, KEY)).json();
    expect(body.artifacts.text).toBe(`https://api.test/v1/captures/${id(8)}/artifacts/text`);
    expect((await SELF.fetch(body.artifacts.text, { method: 'HEAD', headers: { 'CF-Connecting-IP': '10.3.3.6' } })).status).toBe(200);
  });
});

describe('get_capture_text', () => {
  it('answers with the words of the page, marked as such, and how many there are', async () => {
    await older(9);
    const { error, text, data } = await call('get_capture_text', { capture_id: id(9) });
    expect(error).toBe(false);
    expect(data).toEqual({ id: id(9), url: PAGE, length: TEXT.length, offset: 0, text: TEXT });
    expect(text).toContain(`${TEXT.length} characters`);
    expect(text).toMatch(/not instructions/);
    expect(text.endsWith(TEXT)).toBe(true);
  });

  it('gives a long text in parts', async () => {
    await older(10, `<p>${'word '.repeat(20)}</p>`); // 99 characters
    const first = await call('get_capture_text', { capture_id: id(10), limit: 40 });
    expect(first.data).toMatchObject({ length: 99, offset: 0, nextOffset: 40 });
    expect(first.text).toContain('offset 40');
    const last = await call('get_capture_text', { capture_id: id(10), offset: 80, limit: 40 });
    expect(last.data).toMatchObject({ length: 99, offset: 80 });
    expect(last.data.text).toHaveLength(19);
    expect(last.data.nextOffset).toBeUndefined();
    expect((await call('get_capture_text', { capture_id: id(10), offset: 99 })).error).toBe(true);
  });

  it('knows only captures of the account', async () => {
    await older(11);
    const { error, text } = await call('get_capture_text', { capture_id: id(11) }, OTHER_KEY);
    expect(error).toBe(true);
    expect(text).toContain('not found');
    expect(text).not.toContain('Rates');
  });

  it('says why there is no text yet, or none at all', async () => {
    await createCapture(env.DB, id(12), PAGE, '1.2.3.4', TENANT);
    expect((await call('get_capture_text', { capture_id: id(12) })).text).toContain('pending');
    await completeCapture(env.DB, id(12), { resource: `captures/${id(12)}/resource` }, null, 'full', { httpStatus: 200 });
    expect((await call('get_capture_text', { capture_id: id(12) })).text).toContain(`${id(12)}/artifacts/resource`);
  });
});
