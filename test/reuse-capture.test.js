// tva
// Phase 0339: a capture call can return the capture of the last hour instead of
// making a new one.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { seedApiKey, cleanDb } from './fixtures.js';
import { createCapture, completeCapture, failCapture } from '../src/db.js';
import worker from '../src/index.js';

const KEY = 'wrl_live_' + 'r'.repeat(43);
const TENANT = 'reuse';
const PAGE = 'https://93.184.216.34/page'; // an IP literal, so the URL check needs no DNS
const id = (n) => 'cap_' + String(n).padStart(32, '0');

async function send(path, body) {
  const queued = [];
  const ctx = createExecutionContext();
  const CAPTURE_QUEUE = { send: async (message) => { queued.push(message); } };
  const res = await worker.fetch(new Request(`https://api.test${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify(body),
  }), { ...env, CAPTURE_QUEUE }, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, headers: res.headers, body: await res.json(), queued };
}

const capture = (over = {}) => send('/v1/captures', { url: PAGE, reuseWithin: 3600, ...over });

async function captureUrl(args) {
  const { body, queued } = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'capture_url', arguments: { url: PAGE, ...args } } });
  return { error: body.result.isError === true, text: body.result.content[0].text, data: body.result.structuredContent, queued };
}

/** A capture that finished `minutes` ago. */
async function made(n, { url = PAGE, tenant = TENANT, minutes = 5, quality = 'full', httpStatus = 200, qualified, viewport = { width: 1280, height: 720 } } = {}) {
  await createCapture(env.DB, id(n), url, '93.184.216.34', tenant);
  const wacz = { key: 'x', bundleHash: 'sha256:' + 'a'.repeat(64), size: 1, ...(qualified ? { qualifiedTimestampStatus: 'present' } : {}) };
  await completeCapture(env.DB, id(n), { html: 'x' }, wacz, quality, { httpStatus }, { version: 1, viewport });
  await env.DB.prepare('UPDATE captures SET created_at = ? WHERE id = ?').bind(new Date(Date.now() - minutes * 60_000).toISOString(), id(n)).run();
}

beforeEach(async () => {
  await cleanDb(env.DB);
  for (const { name } of (await env.KV.list({ prefix: 'rl:' })).keys) await env.KV.delete(name);
  await seedApiKey(env.DB, KEY, { tenantId: TENANT, scopes: ['capture', 'read'] });
});

describe('POST /v1/captures with reuseWithin', () => {
  it('returns the latest capture of the page and makes no new one', async () => {
    await made(1, { minutes: 50 });
    await made(2, { minutes: 5 });
    const { status, headers, body, queued } = await capture();
    expect(status).toBe(200);
    expect(body).toMatchObject({ id: id(2), reused: true, statusUrl: `https://api.test/v1/captures/${id(2)}/status` });
    expect(Date.now() - Date.parse(body.createdAt)).toBeGreaterThan(4 * 60_000);
    expect(headers.get('X-RateLimit-Remaining')).toBeTruthy();
    expect(queued).toEqual([]);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM captures').first()).n).toBe(2);
  });

  it('makes a new one without it, and when the last one is too old', async () => {
    await made(1, { minutes: 5 });
    const { status, body, queued } = await capture({ reuseWithin: undefined });
    expect(status).toBe(202);
    expect(body).not.toHaveProperty('reused');
    expect(queued).toHaveLength(1);
    await env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(body.id).run();
    expect((await capture({ reuseWithin: 240 })).status).toBe(202);
  });

  it('returns a capture that still runs, so a retry is not a second one', async () => {
    const first = await capture();
    const retry = await capture();
    expect([first.status, retry.status]).toEqual([202, 200]);
    expect(retry.body.id).toBe(first.body.id);
    expect(retry.headers.get('Retry-After')).toBe('10');
  });

  it('makes a new one when the last one is not a good one of the same page and account', async () => {
    await made(1, { tenant: 'somebody-else' });
    await made(2, { url: `${PAGE}?other` });
    await made(3, { quality: 'partial' });
    await made(4, { httpStatus: 503 });
    await made(5);
    await env.DB.prepare('UPDATE captures SET quarantined = 1 WHERE id = ?').bind(id(5)).run();
    await createCapture(env.DB, id(6), PAGE, '93.184.216.34', TENANT);
    await failCapture(env.DB, id(6), 'no answer', true);
    expect((await capture()).status).toBe(202);
  });

  it('keeps to the viewport and the qualified timestamp that the call asks for', async () => {
    const phone = { width: 390, height: 844 };
    await made(1);
    const small = await capture({ viewport: phone });
    expect(small.status).toBe(202);
    expect((await capture({ viewport: phone })).body.id).toBe(small.body.id); // still running
    expect((await capture()).body.id).toBe(id(1));
    env.QUALIFIED_TSA_URL = 'https://tsa.example/';
    expect((await capture({ qualifiedTimestamp: true })).status).toBe(202);
    await made(2, { qualified: true, minutes: 9 });
    expect((await capture({ qualifiedTimestamp: true })).body.id).toBe(id(2));
  });

  it('puts the capture into the case of the call', async () => {
    await made(1);
    const { body: { id: caseId } } = await send('/v1/cases', { name: 'Retry' });
    const { body } = await capture({ caseId });
    expect(body).toMatchObject({ id: id(1), caseId });
    expect((await capture({ caseId })).status).toBe(200);
    const { results } = await env.DB.prepare('SELECT capture_id FROM case_items WHERE case_id = ?').bind(caseId).all();
    expect(results).toEqual([{ capture_id: id(1) }]);
  });

  it('takes 1 to 3600 whole seconds', async () => {
    for (const reuseWithin of [0, 3601, 1.5, '60', true, {}]) {
      const { status, body } = await capture({ reuseWithin });
      expect(status, String(reuseWithin)).toBe(400);
      expect(body.detail).toContain('reuseWithin');
    }
  });
});

describe('MCP capture_url with reuse_within', () => {
  it('returns the capture of the last hour and says so', async () => {
    await made(1, { minutes: 12 });
    const { text, data, queued } = await captureUrl({ reuse_within: 3600 });
    expect(queued).toEqual([]);
    expect(data).toMatchObject({ id: id(1), status: 'complete', reused: true });
    expect(text).toContain(`No new capture: this page was captured 12 minutes ago`);
    expect(text).toContain(`Capture ID: ${id(1)}`);
  });

  it('makes a new one otherwise', async () => {
    await made(1);
    const { data, text, queued } = await captureUrl({});
    expect(queued).toHaveLength(1);
    expect(data).not.toHaveProperty('reused');
    expect(text).toContain('Capture submitted for');
    expect((await captureUrl({ reuse_within: 0 })).error).toBe(true);
  });
});
