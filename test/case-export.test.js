// tva
// The download of a case (phase 0303): the original bundles in ZIP files of up
// to 500 MB, streamed from R2 with an exact length.
import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { unzipSync } from 'fflate';
import { TEST_TENANT_KEY, TEST_TENANT_KEY_B, cleanDb, seedApiKey, seedCapture } from './fixtures.js';
import { fetchMock } from './fetch-mock.js';
import { handleCaseExport } from '../src/cases.js';
import { MAX_PART_BYTES, exportParts } from '../src/case-export.js';

const TENANT = 'gh-1001';
const READ_KEY = 'wrl_live_' + 'r'.repeat(43);
const ORIGIN = 'https://worker.test';
const LOGS = 'https://logs.test/';
const NONE = 'case_' + '0'.repeat(32);
const cap = (n) => 'cap_' + String(n).padStart(32, '0');
const hash = (c) => 'sha256:' + String(c).padStart(64, '0');
const text = (bytes) => new TextDecoder().decode(bytes);
const waczKey = (n) => `captures/${hash(n)}.wacz`;

/** The bytes the test stores as the bundle of capture n. */
const bundle = (n, size = 1000 + n) => Uint8Array.from({ length: size }, (_, i) => (i * 7 + n) % 256);
const complete = (n, over = {}) => ({
  status: 'complete', createdAt: '2026-12-23T09:01:02.120Z', completedAt: '2026-12-23T09:01:38.544Z',
  wacz: { key: waczKey(n), bundleHash: hash('b' + n), size: 1000 + n, keyId: 'ab487612', timestampStatus: 'present' }, ...over,
});

let logs = [];

const call = (path, { method = 'GET', key = TEST_TENANT_KEY, body } = {}) => SELF.fetch(ORIGIN + path, {
  method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
});

async function makeCase(captures, name = 'Northwind Ltd') {
  const { id } = await (await call('/v1/cases', { method: 'POST', body: { name } })).json();
  for (const [i, { quarantined, ...over }] of captures.entries()) {
    const n = i + 1;
    await seedCapture(env.DB, cap(n), { tenantId: TENANT, url: `https://Example.com/page-${n}`, ...over });
    if (over.wacz) await env.BUCKET.put(over.wacz.key, bundle(n));
    if (quarantined) await env.DB.prepare('UPDATE captures SET quarantined = 1 WHERE id = ?').bind(cap(n)).run();
    await call(`/v1/cases/${id}/captures`, { method: 'POST', body: { captureIds: [cap(n)], note: `=Private words ${n}` } });
  }
  return id;
}

/** Calls the handler itself, to see its logs and to stand in for R2. */
function start(caseId, query, vars = {}) {
  const ctx = createExecutionContext();
  const request = new Request(`${ORIGIN}/v1/cases/${caseId}/export?${query}`, { headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` } });
  const response = handleCaseExport(request, { ...env, CORALOGIX_ENDPOINT: LOGS, CORALOGIX_SEND_KEY: 'k', ...vars }, ctx, [null, caseId]);
  return { response, done: () => waitOnExecutionContext(ctx) };
}

const event = (name) => logs.flatMap((body) => JSON.parse(body)).map((entry) => entry.text).filter((entry) => entry.includes(name));

beforeEach(async () => {
  await cleanDb(env.DB);
  for (const { key } of (await env.BUCKET.list()).objects) await env.BUCKET.delete(key);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: TENANT });
  await seedApiKey(env.DB, READ_KEY, { tenantId: TENANT, scopes: ['read'] });
  await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: 'gh-2002' });
  logs = [];
  fetchMock.deactivate();
  fetchMock.activate();
  fetchMock.disableNetConnect();
  fetchMock.get(new URL(LOGS).origin).intercept({ path: '/', method: 'POST' })
    .reply(200, ({ body }) => { logs.push(body); return '{}'; }).persist();
});
afterEach(() => fetchMock.deactivate());

describe('the parts of a case', () => {
  const item = (itemNo, size) => ({
    itemNo, captureId: cap(itemNo), url: `https://example.com/${itemNo}`, completedAt: '2026-12-23T09:01:38.544Z',
    ...(size ? { status: 'complete', wacz: { key: waczKey(itemNo), bundleHash: hash('b'), size } } : { status: 'failed' }),
  });

  it('splits 106 bundles of 14 MB into 4 parts of up to 500 MB, each item in one of them', () => {
    const items = Array.from({ length: 106 }, (_, i) => item(i + 1, 14e6));
    const parts = exportParts(items, ORIGIN);
    expect(parts).toHaveLength(4);
    expect(MAX_PART_BYTES).toBe(500_000_000);
    for (const part of parts) expect(part.bytes).toBeLessThanOrEqual(500_000_000);
    expect(parts[0]).toMatchObject({ from: 1, to: 35, captures: 35 });
    expect(parts.slice(1).map((part, i) => part.from - parts[i].to)).toEqual([1, 1, 1]);
    expect(parts.at(-1).to).toBe(106);
    expect(parts.reduce((sum, part) => sum + part.captures, 0)).toBe(106);
  });

  it('counts only bundles as captures, and starts at the first number there is', () => {
    expect(exportParts([item(3), item(4, 1e6), item(9, 1e6), item(12)], ORIGIN)).toEqual([
      { from: 3, to: 12, captures: 2, fileRecords: 0, bytes: expect.any(Number) },
    ]);
  });

  it('has none without a bundle', () => {
    expect(exportParts([], ORIGIN)).toEqual([]);
    expect(exportParts([item(1), { ...item(2, 5), status: 'quarantined' }], ORIGIN)).toEqual([]);
  });
});

describe('GET /v1/cases/{caseId}/export', () => {
  it('sends the bundles as WRL stored them, with the length the case lists', async () => {
    const id = await makeCase([
      complete(1, {
        captureSettings: { browserLocation: { colo: 'DFW', country: 'US' } },
        render: { httpStatus: 403, finalUrl: 'https://example.com/%D0%B0', title: '=HYPERLINK("https://bad.test")', loginWall: 'form' },
      }),
      { status: 'failed', failedAt: '2026-12-23T09:02:00.000Z', error: 'The site refused the connection.', url: 'https://shop.test/a,b' },
      complete(3),
      complete(4, { quarantined: true }),
    ]);
    const record = await (await call(`/v1/cases/${id}`)).json();
    expect(record.export).toEqual({
      bytes: 1001 + 1003,
      parts: [{ from: 1, to: 4, captures: 2, fileRecords: 0, bytes: expect.any(Number), url: `${ORIGIN}/v1/cases/${id}/export?from=1&to=4` }],
    });

    const res = await call(record.export.parts[0].url.slice(ORIGIN.length), { key: READ_KEY });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/zip');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="wrl-case-northwind-ltd-items-1-to-4.zip"');
    expect(res.headers.get('Content-Length')).toBe(String(record.export.parts[0].bytes));

    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes.byteLength).toBe(record.export.parts[0].bytes);
    const files = unzipSync(bytes);
    const names = [`captures/001-example.com-${cap(1)}.wacz`, `captures/003-example.com-${cap(3)}.wacz`];
    expect(Object.keys(files)).toEqual(['captures.csv', 'README.txt', ...names]);
    expect(files[names[0]]).toEqual(bundle(1));
    expect(files[names[1]]).toEqual(bundle(3));
    expect(text(files['captures.csv'])).toBe([
      'item,capture_id,status,url,captured_at,bundle_hash,wacz_sha256,file,title,final_url,http_status,warnings,captured_from,verify_url',
      `1,${cap(1)},complete,https://Example.com/page-1,2026-12-23T09:01:38.544Z,${hash('b1')},${hash(1)},${names[0]},"'=HYPERLINK(""https://bad.test"")",https://example.com/%D0%B0,403,HTTP 403; Login asked for,"DFW, US (Cloudflare data center)",${ORIGIN}/v1/verify/${cap(1)}`,
      `2,${cap(2)},failed,"https://shop.test/a,b",,,,,,,,,,`,
      `3,${cap(3)},complete,https://Example.com/page-3,2026-12-23T09:01:38.544Z,${hash('b3')},${hash(3)},${names[1]},,,,,,${ORIGIN}/v1/verify/${cap(3)}`,
      `4,${cap(4)},quarantined,https://Example.com/page-4,2026-12-23T09:01:38.544Z,,,,,,,,,`,
      '',
    ].join('\r\n'));
    expect(text(files['README.txt'])).toContain(`npx @w-r-l/verify@latest FILE.wacz --origin ${ORIGIN}`);
    expect(text(files['README.txt'])).toContain(`npx @w-r-l/verify@latest REPORT.zip --origin ${ORIGIN} --captures FOLDER`);
    expect(text(files['README.txt'])).toContain(`${ORIGIN}/.well-known/signing-key\n`);
    expect(text(files['README.txt'])).toContain('wrl-verify FILE.wacz --key-file wrl-key.txt');
    expect(text(bytes)).not.toContain('Private words');
  });

  it('sends a part of a case', async () => {
    const id = await makeCase([complete(1), complete(2), complete(3)]);
    const res = await call(`/v1/cases/${id}/export?from=2&to=3`);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(Object.keys(files).filter((name) => name.startsWith('captures/'))).toHaveLength(2);
    expect(text(files['captures.csv'])).not.toContain(cap(1));
  });

  it('keeps long and foreign host names out of the file names', async () => {
    const id = await makeCase([complete(1, { url: `https://${'long-label.'.repeat(8)}example/` }), complete(2, { url: 'https://例え.テスト:8443/x' })]);
    const files = unzipSync(new Uint8Array(await (await call(`/v1/cases/${id}/export?from=1&to=2`)).arrayBuffer()));
    const names = Object.keys(files).slice(2);
    for (const name of names) expect(name).toMatch(/^captures\/\d{3}-[a-z0-9.-]{1,60}-cap_[a-f0-9]{32}\.wacz$/);
  });

  it('logs a download without the name of the case', async () => {
    const id = await makeCase([complete(1), complete(2)]);
    const { response, done } = start(id, 'from=1&to=2');
    const { byteLength } = await (await response).arrayBuffer();
    await done();
    const [entry] = event('case.exported');
    expect(JSON.parse(entry)).toMatchObject({ caseId: id, from: 1, to: 2, captures: 2, bytes: byteLength });
    expect(entry).not.toMatch(/Northwind|example\.com|Private/i);
  });

  it('breaks off when a bundle is missing', async () => {
    const id = await makeCase([complete(1), complete(2), complete(3)]);
    await env.BUCKET.delete(waczKey(2));
    const { response, done } = start(id, 'from=1&to=3');
    const res = await response;
    expect(res.status).toBe(200);
    await expect(res.arrayBuffer()).rejects.toThrow();
    await done();
    const [entry] = event('case.export_fail');
    expect(entry).toContain(cap(2));
    expect(entry).toContain('missing');
    expect(event('case.exported')).toEqual([]);
  });

  it('breaks off when a bundle has another size than it was signed with', async () => {
    const id = await makeCase([complete(1), complete(2)]);
    await env.BUCKET.put(waczKey(2), bundle(2, 10));
    const { response, done } = start(id, 'from=1&to=2');
    await expect((await response).arrayBuffer()).rejects.toThrow();
    await done();
    expect(event('case.export_fail')[0]).toContain(cap(2));
  });

  it('stops reading when the client goes away', async () => {
    const id = await makeCase([complete(1), complete(2), complete(3)]);
    const read = [];
    const BUCKET = { get: (key) => { read.push(key); return env.BUCKET.get(key); } };
    const { response, done } = start(id, 'from=1&to=3', { BUCKET });
    const reader = (await response).body.getReader();
    await reader.read();
    await reader.cancel();
    await done();
    expect(read.length).toBeLessThan(3);
    expect(event('case.export_stopped')).toHaveLength(1);
    expect(event('case.export_fail')).toEqual([]);
  });

  it.each(['', 'from=1', 'to=2', 'from=2&to=1', 'from=0&to=0', 'from=7&to=9', 'from=a&to=b', 'from=1.5&to=2', 'from=-1&to=2'])('refuses the range "%s"', async (query) => {
    const id = await makeCase([complete(1), complete(2)]);
    const res = await call(`/v1/cases/${id}/export?${query}`);
    expect(res.status).toBe(400);
    expect((await res.json()).detail).toBe("Query parameters 'from' and 'to' must be item numbers of one part. GET /v1/cases/{caseId} lists the parts.");
  });

  it('refuses a range over 500 MB', async () => {
    const id = await makeCase([]);
    for (const n of [1, 2]) {
      await seedCapture(env.DB, cap(n), { tenantId: TENANT, url: 'https://example.com/', ...complete(n, { wacz: { ...complete(n).wacz, size: 3e8 } }) });
    }
    await call(`/v1/cases/${id}/captures`, { method: 'POST', body: { captureIds: [cap(1), cap(2)] } });
    expect((await (await call(`/v1/cases/${id}`)).json()).export.parts).toHaveLength(2);
    expect((await call(`/v1/cases/${id}/export?from=1&to=2`)).status).toBe(400);
  });

  it('has nothing to send without a finished capture', async () => {
    const id = await makeCase([{ status: 'pending' }]);
    expect((await (await call(`/v1/cases/${id}`)).json()).export).toEqual({ bytes: 0, parts: [] });
    const res = await call(`/v1/cases/${id}/export?from=1&to=1`);
    expect(res.status).toBe(409);
    expect((await res.json()).detail).toBe('This case has no finished captures.');
  });

  it("answers another account's case like an unknown one", async () => {
    const id = await makeCase([complete(1)]);
    const foreign = await call(`/v1/cases/${id}/export?from=1&to=1`, { key: TEST_TENANT_KEY_B });
    const unknown = await call(`/v1/cases/${NONE}/export?from=1&to=1`, { key: TEST_TENANT_KEY_B });
    expect([foreign.status, unknown.status]).toEqual([404, 404]);
    const [a, b] = [await foreign.json(), await unknown.json()];
    expect(a.detail).toBe('Case not found');
    expect(a).toEqual(b);
    expect((await SELF.fetch(`${ORIGIN}/v1/cases/${id}/export?from=1&to=1`)).status).toBe(401);
  });
});
