// tva
// "Download everything" (phase 0356): the list of all captures as CSV and JSON,
// and all signed files in ZIP files of up to 500 captures and 500 MB.
import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { unzipSync } from 'fflate';
import { TEST_TENANT_KEY, cleanDb, createTestSession, seedApiKey, seedCapture } from './fixtures.js';
import { insertFileRecord } from '../src/db.js';

const TENANT = 'gh-99001';
const OTHER = 'gh-2002';
const ORIGIN = 'https://worker.test';
const cap = (n) => 'cap_' + String(n).padStart(32, '0');
const hash = (c) => 'sha256:' + String(c).padStart(64, '0');
const waczKey = (n) => `captures/${hash(n)}.wacz`;
const minute = (n) => new Date(Date.UTC(2026, 11, 1, 9, n)).toISOString();
const text = (bytes) => new TextDecoder().decode(bytes);

let cookie;
let otherCookie;

const get = (path, session = cookie) => SELF.fetch(path.startsWith('http') ? path : ORIGIN + path, { headers: { Cookie: session } });
const plan = async () => (await get('/v1/account/export')).json();
const bundle = (n) => Uint8Array.from({ length: 1000 + n }, (_, i) => (i * 7 + n) % 256);

/** Capture n of the account, n minutes after 9:00. */
async function capture(n, { size = 1000 + n, tenantId = TENANT, store = true, ...over } = {}) {
  await seedCapture(env.DB, cap(n), {
    tenantId, status: 'complete', url: `https://shop.example.com/${n}`, createdAt: minute(n), completedAt: minute(n),
    wacz: { key: waczKey(n), bundleHash: hash('b' + n), size, keyId: 'ab487612', timestampStatus: 'present' }, ...over,
  });
  if (store) await env.BUCKET.put(waczKey(n), bundle(n));
}

const datapackage = JSON.stringify({
  wrlRecord: { version: 1, kind: 'file-hashes', tool: 'other' }, resources: [{ name: 'file-1', path: 'original/file-1.pdf', bytes: 12, hash: hash('f') }],
});
const record = (n) => insertFileRecord(env.DB, {
  id: 'rec_' + String(n).padStart(32, '0'), tenant_id: TENANT, created_at: minute(n), tool: 'other', note: `Private note ${n}`, file_count: 1, total_bytes: 12,
  bundle_hash: hash('c' + n), key_id: 'ab487612', timestamp_status: 'present', qualified_timestamp_status: 'skipped', datapackage, digest: '{"signedData":{}}',
});

beforeEach(async () => {
  await cleanDb(env.DB);
  for (const { key } of (await env.BUCKET.list()).objects) await env.BUCKET.delete(key);
  ({ cookie } = await createTestSession(env.DB, env, { githubId: 99001 }));
  ({ cookie: otherCookie } = await createTestSession(env.DB, env, { githubId: 2002, tenantId: OTHER }));
  await env.DB.prepare("UPDATE github_users SET tos_accepted_at = '2026-12-01T00:00:00Z'").run();
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: TENANT });
});

describe('GET /v1/account/export', () => {
  it('needs a session', async () => {
    for (const path of ['', '/list.csv', '/list.json', `/bundles?from=${cap(1)}&to=${cap(1)}&first=1`]) {
      expect((await SELF.fetch(`${ORIGIN}/v1/account/export${path}`)).status, path).toBe(401);
      const withKey = await SELF.fetch(`${ORIGIN}/v1/account/export${path}`, { headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` } });
      expect(withKey.status, path).toBe(401);
    }
  });

  it('has no parts for an account without signed files', async () => {
    await seedCapture(env.DB, cap(1), { tenantId: TENANT, status: 'failed', error: 'No answer.' });
    expect(await plan()).toEqual({ captures: 1, fileRecords: 0, bytes: 0, parts: [] });
  });

  it('puts up to 500 captures and 500 MB into one part, oldest first, every capture in one of them', async () => {
    for (let n = 1; n <= 5; n++) await capture(n, { size: 200_000_000, store: false });
    const { captures, bytes, parts } = await plan();
    expect(captures).toBe(5);
    expect(bytes).toBe(1_000_000_000);
    expect(parts.map((part) => part.captures)).toEqual([2, 2, 1]);
    expect(parts.map(({ firstAt, lastAt }) => [firstAt, lastAt])).toEqual([[minute(1), minute(2)], [minute(3), minute(4)], [minute(5), minute(5)]]);
    expect(parts[1].url).toBe(`${ORIGIN}/v1/account/export/bundles?from=${cap(3)}&to=${cap(4)}&first=3`);
    for (const part of parts) expect(part.bytes).toBeLessThanOrEqual(500_000_000);
  });

  it('reads more captures than fit in one page of the database, also those of the same millisecond', async () => {
    const rows = Array.from({ length: 1003 }, (_, i) => env.DB.prepare(
      "INSERT INTO captures (id, tenant_id, url, ip, status, created_at, completed_at, wacz) VALUES (?, ?, 'https://example.com/', '1.2.3.4', 'complete', ?, ?, ?)",
    ).bind(cap(i + 1), TENANT, minute(1), minute(1), JSON.stringify({ key: waczKey(i), bundleHash: hash('b'), size: 10 })));
    await env.DB.batch(rows);
    const { captures, parts } = await plan();
    expect(captures).toBe(1003);
    expect(parts.map((part) => part.captures)).toEqual([500, 500, 3]);
    const list = await (await get('/v1/account/export/list.json')).json();
    expect(new Set(list.captures.map(({ id }) => id)).size).toBe(1003);
    expect((await (await get('/v1/account/export/list.csv')).text()).trim().split('\r\n')).toHaveLength(1004);
  });
});

describe('GET /v1/account/export/list.csv and list.json', () => {
  beforeEach(async () => {
    await capture(1, {
      render: { httpStatus: 403, finalUrl: 'https://shop.example.com/1/', title: '=HYPERLINK("https://bad.test")', loginWall: 'form' },
      captureSettings: { browserLocation: { colo: 'DFW', country: 'US' } },
    });
    await seedCapture(env.DB, cap(2), { tenantId: TENANT, status: 'failed', url: 'https://shop.test/a,b', createdAt: minute(2), failedAt: minute(3), error: 'The site refused the connection.' });
    await capture(9, { tenantId: OTHER });
    await env.DB.batch([
      env.DB.prepare("INSERT INTO cases (id, tenant_id, name, description, next_item_no, created_at, updated_at) VALUES (?, ?, '=Northwind', 'Copied pages', 2, ?, ?)").bind('case_' + '1'.repeat(32), TENANT, minute(4), minute(4)),
      env.DB.prepare("INSERT INTO case_items (case_id, capture_id, item_no, note, added_at) VALUES (?, ?, 1, 'See the price', ?)").bind('case_' + '1'.repeat(32), cap(1), minute(4)),
    ]);
    await record(5);
  });

  it('has a line for each capture, safe for a spreadsheet, and none of another account', async () => {
    const res = await get('/v1/account/export/list.csv');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment; filename="wrl-captures-\d{4}-\d\d-\d\d\.csv"$/);
    expect((await res.text()).split('\r\n')).toEqual([
      'item,capture_id,status,url,created_at,captured_at,failed_at,error,bundle_hash,wacz_sha256,wacz_bytes,title,final_url,http_status,warnings,captured_from,verify_url,wacz_url,cases',
      `1,${cap(1)},complete,https://shop.example.com/1,${minute(1)},${minute(1)},,,${hash('b1')},${hash(1)},1001,"'=HYPERLINK(""https://bad.test"")",https://shop.example.com/1/,403,HTTP 403; Login asked for,"Dallas, United States",${ORIGIN}/v1/verify/${cap(1)},${ORIGIN}/v1/captures/${cap(1)}/artifacts/wacz,'=Northwind`,
      `2,${cap(2)},failed,"https://shop.test/a,b",${minute(2)},,${minute(3)},The site refused the connection.,,,,,,,,,,,`,
      '',
    ]);
  });

  it('has the cases with their notes and the file records in the JSON', async () => {
    const res = await get('/v1/account/export/list.json');
    expect(res.headers.get('Content-Type')).toBe('application/json');
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment; filename="wrl-account-\d{4}-\d\d-\d\d\.json"$/);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['account', 'exportedAt', 'captures', 'cases', 'fileRecords']);
    expect(body.account).toBe('testuser');
    expect(body.captures.map(({ id }) => id)).toEqual([cap(1), cap(2)]);
    expect(body.captures[0]).toMatchObject({
      item: 1, status: 'complete', title: '=HYPERLINK("https://bad.test")', httpStatus: 403, warnings: ['HTTP 403', 'Login asked for'], waczBytes: 1001,
      cases: [{ id: 'case_' + '1'.repeat(32), name: '=Northwind', itemNo: 1, note: 'See the price' }],
    });
    expect(body.captures[1]).toMatchObject({ status: 'failed', error: 'The site refused the connection.', cases: [] });
    expect(body.cases).toEqual([{ id: 'case_' + '1'.repeat(32), name: '=Northwind', description: 'Copied pages', createdAt: minute(4), updatedAt: minute(4) }]);
    expect(body.fileRecords).toHaveLength(1);
    expect(body.fileRecords[0]).toMatchObject({ note: 'Private note 5' });
    expect(JSON.stringify(body)).not.toContain(cap(9));
  });
});

describe('GET /v1/account/export/bundles', () => {
  it('sends the files as WRL stored them, with the announced length', async () => {
    await capture(1);
    await seedCapture(env.DB, cap(2), { tenantId: TENANT, status: 'failed', createdAt: minute(2), error: 'No answer.' });
    await capture(3);
    const { parts } = await plan();
    expect(parts).toHaveLength(1);
    const res = await get(parts[0].url);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Length')).toBe(String(parts[0].bytes));
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="wrl-items-1-to-3.zip"');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes.byteLength).toBe(parts[0].bytes);
    const files = unzipSync(bytes);
    const names = [`captures/001-shop.example.com-${cap(1)}.wacz`, `captures/003-shop.example.com-${cap(3)}.wacz`];
    expect(Object.keys(files)).toEqual(['captures.csv', 'README.txt', ...names]);
    expect(files[names[1]]).toEqual(bundle(3));
    expect(text(files['captures.csv']).trim().split('\r\n')).toHaveLength(4);
    expect(text(files['README.txt'])).toMatch(/^The signed files of an account in Web Resource Ledger \(WRL\)\n/);
    expect(text(files['README.txt'])).not.toContain('case');
  });

  it('answers 404 for captures of another account, and when an end of the part was deleted', async () => {
    await capture(1);
    await capture(2);
    const [{ url }] = (await plan()).parts;
    expect((await get(url, otherCookie)).status).toBe(404);
    await env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(cap(2)).run();
    const res = await get(url);
    expect(res.status).toBe(404);
    expect((await res.json()).detail).toBe('This part is not there any more. Open Settings again for the parts there are now.');
  });

  it('answers 400 for a range that is no part', async () => {
    for (let n = 1; n <= 3; n++) await capture(n, { size: 200_000_000, store: false });
    for (const query of ['', `?from=${cap(1)}`, `?from=${cap(1)}&to=${cap(1)}&first=0`, `?from=${cap(1)}&to=${cap(3)}&first=1`]) {
      expect((await get(`/v1/account/export/bundles${query}`)).status, query).toBe(400);
    }
  });
});

describe('the own files of the account', () => {
  it('has their signature files in the last part', async () => {
    await capture(1);
    await record(1);
    await record(2);
    const { fileRecords, parts } = await plan();
    expect(fileRecords).toBe(2);
    expect(parts).toEqual([{
      from: 1, to: 3, captures: 1, fileRecords: 2, bytes: expect.any(Number), firstAt: minute(1), lastAt: minute(1),
      url: `${ORIGIN}/v1/account/export/bundles?from=${cap(1)}&to=${cap(1)}&first=1&files=1`,
    }]);
    const bytes = new Uint8Array(await (await get(parts[0].url)).arrayBuffer());
    expect(bytes.byteLength).toBe(parts[0].bytes);
    const entries = unzipSync(bytes);
    const names = [2, 3].map((no) => `files/00${no}-rec_${String(no - 1).padStart(32, '0')}.zip`);
    expect(Object.keys(entries)).toEqual(['captures.csv', 'owner-files.csv', 'README.txt', ...names, `captures/001-shop.example.com-${cap(1)}.wacz`]);
    expect(Object.keys(unzipSync(entries[names[0]]))).toEqual(['datapackage.json', 'datapackage-digest.json']);
  });

  it('has a part of its own without a capture, and answers 404 when there are none', async () => {
    const url = `${ORIGIN}/v1/account/export/bundles?files=1`;
    expect((await get(url)).status).toBe(404);
    await record(1);
    const { parts } = await plan();
    expect(parts).toEqual([{ from: 1, to: 1, captures: 0, fileRecords: 1, bytes: expect.any(Number), firstAt: null, lastAt: null, url }]);
    expect((await get(url)).headers.get('Content-Length')).toBe(String(parts[0].bytes));
    expect((await get(url, otherCookie)).status).toBe(404);
  });
});
