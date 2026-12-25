// tva
// The signed list of a crawl (phase 0294): the tick that signs it, the ZIP, the
// verification page and the webhook event. The crawls are written to D1 as the
// engine leaves them, and one tick of the cron ends and signs them.

import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { advanceCrawls, createCrawl } from '../src/crawls.js';
import { signCrawlList, NEXT_LIST } from '../src/crawl-manifest.js';
import { listTenantObjectKeys, upsertNotificationPreferences, createSchedule } from '../src/db.js';
import { getSigningKeys } from '../src/signing.js';
import { verifyWacz } from '../src/verify.js';
import { TEST_TENANT_KEY, TEST_TENANT_KEY_B, cleanDb, seedApiKey, seedWebhook } from './fixtures.js';
import { fetchMock } from './fetch-mock.js';
import { stubTsa } from './tsa-stub.js';

const MINUTE = 60 * 1000;
const T0 = Math.floor(Date.now() / MINUTE) * MINUTE;
const ORIGIN = 'https://api.webresourceledger.com';
const TSA = 'http://tsa.test/ts';
const QTSA = 'http://qtsa.test/ts';
const LOGS = 'https://logs.test/';
const HOST = 'https://old.example.edu';
const SCHEDULE = 'sch_' + 'c'.repeat(32);
const cap = (n) => 'cap_' + String(n).padStart(32, '0');
const hash = (n) => 'sha256:' + String(n).padStart(64, '0');
const text = (bytes) => new TextDecoder().decode(bytes);
const iso = (minute) => new Date(T0 + minute * MINUTE).toISOString();

let testEnv;
let logs;
let emails;
let hooks;
let testNumber = 0;

/** Answers the timestamp authorities and the log endpoint, and nothing else. */
function network({ tsaDown = false } = {}) {
  fetchMock.deactivate();
  fetchMock.activate();
  fetchMock.disableNetConnect();
  if (tsaDown) fetchMock.get(new URL(TSA).origin).intercept({ path: '/ts', method: 'POST' }).reply(500, 'down').persist();
  else stubTsa(fetchMock, TSA);
  stubTsa(fetchMock, QTSA);
  fetchMock.get(new URL(LOGS).origin).intercept({ path: '/', method: 'POST' })
    .reply(200, ({ body }) => { logs.push(body); return '{}'; }).persist();
}

async function tick(minute = 0, tickEnv = testEnv) {
  const ctx = createExecutionContext();
  await advanceCrawls(tickEnv, ctx, new Date(T0 + minute * MINUTE), {
    fetchImpl: async () => new Response('', { status: 404 }),
    resolvers: { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] },
  });
  await waitOnExecutionContext(ctx);
}

const PAGES = [
  { path: '/', state: 'captured', by: 'start' },
  { path: '/staff/', state: 'captured', on: 1, depth: 1 },
  { path: '/old', state: 'captured', on: 1, depth: 1, finalUrl: `${HOST}/new` },
  { path: '/map', state: 'failed', on: 1, depth: 1, error: 'Page did not finish loading within 20 seconds.' },
  { path: '/admin/', state: 'left_out', reason: 'robots', on: 2, depth: 2 },
  { path: '/new', state: 'left_out', reason: 'duplicate', on: 1, depth: 1, captureOf: 3 },
];

/** A crawl whose pages are all done, so that the next tick ends it. */
async function seedCrawl({ pages = PAGES, urls = [`${HOST}/`], scope = 'host', endReason = null, tenantId = 'default', ...rest } = {}) {
  const { id } = await createCrawl(env.DB, {
    tenantId, scope, urls, maxPages: 300, name: 'Private label', sitemap: true, now: new Date(T0 - 12 * MINUTE), ...rest,
  });
  await env.DB.batch([
    env.DB.prepare('DELETE FROM crawl_pages WHERE crawl_id = ?').bind(id),
    env.DB.prepare('UPDATE crawls SET end_reason = ?, outside_links = 402, hosts = ? WHERE id = ?').bind(endReason, scope === 'list' ? null : JSON.stringify({
      'old.example.edu': { start: 1, robots: { status: 200, sha256: hash(77), startAllowed: true, crawlDelay: 5 }, sitemapUrls: 96 },
    }), id),
    ...pages.flatMap((page, i) => {
      const n = i + 1;
      const captured = page.state === 'captured';
      return [
        env.DB.prepare(
          `INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, depth, found_by, found_on, state, reason, capture_id, http_status, final_url, links_read)
           VALUES (?, ?, ?, ?, 'old.example.edu', ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        ).bind(id, n, HOST + page.path, HOST + page.path, page.depth ?? 0, page.by ?? 'link', page.on ?? null, page.state, page.reason ?? null,
          page.captureOf ? cap(page.captureOf) : page.state === 'left_out' ? null : cap(n), captured ? 200 : null, page.finalUrl ?? null),
        ...(page.state === 'left_out' ? [] : [env.DB.prepare(
          'INSERT INTO captures (id, tenant_id, url, status, created_at, completed_at, error, wacz, crawl_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ).bind(cap(n), tenantId, HOST + page.path, captured ? 'complete' : 'failed', iso(-11), captured ? iso(-10) : null, page.error ?? null,
          captured ? JSON.stringify({ key: `captures/${hash(900 + n)}.wacz`, bundleHash: hash(n), size: 1000 }) : null, id)]),
      ];
    }),
  ]);
  return id;
}

const get = (path, { key, accept, method } = {}) => SELF.fetch(ORIGIN + path, {
  method, headers: { 'CF-Connecting-IP': `203.0.113.${testNumber}`, ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(accept ? { Accept: accept } : {}) },
});
const getCrawl = async (id, key = TEST_TENANT_KEY) => (await get(`/v1/crawls/${id}`, { key })).json();
const getList = async (id) => new Uint8Array(await (await get(`/v1/crawls/${id}/manifest`)).arrayBuffer());
const recordOf = (zip) => JSON.parse(text(unzipSync(zip)['crawl.json']));
const verify = async (id) => (await get(`/v1/verify/${id}`)).json();
const page = async (id) => (await get(`/v1/verify/${id}`, { accept: 'text/html' })).text();
const check = (body, name) => body.checks.find((c) => c.name === name);
const row = (id) => env.DB.prepare('SELECT manifest_state, manifest_hash FROM crawls WHERE id = ?').bind(id).first();
const events = (name) => logs.filter((body) => body.includes(`\\"event\\":\\"${name}\\"`) || body.includes(`"event":"${name}"`));

beforeEach(async () => {
  testNumber++; // public requests are limited per IP address
  logs = [];
  emails = [];
  hooks = [];
  testEnv = {
    ...env,
    TSA_URL: TSA,
    QUALIFIED_TSA_URL: QTSA,
    CORALOGIX_ENDPOINT: LOGS,
    CORALOGIX_SEND_KEY: 'k',
    CAPTURE_QUEUE: { async sendBatch() {} },
    EMAIL_QUEUE: { async send(body) { emails.push(body); } },
    WEBHOOK_QUEUE: { async send(body) { hooks.push({ ...body, stored: (await env.BUCKET.list({ prefix: 'crawls/' })).objects.length }); } },
  };
  await cleanDb(env.DB);
  for (const { key } of (await env.BUCKET.list({ prefix: 'crawls/' })).objects) await env.BUCKET.delete(key);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default' });
  await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: 'gh-2002' });
  await upsertNotificationPreferences(env.DB, 'default', { email: 'user@example.com', emailVerified: true });
  network();
});
afterEach(() => fetchMock.deactivate());

describe('the signed list of a crawl', () => {
  it('is a ZIP that WRL signs and timestamps when the crawl ends', async () => {
    const id = await seedCrawl();
    await tick();

    const res = await get(`/v1/crawls/${id}/manifest`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/zip');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const stamp = iso(0).replace(/\.\d+/, '').replace(/[-:]/g, '');
    expect(res.headers.get('Content-Disposition')).toBe(`attachment; filename="wrl-crawl-old-example-edu-${stamp}.zip"`);

    const zip = new Uint8Array(await res.arrayBuffer());
    expect(Object.keys(unzipSync(zip))).toEqual(['crawl.json', 'README.txt', 'datapackage.json', 'datapackage-digest.json']);
    const { publicKeyBytes, keyId } = await getSigningKeys(env);
    const readme = text(unzipSync(zip)['README.txt']);
    expect(readme).toContain(`The ID of the key is ${keyId}.`);
    expect(readme).toContain(`wrl-verify wrl-crawl-old-example-edu-${stamp}.zip --key-file wrl-key.txt`);
    const { verified, checks } = await verifyWacz(zip, publicKeyBytes);
    expect(verified).toBe(true);
    expect(checks.map((c) => [c.name, c.status])).toEqual([
      ['artifactHashes', 'pass'], ['bundleHash', 'pass'], ['signature', 'pass'], ['timestamp', 'pass'],
    ]);
    expect(JSON.parse(text(unzipSync(zip)['datapackage.json']))).toMatchObject({
      profile: 'data-package', title: 'WRL crawl of old.example.edu', created: iso(0), wrlRecord: { kind: 'crawl' },
    });
  });

  it('has the settings, robots.txt, each capture with its hashes, what failed and what was left out', async () => {
    const id = await seedCrawl();
    await tick();
    const capture = (n, more) => ({
      captureId: cap(n), capturedAt: iso(-10), httpStatus: 200, bundleHash: hash(n), waczSha256: hash(900 + n), verifyUrl: `${ORIGIN}/v1/verify/${cap(n)}`, ...more,
    });
    expect(recordOf(await getList(id))).toEqual({
      recordType: 'wrl-crawl',
      recordVersion: 1,
      issuer: { name: 'Web Resource Ledger', origin: ORIGIN },
      crawl: {
        id,
        startUrls: [`${HOST}/`],
        scope: 'host',
        pathPrefix: null,
        maxDepth: null,
        maxPages: 300,
        sitemap: true,
        robots: 'respect',
        status: 'complete',
        endReason: 'all_pages_done',
        startedAt: iso(-12),
        finishedAt: iso(0),
        hosts: [{
          host: 'old.example.edu', robots: { status: 200, startAllowed: true, crawlDelay: 5, sha256: hash(77) }, sitemapUrls: 96, sitemapError: null, refused: null,
        }],
        linksOutsideScope: 402,
        notListed: 0,
      },
      counts: { found: 6, captured: 3, failed: 1, leftOut: 2 },
      captures: [
        capture(1, { url: `${HOST}/`, depth: 0, foundBy: 'start', foundOn: null }),
        capture(2, { url: `${HOST}/staff/`, depth: 1, foundBy: 'link', foundOn: `${HOST}/` }),
        capture(3, { url: `${HOST}/old`, finalUrl: `${HOST}/new`, depth: 1, foundBy: 'link', foundOn: `${HOST}/` }),
      ],
      failed: [{ url: `${HOST}/map`, foundBy: 'link', foundOn: `${HOST}/`, captureId: cap(4), error: 'Page did not finish loading within 20 seconds.' }],
      leftOut: [
        { url: `${HOST}/admin/`, foundBy: 'link', foundOn: `${HOST}/staff/`, reason: 'robots' },
        { url: `${HOST}/new`, foundBy: 'link', foundOn: `${HOST}/`, reason: 'duplicate', duplicateOf: `${HOST}/old` },
      ],
    });
  });

  it('leaves out the name of the crawl, which only the account may read', async () => {
    const id = await seedCrawl();
    await tick();
    expect(Object.values(unzipSync(await getList(id))).map(text).join()).not.toContain('Private label');
    expect(await page(id)).not.toContain('Private label');
    expect(JSON.stringify(await verify(id))).not.toContain('Private label');
  });

  it('gets the same hash when it is made twice', async () => {
    const id = await seedCrawl();
    await tick();
    const { manifest_hash: first } = await row(id);
    expect(first).toMatch(/^sha256:[a-f0-9]{64}$/);
    await env.DB.prepare("UPDATE crawls SET manifest_state = 'due', manifest_hash = NULL WHERE id = ?").bind(id).run();
    await tick(3);
    expect(await row(id)).toEqual({ manifest_state: 'done', manifest_hash: first });
  });

  it('gets a qualified timestamp when the captures of the crawl do', async () => {
    const kinds = async (id) => {
      const { signedData } = JSON.parse(text(unzipSync(await getList(id))['datapackage-digest.json']));
      return signedData.signatures.map((s) => s.type);
    };
    const own = await seedCrawl({ qualifiedTimestamp: true });
    await tick();
    expect(await kinds(own)).toEqual(['self', 'rfc3161', 'rfc3161_qualified']);
    await env.DB.prepare('DELETE FROM captures').run();
    await env.DB.prepare("UPDATE tenants SET eidas_qualified = 1 WHERE id = 'default'").run();
    const account = await seedCrawl();
    await tick(1);
    expect(await kinds(account)).toEqual(['self', 'rfc3161', 'rfc3161_qualified']);
    await env.DB.prepare('DELETE FROM captures').run();
    const not = await seedCrawl({ qualifiedTimestamp: false });
    await tick(2);
    expect(await kinds(not)).toEqual(['self', 'rfc3161']);
  });

  it('is made for a list and for a cancelled crawl, not for a run of a schedule with a list', async () => {
    const list = await seedCrawl({ scope: 'list', pages: PAGES.slice(0, 2) });
    await tick();
    expect(recordOf(await getList(list)).crawl).toMatchObject({ scope: 'list', startUrls: null, robots: null, hosts: [] });
    await env.DB.prepare('DELETE FROM captures').run();
    const cancelled = await seedCrawl({ endReason: 'cancelled', pages: [PAGES[0], { path: '/x', state: 'left_out', reason: 'cancelled' }] });
    await tick(1);
    expect(recordOf(await getList(cancelled)).crawl).toMatchObject({ status: 'cancelled', endReason: 'cancelled' });
    await env.DB.prepare('DELETE FROM captures').run();
    await createSchedule(env.DB, SCHEDULE, 'default', `${HOST}/`, 'Daily', '0 0 * * *', iso(9999));
    const run = await seedCrawl({ scope: 'list', scheduleId: SCHEDULE, pages: PAGES.slice(0, 2) });
    await tick(2);
    expect(await row(run)).toEqual({ manifest_state: null, manifest_hash: null });
    expect((await get(`/v1/crawls/${run}/manifest`)).status).toBe(404);
    expect((await get(`/v1/verify/${run}`)).status).toBe(404);
  });

  it('stays below the CPU limit with 10,000 captures and 10,000 pages left out', async () => {
    const id = await seedCrawl({ pages: [] });
    const counter = 'WITH RECURSIVE counter(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM counter WHERE i < ?2)';
    await env.DB.prepare(
      `INSERT INTO captures (id, tenant_id, url, status, created_at, completed_at, wacz, crawl_id)
       ${counter} SELECT printf('cap_%032d', i), 'default', '${HOST}/a-page-with-a-long-address/' || i, 'complete', ?3, ?3,
         json_object('bundleHash', printf('sha256:%064d', i), 'key', printf('captures/sha256:%064d.wacz', i)), ?1 FROM counter`,
    ).bind(id, 10_000, iso(-5)).run();
    await env.DB.prepare(
      `INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, found_by, found_on, state, reason, capture_id, http_status, links_read)
       ${counter} SELECT ?1, i, '${HOST}/a-page-with-a-long-address/' || i, i, 'old.example.edu', 'link', 1,
         IIF(i > 10000, 'left_out', 'captured'), IIF(i > 10000, 'page_limit', NULL), IIF(i > 10000, NULL, printf('cap_%032d', i)), 200, 1 FROM counter`,
    ).bind(id, 20_000).run();
    const start = performance.now();
    await tick();
    const signed = performance.now();
    const body = await verify(id);
    const checked = performance.now();
    expect(check(body, 'captures')).toEqual({ name: 'captures', status: 'pass', detail: '10,000 of 10,000 captures have the hash given in the list' });
    // A cron run may take 30 seconds of CPU, a request as well
    expect(signed - start).toBeLessThan(15_000);
    expect(checked - signed).toBeLessThan(15_000);
    const html = await page(id);
    expect(html).toContain('The first 1,000 of 10,000 pages are shown. The signed list has all of them.');
    expect(html.length).toBeLessThan(1_500_000);
  }, 60_000);
});

it('leaves out the pages a crawl did not capture before their addresses fill the memory', async () => {
  const id = await seedCrawl({ pages: [PAGES[0]] });
  await env.DB.prepare(
    `INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, found_by, found_on, state, reason, links_read)
     WITH RECURSIVE counter(i) AS (SELECT 2 UNION ALL SELECT i + 1 FROM counter WHERE i < 10001)
     SELECT ?1, i, '${HOST}/' || i || printf('%.*c', 1950, 'x'), i, 'old.example.edu', 'link', 1, 'left_out', 'page_limit', 1 FROM counter`,
  ).bind(id).run();
  await tick();
  const zip = unzipSync(await getList(id));
  expect(zip['crawl.json'].length).toBeLessThan(18_000_000);
  const { crawl, counts, leftOut } = recordOf(await getList(id));
  expect(counts.leftOut).toBe(10_000);
  expect(leftOut.length).toBeGreaterThan(5000);
  expect(crawl.notListed).toBe(10_000 - leftOut.length);
}, 60_000);

describe('GET /v1/crawls/{crawlId}/manifest', () => {
  it('answers 409 while the crawl runs, and the crawl has no links to it yet', async () => {
    const id = await seedCrawl({ pages: [{ path: '/', state: 'capturing' }] });
    const res = await get(`/v1/crawls/${id}/manifest`);
    expect(res.status).toBe(409);
    expect((await res.json()).detail).toBe('The signed list is made when the crawl ends. This crawl is still running.');
    expect((await get(`/v1/verify/${id}`)).status).toBe(409);
    expect(await getCrawl(id)).toMatchObject({ manifestUrl: null, verifyUrl: null });
  });

  it('says so while the list of a crawl that has ended is not signed yet', async () => {
    network({ tsaDown: true });
    const id = await seedCrawl();
    await tick();
    const res = await get(`/v1/crawls/${id}/manifest`);
    expect(res.status).toBe(409);
    expect((await res.json()).detail).toBe('The signed list of this crawl is being made. Try again in a minute.');
    expect(res.headers.get('Retry-After')).toBe('60');
  });

  it('answers 404 for a crawl that does not exist', async () => {
    for (const path of ['/v1/crawls/{}/manifest', '/v1/verify/{}']) {
      const res = await get(path.replace('{}', 'crl_' + 'f'.repeat(32)));
      expect(res.status).toBe(404);
      expect((await res.json()).detail).toBe('Crawl not found');
    }
  });

  it('is public, like a capture, and is linked from the crawl', async () => {
    const id = await seedCrawl();
    await tick();
    expect(await getCrawl(id)).toMatchObject({ manifestUrl: `${ORIGIN}/v1/crawls/${id}/manifest`, verifyUrl: `${ORIGIN}/v1/verify/${id}` });
    expect((await get(`/v1/crawls/${id}/manifest`, { key: TEST_TENANT_KEY_B })).status).toBe(200);
    // The crawl itself is not
    expect((await get(`/v1/crawls/${id}`)).status).toBe(401);
    expect((await get(`/v1/crawls/${id}`, { key: TEST_TENANT_KEY_B })).status).toBe(404);
  });

  it('answers HEAD, and is there on the host that only verifies', async () => {
    const id = await seedCrawl();
    await tick();
    for (const path of [`/v1/crawls/${id}/manifest`, `/v1/verify/${id}`]) {
      const head = await get(path, { method: 'HEAD' });
      expect([head.status, await head.text()]).toEqual([200, '']);
      expect((await SELF.fetch(`https://verify.webresourceledger.com${path}`)).status).toBe(200);
    }
    expect((await SELF.fetch(`https://verify.webresourceledger.com/v1/crawls/${id}`)).status).toBe(404);
  });

  it('goes with the account', async () => {
    const id = await seedCrawl();
    await tick();
    const { keys } = await listTenantObjectKeys(env.DB, 'default');
    const [{ key }] = (await env.BUCKET.list({ prefix: 'crawls/' })).objects;
    expect(key).toContain(id);
    expect(keys).toContain(key);
  });
});

describe('GET /v1/verify/{crawlId}', () => {
  it('checks the list, the signature, the timestamp and each capture', async () => {
    const id = await seedCrawl();
    await tick();
    const res = await get(`/v1/verify/${id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const body = await res.json();
    expect(body.verified).toBe(true);
    expect(body.checks).toEqual([
      { name: 'artifactHashes', status: 'pass' }, { name: 'bundleHash', status: 'pass' }, { name: 'signature', status: 'pass' }, { name: 'timestamp', status: 'pass' },
      { name: 'captures', status: 'pass', detail: '3 of 3 captures have the hash given in the list' },
    ]);
    expect(body.crawl).toMatchObject({ id, startUrls: [`${HOST}/`], status: 'complete', counts: { captured: 3 }, finishedAt: iso(0) });
    expect(body.crawl.manifestUrl).toBe(`${ORIGIN}/v1/crawls/${id}/manifest`);
    expect(body.signing).toMatchObject({ bundleHash: (await row(id)).manifest_hash, timestamp: { tsa: TSA } });
  });

  it('fails when an entry of the stored list was changed', async () => {
    const id = await seedCrawl();
    await tick();
    const [{ key }] = (await env.BUCKET.list({ prefix: 'crawls/' })).objects;
    const { customMetadata } = await env.BUCKET.head(key);
    const files = unzipSync(await getList(id));
    files['crawl.json'] = new TextEncoder().encode(text(files['crawl.json']).replace(hash(2), hash(3)));
    await env.BUCKET.put(key, zipSync(files, { level: 0 }), { customMetadata });
    const body = await verify(id);
    expect(body.verified).toBe(false);
    expect(check(body, 'artifactHashes').status).toBe('fail');
    expect(await page(id)).toContain('Not verified');
  });

  it('fails when the stored list is the signed list of another crawl', async () => {
    const id = await seedCrawl();
    await tick();
    const [{ key }] = (await env.BUCKET.list({ prefix: 'crawls/' })).objects;
    await env.DB.prepare('DELETE FROM captures').run();
    const other = await seedCrawl({ maxPages: 7 });
    await tick(1);
    const stored = (await env.BUCKET.list({ prefix: 'crawls/', include: ['customMetadata'] })).objects.find((o) => o.key !== key);
    await env.BUCKET.put(key, await getList(other), { customMetadata: stored.customMetadata });
    const body = await verify(id);
    expect(body.verified).toBe(false);
    expect(check(body, 'bundleHash')).toEqual({ name: 'bundleHash', status: 'fail', detail: 'This is not the list WRL signed for this crawl' });
  });

  it('fails when a capture no longer has the hash in the list', async () => {
    const id = await seedCrawl();
    await tick();
    await env.DB.prepare("UPDATE captures SET wacz = json_set(wacz, '$.bundleHash', ?) WHERE id = ?").bind(hash(999), cap(2)).run();
    const body = await verify(id);
    expect(body.verified).toBe(false);
    expect(check(body, 'captures')).toEqual({ name: 'captures', status: 'fail', detail: '2 of 3 captures have the hash given in the list. 1 has another one.' });
  });

  it('says how many captures are no longer available, and stays verified', async () => {
    const id = await seedCrawl();
    await tick();
    await env.DB.prepare("UPDATE captures SET quarantined = 1, quarantined_at = ?, quarantine_reason = 'MALWARE' WHERE id = ?").bind(iso(0), cap(1)).run();
    await env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(cap(2)).run();
    const body = await verify(id);
    expect(body.verified).toBe(true);
    expect(check(body, 'captures')).toEqual({ name: 'captures', status: 'partial', detail: '1 of 3 captures have the hash given in the list. 2 are no longer available.' });
  });

  it('fails when the stored list is broken', async () => {
    const id = await seedCrawl();
    await tick();
    const [{ key }] = (await env.BUCKET.list({ prefix: 'crawls/' })).objects;
    await env.BUCKET.put(key, (await getList(id)).slice(0, 500));
    expect((await verify(id)).checks.map((c) => c.detail)).toEqual(Array(3).fill('The signed list is not a valid ZIP archive'));
    expect(await page(id)).toContain('The pages are not shown, because the stored list is not the one WRL signed.');
  });

  it('says so when the list is missing in storage', async () => {
    const id = await seedCrawl();
    await tick();
    const [{ key }] = (await env.BUCKET.list({ prefix: 'crawls/' })).objects;
    await env.BUCKET.delete(key);
    const body = await verify(id);
    expect(body.verified).toBe(false);
    expect(body.checks.map((c) => c.status)).toEqual(['fail', 'fail', 'fail']);
    expect((await get(`/v1/crawls/${id}/manifest`)).status).toBe(404);
  });
});

describe('the verification page of a crawl', () => {
  it('shows what was captured, the checks and how the pages were chosen', async () => {
    const id = await seedCrawl();
    await tick();
    const res = await get(`/v1/verify/${id}`, { accept: 'text/html' });
    expect(res.headers.get('Content-Type')).toContain('text/html');
    expect(res.headers.get('Content-Security-Policy')).toContain("script-src 'none'");
    expect(res.headers.get('Vary')).toBe('Accept');
    const html = await res.text();
    expect(html).toContain('<h1>Crawl of old.example.edu</h1>');
    expect(html).toMatch(/3 pages captured on \d+ \w{3} \d{4}, \d\d:\d\d to (\d+ \w{3} \d{4}, )?\d\d:\d\d UTC/);
    for (const sentence of [
      'List unchanged', 'Signature', 'Timestamp', 'Captures match the list', '3 of 3 captures have the hash given in the list',
      `Started at ${HOST}/, followed links on the same host and read the sitemap.`,
      'Limit: 300 pages. robots.txt was followed.',
      'The list shows the pages WRL found by following links and reading the sitemap. The site may have more.',
      'Failed (1)', 'Page did not finish loading within 20 seconds.', 'Left out (2)', 'robots.txt does not allow it',
      'Download the signed list (ZIP)',
    ]) expect(html).toContain(sentence);
    expect(html).toContain(`href="/v1/verify/${cap(2)}"`);
    expect(html).toContain(`href="/v1/crawls/${id}/manifest"`);
    expect(html).not.toContain('<script');
  });

  it('says how a list, a part of a site and a crawl without robots.txt were chosen', async () => {
    const texts = [];
    for (const [minute, crawl] of [
      { scope: 'list', pages: PAGES.slice(0, 2) },
      { scope: 'subdomains', pathPrefix: '/docs/', maxDepth: 2, sitemap: false, ignoreRobots: true },
      { endReason: 'page_limit', pages: [PAGES[0], { path: '/x', state: 'left_out', reason: 'page_limit' }], maxPages: 1 },
      { endReason: 'cancelled', pages: [PAGES[0], { path: '/x', state: 'left_out', reason: 'cancelled' }] },
    ].entries()) {
      await env.DB.prepare('DELETE FROM captures').run();
      const id = await seedCrawl(crawl);
      await tick(minute);
      texts.push(await page(id));
    }
    expect(texts[0]).toContain('The account gave a list of 2 pages. No links were followed.');
    expect(texts[0]).not.toContain('The site may have more');
    expect(texts[1]).toContain(`Started at ${HOST}/ and followed links on the same host and its subdomains, only below /docs/ and at most 2 links from the start.`);
    expect(texts[1]).toContain('robots.txt was not followed: the account has proved that the site is its own.');
    expect(texts[2]).toContain('The crawl reached its limit of 1 page. WRL found 1 more.');
    expect(texts[3]).toContain('The crawl was cancelled. 1 page was not captured.');
  });

  it('escapes addresses and errors, which come from someone else', async () => {
    const id = await seedCrawl({ pages: [
      { path: '/?q=<img src=x onerror=alert(1)>', state: 'captured', by: 'start' },
      { path: '/"onmouseover="alert(1)', state: 'failed', error: '<b>bold</b>' },
    ] });
    await tick();
    const html = await page(id);
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<b>bold</b>');
    expect(html).not.toContain('"onmouseover="');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});

describe('when a list is signed', () => {
  it('waits for the timestamp, and does without one after 10 minutes', async () => {
    network({ tsaDown: true });
    const id = await seedCrawl();
    await tick();
    await tick(9);
    expect((await row(id)).manifest_state).toBe('due');
    expect([emails, hooks]).toEqual([[], []]);
    await tick(11);
    expect((await row(id)).manifest_state).toBe('done');
    const body = await verify(id);
    expect(body.verified).toBe(true);
    expect(check(body, 'timestamp').status).toBe('skip');
    expect(await page(id)).toContain('No independent timestamp was obtained for this list.');
    expect(emails).toHaveLength(1);
  });

  it('gets its timestamp from the next tick when the service is back', async () => {
    network({ tsaDown: true });
    const id = await seedCrawl();
    await tick();
    network();
    await tick(1);
    expect(check(await verify(id), 'timestamp').status).toBe('pass');
    expect(emails).toHaveLength(1);
  });

  it('tells the user once when two ticks overlap', async () => {
    const id = await seedCrawl();
    await seedWebhook(env.DB, 'whk_' + 'a'.repeat(32), { tenantId: 'default', events: ['crawl.complete'] });
    const paused = { ...testEnv, TSA_URL: undefined };
    await env.DB.prepare("UPDATE crawls SET status = 'complete', end_reason = 'all_pages_done', finished_at = ?, counts = '{\"found\":6,\"queued\":0,\"capturing\":0,\"captured\":3,\"failed\":1,\"leftOut\":2,\"reasons\":{\"robots\":1,\"duplicate\":1}}' WHERE id = ?").bind(iso(0), id).run();
    const ctx = createExecutionContext();
    await Promise.all([signCrawlList(testEnv, ctx, new Date(T0)), signCrawlList(paused, ctx, new Date(T0))]);
    await waitOnExecutionContext(ctx);
    expect((await row(id)).manifest_state).toBe('done');
    expect([emails.length, hooks.length]).toEqual([1, 1]);
    expect((await verify(id)).verified).toBe(true);
  });

  it('gives up without a signing key, and the user still hears about the crawl', async () => {
    const id = await seedCrawl();
    await tick(0, { ...testEnv, SIGNING_KEY: undefined });
    expect((await row(id)).manifest_state).toBe('failed');
    expect(emails).toHaveLength(1);
    expect(emails[0].text).not.toContain('Signed list');
    expect(events('crawl.list_error')).toHaveLength(1);
    const res = await get(`/v1/crawls/${id}/manifest`);
    expect(res.status).toBe(404);
    expect((await res.json()).detail).toBe('This crawl has no signed list');
  });

  it('tries again after an error, and a list that keeps failing does not hold up the others for long', async () => {
    const broken = await seedCrawl();
    const down = { ...testEnv, BUCKET: { put: async () => { throw new Error('R2 is down'); } } };
    await tick(0, down);
    expect((await row(broken)).manifest_state).toBe('due');
    await tick(11, down);
    expect((await row(broken)).manifest_state).toBe('failed');
    expect(emails).toHaveLength(1);
  });

  it('lets a list that ends the tick each time wait behind the others, and gives it up', async () => {
    const crashes = await seedCrawl();
    await tick(0, { ...testEnv, BUCKET: { put: async () => { throw new Error('R2 is down'); } } });
    await env.DB.prepare('UPDATE crawls SET list_tries = 3 WHERE id = ?').bind(crashes).run();
    await env.DB.prepare('DELETE FROM captures').run();
    const other = await seedCrawl();
    await tick(1);
    expect([(await row(crashes)).manifest_state, (await row(other)).manifest_state]).toEqual(['due', 'done']);
    await env.DB.prepare('UPDATE crawls SET list_tries = 15 WHERE id = ?').bind(crashes).run();
    await tick(2);
    expect((await row(crashes)).manifest_state).toBe('failed');
    expect(emails).toHaveLength(2);
  });

  it('signs a crawl from before there were lists without telling its account again', async () => {
    await seedWebhook(env.DB, 'whk_' + 'a'.repeat(32), { tenantId: 'default', events: ['crawl.complete'] });
    const id = await seedCrawl();
    await env.DB.prepare("UPDATE crawls SET status = 'complete', end_reason = 'all_pages_done', finished_at = ?, counts = '{\"found\":6,\"captured\":3,\"failed\":1,\"leftOut\":2,\"reasons\":{\"robots\":1,\"duplicate\":1}}' WHERE id = ?").bind(iso(-121), id).run();
    await tick();
    expect((await verify(id)).verified).toBe(true);
    expect([emails, hooks]).toEqual([[], []]);
  });

  it('puts the link into the email', async () => {
    const id = await seedCrawl();
    await tick();
    expect(emails[0].text).toContain(`Signed list of the captures, for anyone to check: ${ORIGIN}/v1/verify/${id}`);
    expect(emails[0].html).toContain(`${ORIGIN}/v1/verify/${id}`);
  });
});

describe('a capture of the crawl that its owner deletes', () => {
  const remove = (n) => get(`/v1/captures/${cap(n)}`, { key: TEST_TENANT_KEY, method: 'DELETE' });
  const DAY = 24 * 60;

  it('is in a new signed list without its address, and the list before is gone', async () => {
    const id = await seedCrawl();
    await tick();
    const before = await row(id);

    expect((await remove(3)).status).toBe(204); // /old, and /new leads to it
    expect((await env.BUCKET.list({ prefix: `crawls/${id}/` })).objects).toEqual([]);
    expect((await get(`/v1/verify/${id}`)).status).toBe(409);
    await tick(DAY);

    const { manifest_state: state, manifest_hash: signed } = await row(id);
    expect(state).toBe('done');
    expect(signed).not.toBe(before.manifest_hash);
    const zip = await getList(id);
    const record = recordOf(zip);
    expect(record.captures.map((c) => c.url)).toEqual([`${HOST}/`, `${HOST}/staff/`]);
    expect(record.deleted).toEqual([{
      captureId: cap(3), capturedAt: iso(-10), bundleHash: hash(3), waczSha256: hash(903), deletedAt: expect.stringMatching(/^20\d\d-/),
    }]);
    // As it was when the crawl ended
    expect(record.counts).toEqual({ found: 6, captured: 3, failed: 1, leftOut: 2 });
    expect(record.crawl.notListed).toBe(1);
    for (const file of Object.values(unzipSync(zip))) expect(text(file)).not.toMatch(/\.edu\/(old|new)\b/);
    expect(text(unzipSync(zip)['README.txt'])).toContain('Deleted    1 capture, by its owner after the crawl');
    expect((await verifyWacz(zip, (await getSigningKeys(env)).publicKeyBytes)).checks.every((c) => c.status !== 'fail')).toBe(true);
  });

  it('is on the page of the crawl with its ID and its times', async () => {
    const id = await seedCrawl();
    await tick();
    await remove(2);
    await tick(DAY);
    const body = await verify(id);
    expect(body.verified).toBe(true);
    expect(check(body, 'captures')).toMatchObject({ status: 'pass', detail: '2 of 2 captures have the hash given in the list' });
    const html = await page(id);
    expect(html).toContain('Deleted (1)');
    expect(html).toContain(`<a href="/v1/verify/${cap(2)}">${cap(2)}</a>`);
    expect(html).not.toContain('/staff/');
  });

  it('leaves the list of pages, and pages that were found on it no longer name it', async () => {
    const id = await seedCrawl();
    await tick();
    await remove(2);
    const { data } = await (await get(`/v1/crawls/${id}/pages`, { key: TEST_TENANT_KEY })).json();
    expect(data.map((p) => p.url)).toEqual(['/', '/old', '/map', '/admin/', '/new'].map((path) => HOST + path));
    expect(data.find((p) => p.url.endsWith('/admin/')).foundOn).toBeNull();
  });

  it('is no longer named as the address the crawl started at', async () => {
    const id = await seedCrawl({ urls: [`${HOST}/`, `${HOST}/staff/`], pages: PAGES.map((p) => (p.path === '/staff/' ? { ...p, by: 'start' } : p)) });
    await tick();
    await remove(2);
    await tick(DAY);
    expect((await getCrawl(id)).startUrls).toEqual([`${HOST}/`, `${HOST}/[deleted]`]);
    expect(recordOf(await getList(id)).crawl.startUrls).toEqual([`${HOST}/`, `${HOST}/[deleted]`]);
  });

  it('can not be deleted while the crawl runs, which would capture it again', async () => {
    const id = await seedCrawl();
    const res = await remove(1);
    expect(res.status).toBe(409);
    expect((await res.json()).detail).toBe(`The crawl that made this capture is still running and could capture the page again. Wait until it ends, or cancel it with POST /v1/crawls/${id}/cancel.`);
  });

  it('does not tell the account about the crawl a second time', async () => {
    await seedWebhook(env.DB, 'whk_' + 'a'.repeat(32), { events: ['crawl.complete'] });
    await seedCrawl();
    await tick();
    expect([emails.length, hooks.length]).toEqual([1, 1]);
    await remove(3);
    await tick(1);
    expect([emails.length, hooks.length]).toEqual([1, 1]);
  });

  it('waits for the timestamp of the new list, however old the crawl is', async () => {
    const id = await seedCrawl();
    await tick();
    await remove(3);
    network({ tsaDown: true });
    await tick(DAY);
    expect((await row(id)).manifest_state).toBe('due');
    network();
    await tick(DAY + 1);
    expect(check(await verify(id), 'timestamp').status).toBe('pass');
  });

  it('is not in a list that was being made when it was deleted', async () => {
    const id = await seedCrawl();
    await env.DB.prepare("UPDATE crawls SET status = 'complete', finished_at = ?, counts = ? WHERE id = ?")
      .bind(iso(-1), JSON.stringify({ found: 6, captured: 3, failed: 1, leftOut: 2, reasons: {} }), id).run();
    let deleted = false;
    const BUCKET = { put: async (...args) => {
      if (!deleted) { deleted = true; expect((await remove(3)).status).toBe(204); }
      return env.BUCKET.put(...args);
    }, delete: (key) => env.BUCKET.delete(key) };
    const sign = async () => {
      const ctx = createExecutionContext();
      await signCrawlList({ ...testEnv, BUCKET }, ctx, new Date(T0));
      await waitOnExecutionContext(ctx);
    };
    await sign();
    expect((await row(id)).manifest_state).toBe('due');
    expect((await env.BUCKET.list({ prefix: `crawls/${id}/` })).objects).toEqual([]);
    await sign();
    expect(recordOf(await getList(id)).deleted).toHaveLength(1);
  });

  it('is not in a list whose pages were read before it was deleted', async () => {
    const id = await seedCrawl();
    await env.DB.prepare("UPDATE crawls SET status = 'complete', finished_at = ?, counts = ? WHERE id = ?")
      .bind(iso(-1), JSON.stringify({ found: 6, captured: 3, failed: 1, leftOut: 2, reasons: {} }), id).run();
    // The deletion comes after the pages of the crawl are read and before its deleted captures are
    let deleted = false;
    const DB = { prepare: (sql) => {
      const statement = env.DB.prepare(sql);
      if (!/FROM deleted_captures WHERE crawl_id = \? ORDER/.test(sql)) return statement;
      return { bind: (...args) => ({ all: async () => {
        if (!deleted) { deleted = true; expect((await remove(3)).status).toBe(204); }
        return statement.bind(...args).all();
      } }) };
    }, batch: (statements) => env.DB.batch(statements) };
    const sign = async () => {
      const ctx = createExecutionContext();
      await signCrawlList({ ...testEnv, DB }, ctx, new Date(T0));
      await waitOnExecutionContext(ctx);
    };
    await sign();
    expect((await row(id)).manifest_state).toBe('due');
    await sign();
    const zip = await getList(id);
    expect(recordOf(zip).deleted).toHaveLength(1);
    for (const file of Object.values(unzipSync(zip))) expect(text(file)).not.toMatch(/\.edu\/(old|new)\b/);
  });

  it('is no longer named by the path the crawl was limited to, when nothing below it is left', async () => {
    const pages = PAGES.map((p) => (p.path === '/staff/' ? { ...p, by: 'start' } : p));
    const id = await seedCrawl({ urls: [`${HOST}/`, `${HOST}/staff/`], pages });
    await env.DB.prepare("UPDATE crawls SET path_prefix = '/staff/' WHERE id = ?").bind(id).run();
    await tick();
    expect(recordOf(await getList(id)).crawl.pathPrefix).toBe('/staff/');
    await remove(2);
    await tick(DAY);
    expect(recordOf(await getList(id)).crawl.pathPrefix).toBe('/[deleted]');
    expect(await page(id)).not.toContain('/staff/');
  });

  it('keeps the path while other pages below it are in the list', async () => {
    const id = await seedCrawl();
    await env.DB.prepare("UPDATE crawls SET path_prefix = '/' WHERE id = ?").bind(id).run();
    await tick();
    await remove(2);
    await tick(DAY);
    expect(recordOf(await getList(id)).crawl.pathPrefix).toBe('/');
  });

  it('can be gone from the list in a browser after five minutes, too', async () => {
    const id = await seedCrawl();
    await tick();
    expect((await get(`/v1/crawls/${id}/manifest`)).headers.get('Cache-Control')).toBe('public, max-age=300');
  });
});

describe('the webhook event crawl.complete', () => {
  it('goes out once, after the list is stored', async () => {
    await seedWebhook(env.DB, 'whk_' + 'a'.repeat(32), { tenantId: 'default', events: ['crawl.complete'] });
    await seedWebhook(env.DB, 'whk_' + 'b'.repeat(32), { tenantId: 'default', events: ['capture.complete'] });
    const id = await seedCrawl();
    await tick();
    await tick(1);
    expect(hooks).toHaveLength(1);
    expect(hooks[0]).toMatchObject({ webhookId: 'whk_' + 'a'.repeat(32), eventType: 'crawl.complete', captureId: null, stored: 1 });
    const payload = JSON.parse(hooks[0].payload);
    expect(payload).toEqual({
      id: hooks[0].eventId,
      type: 'crawl.complete',
      createdAt: expect.any(String),
      data: {
        crawlId: id,
        scheduleId: null,
        status: 'complete',
        endReason: 'all_pages_done',
        startUrls: [`${HOST}/`],
        counts: { found: 6, captured: 3, failed: 1, leftOut: 2 },
        compared: null,
        crawlUrl: `${ORIGIN}/v1/crawls/${id}`,
        manifestUrl: `${ORIGIN}/v1/crawls/${id}/manifest`,
        verificationUrl: `${ORIGIN}/v1/verify/${id}`,
      },
    });
  });

  it('waits for the comparison of a scheduled run, and has its numbers', async () => {
    await seedWebhook(env.DB, 'whk_' + 'a'.repeat(32), { tenantId: 'default', events: ['crawl.complete'] });
    await createSchedule(env.DB, SCHEDULE, 'default', `${HOST}/`, 'Weekly', '0 0 * * 1', iso(9999));
    const first = await seedCrawl({ scheduleId: SCHEDULE, now: new Date(T0 - 60 * MINUTE) });
    await tick();
    expect(await row(first)).toMatchObject({ manifest_state: 'due' });
    await tick(1);
    expect(await row(first)).toMatchObject({ manifest_state: 'done' });
    expect(JSON.parse(hooks[0].payload).data).toMatchObject({ crawlId: first, scheduleId: SCHEDULE, compared: null });

    await env.DB.prepare('UPDATE captures SET id = \'cap_\' || lower(hex(randomblob(16)))').run();
    const pages = [...PAGES.slice(0, 1), { path: '/launch', state: 'captured', on: 1, depth: 1 }];
    const second = await seedCrawl({ scheduleId: SCHEDULE, pages });
    await tick(2);
    await tick(3);
    expect(JSON.parse(hooks[1].payload).data).toMatchObject({
      crawlId: second, compared: { previousCrawlId: first, previousStartedAt: iso(-60), newPages: 1, changedPages: 0, gonePages: 2 },
    });
    // The pages no link leads to are not pages of this run
    const record = recordOf(await getList(second));
    expect(record.counts).toEqual({ found: 2, captured: 2, failed: 0, leftOut: 0 });
    expect(record.leftOut).toEqual([]);
    expect(emails).toEqual([]);
  });

  it('goes out for a cancelled crawl, without links when there is no list', async () => {
    await seedWebhook(env.DB, 'whk_' + 'a'.repeat(32), { tenantId: 'default', events: ['crawl.complete'] });
    await seedCrawl({ endReason: 'cancelled', pages: [PAGES[0], { path: '/x', state: 'left_out', reason: 'cancelled' }] });
    await tick(0, { ...testEnv, SIGNING_KEY: undefined });
    expect(JSON.parse(hooks[0].payload).data).toMatchObject({ status: 'cancelled', manifestUrl: null, verificationUrl: null });
    expect(emails).toEqual([]);
  });

  it('can be chosen when a webhook is registered', async () => {
    const res = await SELF.fetch(`${ORIGIN}/v1/webhooks`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://example.com/hook', events: ['crawl.complete'] }),
    });
    // Refused for http, not for the event
    expect((await res.json()).detail).not.toContain('event');
  });
});

it('the search for the next list reads an index, not all runs', async () => {
  const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${NEXT_LIST}`).all();
  const plan = results.map((r) => r.detail).join();
  expect(plan).toMatch(/USING (COVERING )?INDEX idx_crawls_list/);
  expect(plan).not.toContain('TEMP B-TREE');
});
