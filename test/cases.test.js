// tva
// Cases (phase 0299): named groups of an account's captures with a note per
// capture. Drives the REST routes through the worker with miniflare's D1.
import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  TEST_ADMIN_KEY, TEST_TENANT_KEY, TEST_TENANT_KEY_B, cleanDb, createTestSession, seedApiKey, seedCapture,
} from './fixtures.js';
import { purgeQuarantinedCaptures } from '../src/retention.js';

const TENANT = 'gh-1001';
const OTHER = 'gh-2002';
const READ_KEY = 'wrl_live_' + 'r'.repeat(43);
const cap = (n) => 'cap_' + String(n).padStart(32, '0');
const UNKNOWN = 'case_' + 'f'.repeat(32);
const DAY_MS = 24 * 60 * 60 * 1000;

function api(method, path, body, key = TEST_TENANT_KEY) {
  return SELF.fetch(`https://worker.test${path}`, {
    method,
    headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

async function makeCase(fields = { name: 'Northwind Ltd' }, key) {
  const res = await api('POST', '/v1/cases', fields, key);
  expect(res.status).toBe(201);
  return res.json();
}

const read = async (id, key) => (await api('GET', `/v1/cases/${id}`, undefined, key)).json();
const add = (id, body, key) => api('POST', `/v1/cases/${id}/captures`, body, key);
const itemsOf = async (id) => (await read(id)).captures.map((c) => [c.itemNo, c.id]);

async function seedMany(count, { from = 1, tenantId = TENANT, createdAt = '2026-12-20T10:00:00.000Z' } = {}) {
  await env.DB.prepare(
    `INSERT INTO captures (id, tenant_id, url, host, ip, status, created_at)
     WITH RECURSIVE n(i) AS (SELECT ?1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1 + ?2 - 1)
     SELECT 'cap_' || printf('%032d', i), ?3, 'https://example.com/' || i, 'example.com', '1.2.3.4', 'pending', ?4 FROM n`,
  ).bind(from, count, tenantId, createdAt).run();
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: TENANT });
  await seedApiKey(env.DB, READ_KEY, { tenantId: TENANT, scopes: ['read'] });
  await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: OTHER });
});

describe('a case from start to end', () => {
  it('is made, read, listed, changed and deleted; its captures stay', async () => {
    await seedCapture(env.DB, cap(1), { tenantId: TENANT });
    const made = await makeCase({ name: '  Northwind Ltd ', description: 'Website and job ads\nbefore the relaunch.' });
    expect(made).toEqual({
      id: expect.stringMatching(/^case_[a-f0-9]{32}$/),
      name: 'Northwind Ltd',
      description: 'Website and job ads\nbefore the relaunch.',
      createdAt: expect.any(String),
      updatedAt: made.createdAt,
      counts: { captures: 0, complete: 0, pending: 0, failed: 0, quarantined: 0, fileRecords: 0 },
      share: null,
    });
    await add(made.id, { captureIds: [cap(1)] });

    const record = await read(made.id);
    expect(record).toMatchObject({ id: made.id, name: 'Northwind Ltd', counts: { captures: 1, pending: 1 } });
    expect(record.captures).toHaveLength(1);
    expect((await (await api('GET', '/v1/cases')).json()).data.map((c) => c.id)).toEqual([made.id]);

    const changed = await api('PATCH', `/v1/cases/${made.id}`, { name: 'Northwind' });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({ name: 'Northwind', description: 'Website and job ads\nbefore the relaunch.', counts: { captures: 1 } });
    expect(await (await api('PATCH', `/v1/cases/${made.id}`, { description: '' })).json()).toMatchObject({ name: 'Northwind', description: '' });

    expect((await api('DELETE', `/v1/cases/${made.id}`)).status).toBe(204);
    expect((await api('GET', `/v1/cases/${made.id}`)).status).toBe(404);
    expect((await api('DELETE', `/v1/cases/${made.id}`)).status).toBe(404);
    expect((await api('GET', `/v1/captures/${cap(1)}/status`)).status).toBe(200);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM case_items').first()).n).toBe(0);
  });

  it('can be the first thing an account does, with a session', async () => {
    const { cookie } = await createTestSession(env.DB, env, { githubId: 3003 });
    const res = await SELF.fetch('https://worker.test/v1/cases', {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'First' }),
    });
    expect(res.status).toBe(201);
  });

  it('works for the legacy key, whose account row may not exist yet', async () => {
    await env.DB.prepare("DELETE FROM tenants WHERE id = 'default'").run();
    expect((await api('POST', '/v1/cases', { name: 'First' }, 'test-api-key-for-vitest')).status).toBe(201);
  });

  it('is never cached', async () => {
    const { id } = await makeCase();
    for (const res of [await api('GET', '/v1/cases'), await api('GET', `/v1/cases/${id}`)]) {
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    }
  });
});

describe('GET /v1/cases', () => {
  it('puts the case that changed last first, and counts by status', async () => {
    const a = await makeCase({ name: 'A' });
    const b = await makeCase({ name: 'B' });
    await env.DB.prepare("UPDATE cases SET updated_at = '2026-12-01T00:00:00.000Z'").run();
    await seedCapture(env.DB, cap(1), { tenantId: TENANT, status: 'complete' });
    await seedCapture(env.DB, cap(2), { tenantId: TENANT, status: 'failed', failedAt: '2026-12-20T10:00:00.000Z', error: 'x' });
    await seedCapture(env.DB, cap(3), { tenantId: TENANT, status: 'complete' });
    await env.DB.prepare('UPDATE captures SET quarantined = 1 WHERE id = ?').bind(cap(3)).run();
    await add(a.id, { captureIds: [cap(1), cap(2), cap(3)] });
    const { data } = await (await api('GET', '/v1/cases')).json();
    expect(data.map((c) => c.name)).toEqual(['A', 'B']);
    expect(data[0].counts).toEqual({ captures: 3, complete: 1, pending: 0, failed: 1, quarantined: 1, fileRecords: 0 });
    expect(data[0]).not.toHaveProperty('captures');
    expect(data[1].id).toBe(b.id);
  });

  it('with capture_id lists only the cases that hold the capture', async () => {
    await seedCapture(env.DB, cap(1), { tenantId: TENANT });
    const a = await makeCase({ name: 'A' });
    await makeCase({ name: 'B' });
    await add(a.id, { captureIds: [cap(1)] });
    expect((await (await api('GET', `/v1/cases?capture_id=${cap(1)}`)).json()).data.map((c) => c.name)).toEqual(['A']);
    expect((await (await api('GET', `/v1/cases?capture_id=${cap(2)}`)).json()).data).toEqual([]);
    expect((await (await api('GET', `/v1/cases?capture_id=${cap(1)}`, undefined, TEST_TENANT_KEY_B)).json()).data).toEqual([]);
    expect((await api('GET', '/v1/cases?capture_id=nope')).status).toBe(400);
  });
});

describe('GET /v1/cases/{caseId}', () => {
  it('gives each capture what its status has', async () => {
    const at = '2026-12-24T10:00:12.000Z';
    await seedCapture(env.DB, cap(1), {
      tenantId: TENANT, status: 'complete', url: 'https://example.com/', createdAt: at, completedAt: '2026-12-24T10:00:48.000Z',
      renderQuality: 'full', render: { httpStatus: 200, finalUrl: 'https://example.com/home', title: 'Offices', overlayCoverage: 1 },
      captureSettings: { browserLocation: { colo: 'DFW', country: 'US' } },
      wacz: { key: `captures/${'a'.repeat(64)}.wacz`, bundleHash: `sha256:${'b'.repeat(64)}`, size: 205940, keyId: 'ab487612', timestampStatus: 'present', qualifiedTimestampStatus: 'skipped' },
    });
    await seedCapture(env.DB, cap(2), {
      tenantId: TENANT, status: 'failed', url: 'https://example.org/news', createdAt: at,
      failedAt: '2026-12-24T10:03:02.000Z', error: 'The site refused the connection.', retryable: true,
    });
    await seedCapture(env.DB, cap(3), { tenantId: TENANT, status: 'complete', url: 'https://example.net/', createdAt: at, wacz: { key: 'k', bundleHash: 'h', size: 1 } });
    await env.DB.prepare("UPDATE captures SET quarantined = 1, quarantined_at = '2026-12-24T11:00:00.000Z' WHERE id = ?").bind(cap(3)).run();
    await seedCapture(env.DB, cap(4), { tenantId: TENANT, url: 'https://example.com/late', createdAt: at });
    const { id } = await makeCase();
    await add(id, { captureIds: [cap(1), cap(2), cap(3), cap(4)] });
    await api('PATCH', `/v1/cases/${id}/captures/${cap(1)}`, { note: 'Lists the Leeds office.' });

    const { captures } = await read(id);
    const addedAt = captures[0].addedAt;
    expect(captures).toEqual([
      {
        itemNo: 1, note: 'Lists the Leeds office.', addedAt, id: cap(1), status: 'complete', url: 'https://example.com/',
        createdAt: at, completedAt: '2026-12-24T10:00:48.000Z', renderQuality: 'full', httpStatus: 200,
        finalUrl: 'https://example.com/home', title: 'Offices', capturedFrom: 'DFW, US (Cloudflare data center)',
        warnings: [{ code: 'covered', label: 'Page covered', text: expect.any(String) }],
        bundleHash: `sha256:${'b'.repeat(64)}`, waczBytes: 205940, timestamps: { standard: true, qualified: false },
        verifyUrl: `https://worker.test/v1/verify/${cap(1)}`,
      },
      {
        itemNo: 2, note: '', addedAt, id: cap(2), status: 'failed', url: 'https://example.org/news', createdAt: at,
        failedAt: '2026-12-24T10:03:02.000Z', error: 'The site refused the connection.', retryable: true,
      },
      { itemNo: 3, note: '', addedAt, id: cap(3), status: 'quarantined', url: 'https://example.net/', createdAt: at, quarantinedAt: '2026-12-24T11:00:00.000Z' },
      { itemNo: 4, note: '', addedAt, id: cap(4), status: 'pending', url: 'https://example.com/late', createdAt: at },
    ]);
  });

  it('leaves out what an older capture does not have', async () => {
    await seedCapture(env.DB, cap(1), { tenantId: TENANT, status: 'complete' });
    const { id } = await makeCase();
    await add(id, { captureIds: [cap(1)] });
    const [item] = (await read(id)).captures;
    expect(item).toMatchObject({ httpStatus: null, renderQuality: 'full', warnings: [] });
    for (const field of ['title', 'capturedFrom', 'bundleHash', 'waczBytes', 'timestamps', 'verifyUrl', 'finalUrl']) expect(item).not.toHaveProperty(field);
  });
});

describe('item numbers', () => {
  it('follow the order given and are not used again', async () => {
    await seedMany(5);
    const { id } = await makeCase();
    await add(id, { captureIds: [cap(3), cap(1), cap(2)] });
    expect(await itemsOf(id)).toEqual([[1, cap(3)], [2, cap(1)], [3, cap(2)]]);
    expect((await api('DELETE', `/v1/cases/${id}/captures/${cap(2)}`)).status).toBe(204);
    await add(id, { captureIds: [cap(4)] });
    expect(await itemsOf(id)).toEqual([[1, cap(3)], [2, cap(1)], [4, cap(4)]]);
    expect((await api('DELETE', `/v1/cases/${id}/captures/${cap(2)}`)).status).toBe(404);
  });

  it('are the case\'s own: one capture in two cases has two numbers and two notes', async () => {
    await seedMany(2);
    const a = await makeCase({ name: 'A' });
    const b = await makeCase({ name: 'B' });
    await add(a.id, { captureIds: [cap(1), cap(2)] });
    await add(b.id, { captureIds: [cap(2)], note: 'for B' });
    await api('PATCH', `/v1/cases/${a.id}/captures/${cap(2)}`, { note: 'for A' });
    expect((await read(a.id)).captures[1]).toMatchObject({ itemNo: 2, note: 'for A' });
    expect((await read(b.id)).captures[0]).toMatchObject({ itemNo: 1, note: 'for B' });
  });
});

describe('POST /v1/cases/{caseId}/captures by ID', () => {
  it('skips duplicates, and names unknown and foreign IDs alike', async () => {
    await seedMany(3);
    await seedCapture(env.DB, cap(77), { tenantId: OTHER });
    const { id } = await makeCase();
    await add(id, { captureIds: [cap(1)] });
    const res = await add(id, { captureIds: [cap(2), cap(1), cap(2), cap(77), cap(99), cap(3)] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      added: 2, alreadyInCase: 1, notFound: [cap(77), cap(99)],
      counts: { captures: 3, complete: 0, pending: 3, failed: 0, quarantined: 0, fileRecords: 0 },
    });
    expect(await itemsOf(id)).toEqual([[1, cap(1)], [2, cap(2)], [3, cap(3)]]);
  });

  it('sets the note of one capture, and replaces it when the capture is in the case', async () => {
    await seedMany(1);
    const { id } = await makeCase();
    await add(id, { captureIds: [cap(1)], note: 'first' });
    expect((await read(id)).captures[0].note).toBe('first');
    expect(await (await add(id, { captureIds: [cap(1)], note: 'second' })).json()).toMatchObject({ added: 0, alreadyInCase: 1 });
    expect((await read(id)).captures[0]).toMatchObject({ itemNo: 1, note: 'second' });
    await add(id, { captureIds: [cap(1)] });
    expect((await read(id)).captures[0].note).toBe('second');
  });

  it('refuses more than 500 captures without adding any', async () => {
    await seedMany(520);
    const { id } = await makeCase();
    await add(id, { captureIds: Array.from({ length: 490 }, (_, i) => cap(i + 1)) });
    const res = await add(id, { captureIds: Array.from({ length: 34 }, (_, i) => cap(i + 487)) });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      detail: 'A case can hold 500 captures and file records. This one has 490, and you asked to add 30. Nothing was added.',
      limitType: 'case_captures',
    });
    expect((await read(id)).counts.captures).toBe(490);
    expect((await add(id, { captureIds: Array.from({ length: 10 }, (_, i) => cap(i + 491)) })).status).toBe(200);
  });
});

describe('POST /v1/cases/{caseId}/captures by time', () => {
  const at = (h) => `2026-12-24T${String(h).padStart(2, '0')}:00:00.000Z`;

  beforeEach(async () => {
    const seed = (n, hour, url, tenantId = TENANT) => seedCapture(env.DB, cap(n), { tenantId, url, createdAt: at(hour) });
    await seed(1, 9, 'https://example.org/');
    await seed(3, 12, 'https://example.org/b');
    await seed(2, 10, 'https://example.org/a');
    await seed(4, 13, 'https://example.com/');
    await seed(5, 14, 'https://example.org/c');
    await seed(6, 12, 'https://example.org/foreign', OTHER);
    await env.DB.prepare("UPDATE captures SET host = CASE WHEN url LIKE '%.com%' THEN 'example.com' ELSE 'example.org' END").run();
  });

  it('takes captures from createdAfter on, before createdBefore, in the order of their time', async () => {
    const { id } = await makeCase();
    const res = await add(id, { createdAfter: at(10), createdBefore: at(14) });
    expect(await res.json()).toMatchObject({ added: 3, alreadyInCase: 0, notFound: [] });
    expect(await itemsOf(id)).toEqual([[1, cap(2)], [2, cap(3)], [3, cap(4)]]);
    expect(await (await add(id, { createdAfter: at(9) })).json()).toMatchObject({ added: 2, alreadyInCase: 3 });
  });

  it('takes one host when asked to, and reads a time with an offset', async () => {
    const { id } = await makeCase();
    expect(await (await add(id, { createdAfter: '2026-12-24T11:00:00+01:00', host: 'Example.COM' })).json()).toMatchObject({ added: 1 });
    expect(await itemsOf(id)).toEqual([[1, cap(4)]]);
  });

  it('refuses more than 500 captures without adding any', async () => {
    await seedMany(501, { from: 1000, createdAt: at(20) });
    const { id } = await makeCase();
    const res = await add(id, { createdAfter: at(20) });
    expect(res.status).toBe(409);
    expect((await res.json()).detail).toBe('A case can hold 500 captures and file records. This one has 0, and you asked to add 501. Nothing was added.');
    expect((await read(id)).counts.captures).toBe(0);
  });
});

describe('what a request may not do', () => {
  it('answers 404 for another account\'s case exactly as for an unknown one, on every route', async () => {
    await seedCapture(env.DB, cap(1), { tenantId: TENANT });
    await seedCapture(env.DB, cap(2), { tenantId: OTHER });
    const { id } = await makeCase({ name: 'Secret name' });
    await add(id, { captureIds: [cap(1)] });
    const calls = (caseId) => [
      ['GET', `/v1/cases/${caseId}`],
      ['PATCH', `/v1/cases/${caseId}`, { name: 'x' }],
      ['DELETE', `/v1/cases/${caseId}`],
      ['POST', `/v1/cases/${caseId}/captures`, { captureIds: [cap(2)] }],
      ['POST', `/v1/cases/${caseId}/captures`, { createdAfter: '2020-01-01T00:00:00Z' }],
      ['PATCH', `/v1/cases/${caseId}/captures/${cap(1)}`, { note: 'x' }],
      ['DELETE', `/v1/cases/${caseId}/captures/${cap(1)}`],
    ];
    for (const [i, [method, path, body]] of calls(id).entries()) {
      const foreign = await api(method, path, body, TEST_TENANT_KEY_B);
      const unknown = await api(method, calls(UNKNOWN)[i][1], body, TEST_TENANT_KEY_B);
      expect([method, path, foreign.status]).toEqual([method, path, 404]);
      const text = await foreign.text();
      expect(text).toBe(await unknown.text());
      expect(JSON.parse(text).detail).toBe('Case not found');
    }
    expect(await read(id)).toMatchObject({ name: 'Secret name', counts: { captures: 1 }, captures: [{ note: '' }] });
    expect((await (await api('GET', '/v1/cases', undefined, TEST_TENANT_KEY_B)).json()).data).toEqual([]);
  });

  it('needs a key, and the capture scope to change anything', async () => {
    const { id } = await makeCase();
    const writes = [
      ['POST', '/v1/cases', { name: 'x' }],
      ['PATCH', `/v1/cases/${id}`, { name: 'x' }],
      ['DELETE', `/v1/cases/${id}`],
      ['POST', `/v1/cases/${id}/captures`, { captureIds: [cap(1)] }],
      ['PATCH', `/v1/cases/${id}/captures/${cap(1)}`, { note: 'x' }],
      ['DELETE', `/v1/cases/${id}/captures/${cap(1)}`],
    ];
    for (const [method, path, body] of writes) expect((await api(method, path, body, READ_KEY)).status).toBe(403);
    for (const [method, path, body] of [...writes, ['GET', '/v1/cases'], ['GET', `/v1/cases/${id}`]]) {
      expect((await api(method, path, body, null)).status).toBe(401);
    }
    expect((await api('GET', '/v1/cases', undefined, READ_KEY)).status).toBe(200);
    expect((await api('GET', `/v1/cases/${id}`, undefined, READ_KEY)).status).toBe(200);
  });

  it('says what is wrong with a body', async () => {
    await seedMany(2);
    const { id } = await makeCase();
    await add(id, { captureIds: [cap(1)] });
    const item = `/v1/cases/${id}/captures/${cap(1)}`;
    const captures = `/v1/cases/${id}/captures`;
    const oneLine = "Field 'name' must be one line of 1 to 120 characters";
    const cases = [
      ['POST', '/v1/cases', {}, "Field 'name' is required"],
      ['POST', '/v1/cases', { name: '   ' }, "Field 'name' is required"],
      ['POST', '/v1/cases', { name: 5 }, oneLine],
      ['POST', '/v1/cases', { name: 'x'.repeat(121) }, oneLine],
      ['POST', '/v1/cases', { name: 'two\nlines' }, oneLine],
      ['POST', '/v1/cases', { name: 'two\u2028lines' }, oneLine],
      ['POST', '/v1/cases', { name: 'x', description: 'y'.repeat(2001) }, "Field 'description' can have up to 2000 characters"],
      ['POST', '/v1/cases', { name: 'x', description: 1 }, "Field 'description' must be a string"],
      ['POST', '/v1/cases', { name: 'x', tags: [] }, "Unknown field 'tags'. Allowed: name, description."],
      ['POST', '/v1/cases', [], 'The body must be a JSON object'],
      ['POST', '/v1/cases', '{', 'The body must be JSON'],
      ['PATCH', `/v1/cases/${id}`, { name: '' }, "Field 'name' is required"],
      ['PATCH', `/v1/cases/${id}`, {}, 'Provide at least one field to change: name, description'],
      ['PATCH', item, {}, "Field 'note' is required"],
      ['PATCH', item, { note: null }, "Field 'note' must be a string"],
      ['PATCH', item, { note: 'x'.repeat(2001) }, "Field 'note' can have up to 2000 characters"],
      ['POST', captures, {}, "Give either 'captureIds', or 'createdAfter' or 'host'"],
      ['POST', captures, { captureIds: [cap(1)], createdAfter: '2026-12-24T00:00:00Z' }, "Give either 'captureIds', or 'createdAfter' or 'host'"],
      ['POST', captures, { captureIds: [cap(1)], host: 'example.com' }, "Give either 'captureIds', or 'createdAfter' or 'host'"],
      ['POST', captures, { captureIds: [] }, "Field 'captureIds' must list 1 to 500 capture IDs"],
      ['POST', captures, { captureIds: ['cap_x'] }, "Field 'captureIds' must list 1 to 500 capture IDs"],
      ['POST', captures, { captureIds: Array.from({ length: 501 }, (_, i) => cap(i)) }, "Field 'captureIds' must list 1 to 500 capture IDs"],
      ['POST', captures, { captureIds: [cap(1), cap(2)], note: 'x' }, "Field 'note' needs exactly one capture ID"],
      ['POST', captures, { createdAfter: '2026-12-24T00:00:00Z', note: 'x' }, "Field 'note' needs exactly one capture ID"],
      ['POST', captures, { createdAfter: 'yesterday' }, "Field 'createdAfter' must be an ISO 8601 time"],
      ['POST', captures, { createdAfter: '2026-12-24T00:00:00Z', createdBefore: 7 }, "Field 'createdBefore' must be an ISO 8601 time"],
      ['POST', captures, { createdAfter: '2026-12-24T00:00:00Z', createdBefore: '2026-12-23T00:00:00Z' }, "Field 'createdBefore' must be later than 'createdAfter'"],
      ['POST', captures, { createdAfter: '2026-12-24T00:00:00Z', host: 'https://example.com/' }, "Field 'host' must be a host name with an optional port, such as 'example.com'"],
    ];
    for (const [method, path, body, detail] of cases) {
      const res = await api(method, path, body);
      expect([JSON.stringify(body).slice(0, 80), res.status, (await res.json()).detail]).toEqual([JSON.stringify(body).slice(0, 80), 400, detail]);
    }
    expect((await read(id)).captures).toHaveLength(1);
  });

  it('counts characters, not bytes, and keeps any script', async () => {
    const name = 'Ж'.repeat(119) + '😀';
    expect((await makeCase({ name })).name).toBe(name);
  });

  it('refuses a body over 64 KB', async () => {
    const res = await api('POST', '/v1/cases', { name: 'x', description: 'y'.repeat(65 * 1024) });
    expect(res.status).toBe(413);
    expect((await res.json()).detail).toBe('Request body is too large');
  });

  it('refuses the case after the 200th', async () => {
    await env.DB.prepare(
      `INSERT INTO cases (id, tenant_id, name, created_at, updated_at)
       WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200)
       SELECT 'case_' || printf('%032d', i), ?, 'Case ' || i, '2026-12-24T00:00:00.000Z', '2026-12-24T00:00:00.000Z' FROM n`,
    ).bind(TENANT).run();
    const res = await api('POST', '/v1/cases', { name: 'One more' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      detail: 'Your account can keep 200 cases. Delete one with DELETE /v1/cases/{caseId}, then try again.', limitType: 'cases',
    });
    expect((await api('POST', '/v1/cases', { name: 'Another account' }, TEST_TENANT_KEY_B)).status).toBe(201);
  });

  it('answers 404 for a capture that is not in the case', async () => {
    await seedMany(1);
    const { id } = await makeCase();
    for (const res of [
      await api('PATCH', `/v1/cases/${id}/captures/${cap(1)}`, { note: 'x' }),
      await api('DELETE', `/v1/cases/${id}/captures/${cap(1)}`),
    ]) {
      expect(res.status).toBe(404);
      expect((await res.json()).detail).toBe('Capture not in this case');
    }
  });
});

describe('updatedAt', () => {
  it('changes with the case, its captures and its notes', async () => {
    await seedMany(1);
    const { id } = await makeCase();
    const long = '2026-01-01T00:00:00.000Z';
    for (const change of [
      () => add(id, { captureIds: [cap(1)] }),
      () => api('PATCH', `/v1/cases/${id}/captures/${cap(1)}`, { note: 'x' }),
      () => api('PATCH', `/v1/cases/${id}`, { name: 'y' }),
      () => api('DELETE', `/v1/cases/${id}/captures/${cap(1)}`),
    ]) {
      await env.DB.prepare('UPDATE cases SET updated_at = ?').bind(long).run();
      await change();
      expect((await read(id)).updatedAt > long).toBe(true);
    }
  });
});

describe('the public record of a capture', () => {
  it('never says which case the capture is in', async () => {
    await seedCapture(env.DB, cap(1), {
      tenantId: TENANT, status: 'complete', completedAt: '2026-12-24T10:00:48.000Z', artifacts: { html: 'h', screenshot: 's' },
      wacz: { key: 'k', bundleHash: 'sha256:x', size: 1 },
    });
    const { id } = await makeCase({ name: 'Operation Nightfall', description: 'Only for us' });
    await add(id, { captureIds: [cap(1)], note: 'Note for us' });
    for (const key of [null, TEST_TENANT_KEY]) {
      for (const path of [`/v1/captures/${cap(1)}`, `/v1/captures/${cap(1)}/status`, `/v1/verify/${cap(1)}`]) {
        const res = await api('GET', path, undefined, key);
        expect(await res.text()).not.toMatch(/case_|caseId|Nightfall|for us/);
      }
    }
  });
});

describe('when WRL deletes captures or accounts', () => {
  const admin = (method, path) => SELF.fetch(`https://worker.test${path}`, {
    method, headers: { Authorization: `Bearer ${TEST_ADMIN_KEY}`, 'CF-Connecting-IP': '192.0.2.90' },
  });

  it('a purged quarantined capture leaves a gap in the numbers', async () => {
    await seedMany(3);
    const { id } = await makeCase();
    await add(id, { captureIds: [cap(1), cap(2), cap(3)] });
    await env.DB.prepare("UPDATE captures SET status = 'complete', quarantined = 1, quarantined_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(cap(2)).run();
    expect(await purgeQuarantinedCaptures(env)).toMatchObject({ purged: 1, failed: 0 });
    expect(await itemsOf(id)).toEqual([[1, cap(1)], [3, cap(3)]]);
  });

  it('purging the captures of an account keeps its cases, and the numbers go on', async () => {
    await seedMany(2);
    const { id } = await makeCase();
    await add(id, { captureIds: [cap(1), cap(2)] });
    expect(await (await admin('DELETE', `/v1/admin/tenants/${TENANT}/captures?confirm=${TENANT}`)).json()).toMatchObject({ deleted: { captures: 2 } });
    expect((await read(id)).captures).toEqual([]);
    await seedMany(1, { from: 9 });
    await add(id, { captureIds: [cap(9)] });
    expect(await itemsOf(id)).toEqual([[3, cap(9)]]);
  });

  it('the account purge removes its cases and nobody else\'s', async () => {
    await seedMany(1);
    const { id } = await makeCase();
    await add(id, { captureIds: [cap(1)], note: 'gone' });
    const kept = await makeCase({ name: 'Kept' }, TEST_TENANT_KEY_B);
    await env.DB.prepare('UPDATE tenants SET deletion_requested_at = ? WHERE id = ?')
      .bind(new Date(Date.now() - 31 * DAY_MS).toISOString(), TENANT).run();
    expect((await admin('DELETE', `/v1/admin/tenants/${TENANT}?confirm=${TENANT}`)).status).toBe(200);
    const { results } = await env.DB.prepare('SELECT id FROM cases').all();
    expect(results.map((r) => r.id)).toEqual([kept.id]);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM case_items').first()).n).toBe(0);
  });
});
