// tva
// Filling and refreshing a case (phase 0324): adding by website, crawls and
// schedules that put their captures into a case, and what happens when it is full.
//
// The pages are captured by consume(), which does what the queue consumer does
// with a capture that rendered, as in crawl-schedules.test.js.

import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { handleScheduledTick } from '../src/scheduler.js';
import { advanceCrawls } from '../src/crawls.js';
import { handleCreateCrawl, handleEstimateCrawl } from '../src/crawl-routes.js';
import { addWatchedCapture } from '../src/cases.js';
import { detectChange } from '../src/change-detection.js';
import { completeCapture, failCapture } from '../src/db.js';
import { cleanDb, seedApiKey, TEST_TENANT_KEY, TEST_TENANT_KEY_B } from './fixtures.js';

const TENANT = 'gh-1001';
const OTHER = 'gh-2002';
const MINUTE = 60 * 1000;
const T0 = Math.floor(Date.now() / MINUTE) * MINUTE;
const UNKNOWN = 'case_' + 'f'.repeat(32);
// An address that needs no DNS
const PAGE = (n) => `https://93.184.216.34/${n}`;
const cap = (n) => 'cap_' + String(n).padStart(32, '0');

let sent;
let site; // path -> HTML, or { html, render }, or an Error for a capture that fails
let testEnv;

const headers = (key) => ({ Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' });

async function api(method, path, body, key = TEST_TENANT_KEY) {
  const res = await SELF.fetch(`https://worker.test${path}`, { method, headers: headers(key), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, json: res.status === 204 ? null : await res.json() };
}

async function crawlRoute(handler, body, key = TEST_TENANT_KEY) {
  const ctx = createExecutionContext();
  const request = new Request('https://worker.test/v1/crawls', { method: 'POST', headers: headers(key), body: JSON.stringify(body) });
  const res = await handler(request, testEnv, ctx, null, {});
  await waitOnExecutionContext(ctx);
  return { status: res.status, json: await res.json() };
}
const startCrawl = (body, key) => crawlRoute(handleCreateCrawl, body, key);

const makeCase = async (key) => (await api('POST', '/v1/cases', { name: 'Northwind Ltd' }, key)).json.id;
const read = async (id) => (await api('GET', `/v1/cases/${id}`)).json;
const itemsOf = async (id) => (await read(id)).captures.map((c) => [c.itemNo, new URL(c.url).pathname, c.status]);

async function seedMany(count, { from = 1, tenantId = TENANT, host = 'example.com', createdAt = '2026-12-20T10:00:00.000Z' } = {}) {
  await env.DB.prepare(
    `INSERT INTO captures (id, tenant_id, url, host, ip, status, created_at)
     WITH RECURSIVE n(i) AS (SELECT ?1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1 + ?2 - 1)
     SELECT 'cap_' || printf('%032d', i), ?3, 'https://' || ?5 || '/' || i, ?5, '1.2.3.4', 'failed', ?4 FROM n`,
  ).bind(from, count, tenantId, createdAt, host).run();
}
const fill = async (caseId, count) => {
  await seedMany(count);
  const { status } = await api('POST', `/v1/cases/${caseId}/captures`, { host: 'example.com' });
  expect(status).toBe(200);
};

/** A file record of the account as an item of the case. */
const addFile = (caseId) => env.DB.batch([
  env.DB.prepare(
    `INSERT INTO file_records (id, tenant_id, created_at, tool, note, file_count, total_bytes, bundle_hash, key_id, timestamp_status, qualified_timestamp_status, datapackage, digest)
     VALUES (?1, ?2, ?3, 'other', '', 1, 70, 'sha256:b', 'ab487612', 'present', 'skipped', '{"resources":[]}', '{}')`,
  ).bind('rec_' + '1'.repeat(32), TENANT, '2026-12-24T10:00:00.000Z'),
  env.DB.prepare("INSERT INTO case_records (case_id, record_id, item_no, added_at) VALUES (?1, ?2, 900, '2026-12-24T10:00:00.000Z')").bind(caseId, 'rec_' + '1'.repeat(32)),
]);

async function consume() {
  for (const { body } of sent.splice(0)) {
    const page = site[new URL(body.url).pathname] ?? '<p>Page</p>';
    if (page instanceof Error) {
      await failCapture(env.DB, body.captureId, page.message);
      continue;
    }
    const html = `captures/${body.captureId}/rendered.html`;
    await env.BUCKET.put(html, page.html ?? page);
    await completeCapture(env.DB, body.captureId, { html }, null, 'full', { httpStatus: 200, ...page.render });
    await detectChange(testEnv, body.captureId);
    await addWatchedCapture(testEnv, body.captureId);
  }
}

async function tick(minute) {
  const ctx = createExecutionContext();
  await handleScheduledTick({ scheduledTime: T0 + minute * MINUTE }, testEnv, ctx);
  await advanceCrawls(testEnv, ctx, new Date(T0 + minute * MINUTE), {});
  await waitOnExecutionContext(ctx);
}

/** One run of a schedule, from its start to its last capture. */
async function run(scheduleId, minute) {
  await env.DB.prepare('UPDATE schedules SET next_run_at = ? WHERE id = ?').bind(new Date(T0 + minute * MINUTE).toISOString(), scheduleId).run();
  for (let m = minute; m < minute + 3; m++) {
    await tick(m);
    await consume();
  }
}

const schedule = (fields = {}) => api('POST', '/v1/schedules', { name: 'Watch', cron: '0 0 1 1 *', ...(fields.urls ? {} : { url: PAGE(1) }), ...fields });

beforeEach(async () => {
  sent = [];
  site = {};
  testEnv = {
    ...env,
    CAPTURE_QUEUE: { async sendBatch(messages) { sent.push(...messages); } },
    EMAIL_QUEUE: { async send() {} },
  };
  await cleanDb(env.DB);
  for (const { name } of (await env.KV.list()).keys) await env.KV.delete(name);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: TENANT });
  await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: OTHER });
});

describe('adding the captures of a website', () => {
  it('needs no date, and takes those of the account only', async () => {
    const id = await makeCase();
    await seedMany(2);
    await seedMany(1, { from: 10, host: 'other.example' });
    await seedMany(1, { from: 20, tenantId: OTHER });
    const { status, json } = await api('POST', `/v1/cases/${id}/captures`, { host: 'example.com' });
    expect(status).toBe(200);
    expect(json).toMatchObject({ added: 2, alreadyInCase: 0, counts: { captures: 2 } });
    expect((await read(id)).captures.map((c) => c.id)).toEqual([cap(1), cap(2)]);
  });

  it('adds nothing when there are too many, and takes an end alone with a website', async () => {
    const id = await makeCase();
    await seedMany(501);
    await seedMany(1, { from: 900, createdAt: '2026-12-01T10:00:00.000Z' });
    const all = await api('POST', `/v1/cases/${id}/captures`, { host: 'example.com' });
    expect(all.status).toBe(409);
    expect(all.json).toMatchObject({ limitType: 'case_captures', detail: 'A case can hold 500 captures and file records. This one has 0, and you asked to add 502. Nothing was added.' });
    const before = await api('POST', `/v1/cases/${id}/captures`, { host: 'example.com', createdBefore: '2026-12-02T00:00:00Z' });
    expect(before.json).toMatchObject({ added: 1 });
  });
});

describe('a crawl into a case', () => {
  it('puts each page into the case when its capture starts, also one that fails', async () => {
    const id = await makeCase();
    site['/2'] = new Error('Timed out');
    const { status, json } = await startCrawl({ scope: 'list', urls: [PAGE(1), PAGE(2)], caseId: id });
    expect(status).toBe(202);
    expect(json.caseId).toBe(id);
    expect((await read(id)).crawls).toEqual([{ id: json.id, name: null, pagesLeft: 2 }]);

    await tick(1);
    expect(await itemsOf(id)).toEqual([[1, '/1', 'pending'], [2, '/2', 'pending']]);
    await consume();
    await tick(2);
    expect(await itemsOf(id)).toEqual([[1, '/1', 'complete'], [2, '/2', 'failed']]);
    expect((await read(id)).crawls).toEqual([]);
  });

  it('adds a page again although nothing changed: the user asked for it', async () => {
    const id = await makeCase();
    for (const minute of [1, 4]) {
      await startCrawl({ scope: 'list', url: PAGE(1), caseId: id });
      await tick(minute);
      await consume();
      await tick(minute + 1);
    }
    expect(await itemsOf(id)).toEqual([[1, '/1', 'complete'], [2, '/1', 'complete']]);
  });

  it('is refused when its pages do not fit, before anything is captured', async () => {
    const id = await makeCase();
    await fill(id, 499);
    const body = { scope: 'list', urls: [PAGE(1), PAGE(2)], caseId: id };
    const detail = 'A case can hold 500 captures and file records. This one has 499, so a crawl into it can have 1 page at most. This crawl can have 2.';
    expect(await startCrawl(body)).toMatchObject({ status: 409, json: { detail, limitType: 'case_captures' } });
    expect(await crawlRoute(handleEstimateCrawl, body)).toMatchObject({ status: 409, json: { detail } });
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM crawls').first()).n).toBe(0);
    expect((await startCrawl({ scope: 'list', url: PAGE(1), caseId: id })).status).toBe(202);
  });

  it('never puts more than 500 into a case that others filled meanwhile', async () => {
    const id = await makeCase();
    await startCrawl({ scope: 'list', urls: [PAGE(1), PAGE(2)], caseId: id });
    await fill(id, 499);
    await tick(1);
    expect((await read(id)).counts.captures).toBe(500);
    expect(sent).toHaveLength(2); // both pages are captured
  });

  it('counts the files of your own too', async () => {
    const id = await makeCase();
    await fill(id, 498);
    await addFile(id);
    const detail = 'A case can hold 500 captures and file records. This one has 499, so a crawl into it can have 1 page at most. This crawl can have 2.';
    expect(await startCrawl({ scope: 'list', urls: [PAGE(1), PAGE(2)], caseId: id })).toMatchObject({ status: 409, json: { detail } });
    const { json } = await schedule({ urls: [PAGE(1), PAGE(2)], caseId: id });
    await run(json.id, 1);
    expect((await read(id)).counts).toMatchObject({ captures: 499, fileRecords: 1 });
  });

  it('does not take the case of another account, or a wrong ID', async () => {
    const foreign = await makeCase(TEST_TENANT_KEY_B);
    for (const caseId of [foreign, UNKNOWN]) {
      expect(await startCrawl({ scope: 'list', url: PAGE(1), caseId })).toMatchObject({ status: 404, json: { detail: 'Case not found' } });
    }
    expect(await startCrawl({ scope: 'list', url: PAGE(1), caseId: 'x' })).toMatchObject({ status: 400 });
  });

  it('goes on without the case when that is deleted', async () => {
    const id = await makeCase();
    const { json } = await startCrawl({ scope: 'list', url: PAGE(1), caseId: id });
    expect((await api('DELETE', `/v1/cases/${id}`)).status).toBe(204);
    await tick(1);
    expect(sent).toHaveLength(1);
    expect((await api('GET', `/v1/crawls/${json.id}`)).json.caseId).toBe(null);
  });
});

describe('a schedule into a case', () => {
  it('puts the first capture of a page into the case, and then only changed text', async () => {
    const id = await makeCase();
    const { status, json } = await schedule({ urls: [PAGE(1), PAGE(2)], caseId: id });
    expect(status).toBe(201);
    expect(json.caseId).toBe(id);
    expect((await read(id)).schedules).toEqual([{ id: json.id, name: 'Watch', cron: '0 0 1 1 *', paused: false }]);

    await run(json.id, 1);
    expect(await itemsOf(id)).toEqual([[1, '/1', 'complete'], [2, '/2', 'complete']]);
    await run(json.id, 5);
    expect(await itemsOf(id)).toHaveLength(2);
    site['/2'] = '<p>New price</p>';
    await run(json.id, 9);
    expect(await itemsOf(id)).toEqual([[1, '/1', 'complete'], [2, '/2', 'complete'], [3, '/2', 'complete']]);
  });

  it('compares with the case, not with a capture the case does not have', async () => {
    const id = await makeCase();
    const { json } = await schedule({ caseId: id });
    await run(json.id, 1);
    site['/1'] = '<p>New price</p>';
    // The user captures the changed page, but not into the case
    await startCrawl({ scope: 'list', url: PAGE(1) });
    await tick(5);
    await consume();
    expect(await itemsOf(id)).toHaveLength(1);
    await run(json.id, 9);
    expect(await itemsOf(id)).toHaveLength(2);
  });

  it('does not take a cookie notice for changed text (phase 0361)', async () => {
    const id = await makeCase();
    const { json } = await schedule({ caseId: id });
    await run(json.id, 1);
    site['/1'] = '<p>Page</p><div id="onetrust-consent-sdk"><p>We use cookies</p></div>';
    await run(json.id, 5);
    expect(await itemsOf(id)).toHaveLength(1);
  });

  it('leaves out captures that fail', async () => {
    const id = await makeCase();
    site['/1'] = new Error('Timed out');
    const { json } = await schedule({ caseId: id });
    await run(json.id, 1);
    expect(await itemsOf(id)).toEqual([]);
  });

  it.each([
    ['a block page', { httpStatus: 403 }],
    ['a login form', { loginWall: 'form' }],
  ])('leaves out %s, and then the page it has already', async (_, render) => {
    const id = await makeCase();
    const { json } = await schedule({ caseId: id });
    await run(json.id, 1);
    site['/1'] = { html: '<p>Please wait</p>', render };
    await run(json.id, 5);
    expect(await itemsOf(id)).toHaveLength(1);
    // The owner puts the block page into the case
    const refused = await env.DB.prepare('SELECT id FROM captures ORDER BY created_at DESC LIMIT 1').first('id');
    expect((await api('POST', `/v1/cases/${id}/captures`, { captureIds: [refused] })).json).toMatchObject({ added: 1 });
    delete site['/1'];
    await run(json.id, 9);
    expect(await itemsOf(id)).toHaveLength(2);
    site['/1'] = '<p>New price</p>';
    await run(json.id, 13);
    expect(await itemsOf(id)).toHaveLength(3);
  });

  it('adds a page that is gone, which is a change', async () => {
    const id = await makeCase();
    const { json } = await schedule({ caseId: id });
    await run(json.id, 1);
    site['/1'] = { html: '<p>Not found</p>', render: { httpStatus: 404 } };
    await run(json.id, 5);
    expect(await itemsOf(id)).toHaveLength(2);
  });

  it('does not compare with a capture in another window', async () => {
    const id = await makeCase();
    const { json } = await schedule({ caseId: id });
    await run(json.id, 1);
    // The owner has the page as a phone shows it in the case too
    await startCrawl({ scope: 'list', url: PAGE(1), caseId: id });
    await tick(5);
    site['/1'] = '<p>Page for phones</p>';
    await consume();
    await env.DB.prepare("UPDATE captures SET capture_settings = '{\"viewport\":{\"width\":390,\"height\":844}}' WHERE schedule_id IS NULL").run();
    expect(await itemsOf(id)).toHaveLength(2);
    delete site['/1'];
    await run(json.id, 9);
    expect(await itemsOf(id)).toHaveLength(2);
  });

  it('goes on when the case is full, and adds nothing more', async () => {
    const id = await makeCase();
    await fill(id, 499);
    const { json } = await schedule({ urls: [PAGE(1), PAGE(2)], caseId: id });
    await run(json.id, 1);
    expect((await read(id)).counts.captures).toBe(500);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM captures WHERE schedule_id = ? AND status = 'complete'").bind(json.id).first()).n).toBe(2);
    expect((await schedule({ caseId: id })).status).toBe(409);
  });

  it('can start and stop with a change of the schedule, and tells the case', async () => {
    const id = await makeCase();
    const { json } = await schedule();
    expect(json.caseId).toBe(null);
    expect((await api('PATCH', `/v1/schedules/${json.id}`, { caseId: id })).json.caseId).toBe(id);
    expect((await api('GET', '/v1/schedules')).json.data[0].caseId).toBe(id);
    expect((await api('PATCH', `/v1/schedules/${json.id}`, { caseId: null })).json.caseId).toBe(null);
    expect((await read(id)).schedules).toEqual([]);
  });

  it('does not take the case of another account, and forgets a deleted one', async () => {
    const foreign = await makeCase(TEST_TENANT_KEY_B);
    expect(await schedule({ caseId: foreign })).toMatchObject({ status: 404, json: { detail: 'Case not found' } });
    const id = await makeCase();
    const { json } = await schedule({ caseId: id });
    expect((await api('PATCH', `/v1/schedules/${json.id}`, { caseId: foreign })).status).toBe(404);
    await api('DELETE', `/v1/cases/${id}`);
    expect((await api('GET', `/v1/schedules/${json.id}`)).json.caseId).toBe(null);
  });

  it('may have the case in its estimate, which it does not change', async () => {
    const { status, json } = await api('POST', '/v1/schedules/estimate', { cron: '0 0 * * *', url: PAGE(1), caseId: await makeCase() });
    expect(status).toBe(200);
    expect(json.capturesPerRun).toBe(1);
  });
});
