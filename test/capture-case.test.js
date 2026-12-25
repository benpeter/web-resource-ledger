// tva
// Capturing into a case (phase 0299): caseId on POST /v1/captures and
// /v1/captures/batch, case_id on the MCP tools capture_url and batch_capture.
// A capture enters the case when it is accepted, so a failed one shows in it.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import worker from '../src/index.js';
import { handleMcp } from '../src/mcp.js';
import { createCapture } from '../src/db.js';
import { TEST_TENANT_KEY, TEST_TENANT_KEY_B, cleanDb, seedApiKey } from './fixtures.js';

const TENANT = 'gh-1001';
// IP literals, so the URL check needs no DNS
const URL_A = 'https://93.184.216.34/';
const URL_B = 'https://93.184.216.34/pricing';
const UNKNOWN = 'case_' + 'f'.repeat(32);
const BAD_ID = "Field 'caseId' must be a case ID (case_ and 32 hex characters)";

let sent;
let testEnv;
let caseId;
let foreignCase;

async function rest(method, path, body, key = TEST_TENANT_KEY) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`https://worker.test${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.7', Authorization: `Bearer ${key}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), testEnv, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function mcp(name, args) {
  const ctx = createExecutionContext();
  const res = await handleMcp(new Request('https://worker.test/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${TEST_TENANT_KEY}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  }), testEnv, ctx);
  await waitOnExecutionContext(ctx);
  return (await res.json()).result;
}

const captureCount = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM captures').first()).n;
const items = async (id = caseId) => (await (await rest('GET', `/v1/cases/${id}`)).json()).captures;

async function fill(count) {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO captures (id, tenant_id, url, ip, status, created_at)
       WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1)
       SELECT 'cap_' || printf('%032d', i), ?2, 'https://example.com/' || i, '1.2.3.4', 'pending', '2026-12-20T10:00:00.000Z' FROM n`,
    ).bind(count, TENANT),
    env.DB.prepare(
      `INSERT INTO case_items (case_id, capture_id, item_no, added_at)
       SELECT ?1, id, CAST(substr(id, 5) AS INTEGER), '2026-12-20T10:00:00.000Z' FROM captures`,
    ).bind(caseId),
    env.DB.prepare('UPDATE cases SET next_item_no = ?1 + 1 WHERE id = ?2').bind(count, caseId),
  ]);
}

beforeEach(async () => {
  await cleanDb(env.DB);
  const { keys } = await env.KV.list({ prefix: 'rl:' });
  for (const k of keys) await env.KV.delete(k.name);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: TENANT });
  await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: 'gh-2002' });
  sent = [];
  testEnv = {
    ...env,
    CAPTURE_QUEUE: {
      send: async (body) => { sent.push(body); },
      sendBatch: async (messages) => { sent.push(...messages.map((m) => m.body)); },
    },
  };
  caseId = (await (await rest('POST', '/v1/cases', { name: 'Northwind Ltd' })).json()).id;
  foreignCase = (await (await rest('POST', '/v1/cases', { name: 'Not yours' }, TEST_TENANT_KEY_B)).json()).id;
});

describe('POST /v1/captures with caseId', () => {
  it('puts the capture in the case at once, and repeats the case in the answer', async () => {
    const res = await rest('POST', '/v1/captures', { url: URL_A, caseId });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.caseId).toBe(caseId);
    expect(await items()).toMatchObject([{ itemNo: 1, id: body.id, status: 'pending', url: URL_A, note: '' }]);
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent)).not.toContain('case_');
    await rest('POST', '/v1/captures', { url: URL_B, caseId });
    expect((await items()).map((i) => [i.itemNo, i.url])).toEqual([[1, URL_A], [2, URL_B]]);
  });

  it('refuses an unknown, foreign, malformed or full case before anything is captured or counted', async () => {
    const check = async (id, status, detail) => {
      const res = await rest('POST', '/v1/captures', { url: URL_A, caseId: id });
      expect([id, res.status, (await res.json()).detail]).toEqual([id, status, detail]);
    };
    await check(UNKNOWN, 404, 'Case not found');
    await check(foreignCase, 404, 'Case not found');
    await check('case_1', 400, BAD_ID);
    await check(7, 400, BAD_ID);
    expect(await captureCount()).toBe(0);
    await fill(500);
    await check(caseId, 409, 'A case can hold 500 captures and file records. This one has 500, and you asked to add 1. Nothing was added.');
    expect(await captureCount()).toBe(500);
    expect(sent).toEqual([]);
    expect(await env.DB.prepare('SELECT SUM(capture_count) AS n FROM usage_counters').first('n') ?? 0).toBe(0);
  });

  it('null and a missing field mean no case, and the answer has none', async () => {
    for (const body of [{ url: URL_A }, { url: URL_A, caseId: null }]) {
      const res = await rest('POST', '/v1/captures', body);
      expect(res.status).toBe(202);
      expect(await res.json()).not.toHaveProperty('caseId');
    }
    expect(await items()).toEqual([]);
  });

  it('keeps the account setting for qualified timestamps', async () => {
    await env.DB.prepare('UPDATE tenants SET eidas_qualified = 1 WHERE id = ?').bind(TENANT).run();
    await rest('POST', '/v1/captures', { url: URL_A, caseId });
    expect(sent[0].qualifiedTimestamps).toBe(true);
  });

  it('keeps a capture that could not be queued in the case as failed', async () => {
    testEnv.CAPTURE_QUEUE.send = async () => { throw new Error('down'); };
    expect((await rest('POST', '/v1/captures', { url: URL_A, caseId })).status).toBe(500);
    expect(await items()).toMatchObject([{ itemNo: 1, status: 'failed' }]);
  });
});

describe('createCapture', () => {
  function recording(db) {
    const statements = [];
    return {
      statements,
      prepare: (sql) => { statements.push(sql.replace(/\s+/g, ' ').trim()); return db.prepare(sql); },
      batch: (list) => db.batch(list),
    };
  }

  it('without a case runs the two statements it ran before', async () => {
    const db = recording(env.DB);
    await createCapture(db, 'cap_' + '1'.repeat(32), URL_A, '1.2.3.4', TENANT);
    expect(db.statements).toEqual([
      'INSERT OR IGNORE INTO tenants (id) VALUES (?)',
      'INSERT INTO captures (id, tenant_id, url, host, ip, status, created_at, schedule_id, source, capture_settings) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ]);
  });

  it('goes ahead without the case when the case is gone or another account\'s', async () => {
    await createCapture(env.DB, 'cap_' + '1'.repeat(32), URL_A, '1.2.3.4', TENANT, null, null, UNKNOWN);
    await createCapture(env.DB, 'cap_' + '2'.repeat(32), URL_A, '1.2.3.4', TENANT, null, null, foreignCase);
    expect(await captureCount()).toBe(2);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM case_items').first()).n).toBe(0);
  });
});

describe('POST /v1/captures/batch with caseId', () => {
  it('puts every accepted capture in the case in the order of the list', async () => {
    const res = await rest('POST', '/v1/captures/batch', { urls: [{ url: URL_B }, { url: 'ftp://nope' }, { url: URL_A }], caseId });
    expect(res.status).toBe(207);
    const body = await res.json();
    expect(body).toMatchObject({ caseId, summary: { accepted: 2, failed: 1 } });
    expect((await items()).map((i) => [i.itemNo, i.url])).toEqual([[1, URL_B], [2, URL_A]]);
    expect(await (await rest('POST', '/v1/captures/batch', { urls: [{ url: URL_A }] })).json()).not.toHaveProperty('caseId');
  });

  it('refuses the whole batch when the case can\'t hold it, or doesn\'t exist', async () => {
    const urls = Array.from({ length: 20 }, (_, i) => ({ url: `${URL_A}${i}` }));
    for (const [id, status, detail] of [[UNKNOWN, 404, 'Case not found'], [foreignCase, 404, 'Case not found'], ['x', 400, BAD_ID]]) {
      const res = await rest('POST', '/v1/captures/batch', { urls, caseId: id });
      expect([res.status, (await res.json()).detail]).toEqual([status, detail]);
    }
    await fill(490);
    const res = await rest('POST', '/v1/captures/batch', { urls, caseId });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      detail: 'A case can hold 500 captures and file records. This one has 490, and you asked to add 20. Nothing was added.', limitType: 'case_captures',
    });
    expect(await captureCount()).toBe(490);
    expect(sent).toEqual([]);
  });
});

describe('MCP capture tools with case_id', () => {
  it('capture_url and batch_capture put captures in the case and say so', async () => {
    const one = await mcp('capture_url', { url: URL_A, case_id: caseId });
    expect(one.isError).toBeFalsy();
    expect(one.content[0].text).toContain(`Case: ${caseId}`);
    const two = await mcp('batch_capture', { urls: [URL_B], case_id: caseId });
    expect(two.content[0].text).toContain(`Case: ${caseId}`);
    expect((await items()).map((i) => [i.itemNo, i.url])).toEqual([[1, URL_A], [2, URL_B]]);
    expect((await mcp('capture_url', { url: URL_A })).content[0].text).not.toContain('Case:');
  });

  it('refuse a case that does not exist, belongs to someone else, is malformed or full', async () => {
    const text = async (name, id) => {
      const result = await mcp(name, { ...(name === 'capture_url' ? { url: URL_A } : { urls: [URL_A] }), case_id: id });
      expect(result.isError).toBe(true);
      return result.content[0].text;
    };
    for (const name of ['capture_url', 'batch_capture']) {
      expect(await text(name, UNKNOWN)).toBe('Case not found');
      expect(await text(name, foreignCase)).toBe('Case not found');
      expect(await text(name, 'case_1')).toBe('case_id must be a case ID (case_ and 32 hex characters)');
    }
    await fill(500);
    expect(await text('capture_url', caseId)).toMatch(/^A case can hold 500 captures and file records\./);
    expect(await captureCount()).toBe(500);
    expect(sent).toEqual([]);
  });
});
