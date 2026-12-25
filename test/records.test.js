// tva
// File records (phase 0296): WRL signs and timestamps the SHA-256 hashes of
// files the account already has, such as a chat export. The files never reach
// WRL. Requests go through the real Worker with miniflare's D1; the timestamp
// authorities are stubs. test/integration/records.test.js asks the real one.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import worker from '../src/index.js';
import { computePeriod } from '../src/db.js';
import { parseFileRecord } from '../src/records.js';
import { getSigningKeys } from '../src/signing.js';
import { verifyWacz } from '../src/verify.js';
import { canonicalize } from '../src/canonical-json.js';
import { fetchMock } from './fetch-mock.js';
import { stubTsa } from './tsa-stub.js';
import { cleanDb, createTestSession, seedApiKey, seedUsageCounter, TEST_ADMIN_KEY } from './fixtures.js';

const KEY = 'wrl_live_' + 'r'.repeat(43);
const TENANT = 'records-tenant';
const OTHER_KEY = 'wrl_live_' + 's'.repeat(43);
const OTHER_TENANT = 'other-tenant';
const LOG_URL = 'https://ingress.test.coralogix.com/logs/v1/singles';
const NOTE = 'Streit mit Anna Schmidt';
const CONTENT = new TextEncoder().encode('[24.12.26, 13:51] Anna: ja');
const TSA_DOWN = 'The timestamp service did not answer. Nothing was recorded or counted. Try again in a few minutes.';

const hex = (buffer) => [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');
const SHA256 = hex(await crypto.subtle.digest('SHA-256', CONTENT));
const FILE = { sha256: SHA256, bytes: CONTENT.length, extension: 'zip' };
const BODY = { tool: 'whatsapp', files: [FILE] };
const PAGE = { tool: 'webpage', files: [{ ...FILE, extension: 'png' }] };

let testEnv;
let logged;
let tests = 0;

beforeEach(async () => {
  await cleanDb(env.DB);
  const { keys } = await env.KV.list({ prefix: 'rl:' });
  for (const k of keys) await env.KV.delete(k.name);
  await seedApiKey(env.DB, KEY, { tenantId: TENANT });
  await seedApiKey(env.DB, OTHER_KEY, { tenantId: OTHER_TENANT });
  testEnv = { ...env, CORALOGIX_ENDPOINT: LOG_URL, CORALOGIX_SEND_KEY: 'test-send-key' };
  logged = [];
  tests++;
  // A key per test: 100 requests a minute per account is one limit for the whole file
  const limiterKey = `test-${tests}:`;
  testEnv.CAPTURE_RATE_LIMITER = { limit: ({ key }) => env.CAPTURE_RATE_LIMITER.limit({ key: limiterKey + key }) };
  fetchMock.activate();
  fetchMock.disableNetConnect();
  fetchMock.get(new URL(LOG_URL).origin).intercept({ path: '/logs/v1/singles', method: 'POST' })
    .reply(200, ({ body }) => { logged.push(body); return ''; }).persist();
});

afterEach(async () => {
  fetchMock.deactivate();
  vi.restoreAllMocks();
  await cleanDb(env.DB);
});

const stubStandard = () => stubTsa(fetchMock, env.TSA_URL);
const stubQualified = () => stubTsa(fetchMock, env.QUALIFIED_TSA_URL);
const events = () => logged.flatMap(body => JSON.parse(body)).map(entry => JSON.parse(entry.text));

async function rest(method, path, { body, raw, key = KEY, cookie, contentType = 'application/json', accept } = {}) {
  const ctx = createExecutionContext();
  // An IP per test: 50 requests a minute per IP is a limit of its own
  const headers = { 'CF-Connecting-IP': `198.51.100.${tests}` };
  if (body !== undefined || raw !== undefined) headers['Content-Type'] = contentType;
  if (accept) headers.Accept = accept;
  if (cookie) headers.Cookie = cookie;
  else if (key) headers.Authorization = `Bearer ${key}`;
  const res = await worker.fetch(new Request(`https://worker.test${path}`, {
    method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  }), testEnv, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

const post = (body, options) => rest('POST', '/v1/records', { body, ...options });
const create = async (body = BODY, options) => {
  const res = await post(body, options);
  expect(res.status).toBe(201);
  return res.json();
};
// One tool call; the result, or the protocol error of a call that is not valid
async function tool(name, args, options) {
  const res = await rest('POST', '/mcp', {
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    accept: 'application/json, text/event-stream', ...options,
  });
  expect(res.status).toBe(200);
  const { result, error } = await res.json();
  return result ? { isError: result.isError ?? false, text: result.content[0].text } : { isError: true, text: error.message };
}
const rowCount = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM file_records').first()).n;
const usage = async (tenantId = TENANT) => await env.DB.prepare(
  'SELECT capture_count AS captures, eidas_capture_count AS qualified, storage_bytes AS storage FROM usage_counters WHERE tenant_id = ? AND period = ?',
).bind(tenantId, computePeriod()).first() ?? { captures: 0, qualified: 0, storage: 0 };

describe('POST /v1/records', () => {
  it('signs and timestamps the hashes', async () => {
    stubStandard();
    const res = await post({ ...BODY, note: ` ${NOTE} ` });

    expect(res.status).toBe(201);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('9');
    const record = await res.json();
    expect(record).toEqual({
      id: expect.stringMatching(/^rec_[a-f0-9]{32}$/),
      createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
      tool: 'whatsapp',
      pageUrl: null,
      seenAt: null,
      note: NOTE,
      files: [{ path: 'original/file-1.zip', sha256: SHA256, bytes: CONTENT.length }],
      bundleHash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
      keyId: (await getSigningKeys(env)).keyId,
      timestamps: { standard: true, qualified: false },
      qualifiedTimestampStatus: 'skipped',
      bundleUrl: `/v1/records/${record.id}/bundle`,
      cases: [],
      signatureFiles: { 'datapackage.json': expect.any(String), 'datapackage-digest.json': expect.any(String) },
    });
  });

  it('signs what WRL knows and what it does not', async () => {
    stubStandard();
    const record = await create();
    const datapackage = JSON.parse(record.signatureFiles['datapackage.json']);
    expect(datapackage).toEqual({
      profile: 'data-package',
      title: 'WRL file record',
      software: 'WRL/dev',
      created: record.createdAt,
      wrlRecord: {
        version: 1,
        kind: 'file-hashes',
        id: record.id,
        tool: 'whatsapp',
        toolStatedBy: 'account holder',
        statement: 'The account holder gave WRL the SHA-256 hashes listed here. WRL did not receive the files and did not check where they come from.',
      },
      resources: [{ name: 'file-1', path: 'original/file-1.zip', hash: `sha256:${SHA256}`, bytes: CONTENT.length }],
    });
    const bundleHash = `sha256:${hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalize(datapackage))))}`;
    expect(record.bundleHash).toBe(bundleHash);
    expect(JSON.parse(record.signatureFiles['datapackage-digest.json']).signedData).toMatchObject({ hash: bundleHash, version: '0.2.0' });
  });

  it('publishes the key it signed with, so a record can be checked before the first capture', async () => {
    stubStandard();
    const { keyId } = await create();
    const { keys } = await (await rest('GET', '/.well-known/signing-keys')).json();
    expect(keys.map((k) => k.keyId)).toEqual([keyId]);
  });

  it('leaves the note out of the signed files', async () => {
    stubStandard();
    const record = await create({ ...BODY, note: NOTE });
    expect(JSON.stringify(record.signatureFiles)).not.toContain('Anna');
  });

  it('makes a ZIP that passes the check with the file and fails with a changed one', async () => {
    stubStandard();
    const { signatureFiles } = await create();
    const { publicKeyBytes } = await getSigningKeys(env);
    const zipWith = (content) => zipSync(Object.fromEntries([
      ...Object.entries(signatureFiles).map(([name, text]) => [name, new TextEncoder().encode(text)]),
      ['original/file-1.zip', content],
    ]), { level: 0 });

    const good = await verifyWacz(zipWith(CONTENT), publicKeyBytes);
    expect(good.checks.map(c => [c.name, c.status])).toEqual([
      ['artifactHashes', 'pass'], ['bundleHash', 'pass'], ['signature', 'pass'], ['timestamp', 'pass'],
    ]);
    const changed = CONTENT.slice();
    changed[3] ^= 1;
    expect((await verifyWacz(zipWith(changed), publicKeyBytes)).verified).toBe(false);
  });

  // Phase 0332: a web page the account holder saved, because the site refuses WRL
  it('signs a saved web page with the address and the time as the words of the account holder', async () => {
    stubStandard();
    const record = await create({ ...PAGE, pageUrl: 'https://x.com/NASA?lang=en', seenAt: '2026-12-25T10:30:00+01:00' });
    expect(record).toMatchObject({ tool: 'webpage', pageUrl: 'https://x.com/NASA?lang=en', seenAt: '2026-12-25T09:30:00.000Z' });
    expect(JSON.parse(record.signatureFiles['datapackage.json']).wrlRecord).toEqual({
      version: 1,
      kind: 'file-hashes',
      id: record.id,
      tool: 'webpage',
      toolStatedBy: 'account holder',
      page: { url: 'https://x.com/NASA?lang=en', seenAt: '2026-12-25T09:30:00.000Z', statedBy: 'account holder' },
      statement: 'The account holder states that they saved this page in their own browser and gave WRL the SHA-256 hashes of the files. WRL did not open the page and did not receive the files. The page could have been changed before it was saved. WRL confirms the time, and that a file with one of these hashes has not changed since.',
    });
    const [listed] = (await (await rest('GET', '/v1/records')).json()).data;
    expect(listed).toMatchObject({ pageUrl: 'https://x.com/NASA?lang=en', seenAt: '2026-12-25T09:30:00.000Z' });
  });

  it('signs a saved web page without an address', async () => {
    stubStandard();
    const record = await create(PAGE);
    expect(record).toMatchObject({ pageUrl: null, seenAt: null });
    expect(JSON.parse(record.signatureFiles['datapackage.json']).wrlRecord).not.toHaveProperty('page');
  });

  it('counts one capture, whatever the number of files, and no storage', async () => {
    stubStandard();
    await create({ tool: 'slack', files: Array.from({ length: 20 }, () => FILE) });
    expect(await usage()).toEqual({ captures: 1, qualified: 0, storage: 0 });
  });

  it('numbers the files and leaves out an extension nobody gave', async () => {
    stubStandard();
    const record = await create({ tool: 'other', files: [{ sha256: SHA256, bytes: 1 }, { ...FILE, extension: 'txt' }] });
    expect(record.files.map(f => f.path)).toEqual(['original/file-1', 'original/file-2.txt']);
    expect(record.note).toBeNull();
  });

  it('works for a signed-in session and for the legacy single key', async () => {
    stubStandard();
    const { cookie } = await createTestSession(env.DB, env);
    await create(BODY, { cookie });
    await create(BODY, { key: 'test-api-key-for-vitest' });
    expect(await rowCount()).toBe(2);
  });
});

describe('POST /v1/records with bad input', () => {
  const files = (change) => ({ ...BODY, files: [{ ...FILE, ...change }] });
  const UNKNOWN = "Unknown field. Allowed are 'tool', 'files', 'note', 'pageUrl', 'seenAt', 'qualifiedTimestamp' and 'caseId'.";
  const UNKNOWN_IN_FILE = "Unknown field in 'files[0]'. Allowed are 'sha256', 'bytes' and 'extension'.";
  const BAD_TOOL = "Field 'tool' must be one of webpage, slack, teams, google_chat, zoom, discord, whatsapp, telegram, sms, email, other";
  const BAD_FILES = "Field 'files' must be an array of 1 to 20 files";
  const BAD_SHA = "Field 'files[0].sha256' must be a SHA-256 hash as 64 lower-case hex characters";
  const BAD_BYTES = "Field 'files[0].bytes' must be an integer of 1 or more";
  const BAD_EXTENSION = "Field 'files[0].extension' must be 1 to 8 characters, a-z and 0-9";
  const BAD_NOTE = "Field 'note' must be a string of at most 200 characters";

  it.each([
    ['an array', [BODY], 'Request body must be a JSON object'],
    ['null', null, 'Request body must be a JSON object'],
    ['a file name', { ...BODY, fileName: 'WhatsApp Chat with Anna Schmidt.zip' }, UNKNOWN],
    ['content', { ...BODY, content: 'ja' }, UNKNOWN],
    ['a file name in a file', files({ name: 'WhatsApp Chat with Anna Schmidt.zip' }), UNKNOWN_IN_FILE],
    ['no app', { files: [FILE] }, BAD_TOOL],
    ['an unknown app', { ...BODY, tool: 'signal' }, BAD_TOOL],
    ['an app from the prototype', { ...BODY, tool: 'constructor' }, BAD_TOOL],
    ['no files', { tool: 'slack' }, BAD_FILES],
    ['an empty list', { tool: 'slack', files: [] }, BAD_FILES],
    ['21 files', { tool: 'slack', files: Array.from({ length: 21 }, () => FILE) }, BAD_FILES],
    ['a file that is no object', { tool: 'slack', files: ['x'] }, "Field 'files[0]' must be an object"],
    ['a short hash', files({ sha256: 'abc' }), BAD_SHA],
    ['an upper-case hash', files({ sha256: SHA256.toUpperCase() }), BAD_SHA],
    ['a hash with a newline', files({ sha256: `${SHA256}\n` }), BAD_SHA],
    ['an empty file', files({ bytes: 0 }), BAD_BYTES],
    ['half a byte', files({ bytes: 1.5 }), BAD_BYTES],
    ['bytes as text', files({ bytes: '10' }), BAD_BYTES],
    ['over 500 MB together', { tool: 'slack', files: [{ ...FILE, bytes: 524288000 }, { ...FILE, bytes: 1 }] }, 'The files are larger than 524288000 bytes (500 MB) together'],
    ['an upper-case extension', files({ extension: 'ZIP' }), BAD_EXTENSION],
    ['a path as extension', files({ extension: '../x' }), BAD_EXTENSION],
    ['an empty extension', files({ extension: '' }), BAD_EXTENSION],
    ['a long note', { ...BODY, note: 'x'.repeat(201) }, BAD_NOTE],
    ['a note that is no text', { ...BODY, note: 5 }, BAD_NOTE],
    ['a qualified timestamp that is no choice', { ...BODY, qualifiedTimestamp: 'yes' }, "Field 'qualifiedTimestamp' must be true, false or null"],
  ])('refuses %s', async (_name, body, detail) => {
    stubStandard();
    const res = await post(body);
    expect(res.status).toBe(400);
    expect((await res.json()).detail).toBe(detail);
    expect(await rowCount()).toBe(0);
    expect((await usage()).captures).toBe(0);
  });

  // On the parser: the tests of a file share one rate limit
  it('refuses a page address and a time that are none', () => {
    const BAD_PAGE = "Field 'pageUrl' must be an http or https address of at most 2048 characters, without a user name or password";
    const BAD_SEEN = "Field 'seenAt' must be a past date and time with a time zone, such as 2026-12-25T09:30:00Z";
    const ONLY_PAGE = "Fields 'pageUrl' and 'seenAt' go with the tool 'webpage' only";
    for (const [name, body, error] of [
      ['an address of a chat', { ...BODY, pageUrl: 'https://example.com/' }, ONLY_PAGE],
      ['a time a chat was seen', { ...BODY, seenAt: '2026-12-25T09:30:00Z' }, ONLY_PAGE],
      ['an address that is no web address', { ...PAGE, pageUrl: 'javascript:alert(1)' }, BAD_PAGE],
      ['an address that is no text', { ...PAGE, pageUrl: 5 }, BAD_PAGE],
      ['an address with a password', { ...PAGE, pageUrl: 'https://anna:secret@example.com/' }, BAD_PAGE],
      ['a long address', { ...PAGE, pageUrl: `https://example.com/${'x'.repeat(2048)}` }, BAD_PAGE],
      ['a day without a time', { ...PAGE, seenAt: '2026-12-25' }, BAD_SEEN],
      ['a time without a zone', { ...PAGE, seenAt: '2026-12-25T09:30:00' }, BAD_SEEN],
      ['a day that does not exist', { ...PAGE, seenAt: '2026-13-45T09:30:00Z' }, BAD_SEEN],
      ['a time to come', { ...PAGE, seenAt: '2099-01-01T00:00:00Z' }, BAD_SEEN],
    ]) expect(parseFileRecord(body, env), name).toEqual({ error, status: 400 });
  });

  it('accepts the limits themselves, counting characters and not code units', async () => {
    stubStandard();
    const record = await create({ tool: 'email', files: [{ ...FILE, bytes: 524288000, extension: 'mbox7z12' }], note: '\u{1F512}'.repeat(200) });
    expect([...record.note]).toHaveLength(200);
  });

  it('treats an empty note as none', async () => {
    stubStandard();
    expect((await create({ ...BODY, note: '  ' })).note).toBeNull();
  });

  it('refuses text that is not JSON, another content type and a large body', async () => {
    const notJson = await rest('POST', '/v1/records', { raw: '{"tool":' });
    expect([notJson.status, (await notJson.json()).detail]).toEqual([400, 'Request body must be valid JSON']);
    expect((await rest('POST', '/v1/records', { raw: 'x', contentType: 'application/zip' })).status).toBe(415);
    const large = await rest('POST', '/v1/records', { raw: JSON.stringify({ ...BODY, content: 'x'.repeat(20000) }) });
    expect([large.status, (await large.json()).detail]).toEqual([413, 'The body is larger than 16 KB. Send hashes, not files.']);
    expect(await rowCount()).toBe(0);
  });
});

describe('who may use /v1/records', () => {
  it('needs a key or a session', async () => {
    const id = 'rec_' + '0'.repeat(32);
    for (const [method, path] of [['POST', ''], ['GET', ''], ['GET', `/${id}`], ['GET', `/${id}/bundle`], ['DELETE', `/${id}`]]) {
      const res = await rest(method, `/v1/records${path}`, { key: null, ...(method === 'POST' ? { body: BODY } : {}) });
      expect([method, path, res.status]).toEqual([method, path, 401]);
    }
  });

  it('needs the capture scope to create and delete, and the read scope to read', async () => {
    stubStandard();
    const { id } = await create();
    const readOnly = 'wrl_live_' + 't'.repeat(43);
    await seedApiKey(env.DB, readOnly, { tenantId: TENANT, scopes: ['read'] });
    expect((await post(BODY, { key: readOnly })).status).toBe(403);
    expect((await rest('DELETE', `/v1/records/${id}`, { key: readOnly })).status).toBe(403);
    expect((await rest('GET', `/v1/records/${id}`, { key: readOnly })).status).toBe(200);
    expect(await rowCount()).toBe(1);
  });

  it('answers a foreign id like an unknown one', async () => {
    stubStandard();
    const { id } = await create();
    const unknown = 'rec_' + 'f'.repeat(32);
    for (const [method, suffix] of [['GET', ''], ['GET', '/bundle'], ['DELETE', '']]) {
      const foreign = await rest(method, `/v1/records/${id}${suffix}`, { key: OTHER_KEY });
      const missing = await rest(method, `/v1/records/${unknown}${suffix}`, { key: OTHER_KEY });
      expect([foreign.status, missing.status]).toEqual([404, 404]);
      expect(await foreign.text()).toBe(await missing.text());
    }
    expect((await (await rest('GET', '/v1/records', { key: OTHER_KEY })).json()).data).toEqual([]);
    expect(await rowCount()).toBe(1);
  });

  it('has no public route: capture and verify routes do not know a record', async () => {
    stubStandard();
    const { id } = await create();
    for (const path of [`/v1/captures/${id}`, `/v1/captures/${id}/status`, `/v1/captures/${id}/artifacts/wacz`, `/v1/captures/${id}/certificate`, `/v1/verify/${id}`]) {
      expect([path, (await rest('GET', path)).status]).toEqual([path, 404]);
    }
    expect((await rest('GET', `/v1/captures/${id.replace('rec_', 'cap_')}`, { key: null })).status).toBe(404);
  });
});

describe('when a timestamp fails', () => {
  it('answers 503 after one retry, without a row and without usage', async () => {
    let calls = 0;
    fetchMock.get(new URL(env.TSA_URL).origin).intercept({ path: '/', method: 'POST' })
      .reply(500, () => { calls++; return ''; }).persist();
    stubQualified();
    const res = await post({ ...BODY, qualifiedTimestamp: true });
    expect(res.status).toBe(503);
    expect((await res.json()).detail).toBe(TSA_DOWN);
    expect(calls).toBe(2);
    expect(await rowCount()).toBe(0);
    expect(await usage()).toEqual({ captures: 0, qualified: 0, storage: 0 });
    expect(events().filter(e => e.event === 'record.tsa_fail')).toEqual([
      expect.objectContaining({ tenantId: TENANT, attempt: 1, errorMessage: 'TSA returned HTTP 500' }),
      expect.objectContaining({ tenantId: TENANT, attempt: 2, errorMessage: 'TSA returned HTTP 500' }),
    ]);
  });

  it('works when the second try answers', async () => {
    fetchMock.get(new URL(env.TSA_URL).origin).intercept({ path: '/', method: 'POST' }).reply(500, '');
    stubStandard();
    await create();
    expect((await usage()).captures).toBe(1);
  });

  it('keeps the record without the qualified timestamp, says so and does not bill it', async () => {
    stubStandard();
    const record = await create({ ...BODY, qualifiedTimestamp: true });
    expect(record.timestamps).toEqual({ standard: true, qualified: false });
    expect(record.qualifiedTimestampStatus).toBe('failed');
    expect(await usage()).toEqual({ captures: 1, qualified: 0, storage: 0 });
    expect(events().map(e => e.event)).toContain('record.qualified_tsa_fail');
  });

  it('tells an instance without the services from one whose service is down', async () => {
    testEnv = { ...testEnv, TSA_URL: undefined };
    const noTsa = await post(BODY);
    expect([noTsa.status, (await noTsa.json()).detail]).toEqual([503, 'Timestamps are not configured']);
    testEnv = { ...testEnv, TSA_URL: env.TSA_URL, SIGNING_KEY: undefined };
    const noKey = await post(BODY);
    expect([noKey.status, (await noKey.json()).detail]).toEqual([503, 'Signing is not configured']);
    expect(await rowCount()).toBe(0);
  });
});

describe('the qualified timestamp of a record', () => {
  const account = (on) => env.DB.prepare('UPDATE tenants SET eidas_qualified = ? WHERE id = ?').bind(on ? 1 : 0, TENANT).run();

  it.each([
    [true, false, true], [false, true, false], [null, true, true], [undefined, true, true], [undefined, false, false],
  ])('request %s, account %s: %s', async (choice, accountSetting, expected) => {
    stubStandard();
    stubQualified();
    await account(accountSetting);
    const record = await create({ ...BODY, qualifiedTimestamp: choice });
    expect(record.timestamps.qualified).toBe(expected);
    expect(record.qualifiedTimestampStatus).toBe(expected ? 'present' : 'skipped');
    expect(await usage()).toEqual({ captures: 1, qualified: expected ? 1 : 0, storage: 0 });
  });

  it('true without an authority answers 503 and makes nothing', async () => {
    stubStandard();
    testEnv = { ...testEnv, QUALIFIED_TSA_URL: undefined };
    const res = await post({ ...BODY, qualifiedTimestamp: true });
    expect([res.status, (await res.json()).detail]).toEqual([503, 'Qualified timestamps are not configured']);
    expect(await rowCount()).toBe(0);
  });
});

describe('limits of the account', () => {
  it('answers 429 with the quota when the free captures are used up', async () => {
    stubStandard();
    await seedUsageCounter(env.DB, { tenantId: TENANT, period: computePeriod(), captureCount: 100000 });
    const res = await post(BODY);
    expect(res.status).toBe(429);
    const problem = await res.json();
    expect(problem.limitType).toBe('quota');
    expect(problem.quota.resource).toBe('captures');
    expect(await rowCount()).toBe(0);
  });

  it('answers 403 for a blocked account', async () => {
    stubStandard();
    await env.DB.prepare("UPDATE tenants SET billing_status = 'blocked' WHERE id = ?").bind(TENANT).run();
    expect((await post(BODY)).status).toBe(403);
    expect(await rowCount()).toBe(0);
  });

  it('works in the days after a failed payment (phase 0364)', async () => {
    stubStandard();
    await env.DB.prepare("UPDATE tenants SET billing_status = 'grace_period', grace_period_end = ?, payment_method_added_at = '2026-01-01T00:00:00.000Z' WHERE id = ?")
      .bind(new Date(Date.now() + 86400000).toISOString(), TENANT).run();
    expect((await post(BODY)).status).toBe(201);
  });

  it('shares the 10 a minute with captures', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now()); // the limit counts by the minute of the clock
    stubStandard();
    for (let i = 0; i < 10; i++) await create();
    const res = await post(BODY);
    expect(res.status).toBe(429);
    expect((await res.json()).limitType).toBe('tenant');
  });
});

describe('GET /v1/records', () => {
  async function seedRecords(count) {
    stubStandard();
    const { id } = await create();
    const row = await env.DB.prepare('SELECT * FROM file_records WHERE id = ?').bind(id).first();
    await env.DB.prepare('DELETE FROM file_records').run();
    const ids = [];
    for (let i = 0; i < count; i++) {
      const next = { ...row, id: 'rec_' + String(i).padStart(32, '0'), created_at: `2026-12-24T10:00:${String(Math.floor(i / 2)).padStart(2, '0')}.000Z` };
      ids.push(next.id);
      await env.DB.prepare(`INSERT INTO file_records (${Object.keys(next).join(', ')}) VALUES (${Object.keys(next).map(() => '?').join(', ')})`)
        .bind(...Object.values(next)).run();
    }
    return ids;
  }

  it('lists the newest first, without the signature files', async () => {
    stubStandard();
    const first = await create({ ...BODY, note: NOTE });
    const second = await create({ ...BODY, tool: 'slack' });
    await env.DB.prepare("UPDATE file_records SET created_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(first.id).run();
    const res = await rest('GET', '/v1/records');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    const { data, next } = await res.json();
    const { signatureFiles, ...listed } = second;
    expect(data[0]).toEqual(listed);
    expect(data.map(r => r.id)).toEqual([second.id, first.id]);
    expect(data[1].note).toBe(NOTE);
    expect(next).toBeNull();
  });

  it('pages through all records once, also when two have the same time', async () => {
    const ids = await seedRecords(7);
    const seen = [];
    let cursor = null;
    do {
      const { data, next } = await (await rest('GET', `/v1/records?limit=3${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)).json();
      seen.push(...data.map(r => r.id));
      cursor = next;
    } while (cursor);
    expect(seen).toHaveLength(7);
    expect([...seen].sort()).toEqual(ids);
  });

  it('refuses a bad limit and a bad cursor, and caps the limit at 100', async () => {
    for (const query of ['limit=0', 'limit=x', 'cursor=abc']) {
      expect([query, (await rest('GET', `/v1/records?${query}`)).status]).toEqual([query, 400]);
    }
    expect((await rest('GET', '/v1/records?limit=500')).status).toBe(200);
  });
});

describe('GET and DELETE /v1/records/{id}', () => {
  it('returns the record as it was created', async () => {
    stubStandard();
    const record = await create({ ...BODY, note: NOTE });
    const res = await rest('GET', `/v1/records/${record.id}`);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.json()).toEqual(record);
  });

  it('returns a ZIP with the two signature files as they are', async () => {
    stubStandard();
    const record = await create();
    const res = await rest('GET', record.bundleUrl);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/zip');
    expect(res.headers.get('Content-Disposition')).toBe(`attachment; filename="wrl-record-${record.id}.zip"`);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(Object.keys(files)).toEqual(['datapackage.json', 'datapackage-digest.json']);
    for (const [name, bytes] of Object.entries(files)) {
      expect(new TextDecoder().decode(bytes)).toBe(record.signatureFiles[name]);
    }
  });

  it('deletes a record at once', async () => {
    stubStandard();
    const { id } = await create();
    const res = await rest('DELETE', `/v1/records/${id}`);
    expect(res.status).toBe(204);
    expect(await rowCount()).toBe(0);
    expect((await rest('GET', `/v1/records/${id}`)).status).toBe(404);
    expect((await rest('DELETE', `/v1/records/${id}`)).status).toBe(404);
    expect((await usage()).captures).toBe(1);
  });

  it('goes when the account is purged', async () => {
    stubStandard();
    await create();
    const kept = await create(BODY, { key: OTHER_KEY });
    await env.DB.prepare('UPDATE tenants SET deletion_requested_at = ? WHERE id = ?')
      .bind(new Date(Date.now() - 31 * 86400000).toISOString(), TENANT).run();
    const res = await rest('DELETE', `/v1/admin/tenants/${TENANT}?confirm=${TENANT}`, { key: TEST_ADMIN_KEY });
    expect(res.status).toBe(200);
    expect((await env.DB.prepare('SELECT id FROM file_records').all()).results).toEqual([{ id: kept.id }]);
  });
});

describe('MCP tool create_file_record', () => {
  it('records the hashes and says how to build the ZIP and check it', async () => {
    stubStandard();
    const { isError, text } = await tool('create_file_record', { ...BODY, files: [FILE, { sha256: 'a'.repeat(64), bytes: 5 }], note: NOTE });

    expect(isError).toBe(false);
    const id = text.match(/rec_[a-f0-9]{32}/)[0];
    const row = await env.DB.prepare('SELECT * FROM file_records').first();
    expect(row).toMatchObject({ id, tenant_id: TENANT, tool: 'whatsapp', note: NOTE, file_count: 2 });
    expect(await usage()).toEqual({ captures: 1, qualified: 0, storage: 0 });
    expect(text).toContain(row.created_at);
    expect(text).toContain(`original/file-1.zip  ${SHA256}  ${CONTENT.length} bytes`);
    expect(text).toContain(`original/file-2  ${'a'.repeat(64)}  5 bytes`);
    expect(text).toContain('WRL did not receive the files');
    expect(text).toContain(`https://worker.test/v1/records/${id}/bundle`);
    expect(text).toContain('zip -0 record.zip original/file-1.zip original/file-2');
    expect(text).toContain('npx @w-r-l/verify@latest record.zip --origin https://worker.test');
    expect(events().find(e => e.event === 'record.created')).toMatchObject({ recordId: id, via: 'mcp' });
  });

  it('takes the address and the time of a web page the user saved', async () => {
    stubStandard();
    const { isError, text } = await tool('create_file_record', { ...PAGE, page_url: 'https://x.com/NASA', seen_at: '2026-12-25T09:30:00Z' });
    expect(isError).toBe(false);
    expect(text).toContain('Kind: webpage (as stated by the account holder)');
    expect(text).toContain('Page: https://x.com/NASA (as stated by the account holder)');
    expect(text).toContain('Seen: 2026-12-25T09:30:00.000Z (as stated by the account holder)');
    expect(text).toContain('WRL did not open the page');
  });

  it('takes the choice of a qualified timestamp and says when there is none', async () => {
    stubStandard();
    stubQualified();
    expect((await tool('create_file_record', { ...BODY, qualified_timestamp: true })).text).toMatch(/eIDAS qualified ts: +present/);
    expect((await usage()).qualified).toBe(1);

    testEnv = { ...testEnv, QUALIFIED_TSA_URL: '' };
    expect(await tool('create_file_record', { ...BODY, qualified_timestamp: true }))
      .toEqual({ isError: true, text: 'Qualified timestamps are not configured' });
    expect(await rowCount()).toBe(1);
  });

  it.each([
    ['a file name', { ...BODY, files: [{ ...FILE, name: 'Anna.zip' }] }],
    ['file content', { ...BODY, content: 'WWVz' }],
    ['another app', { ...BODY, tool: 'signal' }],
    ['a hash that is none', { ...BODY, files: [{ ...FILE, sha256: 'Anna.zip' }] }],
    ['no files', { ...BODY, files: [] }],
    ['a long note', { ...BODY, note: 'x'.repeat(201) }],
  ])('refuses %s', async (_what, args) => {
    stubStandard();
    const { isError, text } = await tool('create_file_record', args);
    expect(isError).toBe(true);
    expect(text).not.toMatch(/Anna|not found/);
    expect(await rowCount()).toBe(0);
    expect((await usage()).captures).toBe(0);
  });

  it('needs the capture scope', async () => {
    const readKey = 'wrl_live_' + 'm'.repeat(43);
    await seedApiKey(env.DB, readKey, { tenantId: TENANT, scopes: ['read'] });
    const { isError, text } = await tool('create_file_record', BODY, { key: readKey });
    expect([isError, text]).toEqual([true, "Insufficient scope: API key does not grant 'capture' scope."]);
  });

  it('says that nothing was recorded when the timestamp service is down', async () => {
    expect(await tool('create_file_record', BODY)).toEqual({ isError: true, text: TSA_DOWN });
    expect(await rowCount()).toBe(0);
  });

  it('refuses when the free captures are used up', async () => {
    stubStandard();
    await seedUsageCounter(env.DB, { tenantId: TENANT, period: computePeriod(), captureCount: 100000 });
    const { isError, text } = await tool('create_file_record', BODY);
    expect(isError).toBe(true);
    expect(text).toContain('limit reached');
    expect(await rowCount()).toBe(0);
  });

  it('shares the 10 a minute with captures', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now()); // the limit counts by the minute of the clock
    stubStandard();
    for (let i = 0; i < 10; i++) await create();
    const { isError, text } = await tool('create_file_record', BODY);
    expect(isError).toBe(true);
    expect(text).toMatch(/^Rate limit exceeded\. Try again in \d+ seconds\.$/);
    expect(await rowCount()).toBe(10);
    expect((await tool('capture_url', { url: 'https://93.184.216.34/' })).text).toMatch(/^Rate limit exceeded/);
    expect((await tool('batch_capture', { urls: ['https://93.184.216.34/'] })).text).toMatch(/^Rate limit exceeded/);
  });
});

describe('MCP tool get_file_record', () => {
  it('returns the record with the read scope', async () => {
    stubStandard();
    const { id, createdAt } = await create({ ...BODY, note: NOTE });
    const readKey = 'wrl_live_' + 'm'.repeat(43);
    await seedApiKey(env.DB, readKey, { tenantId: TENANT, scopes: ['read'] });
    const { isError, text } = await tool('get_file_record', { record_id: id }, { key: readKey });
    expect(isError).toBe(false);
    for (const part of [id, createdAt, 'whatsapp', NOTE, SHA256, `/v1/records/${id}/bundle`]) expect(text).toContain(part);
    expect(text).toMatch(/RFC 3161 timestamp: +present/);
    expect(text).toMatch(/eIDAS qualified ts: +skipped/);
  });

  it('answers a foreign id like an unknown one', async () => {
    stubStandard();
    const { id } = await create();
    const foreign = await tool('get_file_record', { record_id: id }, { key: OTHER_KEY });
    expect(foreign).toEqual({ isError: true, text: 'File record not found.' });
    expect(await tool('get_file_record', { record_id: 'rec_' + '0'.repeat(32) })).toEqual(foreign);
    expect(await tool('get_file_record', { record_id: 'no-id' })).toEqual(foreign);
  });
});

describe('logs', () => {
  it('never hold a note, a hash, a file name or the app', async () => {
    const consoleLines = [];
    for (const method of ['log', 'info', 'warn', 'error']) vi.spyOn(console, method).mockImplementation((...args) => { consoleLines.push(JSON.stringify(args)); });

    // Standard service down, then up; the qualified one is down all the time
    await post({ ...BODY, note: NOTE, qualifiedTimestamp: true });
    stubStandard();
    const record = await create({ ...BODY, note: NOTE, qualifiedTimestamp: true });
    await post({ ...BODY, note: NOTE, fileName: 'WhatsApp Chat with Anna Schmidt.zip' });
    await rest('POST', '/v1/records', { raw: '{"note":"Anna Schmidt",' });
    await rest('GET', '/v1/records');
    await rest('GET', `/v1/records/${record.id}`);
    await rest('GET', record.bundleUrl);
    await tool('create_file_record', { ...BODY, note: NOTE });
    await tool('create_file_record', { ...BODY, note: NOTE, fileName: 'WhatsApp Chat with Anna Schmidt.zip' });
    await tool('get_file_record', { record_id: record.id });
    await tool('get_file_record', { record_id: 'WhatsApp Chat with Anna Schmidt.zip' });
    await rest('DELETE', `/v1/records/${record.id}`);
    testEnv = { ...testEnv, DB: brokenInsert(env.DB) };
    expect((await post({ ...BODY, note: NOTE })).status).toBe(500);

    expect(events().map(e => e.event).filter(e => e.startsWith('record.'))).toEqual(expect.arrayContaining([
      'record.tsa_fail', 'record.qualified_tsa_fail', 'record.created', 'record.deleted', 'record.store_fail',
    ]));
    expect(events().find(e => e.event === 'record.created')).toMatchObject({
      recordId: record.id, tenantId: TENANT, fileCount: 1, totalBytes: CONTENT.length,
    });
    const all = [...logged, ...consoleLines].join('\n').toLowerCase();
    for (const secret of ['anna', 'schmidt', 'whatsapp', SHA256, SHA256.slice(0, 16), record.bundleHash.slice(7), record.bundleHash.slice(7, 23)]) {
      expect(all).not.toContain(secret);
    }
  });

  // D1 whose INSERT INTO file_records fails, as when the migration is missing
  function brokenInsert(db) {
    return new Proxy(db, {
      get(target, property) {
        const value = target[property];
        if (property !== 'prepare') return typeof value === 'function' ? value.bind(target) : value;
        return (sql) => target.prepare(sql.replace('INSERT INTO file_records', 'INSERT INTO no_such_table'));
      },
    });
  }

  it('counts nothing when the record could not be stored', async () => {
    stubStandard();
    testEnv = { ...testEnv, DB: brokenInsert(env.DB) };
    const res = await post(BODY);
    expect([res.status, (await res.json()).detail]).toEqual([500, 'Could not store the record. Nothing was recorded or counted.']);
    expect((await usage()).captures).toBe(0);
  });
});
