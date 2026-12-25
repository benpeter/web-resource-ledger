// tva
// The account's own files in a case (phase 0333): a file record is an item with
// a number and a note, marked everywhere as supplied by the owner of the case.
// It is no capture, and it leaves its account only through a case its owner shares.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { unzipSync } from 'fflate';
import worker from '../src/index.js';
import { handleCaseReport } from '../src/cases.js';
import { deleteTenantRows, insertFileRecord } from '../src/db.js';
import { TEST_TENANT_KEY as KEY, TEST_TENANT_KEY_B as KEY_B, cleanDb, seedApiKey, seedCapture } from './fixtures.js';
import { fetchMock } from './fetch-mock.js';
import { stubTsa } from './tsa-stub.js';

const TENANT = 'gh-1001';
const TENANT_B = 'gh-2002';
const READ_KEY = 'wrl_live_' + 'r'.repeat(43);
const ORIGIN = 'https://worker.test';
const LOGS = 'https://logs.test/';
const TSA = 'http://tsa.test/ts';
const NO_CASE = 'case_' + 'f'.repeat(32);
const cap = (n) => 'cap_' + String(n).padStart(32, '0');
const rec = (n) => 'rec_' + String(n).padStart(32, '0');
const hash = (n) => String(n).padStart(64, '0');
const text = (bytes) => new TextDecoder().decode(bytes);
const PAGE = 'https://x.com/NASA?a=1&b=<b>';
const NOTICE = 'File supplied by the owner of the case. WRL has not seen its content.';
const MADE = '2026-12-24T10:01:02.120Z';
const NO_COUNTS = { captures: 0, complete: 0, pending: 0, failed: 0, quarantined: 0, fileRecords: 0 };

let testEnv;
let logs;
let tests = 0;

async function api(method, path, body, { key = KEY, accept } = {}) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(ORIGIN + path, {
    method,
    headers: {
      'Content-Type': 'application/json', 'CF-Connecting-IP': `198.51.100.${tests}`,
      ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(accept ? { Accept: accept } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), testEnv, ctx);
  const bytes = new Uint8Array(await res.arrayBuffer());
  await waitOnExecutionContext(ctx);
  const isJson = (res.headers.get('Content-Type') ?? '').includes('json');
  return { status: res.status, headers: res.headers, bytes, body: isJson ? JSON.parse(text(bytes)) : text(bytes) };
}

async function tool(name, args, key = KEY) {
  const { body } = await api('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    { key, accept: 'application/json, text/event-stream' });
  return { error: Boolean(body.error || body.result.isError), text: body.error?.message ?? body.result.content[0].text };
}

/** A stored record, as createFileRecord writes it. */
async function seedRecord(n, { tenant = TENANT, what = 'webpage', page = { url: PAGE, seenAt: '2026-12-24T09:30:00.000Z', statedBy: 'account holder' }, files = 1, note = `Private ${n}` } = {}) {
  await insertFileRecord(env.DB, {
    id: rec(n), tenant_id: tenant, created_at: MADE, tool: what, note, file_count: files, total_bytes: 70 * files,
    bundle_hash: 'sha256:' + 'b'.repeat(64), key_id: 'ab487612', timestamp_status: 'present', qualified_timestamp_status: 'skipped',
    datapackage: JSON.stringify({
      wrlRecord: { version: 1, kind: 'file-hashes', id: rec(n), tool: what, ...(what === 'webpage' ? { page } : {}) },
      resources: Array.from({ length: files }, (_, i) => ({ name: `file-${i + 1}`, path: `original/file-${i + 1}.png`, hash: `sha256:${hash(i + 1)}`, bytes: 70 })),
    }),
    digest: '{"hash":"sha256:b"}',
  });
  return rec(n);
}
const makeCase = async (name = 'NASA on X', key = KEY) => (await api('POST', '/v1/cases', { name }, { key })).body.id;
const addFiles = (caseId, recordIds, more = {}, options) => api('POST', `/v1/cases/${caseId}/records`, { recordIds, ...more }, options);
const caseOf = async (id) => (await api('GET', `/v1/cases/${id}`)).body;
const complete = (n) => ({
  tenantId: TENANT, url: `https://example.com/${n}`, status: 'complete', createdAt: MADE, completedAt: MADE, renderQuality: 'full', render: { httpStatus: 200 },
  wacz: { key: `captures/sha256:${hash(n)}.wacz`, bundleHash: `sha256:${hash(9)}`, size: 4, keyId: 'ab487612', timestampStatus: 'present', qualifiedTimestampStatus: 'skipped' },
});
async function addCapture(caseId, n) {
  await seedCapture(env.DB, cap(n), complete(n));
  await env.BUCKET.put(complete(n).wacz.key, 'WACZ');
  await api('POST', `/v1/cases/${caseId}/captures`, { captureIds: [cap(n)] });
}

beforeEach(async () => {
  await cleanDb(env.DB);
  for (const { name } of (await env.KV.list({ prefix: 'rl:' })).keys) await env.KV.delete(name);
  await seedApiKey(env.DB, KEY, { tenantId: TENANT });
  await seedApiKey(env.DB, READ_KEY, { tenantId: TENANT, scopes: ['read'] });
  await seedApiKey(env.DB, KEY_B, { tenantId: TENANT_B });
  tests++;
  const limiterKey = `test-${tests}:`;
  testEnv = {
    ...env, TSA_URL: TSA, CORALOGIX_ENDPOINT: LOGS, CORALOGIX_SEND_KEY: 'k',
    CAPTURE_RATE_LIMITER: { limit: ({ key }) => env.CAPTURE_RATE_LIMITER.limit({ key: limiterKey + key }) },
  };
  logs = [];
  fetchMock.deactivate();
  fetchMock.activate();
  fetchMock.disableNetConnect();
  stubTsa(fetchMock, TSA);
  fetchMock.get(new URL(LOGS).origin).intercept({ path: '/', method: 'POST' }).reply(200, ({ body }) => { logs.push(body); return '{}'; }).persist();
});
afterEach(() => fetchMock.deactivate());

describe('POST /v1/cases/{caseId}/records', () => {
  it('adds file records as items of the case, numbered together with the captures', async () => {
    const id = await makeCase();
    await addCapture(id, 1);
    await seedRecord(1);
    await seedRecord(2, { what: 'whatsapp', files: 2 });
    const { status, headers, body } = await addFiles(id, [rec(1), rec(2), rec(1), rec(3)]);
    expect(status).toBe(200);
    expect(headers.get('Cache-Control')).toBe('private, no-store');
    expect(body).toEqual({ added: 2, alreadyInCase: 0, notFound: [rec(3)], counts: { ...NO_COUNTS, captures: 1, complete: 1, fileRecords: 2 } });
    await addCapture(id, 2);

    const record = await caseOf(id);
    expect(record.captures.map((c) => [c.itemNo, c.id])).toEqual([[1, cap(1)], [4, cap(2)]]);
    expect(record.counts).toMatchObject({ captures: 2, fileRecords: 2 });
    expect(record.fileRecords).toEqual([
      {
        itemNo: 2, note: '', addedAt: expect.any(String), id: rec(1), suppliedBy: 'case owner', tool: 'webpage', pageUrl: PAGE, seenAt: '2026-12-24T09:30:00.000Z',
        createdAt: MADE, files: [{ path: 'original/file-1.png', sha256: hash(1), bytes: 70 }], bundleHash: 'sha256:' + 'b'.repeat(64), keyId: 'ab487612',
        timestamps: { standard: true, qualified: false },
      },
      expect.objectContaining({ itemNo: 3, id: rec(2), tool: 'whatsapp', pageUrl: null, seenAt: null }),
    ]);
    expect((await api('GET', '/v1/cases')).body.data[0].counts).toEqual(record.counts);
  });

  it('keeps the number of a record that is there, and changes its note', async () => {
    const id = await makeCase();
    await seedRecord(1);
    await addFiles(id, [rec(1)], { note: 'Before the edit.' });
    const again = await addFiles(id, [rec(1)], { note: 'After the edit.' });
    expect(again.body).toMatchObject({ added: 0, alreadyInCase: 1 });
    expect((await caseOf(id)).fileRecords).toMatchObject([{ itemNo: 1, note: 'After the edit.' }]);
  });

  it.each([
    [{}, "Field 'recordIds' must list 1 to 500 file record IDs"],
    [{ recordIds: [] }, "Field 'recordIds' must list 1 to 500 file record IDs"],
    [{ recordIds: [cap(1)] }, "Field 'recordIds' must list 1 to 500 file record IDs"],
    [{ recordIds: [rec(1), rec(2)], note: 'Both' }, "Field 'note' needs exactly one file record ID"],
    [{ recordIds: [rec(1)], note: 5 }, "Field 'note' must be a string"],
    [{ captureIds: [cap(1)] }, "Unknown field 'captureIds'. Allowed: recordIds, note."],
  ])('refuses %j', async (body, detail) => {
    const { status, body: answer } = await api('POST', `/v1/cases/${await makeCase()}/records`, body);
    expect([status, answer.detail]).toEqual([400, detail]);
  });

  it('counts files and captures against one limit', async () => {
    const id = await makeCase();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO captures (id, tenant_id, url, ip, status, created_at)
         WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 499)
         SELECT 'cap_' || printf('%032d', i), ?, 'https://example.com/', '1.2.3.4', 'pending', ? FROM n`,
      ).bind(TENANT, MADE),
      env.DB.prepare('INSERT INTO case_items (case_id, capture_id, item_no, added_at) SELECT ?1, id, CAST(substr(id, 5) AS INTEGER), ?2 FROM captures').bind(id, MADE),
      env.DB.prepare('UPDATE cases SET next_item_no = 500'),
    ]);
    await seedRecord(1);
    await seedRecord(2);
    const over = await addFiles(id, [rec(1), rec(2)]);
    expect([over.status, over.body.limitType, over.body.detail]).toEqual([409, 'case_captures',
      'A case can hold 500 captures and file records. This one has 499, and you asked to add 2. Nothing was added.']);
    expect((await addFiles(id, [rec(1)])).body.added).toBe(1);
    await seedCapture(env.DB, cap(900), complete(900));
    expect((await api('POST', `/v1/cases/${id}/captures`, { captureIds: [cap(900)] })).status).toBe(409);
  });
});

describe('another account', () => {
  it("can't put its record into my case, nor mine into its own", async () => {
    const mine = await makeCase();
    const theirs = await makeCase('Theirs', KEY_B);
    await seedRecord(1);
    await seedRecord(2, { tenant: TENANT_B });
    // Mine into theirs, by them and by me; theirs into mine, by me and by them
    expect((await addFiles(theirs, [rec(1)], {}, { key: KEY_B })).body).toMatchObject({ added: 0, notFound: [rec(1)] });
    expect((await addFiles(theirs, [rec(1)])).status).toBe(404);
    expect((await addFiles(mine, [rec(2)])).body).toMatchObject({ added: 0, notFound: [rec(2)] });
    expect((await addFiles(mine, [rec(2)], {}, { key: KEY_B })).status).toBe(404);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM case_records').first()).n).toBe(0);
  });

  it('gets the answer of an unknown case for each route', async () => {
    const id = await makeCase();
    await seedRecord(1);
    await addFiles(id, [rec(1)], { note: 'Mine' });
    for (const [method, body] of [['PATCH', { note: 'Theirs' }], ['DELETE']]) {
      const foreign = await api(method, `/v1/cases/${id}/records/${rec(1)}`, body, { key: KEY_B });
      const unknown = await api(method, `/v1/cases/${NO_CASE}/records/${rec(1)}`, body, { key: KEY_B });
      expect([foreign.status, foreign.body.detail]).toEqual([404, 'Case not found']);
      expect(foreign.body).toEqual(unknown.body);
      expect((await api(method, `/v1/cases/${id}/records/${rec(1)}`, body, { key: READ_KEY })).status).toBe(403);
    }
    expect((await caseOf(id)).fileRecords).toMatchObject([{ note: 'Mine' }]);
    // Reads never cross the account, even with a row that should not exist
    await seedRecord(2, { tenant: TENANT_B });
    await env.DB.prepare('INSERT INTO case_records (case_id, record_id, item_no, added_at) VALUES (?, ?, 9, ?)').bind(id, rec(2), MADE).run();
    expect((await caseOf(id)).fileRecords.map((f) => f.id)).toEqual([rec(1)]);
    expect((await caseOf(id)).counts.fileRecords).toBe(1);
    expect((await api('GET', `/v1/records/${rec(2)}`, undefined, { key: KEY_B })).body.cases).toEqual([]);
  });
});

describe('one file record of a case', () => {
  it('gets a note, and leaves the case but not the account', async () => {
    const id = await makeCase();
    await seedRecord(1);
    await addFiles(id, [rec(1)]);
    const path = `/v1/cases/${id}/records/${rec(1)}`;
    const noted = await api('PATCH', path, { note: 'Shows the reply.' });
    expect(noted.body).toMatchObject({ itemNo: 1, id: rec(1), note: 'Shows the reply.', suppliedBy: 'case owner' });
    expect((await api('PATCH', path, {})).status).toBe(400);
    expect((await api('DELETE', path)).status).toBe(204);
    expect((await api('DELETE', path)).body.detail).toBe('File record not in this case');
    expect((await api('PATCH', path, { note: 'x' })).body.detail).toBe('File record not in this case');
    expect((await api('GET', `/v1/records/${rec(1)}`)).status).toBe(200);
    await seedRecord(2);
    await addFiles(id, [rec(2)]);
    expect((await caseOf(id)).fileRecords.map((f) => f.itemNo)).toEqual([2]);
  });

  it('is named with its cases in the list of records, and leaves them when it is deleted', async () => {
    const [a, b] = [await makeCase('A'), await makeCase('B')];
    await seedRecord(1);
    await seedRecord(2);
    await addFiles(a, [rec(2), rec(1)]);
    await addFiles(b, [rec(1)]);
    const cases = [{ id: a, name: 'A', itemNo: 2 }, { id: b, name: 'B', itemNo: 1 }];
    expect((await api('GET', `/v1/records/${rec(1)}`)).body.cases).toEqual(cases);
    expect((await api('GET', '/v1/records')).body.data.map((r) => r.cases)).toEqual([cases, [{ id: a, name: 'A', itemNo: 1 }]]);

    await env.DB.prepare("UPDATE cases SET updated_at = '2026-01-01T00:00:00.000Z'").run();
    expect((await api('DELETE', `/v1/records/${rec(1)}`)).status).toBe(204);
    expect((await caseOf(a)).fileRecords.map((f) => f.id)).toEqual([rec(2)]);
    const after = await caseOf(b);
    expect(after.fileRecords).toEqual([]);
    expect(after.updatedAt > '2026-12').toBe(true);
  });

  it('stays when the case is deleted, and goes with the account', async () => {
    const [id, other] = [await makeCase(), await makeCase('Other')];
    await seedRecord(1);
    await addFiles(id, [rec(1)]);
    await addFiles(other, [rec(1)]);
    await api('DELETE', `/v1/cases/${id}`);
    expect((await api('GET', `/v1/records/${rec(1)}`)).body.cases).toEqual([{ id: other, name: 'Other', itemNo: 1 }]);
    await deleteTenantRows(env.DB, TENANT);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM case_records').first()).n).toBe(0);
  });
});

describe('a search in the case', () => {
  it('finds a file record by its note and by the address its owner stated', async () => {
    const id = await makeCase();
    for (const n of [1, 2]) await seedRecord(n);
    await seedRecord(3, { what: 'slack' });
    await addFiles(id, [rec(1)], { note: 'The old logo' });
    await addFiles(id, [rec(2), rec(3)]);
    await addCapture(id, 1);
    const found = async (q) => {
      const { body } = await api('GET', `/v1/cases/${id}?q=${encodeURIComponent(q)}`);
      return [body.captures.map((c) => c.itemNo), body.fileRecords.map((f) => f.itemNo)];
    };
    expect(await found('LOGO')).toEqual([[], [1]]);
    expect(await found('X.com/nasa')).toEqual([[], [1, 2]]);
    expect(await found('example.com')).toEqual([[4], []]);
    expect(await found('nothing')).toEqual([[], []]);
    expect((await caseOf(id)).fileRecords).toHaveLength(3);

    const { text } = await tool('get_case', { case_id: id, q: 'logo' });
    expect(text).toContain('1 of 4 items match.');
    expect(text).toContain(rec(1));
    expect(text).not.toContain(rec(2));
  });
});

describe('POST /v1/records with caseId', () => {
  const body = { tool: 'webpage', pageUrl: PAGE, files: [{ sha256: hash(5), bytes: 70, extension: 'png' }] };

  it('puts the new record into the case', async () => {
    const id = await makeCase('NASA on X');
    const made = await api('POST', '/v1/records', { ...body, caseId: id });
    expect(made.status).toBe(201);
    expect(made.body.cases).toEqual([{ id, name: 'NASA on X', itemNo: 1 }]);
    expect((await caseOf(id)).fileRecords.map((f) => f.id)).toEqual([made.body.id]);
    expect((await api('POST', '/v1/records', body)).body.cases).toEqual([]);
    expect(JSON.parse(made.body.signatureFiles['datapackage.json'])).not.toHaveProperty('wrlRecord.caseId');
  });

  it('signs and counts nothing for a case that is not there', async () => {
    const theirs = await makeCase('Theirs', KEY_B);
    for (const [caseId, status] of [[theirs, 404], [NO_CASE, 404], ['nope', 400], [7, 400]]) {
      expect((await api('POST', '/v1/records', { ...body, caseId })).status).toBe(status);
    }
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM file_records').first()).n).toBe(0);
  });
});

describe('a shared case', () => {
  const HTML = { key: null, accept: 'text/html' };

  it('marks the file as supplied by the owner and shows only what the owner put in', async () => {
    const id = await makeCase();
    await addCapture(id, 1);
    await seedRecord(1);
    await seedRecord(2, { what: 'whatsapp', files: 2 });
    await seedRecord(3, { page: { url: 'https://not-in-the-case.example/' } });
    await addFiles(id, [rec(1)], { note: 'SECRET <i>' });
    await addFiles(id, [rec(2)]);
    const { url } = (await api('PUT', `/v1/cases/${id}/share`, {})).body;
    const path = new URL(url).pathname;

    const shared = (await api('GET', path, undefined, { key: null })).body;
    expect(shared.counts).toEqual({ captures: 1, withheld: 0, notListed: 0, fileRecords: 2 });
    expect(shared.fileRecords[0]).toEqual({
      itemNo: 2, id: rec(1), suppliedBy: 'case owner', tool: 'webpage', pageUrl: PAGE, seenAt: '2026-12-24T09:30:00.000Z', createdAt: MADE,
      files: [{ path: 'original/file-1.png', sha256: hash(1), bytes: 70 }], bundleHash: 'sha256:' + 'b'.repeat(64), timestamps: { standard: true, qualified: false },
    });

    const page = (await api('GET', path, undefined, HTML)).body;
    const item = page.match(/<li class="owner-file">[\s\S]*?<\/li>/g);
    expect(item).toHaveLength(2);
    expect(item[0]).toContain(NOTICE);
    expect(item[0]).toContain('Saved web page: https://x.com/NASA?a=1&amp;b=&lt;b&gt;');
    expect(item[0]).toContain(hash(1));
    expect(item[1]).toContain('2 files supplied by the owner of the case. WRL has not seen their content.');
    expect(item[1]).toContain('WhatsApp export');
    for (const html of item) expect(html).not.toMatch(/verified|captured|href="https:\/\/x\.com/i);
    expect(page).toContain('1 capture and 2 items supplied by the owner of the case.');
    // Neither the owner's private words nor a record outside the case
    for (const secret of ['SECRET', 'Private', 'not-in-the-case']) {
      expect(page).not.toContain(secret);
      expect(JSON.stringify(shared)).not.toContain(secret);
    }

    await api('PUT', `/v1/cases/${id}/share`, { notes: true });
    const withNotes = (await api('GET', path, undefined, HTML)).body;
    expect(withNotes).toContain('SECRET &lt;i&gt;');
    expect(withNotes).not.toContain('Private');
  });

  it('shows a case with files only', async () => {
    const id = await makeCase();
    await seedRecord(1, { page: {} });
    await addFiles(id, [rec(1)]);
    const { url } = (await api('PUT', `/v1/cases/${id}/share`, {})).body;
    const page = (await api('GET', new URL(url).pathname, undefined, HTML)).body;
    expect(page).not.toContain('This case has no captures to show.');
    expect(page).toContain('Saved web page</h2>');
    expect(page).toContain('0 captures and 1 item supplied by the owner of the case.');
  });
});

describe('the report', () => {
  async function report(caseId, body = {}) {
    const pages = [];
    const ctx = createExecutionContext();
    const res = await handleCaseReport(new Request(`${ORIGIN}/v1/cases/${caseId}/report`, {
      method: 'POST', headers: { Authorization: `Bearer ${KEY}` }, body: JSON.stringify(body),
    }), testEnv, ctx, [null, caseId], async (binding, html) => { pages.push(html); return new Uint8Array([1]); });
    await waitOnExecutionContext(ctx);
    const files = res.status === 200 ? unzipSync(new Uint8Array(await res.arrayBuffer())) : {};
    return { status: res.status, html: pages[0], file: (name) => text(files[name]) };
  }

  it('lists the files of the owner apart from the captures', async () => {
    const id = await makeCase();
    await addCapture(id, 1);
    await seedRecord(1);
    await addFiles(id, [rec(1)], { note: 'Shows <b>the reply.' });
    const { html, file } = await report(id);
    const record = JSON.parse(file('record.json'));
    expect(record.counts).toEqual({ captured: 1, notCaptured: 0, withheld: 0, fileRecords: 1 });
    expect(record.captures).toHaveLength(1);
    expect(record.fileRecords).toEqual([{
      itemNo: 2, recordId: rec(1), suppliedBy: 'case owner', notice: NOTICE, tool: 'webpage', pageUrl: PAGE, seenAt: '2026-12-24T09:30:00.000Z', createdAt: MADE, addedToCaseAt: expect.any(String),
      files: [{ path: 'original/file-1.png', sha256: hash(1), bytes: 70 }], bundleHash: 'sha256:' + 'b'.repeat(64), keyId: 'ab487612', timestamps: { standard: 'present', qualified: 'skipped' },
    }]);
    expect(JSON.parse(file('notes.json')).notes).toEqual([{ itemNo: 2, recordId: rec(1), note: 'Shows <b>the reply.' }]);
    expect(file('README.txt')).toContain('RECORD.zip');

    const section = html.slice(html.indexOf('<h2>Files supplied by the case owner</h2>'), html.indexOf('<h2>How to check this report</h2>'));
    expect(section).toContain(NOTICE);
    expect(section).toContain('2. Saved web page: https://x.com/NASA?a=1&amp;b=&lt;b&gt;');
    expect(section).toContain('24 December 2026, 09:30:00 UTC, as stated by the case owner');
    expect(section).toContain(hash(1));
    expect(section).toContain('Shows &lt;b&gt;the reply.');
    expect(html.slice(html.indexOf('<h2>Captures</h2>'), html.indexOf('<h2>Files supplied'))).not.toContain('x.com');
  });

  it('is made for files alone, and without the notes when they are left out', async () => {
    const id = await makeCase();
    expect((await report(id)).status).toBe(409);
    await seedRecord(1);
    await addFiles(id, [rec(1)], { note: 'SECRET' });
    const { status, html, file } = await report(id, { notes: false });
    expect(status).toBe(200);
    expect(html + file('record.json')).not.toContain('SECRET');
    expect(html).not.toContain('<h2>Captures</h2>');
  });

  it('says nothing about files when there are none', async () => {
    const id = await makeCase();
    await addCapture(id, 1);
    const { html, file } = await report(id);
    expect(html).not.toContain('supplied by the case owner');
    expect(file('README.txt')).not.toContain('RECORD.zip');
  });
});

describe('the download', () => {
  it('holds the signature files of a record, and a list of its own', async () => {
    const id = await makeCase();
    await addCapture(id, 1);
    await seedRecord(1, { files: 2 });
    await addFiles(id, [rec(1)], { note: '=SECRET' });
    const { export: { bytes, parts } } = await caseOf(id);
    expect(parts).toEqual([{ from: 1, to: 2, captures: 1, fileRecords: 1, bytes: expect.any(Number), url: `${ORIGIN}/v1/cases/${id}/export?from=1&to=2` }]);

    const got = await api('GET', `/v1/cases/${id}/export?from=1&to=2`);
    expect(got.bytes.byteLength).toBe(parts[0].bytes);
    const files = unzipSync(got.bytes);
    const name = `files/002-${rec(1)}.zip`;
    expect(Object.keys(files)).toEqual(['captures.csv', 'owner-files.csv', 'README.txt', name, `captures/001-example.com-${cap(1)}.wacz`]);
    expect(bytes).toBe(4 + files[name].byteLength);
    expect(files[name]).toEqual((await api('GET', `/v1/records/${rec(1)}/bundle`)).bytes);
    expect(text(files['captures.csv'])).not.toContain('rec_');
    const line = (i) => `2,"supplied by the owner of the case, WRL has not seen its content",${rec(1)},webpage,${PAGE},2026-12-24T09:30:00.000Z,${MADE},original/file-${i}.png,70,${hash(i)},${name}`;
    expect(text(files['owner-files.csv'])).toBe([
      'item,source,record_id,what,page_as_stated,seen_as_stated,recorded_at,file,bytes,sha256,signature_files', line(1), line(2), '',
    ].join('\r\n'));
    expect(text(files['README.txt'])).toContain('owner-files.csv');
    expect(text(got.bytes)).not.toContain('SECRET');
  });

  it('works for files alone, and breaks off when a record is gone', async () => {
    const id = await makeCase();
    await seedRecord(1);
    await addFiles(id, [rec(1)]);
    const { parts } = (await caseOf(id)).export;
    expect(parts).toMatchObject([{ from: 1, to: 1, captures: 0, fileRecords: 1 }]);
    const got = await api('GET', `/v1/cases/${id}/export?from=1&to=1`);
    expect(got.bytes.byteLength).toBe(parts[0].bytes);
    // Deleted between the list and the read
    const db = testEnv.DB;
    testEnv.DB = new Proxy(db, {
      get: (target, name) => (name !== 'prepare' ? (typeof target[name] === 'function' ? target[name].bind(target) : target[name])
        : (sql) => target.prepare(sql.includes('FROM file_records r WHERE r.id = ?') ? `${sql} AND 0` : sql)),
    });
    await expect(api('GET', `/v1/cases/${id}/export?from=1&to=1`)).rejects.toThrow();
  });
});

describe('the MCP tools', () => {
  it('create a record in a case, add one, and show it as supplied by the owner', async () => {
    const id = await makeCase();
    const made = await tool('create_file_record', { tool: 'webpage', page_url: PAGE, files: [{ sha256: hash(5), bytes: 70, extension: 'png' }], case_id: id });
    expect(made.text).toContain(`\nCase: NASA on X (${id}), item 1\n`);
    await seedRecord(2, { what: 'slack', files: 2 });
    expect((await tool('add_to_case', { case_id: id, record_ids: [rec(2), rec(3)] })).text)
      .toBe(`Added: 1\nNot found: ${rec(3)}\nThe case has 0 captures and 2 file records.`);
    expect((await tool('add_to_case', { case_id: id, record_ids: [rec(2)], note: 'The thread.' })).text).toContain('Note saved.');

    const { text: shown } = await tool('get_case', { case_id: id }, READ_KEY);
    expect(shown).toContain(`\n1. Saved web page: ${new URL(PAGE).href}\n  File record ID: rec_`);
    expect(shown).toContain(`\n  ${NOTICE}\n`);
    expect(shown).toContain(`\n2. Slack export\n  File record ID: ${rec(2)}\n  2 files supplied by the owner of the case. WRL has not seen their content.\n  Recorded: ${MADE}\n  Note:\n    The thread.\n`);
    expect((await tool('list_cases', {})).text).toContain('0 captures and 2 file records');
  });

  it('refuse both kinds at once, none, and cases and records of others', async () => {
    const id = await makeCase();
    const theirs = await makeCase('Theirs', KEY_B);
    await seedRecord(1);
    await seedRecord(2, { tenant: TENANT_B });
    const one = "Give either 'capture_ids' or 'record_ids'";
    expect(await tool('add_to_case', { case_id: id, capture_ids: [cap(1)], record_ids: [rec(1)] })).toEqual({ error: true, text: one });
    expect(await tool('add_to_case', { case_id: id })).toEqual({ error: true, text: one });
    expect(await tool('add_to_case', { case_id: theirs, record_ids: [rec(1)] })).toEqual({ error: true, text: 'Case not found' });
    expect((await tool('add_to_case', { case_id: id, record_ids: [rec(2)] })).text).toContain(`Added: 0\nNot found: ${rec(2)}`);
    const input = { tool: 'other', files: [{ sha256: hash(5), bytes: 70 }] };
    expect(await tool('create_file_record', { ...input, case_id: theirs })).toEqual({ error: true, text: 'Case not found' });
  });
});

describe('logs', () => {
  it('hold IDs and counts, never a note, a name, an address or a hash', async () => {
    const id = await makeCase('Anna Schmidt');
    await seedRecord(1);
    await addFiles(id, [rec(1)], { note: 'Anna wrote it' });
    await api('PATCH', `/v1/cases/${id}/records/${rec(1)}`, { note: 'Anna again' });
    await api('GET', `/v1/cases/${id}/export?from=1&to=1`);
    await api('DELETE', `/v1/cases/${id}/records/${rec(1)}`);
    const all = logs.join('\n');
    for (const event of ['case.file_records_added', 'case.note_saved', 'case.exported', 'case.file_record_removed']) expect(all).toContain(event);
    expect(all).toContain(rec(1));
    for (const secret of ['Anna', 'x.com', hash(1)]) expect(all).not.toContain(secret);
  });
});
