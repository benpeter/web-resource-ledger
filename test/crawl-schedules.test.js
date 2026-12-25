// tva
// Crawls on a schedule (phase 0312): the crawl field of a schedule, what a run
// does, and how a run is compared with the one before.
//
// Websites in memory answer the requests, as in crawl.test.js, and consume()
// plays the queue consumer. test/page-change-emails.test.js has the emails.

import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { handleScheduledTick } from '../src/scheduler.js';
import { advanceCrawls } from '../src/crawls.js';
import { compareRuns } from '../src/crawl-compare.js';
import { readLinks } from '../src/crawl-discovery.js';
import { detectChange } from '../src/change-detection.js';
import { estimateSchedule } from '../src/estimate.js';
import {
  completeCapture, failCapture, incrementUsage, computePeriod, createSchedule, createSiteOwnership, updateSiteOwnership, updateSchedule,
} from '../src/db.js';
import { seedApiKey, seedUsageCounter, seedTenantWithTier, cleanDb, TEST_TENANT_KEY, TEST_SCHEDULE_ID } from './fixtures.js';

const MINUTE = 60 * 1000;
const T0 = Math.floor(Date.now() / MINUTE) * MINUTE;
const HOST = 'https://example.com';
const IP = 'https://93.184.216.34';
const NEVER = '2099-01-01T00:00:00.000Z';
const CRAWL = { scope: 'host', pathPrefix: null, maxDepth: null, maxPages: 100, sitemap: false, robots: 'respect' };
const PAID = { paymentMethodAddedAt: '2026-01-01T00:00:00.000Z' };

let sent;
let site; // path -> HTML, or { status, html, error, partial, render }
let testEnv;
let deps;

// Without text, so that other links don't make another text
const links = (...paths) => paths.map((path) => `<a href="${path}"></a>`).join('');
const pageOf = (path) => {
  const page = site[path] ?? { status: 404, html: 'Not found' };
  return typeof page === 'string' ? { status: 200, html: page } : { status: 200, html: '', ...page };
};

async function consume() {
  for (const { body } of sent.splice(0)) {
    const url = new URL(body.url);
    const page = pageOf(url.pathname + url.search);
    if (page.error) {
      await failCapture(env.DB, body.captureId, page.error);
      continue;
    }
    const html = `captures/${body.captureId}/rendered.html`;
    await env.BUCKET.put(html, page.html);
    await completeCapture(env.DB, body.captureId, { html }, null, page.partial ? 'partial' : 'full', { httpStatus: page.status, ...page.render });
    await env.DB.prepare("UPDATE captures SET completed_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(body.captureId).run();
    await incrementUsage(env.DB, body.tenantId, { captures: 1 });
    await readLinks(testEnv, body.captureId);
    await detectChange(testEnv, body.captureId);
  }
}

async function tick(minute, tickEnv = testEnv) {
  const ctx = createExecutionContext();
  await handleScheduledTick({ scheduledTime: T0 + minute * MINUTE }, tickEnv, ctx);
  await advanceCrawls(tickEnv, ctx, new Date(T0 + minute * MINUTE), deps);
  await waitOnExecutionContext(ctx);
}

const due = (minute) => env.DB.prepare('UPDATE schedules SET next_run_at = ? WHERE id = ?').bind(new Date(T0 + minute * MINUTE).toISOString(), TEST_SCHEDULE_ID).run();

/** Starts a run at a minute and lets it go on for some more. Returns the id of the run. */
async function run(minute, minutes = 8) {
  await due(minute);
  for (let m = minute; m < minute + minutes; m++) {
    await tick(m);
    await consume();
  }
  return env.DB.prepare('SELECT id FROM crawls ORDER BY created_at DESC LIMIT 1').first('id');
}

const schedule = (crawl = {}, { url = `${HOST}/`, urls = null } = {}) =>
  createSchedule(env.DB, TEST_SCHEDULE_ID, 'default', url, 'Weekly', '0 0 1 1 *', NEVER, urls, null, { ...CRAWL, ...crawl });

async function api(path, { method = 'GET', body } = {}) {
  const response = await SELF.fetch(`https://api.example.test${path}`, {
    method,
    headers: { Authorization: `Bearer ${TEST_TENANT_KEY}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, json: await response.json() };
}
const getCrawl = async (id) => (await api(`/v1/crawls/${id}`)).json;
const getPages = async (id, query = '') => (await api(`/v1/crawls/${id}/pages${query}`)).json.data;
const getSchedule = async () => (await api(`/v1/schedules/${TEST_SCHEDULE_ID}`)).json;
/** path -> what changed, for the pages that did */
const changes = async (id) => Object.fromEntries((await Promise.all(['new', 'changed', 'gone'].map((change) => getPages(id, `?change=${change}`))))
  .flat().map((page) => [new URL(page.url).pathname, page.reason ? `${page.change}: ${page.reason}` : page.change]));
const own = async (host) => {
  await createSiteOwnership(env.DB, 'default', host, 'wrlv_test', '2026-01-01T00:00:00.000Z');
  await updateSiteOwnership(env.DB, 'default', host, { confirmed_at: '2026-01-01T00:00:00.000Z' });
};

beforeEach(async () => {
  sent = [];
  site = {};
  testEnv = {
    ...env,
    CAPTURE_QUEUE: { async sendBatch(messages) { sent.push(...messages); } },
    EMAIL_QUEUE: { async send() {} },
  };
  deps = {
    fetchImpl: async (address) => {
      const { pathname, search } = new URL(address);
      const page = pageOf(pathname + search);
      return new Response(page.html, { status: page.status });
    },
    resolvers: { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] },
  };
  await cleanDb(env.DB);
  for (const { name } of (await env.KV.list()).keys) await env.KV.delete(name);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default', scopes: ['capture', 'read'] });
});

describe('the crawl of a schedule', () => {
  const create = (body) => api('/v1/schedules', { method: 'POST', body: { name: 'Weekly', cron: '0 0 * * 1', url: `${IP}/`, ...body } });
  const patch = (id, body) => api(`/v1/schedules/${id}`, { method: 'PATCH', body });

  it('is stored with the defaults of a crawl, and is null for a schedule with a list', async () => {
    const { status, json } = await create({ crawl: { maxPages: 500 } });
    expect(status).toBe(201);
    const crawl = { scope: 'host', pathPrefix: null, maxDepth: null, maxPages: 500, sitemap: true, robots: 'respect' };
    expect(json).toMatchObject({ url: `${IP}/`, crawl, estimate: { capturesPerRun: 500, atMost: true } });
    expect((await api(`/v1/schedules/${json.id}`)).json.crawl).toEqual(crawl);
    expect((await create({ crawl: null })).json.crawl).toBeNull();
    expect((await create({})).json.crawl).toBeNull();
    expect((await api('/v1/schedules')).json.data.map((s) => s.crawl?.maxPages ?? null)).toEqual([null, null, 500]);
  });

  it.each([
    [{ crawl: 'host' }, "Field 'crawl' must be an object or null"],
    [{ crawl: [] }, "Field 'crawl' must be an object or null"],
    [{ crawl: { scope: 'list' } }, "Field 'crawl.scope' must be 'host' or 'subdomains'"],
    [{ crawl: { maxPages: 0 } }, "Field 'crawl.maxPages' must be a whole number from 1 to 10000"],
    [{ crawl: { maxDepth: 1.5 } }, "Field 'crawl.maxDepth' must be a whole number of 1 or more, or null"],
    [{ crawl: { pathPrefix: 'blog' } }, "Field 'crawl.pathPrefix' must start with '/'"],
    [{ crawl: { sitemap: 'yes' } }, "Field 'crawl.sitemap' must be true or false"],
    [{ crawl: { robots: 'no' } }, "Field 'crawl.robots' must be 'respect' or 'ignore'"],
    [{ crawl: { url: `${IP}/` } }, "Unknown field(s): 'crawl.url'"],
    [{ crawl: {}, url: undefined, urls: Array.from({ length: 101 }, (_, i) => `${IP}/${i}`) }, 'A crawl can start at 1 to 100 addresses'],
  ])('400 for %j', async (body, detail) => {
    const { status, json } = await create(body);
    expect([status, json.detail]).toEqual([400, expect.stringContaining(detail)]);
  });

  it('may ignore robots.txt only where the account has verified the site', async () => {
    const body = { crawl: { robots: 'ignore' } };
    const refused = await create(body);
    expect([refused.status, refused.json.detail]).toEqual([403, "Field 'crawl.robots' can be 'ignore' only for hosts you have verified. 93.184.216.34 is not verified."]);
    await own('93.184.216.34');
    const { status, json } = await create(body);
    expect([status, json.crawl.robots]).toEqual([201, 'ignore']);
    // Another start address needs the same proof
    expect((await patch(json.id, { url: 'https://93.184.216.35/' })).status).toBe(403);
  });

  it('can be added, replaced and removed', async () => {
    const { id } = (await create({})).json;
    expect((await patch(id, { crawl: { maxPages: 20, scope: 'subdomains' } })).json.crawl).toMatchObject({ maxPages: 20, scope: 'subdomains' });
    expect((await patch(id, { crawl: { sitemap: false } })).json.crawl).toEqual({ ...CRAWL, maxPages: 100 });
    expect((await patch(id, { name: 'Other' })).json.crawl).toEqual({ ...CRAWL, maxPages: 100 });
    expect((await patch(id, { crawl: null })).json).toMatchObject({ crawl: null, estimate: { capturesPerRun: 1, atMost: false } });
  });

  it('is refused for a list with more than 100 pages, whichever comes last', async () => {
    const urls = Array.from({ length: 101 }, (_, i) => `${IP}/${i}`);
    const list = (await create({ url: undefined, urls })).json;
    expect((await patch(list.id, { crawl: {} })).status).toBe(400);
    const crawl = (await create({ crawl: {} })).json;
    expect((await patch(crawl.id, { urls })).status).toBe(400);
    expect((await patch(crawl.id, { urls, crawl: null })).status).toBe(200);
  });
});

describe('the estimate of a schedule with a crawl', () => {
  const NOW = new Date('2026-12-26T09:03:11.000Z');
  const estimate = (fields) => estimateSchedule(env.DB, 'default', { urlCount: 1, qualifiedTimestamp: null, ...fields }, NOW);

  it('counts the page limit for each run and says "at most"', async () => {
    expect(await estimate({ cron: '0 0 * * 1', crawl: { ...CRAWL, maxPages: 500 } })).toMatchObject({
      runs: 5, capturesPerRun: 500, captures: 2500, atMost: true, minutesPerRun: 50, allSchedules: { captures: 2500, atMost: true }, cost: { amount: 115 },
    });
    expect(await estimate({ cron: '0 0 * * 1' })).toMatchObject({ captures: 5, atMost: false, allSchedules: { captures: 5, atMost: false } });
  });

  it('counts the page limit of the other schedules too', async () => {
    await schedule({ maxPages: 300 });
    await env.DB.prepare("UPDATE schedules SET cron = '0 0 * * 1'").run();
    expect((await estimate({ cron: '0 0 * * 1' })).allSchedules).toMatchObject({ captures: 1505, atMost: true });
  });

  it('stays the most there can be when runs are longer than the interval', async () => {
    // 290 pages take 29 minutes, so they fit into each half hour: more captures than 500 pages every hour
    const result = await estimate({ cron: '*/30 * * * *', crawl: { ...CRAWL, maxPages: 500 } });
    expect(result.captures).toBe(30 * 24 * 60 * 10);
    expect(result.notes).toEqual(['A run of up to 500 pages can take about 50 minutes. The next one starts when it is done.']);
  });

  it('is there before the schedule is saved', async () => {
    const body = { cron: '0 0 * * 1', url: `${IP}/`, crawl: { maxPages: 500 } };
    expect((await api('/v1/schedules/estimate', { method: 'POST', body })).json).toMatchObject({ capturesPerRun: 500, atMost: true });
    const { id } = (await api('/v1/schedules', { method: 'POST', body: { ...body, name: 'x' } })).json;
    expect((await api('/v1/schedules/estimate', { method: 'POST', body: { scheduleId: id, cron: '0 0 * * *' } })).json.capturesPerRun).toBe(500);
    expect((await api('/v1/schedules/estimate', { method: 'POST', body: { scheduleId: id, crawl: null } })).json.capturesPerRun).toBe(1);
    expect((await api('/v1/schedules/estimate', { method: 'POST', body: { cron: '0 0 * * 1', urlCount: 1, crawl: { maxPages: 0 } } })).status).toBe(400);
  });
});

describe('a run', () => {
  it('is a crawl with the settings of the schedule and a list of its own', async () => {
    site = { '/blog/': links('/blog/a', '/shop'), '/blog/a': '', '/robots.txt': 'User-agent: *\nDisallow: /admin/' };
    await schedule({ pathPrefix: '/blog/', maxDepth: 2, maxPages: 50 }, { url: `${HOST}/blog/` });
    const first = await run(0);
    const second = await run(10);
    expect(second).not.toBe(first);
    expect(await getCrawl(second)).toMatchObject({
      name: 'Weekly', scheduleId: TEST_SCHEDULE_ID, startUrls: [`${HOST}/blog/`], scope: 'host', pathPrefix: '/blog/', maxDepth: 2, maxPages: 50,
      sitemap: false, robots: 'respect', status: 'complete', endReason: 'all_pages_done', counts: { found: 2, captured: 2 },
    });
    // Runs of lists have none, and don't show up here
    expect((await env.DB.prepare('SELECT manifest_state FROM crawls').all()).results.map((r) => r.manifest_state)).not.toContain(null);
    expect((await api('/v1/crawls')).json.data.map((c) => c.id)).toEqual([second, first]);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM captures WHERE schedule_id = ?').bind(TEST_SCHEDULE_ID).first()).n).toBe(4);
    const { lastRun } = await getSchedule();
    expect(lastRun).toMatchObject({ crawlId: second, status: 'complete' });
    expect(Object.keys(lastRun.counts)).toEqual(['found', 'queued', 'capturing', 'captured', 'failed', 'leftOut']);
  });

  it('starts once when two start addresses are the same page', async () => {
    site = { '/': '' };
    await schedule({}, { urls: [`${HOST}/`, `${HOST}/?utm_source=x`] });
    expect((await getCrawl(await run(0))).counts).toMatchObject({ found: 1, captured: 1 });
  });

  it('keeps the next one from starting until it ends', async () => {
    site = { '/': links('/a'), '/a': '' };
    await schedule();
    await due(0);
    await tick(0);
    await due(1);
    await tick(1); // the start page is being captured, no page waits
    const { json } = await api(`/v1/crawls?schedule_id=${TEST_SCHEDULE_ID}`);
    expect(json.data).toHaveLength(1);
    expect((await getSchedule()).lastRun.skippedStarts).toBe(1);
  });

  it('is cancelled when the schedule is paused, also when no page waits', async () => {
    site = { '/': links('/a', '/b') };
    await schedule();
    await due(0);
    await tick(0);
    await updateSchedule(env.DB, TEST_SCHEDULE_ID, 'default', { paused: true });
    await consume();
    await tick(1);
    await consume();
    await tick(2);
    const { lastRun } = await getSchedule();
    expect(lastRun).toMatchObject({ status: 'cancelled', counts: { captured: 1 } });
  });

  it('ends when no captures are left, instead of waiting like a crawl that a person started', async () => {
    site = { '/': links('/a', '/b', '/c') };
    await schedule();
    await seedUsageCounter(env.DB, { tenantId: 'default', period: computePeriod(), captureCount: 198 });
    expect(await getCrawl(await run(0))).toMatchObject({ status: 'stopped', endReason: 'quota', counts: { captured: 2, leftOut: 2 } });
  });

  it('ends at a site that refuses five times in a row', async () => {
    const paths = Array.from({ length: 30 }, (_, i) => `/p${i}`);
    site = { '/': links(...paths), ...Object.fromEntries(paths.map((path) => [path, { status: 403 }])) };
    await schedule();
    expect(await getCrawl(await run(0))).toMatchObject({ status: 'stopped', endReason: 'site_refused' });
  });
});

describe('the comparison with the run before', () => {
  it('finds new, changed and gone pages', async () => {
    site = { '/': links('/same', '/news', '/offer', '/old'), '/same': 'same', '/news': 'one', '/offer': 'offer', '/old': 'old' };
    await schedule();
    const first = await run(0);
    expect((await getCrawl(first)).compared).toBeNull();
    expect(await changes(first)).toEqual({});

    site = { '/': links('/same', '/news', '/offer', '/launch'), '/same': 'same', '/news': 'two', '/launch': 'launch' };
    const second = await run(10);
    expect(await changes(second)).toEqual({ '/launch': 'new', '/news': 'changed', '/offer': 'gone', '/old': 'gone: not_linked' });
    const crawl = await getCrawl(second);
    expect(crawl.compared).toEqual({
      previousCrawlId: first, previousStartedAt: new Date(T0).toISOString(), newPages: 1, changedPages: 1, gonePages: 2,
    });
    expect((await getSchedule()).lastRun.compared).toEqual(crawl.compared);

    // The page no link leads to was not found, so it is neither counted nor in the list of the pages
    expect(crawl.counts).toMatchObject({ found: 5, captured: 5, leftOut: 0 });
    expect(crawl.leftOutReasons).toEqual({});
    expect((await getPages(second)).map((p) => [new URL(p.url).pathname, p.change])).toEqual([
      ['/', null], ['/same', null], ['/news', 'changed'], ['/offer', 'gone'], ['/launch', 'new'],
    ]);
    expect((await getPages(second, '?change=gone')).map((p) => [p.state, p.httpStatus, p.captureId !== null])).toEqual([['captured', 404, true], ['left_out', null, false]]);
    expect((await api(`/v1/crawls/${second}/pages?change=x`)).status).toBe(400);

    // Nothing is reported twice
    expect(await changes(await run(20))).toEqual({});
  });

  it('waits a tick for the text of the last capture', async () => {
    site = { '/': 'one' };
    await schedule();
    await run(0);
    site = { '/': 'two' };
    await due(10);
    await tick(10);
    await consume();
    await tick(11);
    const id = (await getSchedule()).lastRun.crawlId;
    expect(await getCrawl(id)).toMatchObject({ status: 'complete', compared: null });
    await tick(12);
    expect((await getCrawl(id)).compared).toMatchObject({ changedPages: 1 });
  });

  it('calls a page new again that was gone, and a broken link never', async () => {
    site = { '/': links('/a'), '/a': '' };
    await schedule();
    await run(0);
    site = { '/': '' };
    expect(await changes(await run(10))).toEqual({ '/a': 'gone: not_linked' });
    site = { '/': links('/a', '/broken'), '/a': '' };
    expect(await changes(await run(20))).toEqual({ '/a': 'new' });
  });

  it('calls everything gone that hung on a page that is gone', async () => {
    site = { '/': links('/a', '/x'), '/a': links('/a/b'), '/a/b': links('/a/b/c'), '/a/b/c': '', '/x': links('/x/y'), '/x/y': '' };
    await schedule();
    await run(0);
    site = { '/': links('/x') };
    expect(await changes(await run(10))).toEqual({ '/a': 'gone: not_linked', '/a/b': 'gone: not_linked', '/a/b/c': 'gone: not_linked', '/x': 'gone', '/x/y': 'gone: not_linked' });
  });

  it.each([
    ['fails', { error: 'Page did not finish loading within 20 seconds.' }],
    ['answers with an error', { status: 500, html: 'x' }],
    ['loads only in part', { html: 'x', partial: true }],
  ])('calls nothing gone below a page that %s', async (_, hub) => {
    site = { '/': links('/hub'), '/hub': links('/hub/a'), '/hub/a': links('/hub/a/b'), '/hub/a/b': '' };
    await schedule();
    await run(0);
    site['/hub'] = hub;
    expect((await getCrawl(await run(10))).compared.gonePages).toBe(0);
  });

  it('compares a page whose picture has a blank part like any other', async () => {
    const blank = (html) => ({ html, partial: true, render: { timedOut: false, screenshotBlank: [{ from: 752, to: 6361 }] } });
    site = { '/': links('/hub', '/news'), '/hub': blank(links('/hub/a')), '/hub/a': '', '/news': blank('Monday') };
    await schedule();
    await run(0);
    site = { ...site, '/hub': blank(''), '/news': blank('Tuesday') };
    expect(await changes(await run(10))).toEqual({ '/hub/a': 'gone: not_linked', '/news': 'changed' });
  });

  it('calls nothing gone when the sitemap or robots.txt could not be read this time', async () => {
    const sitemap = `<urlset><url><loc>${HOST}/only-there</loc></url></urlset>`;
    site = { '/': links('/a'), '/a': '', '/only-there': '', '/sitemap.xml': sitemap };
    await schedule({ sitemap: true });
    expect((await getCrawl(await run(0))).counts.captured).toBe(3);
    site['/sitemap.xml'] = { status: 500 };
    expect((await getCrawl(await run(10))).compared.gonePages).toBe(0);
    site['/sitemap.xml'] = sitemap;
    await run(20);
    site['/robots.txt'] = { status: 503 };
    expect((await getCrawl(await run(30, 18))).compared.gonePages).toBe(0);
  });

  it('calls a page gone that the sitemap no longer lists', async () => {
    const sitemap = (...paths) => `<urlset>${paths.map((path) => `<url><loc>${HOST}${path}</loc></url>`).join('')}</urlset>`;
    site = { '/': '', '/a': '', '/b': '', '/sitemap.xml': sitemap('/a', '/b') };
    await schedule({ sitemap: true });
    await run(0);
    site['/sitemap.xml'] = sitemap('/b');
    expect(await changes(await run(10))).toEqual({ '/a': 'gone: not_linked' });
  });

  it('calls no page gone for its links when one of the runs reached its page limit', async () => {
    site = { '/': links('/a', '/b', '/c'), '/a': '', '/b': '', '/c': '' };
    await schedule({ maxPages: 3 });
    await run(0);
    site['/'] = links('/c');
    delete site['/a'];
    const second = await run(10);
    expect(await getCrawl(second)).toMatchObject({ endReason: 'all_pages_done', compared: { gonePages: 0 } });
    // A page that was found and left out is not new when there is room for it
    expect(await changes(second)).toEqual({});
  });

  it('knows the pages of earlier runs when the run before ended early', async () => {
    site = { '/': links('/a', '/b'), '/a': links('/a/1'), '/a/1': '', '/b': '' };
    await schedule();
    await run(0);
    await env.DB.prepare('UPDATE usage_counters SET capture_count = 198').run();
    expect((await getCrawl(await run(10))).endReason).toBe('quota');
    await env.DB.prepare('DELETE FROM usage_counters').run();
    site['/b'] = links('/b/new');
    site['/b/new'] = '';
    expect(await changes(await run(20))).toEqual({ '/b/new': 'new' });
  });

  it('skips runs that captured nothing, and runs with other settings', async () => {
    site = { '/': links('/a'), '/a': '' };
    await schedule();
    const first = await run(0);
    await env.DB.prepare(
      `INSERT INTO crawls (id, tenant_id, schedule_id, scope, start_urls, max_pages, status, end_reason, counts, compared, manifest_state, created_at, finished_at)
       SELECT ?, tenant_id, schedule_id, scope, start_urls, max_pages, 'stopped', 'quota', '{"captured":0}', '{}', 'done', ?, ? FROM crawls WHERE id = ?`,
    ).bind('crl_' + '9'.repeat(32), new Date(T0 + 9 * MINUTE).toISOString(), new Date(T0 + 9 * MINUTE).toISOString(), first).run();
    expect((await getCrawl(await run(10))).compared.previousCrawlId).toBe(first);

    await updateSchedule(env.DB, TEST_SCHEDULE_ID, 'default', { crawl: { ...CRAWL, maxPages: 99 } });
    expect((await getCrawl(await run(20))).compared).toBeNull();
  });

  it('is not made for a list or for a crawl that a person started', async () => {
    site = { '/': '' };
    await createSchedule(env.DB, TEST_SCHEDULE_ID, 'default', `${HOST}/`, 'List', '0 0 1 1 *', NEVER);
    await run(0);
    const id = await run(10);
    expect((await getCrawl(id)).compared).toBeNull();
    expect((await env.DB.prepare('SELECT compared FROM crawls WHERE id = ?').bind(id).first()).compared).toBeNull();
    expect((await getSchedule()).lastRun.compared).toBeNull();
  });

  it('that fails is tried again for an hour, and then left out', async () => {
    site = { '/': '' };
    await schedule();
    await run(0);
    await due(10);
    for (const minute of [10, 11]) {
      await tick(minute);
      await consume();
    }
    const broken = { ...testEnv, DB: new Proxy(env.DB, { get: (db, key) => (key === 'batch' ? async () => { throw new Error('D1 is down'); } : db[key].bind(db)) }) };
    const compareAt = async (minute, tickEnv) => {
      const ctx = createExecutionContext();
      await compareRuns(tickEnv, ctx, new Date(T0 + minute * MINUTE));
      await waitOnExecutionContext(ctx);
      return env.DB.prepare('SELECT compared FROM crawls ORDER BY created_at DESC LIMIT 1').first('compared');
    };
    expect(await compareAt(12, broken)).toBeNull();
    expect(JSON.parse(await compareAt(75, broken))).toMatchObject({ previousCrawlId: null });
    expect((await getSchedule()).lastRun.compared).toBeNull();
  });

  it('stays fast with 10,000 pages, also after a run that ended early', async () => {
    await schedule({ maxPages: 10_000 });
    // The pages from..to, all linked from page 1
    const seed = async (number, minute, endReason, from, to) => {
      const id = `crl_${String(number).repeat(32)}`;
      const at = new Date(T0 + minute * MINUTE).toISOString();
      const counter = 'WITH RECURSIVE counter(i) AS (SELECT 1 UNION ALL SELECT IIF(i = 1, MAX(CAST(?3 AS INTEGER), 2), i + 1) FROM counter WHERE i < ?4)';
      await env.DB.prepare(
        `INSERT INTO crawls (id, tenant_id, schedule_id, scope, start_urls, max_pages, status, end_reason, counts, created_at, finished_at)
         VALUES (?, 'default', ?, 'host', '["${HOST}/1"]', 10000, 'complete', ?, '{"captured":1}', ?, ?)`,
      ).bind(id, TEST_SCHEDULE_ID, endReason, at, at).run();
      await env.DB.prepare(
        `INSERT INTO captures (id, tenant_id, url, host, status, created_at, completed_at, render, text_changed, crawl_id, schedule_id)
         ${counter} SELECT printf('cap_${number}%031d', i), 'default', '${HOST}/' || i, 'example.com', 'complete', ?2, ?2, '{"httpStatus":200}', i % 2, ?1, ?5 FROM counter`,
      ).bind(id, at, from, to, TEST_SCHEDULE_ID).run();
      await env.DB.prepare(
        `INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, found_by, found_on, state, capture_id, http_status, links_read)
         ${counter} SELECT ?1, i, '${HOST}/' || i, '${HOST}/' || i, 'example.com', IIF(i = 1, 'start', 'link'), IIF(i = 1, NULL, 1), 'captured', printf('cap_${number}%031d', i), 200, ?2 FROM counter`,
      ).bind(id, 1, from, to).run();
      return id;
    };
    const comparisonOf = async (id, minute) => {
      const ctx = createExecutionContext();
      const start = performance.now();
      await compareRuns(testEnv, ctx, new Date(T0 + minute * MINUTE));
      const took = performance.now() - start;
      await waitOnExecutionContext(ctx);
      // A query of D1 may take 30 seconds
      expect(took).toBeLessThan(10_000);
      return (await getCrawl(id)).compared;
    };

    await comparisonOf(await seed(1, 0, 'all_pages_done', 1, 10_000), 1);
    // The first page and 5,001 to 15,000: half of the site is new, the other half gone
    const second = await seed(2, 10, 'all_pages_done', 5_002, 15_000);
    expect(await comparisonOf(second, 11)).toMatchObject({ newPages: 5_000, changedPages: 2_500, gonePages: 5_000 });
    await comparisonOf(await seed(3, 20, 'quota', 1, 200), 21);
    // The run before saw 200 pages, so each of the others is looked up in the runs before that
    const fourth = await seed(4, 30, 'all_pages_done', 1, 10_000);
    expect(await comparisonOf(fourth, 31)).toMatchObject({ newPages: 0, changedPages: 100, gonePages: 0 });
  }, 60_000);

  it('reads indexes, not all runs, pages or captures', async () => {
    const seen = new Map();
    const db = new Proxy(env.DB, {
      get(target, key) {
        if (key !== 'prepare') return typeof target[key] === 'function' ? target[key].bind(target) : target[key];
        return (sql) => {
          const statement = target.prepare(sql);
          const bind = statement.bind.bind(statement);
          seen.set(sql, []);
          statement.bind = (...args) => { seen.set(sql, args); return bind(...args); };
          return statement;
        };
      },
    });
    site = { '/': links('/a', '/b'), '/a': '', '/b': '' };
    await schedule();
    await run(0);
    site = { '/': links('/b'), '/b': 'changed' };
    testEnv = { ...testEnv, DB: db };
    await run(10);
    const scans = [];
    for (const [sql, args] of seen) {
      if (!/\bcrawls\b|\bcrawl_pages\b/.test(sql)) continue;
      const plan = (await env.DB.prepare('EXPLAIN QUERY PLAN ' + sql).bind(...args).all()).results.map((r) => r.detail);
      // "d" is the list of new addresses in addPages(), not a table
      scans.push(...plan.filter((step) => /^SCAN (crawls|crawl_pages|captures|cap|old|same|parent|here|[a-ce-z])\b/.test(step) && !/idx_crawls_active|idx_crawls_list|idx_crawls_compare|VIRTUAL TABLE/.test(step)));
    }
    expect(scans).toEqual([]);
  });
});

it('an account with a payment method sees what the crawls of a month cost at most', async () => {
  await seedTenantWithTier(env.DB, 'default', PAID);
  const { json } = await api('/v1/schedules/estimate', { method: 'POST', body: { cron: '0 0 * * *', urlCount: 1, crawl: { maxPages: 100 } } });
  expect(json).toMatchObject({ captures: 3000, atMost: true, hasPaymentMethod: true, cost: { amount: 140 } });
});
