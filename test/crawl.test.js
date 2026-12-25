// tva
// The crawler (phase 0292): POST /v1/crawls and what the minute cron and the
// queue consumer do with a crawl until it ends.
//
// The routes run with their real handlers against the real D1 schema. Three
// things are played by the test: websites in memory answer the requests for
// robots.txt, sitemaps and pages, DNS gives every host a public address, and
// consume() does what the queue consumer does with a capture that rendered.
// test/integration/crawl.test.js crawls a site in a real browser.

import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { advanceCrawls, createCrawl } from '../src/crawls.js';
import { readLinks } from '../src/crawl-discovery.js';
import {
  handleCreateCrawl, handleEstimateCrawl, handleListCrawls, handleGetCrawl, handleListCrawlPages, handleCancelCrawl,
} from '../src/crawl-routes.js';
import { purgeListRuns } from '../src/retention.js';
import {
  completeCapture, failCapture, getCapture, incrementUsage, computePeriod, createSiteOwnership, updateSiteOwnership,
} from '../src/db.js';
import { categorizeError } from '../src/capture.js';
import { seedApiKey, seedUsageCounter, cleanDb, TEST_TENANT_KEY } from './fixtures.js';

const OTHER_KEY = 'wrl_live_' + 'b'.repeat(43);
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const T0 = Math.floor(Date.now() / MINUTE) * MINUTE;
const HOST = 'https://example.com';

let sent;
let emails;
let sites; // host -> path -> page
let requests; // what WRL itself fetched: robots.txt and sitemaps
let testEnv;
let deps;

/** Pages of a website: a string is its HTML, else { status, html, headers, location, error, file }. */
function website(host, pages) {
  sites.set(host, { ...sites.get(host), ...pages });
}
const links = (...hrefs) => `<!doctype html><title>x</title>${hrefs.map((h) => `<a href="${h}">x</a>`).join('')}`;
const sitemap = (...urls) => `<urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;

function answer(address) {
  const url = new URL(address);
  const page = sites.get(url.host)?.[url.pathname + url.search];
  if (page === undefined) return { status: 404, html: 'Not found' };
  return typeof page === 'string' ? { status: 200, html: page } : { status: page.location ? 301 : 200, html: '', ...page };
}

async function fetchImpl(address) {
  requests.push(String(address));
  const page = answer(address);
  if (page.error) throw new Error(page.error);
  return new Response(page.html, { status: page.status, headers: { ...page.headers, ...(page.location ? { location: page.location } : {}) } });
}

/** Plays the queue consumer: renders what was sent, stores it, then reads its links. */
async function consume({ skipLinks = false } = {}) {
  const captured = [];
  for (const { body } of sent.splice(0)) {
    let address = body.url;
    let page = answer(address);
    while (page.location) {
      address = new URL(page.location, address).href;
      page = answer(address);
    }
    captured.push(body.url);
    if (page.error) {
      await failCapture(env.DB, body.captureId, categorizeError(new Error(page.error)).message);
      continue;
    }
    const prefix = `captures/${body.captureId}`;
    if (!page.file) await env.BUCKET.put(`${prefix}/rendered.html`, page.html);
    await env.BUCKET.put(`${prefix}/headers.json`, JSON.stringify({ status: page.status, headers: page.headers ?? {} }));
    const artifacts = page.file ? { resource: `${prefix}/resource` } : { html: `${prefix}/rendered.html`, headers: `${prefix}/headers.json` };
    const render = { httpStatus: page.status, ...(address === body.url ? {} : { finalUrl: address }) };
    await completeCapture(env.DB, body.captureId, artifacts, null, 'full', render);
    // A minute of the test passes in no time, and the quota counts captures of the last 5 seconds twice
    await env.DB.prepare("UPDATE captures SET completed_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(body.captureId).run();
    await incrementUsage(env.DB, body.tenantId, { captures: 1 });
    if (!skipLinks) await readLinks(testEnv, body.captureId);
  }
  return captured;
}

async function tick(minute = 0, tickEnv = testEnv) {
  const ctx = createExecutionContext();
  await advanceCrawls(tickEnv, ctx, new Date(T0 + minute * MINUTE), deps);
  await waitOnExecutionContext(ctx);
}

/** Ticks and consumer in turn, from one minute up to another. Returns what was captured in each minute. */
async function run(from, to) {
  const minutes = [];
  for (let minute = from; minute <= to; minute++) {
    await tick(minute);
    minutes.push(await consume());
  }
  return minutes;
}

async function call(handler, { method = 'GET', path = '/v1/crawls', body, key = TEST_TENANT_KEY, match = [] } = {}) {
  const ctx = createExecutionContext();
  const request = new Request(`https://api.example.test${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
  const response = await handler(request, testEnv, ctx, match, deps);
  const json = await response.json();
  await waitOnExecutionContext(ctx);
  return { status: response.status, headers: response.headers, json };
}
const post = (body, key) => call(handleCreateCrawl, { method: 'POST', body, key });
async function start(body, key) {
  const { status, json } = await post(body, key);
  expect([status, json.detail]).toEqual([202, undefined]);
  return json.id;
}
const get = async (id, key) => (await call(handleGetCrawl, { path: `/v1/crawls/${id}`, match: ['', id], key })).json;
const pages = async (id, query = '', key) => (await call(handleListCrawlPages, { path: `/v1/crawls/${id}/pages${query}`, match: ['', id], key })).json;
const cancel = (id, key) => call(handleCancelCrawl, { method: 'POST', path: `/v1/crawls/${id}/cancel`, match: ['', id], key });
const states = async (id) => (await pages(id)).data.map((p) => [new URL(p.url).pathname, p.reason ?? p.state]);

const useCaptures = (tenantId, captureCount) => seedUsageCounter(env.DB, { tenantId, period: computePeriod(), captureCount });
const pay = (tenantId = 'default') => env.DB.prepare("UPDATE tenants SET payment_method_added_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(tenantId).run();
async function seedSchedule() {
  const id = 'sch_' + 'c'.repeat(32);
  await env.DB.prepare("INSERT INTO schedules (id, tenant_id, url, name, cron, next_run_at, created_at) VALUES (?, 'default', 'https://example.com/', 'x', '0 * * * *', '2027-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')").bind(id).run();
  return id;
}
async function own(host, tenantId = 'default', fields = { confirmed_at: '2026-01-01T00:00:00.000Z' }) {
  await createSiteOwnership(env.DB, tenantId, host, 'wrlv_test', '2026-01-01T00:00:00.000Z');
  await updateSiteOwnership(env.DB, tenantId, host, fields);
}

beforeEach(async () => {
  sent = [];
  emails = [];
  requests = [];
  sites = new Map();
  testEnv = {
    ...env,
    // These two count over all tests of the file. The limit of the account is in KV.
    CAPTURE_RATE_LIMITER: undefined,
    CAPTURE_IP_GUARD: undefined,
    CAPTURE_QUEUE: { async sendBatch(messages) { sent.push(...messages); } },
    EMAIL_QUEUE: { async send(body) { emails.push(body); }, async sendBatch(messages) { emails.push(...messages.map((m) => m.body)); } },
  };
  deps = { fetchImpl, resolvers: { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] } };
  await cleanDb(env.DB);
  for (const { name } of (await env.KV.list()).keys) await env.KV.delete(name);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default', scopes: ['capture', 'read'] });
  await seedApiKey(env.DB, OTHER_KEY, { tenantId: 'other', scopes: ['capture', 'read'] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a crawl', () => {
  it('captures each page of a small site once, in order of depth', async () => {
    website('example.com', {
      '/': links('/a', 'b', 'https://example.com/#top', 'mailto:x@example.com', 'https://other.example/'),
      '/a': links('/c', '/', '/a?utm_source=x'),
      '/b': links('/a', '/d'),
      '/c': links('/e', '//example.com/b/'),
      '/d': links('/c'),
      '/e': links('/'),
    });
    const id = await start({ url: `${HOST}/`, maxPages: 50 });
    expect(await run(0, 4)).toEqual([
      [`${HOST}/`], [`${HOST}/a`, `${HOST}/b`], [`${HOST}/c`, `${HOST}/d`], [`${HOST}/e`], [],
    ]);

    const crawl = await get(id);
    expect(crawl).toMatchObject({
      id, scheduleId: null, startUrls: [`${HOST}/`], scope: 'host', pathPrefix: null, maxDepth: null, maxPages: 50,
      sitemap: true, robots: 'respect', qualifiedTimestamp: null, status: 'complete', endReason: 'all_pages_done', waitingUntil: null,
      counts: { found: 6, queued: 0, capturing: 0, captured: 6, failed: 0, leftOut: 0 },
      leftOutReasons: {}, linksOutsideScope: 1, notListed: 0, estimatedEndAt: null, waitingForOthers: false,
      dashboardUrl: `https://api.webresourceledger.com/ui#/crawls/${id}`,
    });
    expect(crawl.finishedAt).toBe(new Date(T0 + 4 * MINUTE).toISOString());
    const { data } = await pages(id);
    expect(data.map((p) => [p.n, p.depth, p.foundBy, p.foundOn])).toEqual([
      [1, 0, 'start', null], [2, 1, 'link', `${HOST}/`], [3, 1, 'link', `${HOST}/`],
      [4, 2, 'link', `${HOST}/a`], [5, 2, 'link', `${HOST}/b`], [6, 3, 'link', `${HOST}/c`],
    ]);
    const capture = await getCapture(env.DB, data[1].captureId);
    expect(capture.url).toBe(`${HOST}/a`);
    const row = await env.DB.prepare('SELECT crawl_id, source, schedule_id FROM captures WHERE id = ?').bind(data[1].captureId).first();
    expect(row).toEqual({ crawl_id: id, source: 'crawl', schedule_id: null });
  });

  it('ends at its page limit and lists the rest', async () => {
    website('example.com', { '/': links('/a', '/b', '/c', '/d'), '/a': links('/e'), '/b': '', '/c': '', '/d': '' });
    const id = await start({ url: `${HOST}/`, maxPages: 3 });
    const captured = await run(0, 4);
    expect(captured.flat()).toEqual([`${HOST}/`, `${HOST}/a`, `${HOST}/b`]);
    expect(await get(id)).toMatchObject({
      status: 'complete', endReason: 'page_limit',
      counts: { found: 6, captured: 3, leftOut: 3 }, leftOutReasons: { page_limit: 3 },
    });
    expect((await states(id)).slice(3)).toEqual([['/c', 'page_limit'], ['/d', 'page_limit'], ['/e', 'page_limit']]);
  });

  it('follows links only down to the given depth', async () => {
    website('example.com', { '/': links('/a'), '/a': links('/b'), '/b': links('/c') });
    const id = await start({ url: `${HOST}/`, maxDepth: 1 });
    await run(0, 3);
    expect(await states(id)).toEqual([['/', 'captured'], ['/a', 'captured']]);
    expect(await get(id)).toMatchObject({ status: 'complete', endReason: 'all_pages_done' });
  });

  it('stays below a path, and captures the start page all the same', async () => {
    website('example.com', { '/': links('/blog/a', '/about', '/blog/'), '/blog/': links('/blog/b', '/shop/'), '/blog/a': '', '/blog/b': '' });
    const id = await start({ url: `${HOST}/`, pathPrefix: '/blog/' });
    await run(0, 4);
    expect((await states(id)).map(([path]) => path)).toEqual(['/', '/blog/a', '/blog/', '/blog/b']);
    expect((await get(id)).linksOutsideScope).toBe(2);
  });

  it('covers subdomains, and reads robots.txt of each host', async () => {
    website('www.example.com', { '/': links('https://example.com/', 'https://docs.example.com/', 'https://other.example/') });
    website('docs.example.com', { '/robots.txt': 'User-agent: *\nDisallow: /private/', '/': links('/private/a', '/public') });
    const id = await start({ url: 'https://www.example.com/', scope: 'subdomains', sitemap: false });
    await run(0, 6);
    expect((await pages(id)).data.map((p) => [p.url, p.reason ?? p.state])).toEqual([
      ['https://www.example.com/', 'captured'], ['https://docs.example.com/', 'captured'],
      ['https://docs.example.com/private/a', 'robots'], ['https://docs.example.com/public', 'captured'],
    ]);
    expect(requests).toEqual(['https://www.example.com/robots.txt', 'https://docs.example.com/robots.txt']);
  });

  it('captures a list and follows nothing', async () => {
    website('example.com', { '/a': links('/b') });
    const id = await start({ urls: [`${HOST}/a`, 'https://example.org/'], scope: 'list', name: 'Sources' });
    await run(0, 1);
    const crawl = await get(id);
    expect(crawl).toMatchObject({ name: 'Sources', scope: 'list', startUrls: [`${HOST}/a`, 'https://example.org/'], maxPages: 2, sitemap: false, status: 'complete', hosts: [] });
    expect(crawl.counts).toMatchObject({ found: 2, captured: 2 });
    expect(requests).toEqual([]);
  });

  it('is kept by the job that deletes old runs of schedules', async () => {
    const id = await start({ urls: [`${HOST}/a`], scope: 'list' });
    await run(0, 1);
    await purgeListRuns(testEnv, new Date(T0 + 60 * DAY));
    expect((await get(id)).status).toBe('complete');
  });

  it('passes on the choice of qualified timestamps', async () => {
    await start({ url: `${HOST}/`, qualifiedTimestamp: false });
    await env.DB.prepare("UPDATE tenants SET eidas_qualified = 1 WHERE id = 'default'").run();
    await start({ url: 'https://example.org/' });
    await tick();
    const messages = sent.map(({ body }) => [body.url, body.qualifiedTimestamps, body.cip]);
    expect(messages.sort()).toEqual([
      [`${HOST}/`, false, 'crawl'], ['https://example.org/', true, 'crawl'],
    ]);
  });

  it('ends after 7 days, whatever is left', async () => {
    website('example.com', { '/': links('/a') });
    const id = await start({ url: `${HOST}/` });
    await run(0, 0);
    await tick(7 * 24 * 60 + 5);
    expect(await get(id)).toMatchObject({ status: 'stopped', endReason: 'time_limit', leftOutReasons: { time_limit: 1 } });
  });
});

describe('links', () => {
  it('leaves out what is no page, and says why', async () => {
    website('example.com', { '/': links('/logo.png', '/report.pdf', '/wp-login.php', '/a/a/a/a', '/ok'), '/report.pdf': { file: true } });
    const id = await start({ url: `${HOST}/` });
    await run(0, 3);
    expect(await states(id)).toEqual([
      ['/', 'captured'], ['/logo.png', 'file_type'], ['/report.pdf', 'captured'], ['/wp-login.php', 'action_link'], ['/a/a/a/a', 'trap'], ['/ok', 'captured'],
    ]);
    expect(await get(id)).toMatchObject({ status: 'complete', leftOutReasons: { file_type: 1, action_link: 1, trap: 1 } });
  });

  it('follows none on a page that answers with an error', async () => {
    website('example.com', { '/': { status: 404, html: links('/a') } });
    const id = await start({ url: `${HOST}/` });
    await run(0, 2);
    expect(await get(id)).toMatchObject({ status: 'complete', counts: { found: 1, captured: 1 } });
    expect((await pages(id)).data[0].httpStatus).toBe(404);
  });

  it('resolves them against the address where a redirect ended', async () => {
    website('example.com', { '/blog': { location: '/blog/' }, '/blog/': links('post-1') });
    const id = await start({ url: `${HOST}/blog` });
    await run(0, 3);
    expect((await pages(id)).data.map((p) => [p.url, p.finalUrl])).toEqual([[`${HOST}/blog`, `${HOST}/blog/`], [`${HOST}/blog/post-1`, null]]);
  });

  it('marks a waiting page as a duplicate when a redirect ended there', async () => {
    website('example.com', {
      '/': links('/old', ...Array.from({ length: 9 }, (_, i) => `/${i}`), '/new'),
      '/old': { location: '/new' }, '/new': links('/from-new'),
    });
    const id = await start({ url: `${HOST}/` });
    const captured = (await run(0, 5)).flat();
    expect(captured).toContain(`${HOST}/old`);
    expect(captured).not.toContain(`${HOST}/new`);
    expect(captured).toContain(`${HOST}/from-new`);
    const { data } = await pages(id);
    const old = data.find((p) => p.url === `${HOST}/old`);
    expect(data.find((p) => p.url === `${HOST}/new`)).toMatchObject({ state: 'left_out', reason: 'duplicate', captureId: old.captureId, duplicateOf: old.url });
  });

  it('does not capture a page that a later link names, when a redirect already ended there', async () => {
    website('example.com', { '/': links('/old'), '/old': { location: '/new' }, '/new': links('/new', '/x'), '/x': links('/new') });
    await start({ url: `${HOST}/` });
    expect((await run(0, 5)).flat()).toEqual([`${HOST}/`, `${HOST}/old`, `${HOST}/x`]);
  });

  it('follows none when a redirect left the scope', async () => {
    website('example.com', { '/': links('/out', '/in'), '/out': { location: 'https://other.example/' }, '/in': '' });
    website('other.example', { '/': links('https://example.com/secret', '/x') });
    const id = await start({ url: `${HOST}/` });
    await run(0, 4);
    expect(await states(id)).toEqual([['/', 'captured'], ['/out', 'captured'], ['/in', 'captured']]);
    expect((await get(id)).linksOutsideScope).toBe(0);
  });

  it('are read by the next ticks when the consumer did not', async () => {
    website('example.com', { '/': links('/a') });
    const id = await start({ url: `${HOST}/` });
    await tick(0);
    await consume({ skipLinks: true });
    await tick(1);
    expect(await get(id)).toMatchObject({ status: 'running', counts: { found: 1, captured: 1 } });
    await tick(4);
    expect(await states(id)).toEqual([['/', 'captured'], ['/a', 'capturing']]);
  });

  it('that cannot be read end the crawl instead of keeping it open', async () => {
    website('example.com', { '/': links('/a') });
    const id = await start({ url: `${HOST}/` });
    await tick(0);
    await consume({ skipLinks: true });
    await env.DB.prepare("UPDATE captures SET artifacts = '{broken'").run();
    await tick(4);
    expect((await get(id)).status).toBe('running');
    await tick(14);
    await tick(15);
    expect((await get(id)).status).toBe('complete');
  });

  it('count once when the consumer and a tick read them at the same time', async () => {
    website('example.com', { '/': links('/a', '/b', 'https://other.example/') });
    const id = await start({ url: `${HOST}/` });
    await tick(0);
    await consume({ skipLinks: true });
    const { captureId } = (await pages(id)).data[0];
    await Promise.all([readLinks(testEnv, captureId), readLinks(testEnv, captureId), readLinks(testEnv, captureId)]);
    expect(await get(id)).toMatchObject({ linksOutsideScope: 1, notListed: 0, counts: { found: 3 } });
  });

  it('capture at most 50 query strings of one path, also when pages are read at the same time', async () => {
    const calendar = (from) => Array.from({ length: 40 }, (_, i) => `/calendar?day=${from + i}`);
    website('example.com', { '/': links('/calendar', '/p1', '/p2', '/p3'), '/p1': links(...calendar(0)), '/p2': links(...calendar(40)), '/p3': links(...calendar(80)) });
    const id = await start({ url: `${HOST}/`, maxPages: 500 });
    await run(0, 0);
    await tick(1);
    await consume({ skipLinks: true });
    const read = (await pages(id, '?state=capturing')).data;
    await Promise.all(read.map((p) => readLinks(testEnv, p.captureId)));
    const { data } = await pages(id);
    const days = data.filter((p) => p.url.includes('/calendar?'));
    expect(days.filter((p) => p.reason === null)).toHaveLength(50);
    expect(days.filter((p) => p.reason === 'query_limit')).toHaveLength(50);
    expect((await get(id)).notListed).toBe(20);
  });

  it('are stored up to the page limit and 10,000 more, also when pages are read at the same time', async () => {
    const many = (name) => links(...Array.from({ length: 5000 }, (_, i) => `/${name}/${i}`));
    website('example.com', { '/': links('/p1', '/p2', '/p3'), '/p1': many('a'), '/p2': many('b'), '/p3': many('c') });
    const id = await start({ url: `${HOST}/`, maxPages: 4 });
    await run(0, 0);
    await tick(1);
    await consume({ skipLinks: true });
    const read = (await pages(id, '?state=capturing')).data;
    await Promise.all(read.map((p) => readLinks(testEnv, p.captureId)));
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM crawl_pages WHERE crawl_id = ?').bind(id).first();
    expect(n).toBe(10_004);
    expect(await get(id)).toMatchObject({ notListed: 5000, counts: { found: 10_004 } });
  });
});

describe('a site with more hosts than a crawl takes', () => {
  it('gets the pages of the first 1,000', async () => {
    website('example.com', { '/': links('https://one-more.example.com/', '/a') });
    const id = await start({ url: `${HOST}/`, scope: 'subdomains', sitemap: false });
    await run(0, 0);
    const known = Object.fromEntries(Array.from({ length: 999 }, (_, i) => [`h${i}.example.com`, { robots: { status: 404, rules: 0 } }]));
    await env.DB.prepare('UPDATE crawls SET hosts = json_patch(hosts, ?)').bind(JSON.stringify(known)).run();
    await run(1, 2);
    expect(await states(id)).toEqual([['/', 'captured'], ['/', 'host_limit'], ['/a', 'captured']]);
    expect(requests).toEqual([`${HOST}/robots.txt`]);
  });
});

describe('the statements of a crawl', () => {
  it('never read all crawls, all pages or all captures', async () => {
    const seen = new Map();
    testEnv.DB = new Proxy(env.DB, {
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
    website('example.com', { '/': links('/a', '/b?x=1', '/old'), '/old': { location: '/new' }, '/a': { status: 429 }, '/sitemap.xml': sitemap(`${HOST}/c`) });
    const id = await start({ url: `${HOST}/`, maxPages: 4 });
    await run(0, 3);
    await call(handleListCrawls);
    await get(id);
    await pages(id);
    await cancel(id);

    const scans = [];
    for (const [sql, args] of seen) {
      if (!/\bcrawls\b|\bcrawl_pages\b/.test(sql)) continue;
      const plan = (await env.DB.prepare('EXPLAIN QUERY PLAN ' + sql).bind(...args).all()).results.map((r) => r.detail);
      scans.push(...plan.filter((step) => /^SCAN (crawls|crawl_pages|captures|cap|[cprsh])\b/.test(step) && !/idx_crawls_active|idx_crawls_list|VIRTUAL TABLE/.test(step)));
    }
    expect(seen.size).toBeGreaterThan(30);
    expect(scans).toEqual([]);
  });
});

describe('private addresses', () => {
  it('are neither captured nor asked for robots.txt or a sitemap', async () => {
    deps.resolvers = {
      resolve4: async (host) => [host === 'intranet.example.com' ? '10.0.0.8' : '93.184.216.34'],
      resolve6: async () => [],
    };
    website('example.com', {
      '/robots.txt': 'Sitemap: http://169.254.169.254/latest/meta-data/\nSitemap: https://intranet.example.com/sitemap.xml',
      '/': links('http://127.0.0.1/', 'http://169.254.169.254/', 'https://intranet.example.com/', 'http://[::1]/', 'http://2130706433/', '/moved'),
      '/moved': '',
    });
    const id = await start({ url: `${HOST}/`, scope: 'subdomains' });
    const captured = (await run(0, 14)).flat();
    expect(captured).toEqual([`${HOST}/`, `${HOST}/moved`]);
    expect(requests).toEqual([`${HOST}/robots.txt`]);
    expect((await pages(id)).data.map((p) => [p.url, p.reason ?? p.state])).toEqual([
      [`${HOST}/`, 'captured'], ['https://intranet.example.com/', 'not_public'], [`${HOST}/moved`, 'captured'],
    ]);
    expect((await get(id)).status).toBe('complete');
  });

  it('are refused right before the start, when DNS changed since robots.txt was read', async () => {
    let answers = ['93.184.216.34'];
    deps.resolvers = { resolve4: async (host) => (host.startsWith('docs.') ? answers : ['93.184.216.34']), resolve6: async () => [] };
    website('example.com', { '/': links(...Array.from({ length: 12 }, (_, i) => `https://docs.example.com/${i}`)) });
    const id = await start({ url: `${HOST}/`, scope: 'subdomains', sitemap: false });
    // 10 of the 12 start in minute 1, the others are checked and wait
    expect((await run(0, 1)).flat()).toHaveLength(11);
    answers = ['192.168.1.1'];
    expect((await run(2, 3)).flat()).toEqual([]);
    expect((await states(id)).slice(11)).toEqual([['/10', 'not_public'], ['/11', 'not_public']]);
  });
});

describe('robots.txt', () => {
  it('keeps pages out, but not the ones the user named', async () => {
    website('example.com', {
      '/robots.txt': 'User-agent: *\nDisallow: /start\nDisallow: /private/\nAllow: /private/ok',
      '/start': links('/private/a', '/private/ok', '/b'), '/private/ok': '', '/b': '',
    });
    const id = await start({ url: `${HOST}/start` });
    await run(0, 3);
    expect(await states(id)).toEqual([['/start', 'captured'], ['/private/a', 'robots'], ['/private/ok', 'captured'], ['/b', 'captured']]);
    expect((await get(id)).hosts).toEqual([expect.objectContaining({ host: 'example.com', robots: { status: 200, startAllowed: false, crawlDelay: null } })]);
  });

  it('is read once for a host', async () => {
    website('example.com', { '/robots.txt': 'User-agent: *\nDisallow:', '/': links('/a', '/b'), '/a': links('/c'), '/c': links('/d') });
    await start({ url: `${HOST}/`, sitemap: false });
    await run(0, 5);
    expect(requests).toEqual([`${HOST}/robots.txt`]);
  });

  it('that does not answer holds the links back for 10 minutes, then leaves them out', async () => {
    website('example.com', { '/robots.txt': { status: 503 }, '/': links('/a') });
    const id = await start({ url: `${HOST}/`, sitemap: false });
    expect((await run(0, 8)).flat()).toEqual([`${HOST}/`]);
    expect(await states(id)).toEqual([['/', 'captured'], ['/a', 'queued']]);
    await run(9, 12);
    expect(await states(id)).toEqual([['/', 'captured'], ['/a', 'robots']]);
    expect(requests.length).toBeGreaterThan(8);
    expect(requests.length).toBeLessThan(14);
    expect(await get(id)).toMatchObject({ status: 'complete', hosts: [{ robots: { status: 503, startAllowed: false, crawlDelay: null } }] });
  });

  it('that answers in the meantime lets the crawl go on', async () => {
    website('example.com', { '/robots.txt': { status: 503 }, '/': links('/a') });
    await start({ url: `${HOST}/` });
    await run(0, 3);
    website('example.com', { '/robots.txt': '' });
    expect((await run(4, 6)).flat()).toEqual([`${HOST}/a`]);
  });

  it('sets the pace with Crawl-delay', async () => {
    website('example.com', { '/robots.txt': 'User-agent: *\nCrawl-delay: 30', '/': links('/a', '/b', '/c', '/d', '/e') });
    website('slow.example', { '/robots.txt': 'User-agent: *\nCrawl-delay: 180', '/': links('/a', '/b') });
    const id = await start({ url: `${HOST}/` });
    await start({ url: 'https://slow.example/' });
    const minutes = await run(0, 7);
    expect(minutes.map((m) => m.filter((u) => u.startsWith(HOST)).length)).toEqual([1, 2, 2, 1, 0, 0, 0, 0]);
    expect(minutes.map((m) => m.filter((u) => u.includes('slow')).length)).toEqual([1, 0, 0, 1, 0, 0, 1, 0]);
    expect((await get(id)).hosts[0]).toMatchObject({ robots: { crawlDelay: 30 }, startsPerMinute: 2 });
  });

  it('can be ignored only for hosts the account has verified', async () => {
    website('example.com', { '/robots.txt': 'User-agent: *\nDisallow: /', '/': links('/a', 'https://www.example.com/b') });
    website('www.example.com', { '/robots.txt': 'User-agent: *\nDisallow: /' });
    const body = { url: `${HOST}/`, robots: 'ignore' };
    const refused = { status: 403, json: { detail: "Field 'robots' can be 'ignore' only for hosts you have verified. example.com is not verified." } };
    expect(await post(body)).toMatchObject(refused);
    await own('example.com', 'other');
    expect(await post(body)).toMatchObject(refused);
    await own('example.com', 'default', { confirmed_at: '2026-01-01T00:00:00.000Z', ended_at: '2026-02-01T00:00:00.000Z' });
    expect(await post(body)).toMatchObject(refused);
    await updateSiteOwnership(env.DB, 'default', 'example.com', { ended_at: null });
    expect(await post({ urls: [`${HOST}/`, 'https://example.org/'], robots: 'ignore' })).toMatchObject({
      status: 403, json: { detail: expect.stringContaining('example.org is not verified') },
    });

    const id = await start(body);
    await run(0, 3);
    expect((await pages(id)).data.map((p) => [p.url, p.reason ?? p.state])).toEqual([
      [`${HOST}/`, 'captured'], [`${HOST}/a`, 'captured'], ['https://www.example.com/b', 'robots'],
    ]);
  });

  it('is followed again when the account no longer owns the host', async () => {
    website('example.com', { '/robots.txt': 'User-agent: *\nDisallow: /', '/': links('/a'), '/a': links('/b') });
    await own('example.com');
    const id = await start({ url: `${HOST}/`, robots: 'ignore' });
    await run(0, 0);
    await tick(1);
    await updateSiteOwnership(env.DB, 'default', 'example.com', { ended_at: '2026-02-01T00:00:00.000Z' });
    await consume();
    await run(2, 3);
    expect(await states(id)).toEqual([['/', 'captured'], ['/a', 'captured'], ['/b', 'robots']]);
  });

  it('is read again when its rules are lost', async () => {
    website('example.com', { '/robots.txt': 'User-agent: *\nDisallow: /private', '/': links('/private', '/a') });
    const id = await start({ url: `${HOST}/`, sitemap: false });
    await run(0, 0);
    for (const { name } of (await env.KV.list({ prefix: 'crawl-robots:' })).keys) await env.KV.delete(name);
    await run(1, 4);
    expect(requests).toEqual([`${HOST}/robots.txt`, `${HOST}/robots.txt`]);
    expect(await states(id)).toEqual([['/', 'captured'], ['/private', 'robots'], ['/a', 'captured']]);
  });

  it('made to be slow does not hold up the other crawls', async () => {
    const pattern = `/${'*a'.repeat(400)}b`;
    website('example.com', {
      '/robots.txt': `User-agent: *\n${`Disallow: ${pattern}\n`.repeat(400)}`,
      '/': links(...Array.from({ length: 300 }, (_, i) => `/${'a'.repeat(1500)}${i}`)),
    });
    website('example.org', { '/': links('/a') });
    await start({ url: `${HOST}/`, sitemap: false });
    await start({ url: 'https://example.org/', sitemap: false }, OTHER_KEY);
    await run(0, 0);
    const before = performance.now();
    await tick(1);
    expect(performance.now() - before).toBeLessThan(5000);
    expect(sent.map((m) => m.body.url)).toContain('https://example.org/a');
  });
});

describe('a sitemap', () => {
  it('adds the pages no link leads to, after the links of the start page', async () => {
    website('example.com', {
      '/': links('/a'), '/a': '',
      '/sitemap.xml': sitemap(`${HOST}/orphan`, `${HOST}/a`, `${HOST}/a.jpg`, 'https://other.example/x'),
      '/orphan': links('/from-orphan'),
    });
    const id = await start({ url: `${HOST}/` });
    await run(0, 5);
    expect((await pages(id)).data.map((p) => [new URL(p.url).pathname, p.depth, p.foundBy, p.reason ?? p.state])).toEqual([
      ['/', 0, 'start', 'captured'], ['/a', 1, 'link', 'captured'], ['/orphan', 1, 'sitemap', 'captured'],
      ['/a.jpg', 1, 'sitemap', 'file_type'], ['/from-orphan', 2, 'link', 'captured'],
    ]);
    expect((await get(id)).hosts[0]).toMatchObject({ sitemapUrls: 3, sitemapError: null });
  });

  it('is the one robots.txt names', async () => {
    website('example.com', { '/robots.txt': `Sitemap: ${HOST}/pages.xml`, '/': '', '/pages.xml': sitemap(`${HOST}/a`) });
    const id = await start({ url: `${HOST}/` });
    await run(0, 3);
    expect(await states(id)).toEqual([['/', 'captured'], ['/a', 'captured']]);
    expect(requests).toEqual([`${HOST}/robots.txt`, `${HOST}/pages.xml`]);
  });

  it('that cannot be read is said, and the crawl goes on', async () => {
    website('example.com', { '/': links('/a') });
    const id = await start({ url: `${HOST}/` });
    await run(0, 4);
    const crawl = await get(id);
    expect(crawl.hosts[0]).toMatchObject({ sitemapUrls: null, sitemapError: 'The sitemap answered with HTTP 404' });
    expect(crawl).toMatchObject({ status: 'complete', counts: { captured: 2 } });
  });

  it('is read once when ticks overlap', async () => {
    website('example.com', { '/': '', '/sitemap.xml': sitemap(`${HOST}/a`, `${HOST}/b`) });
    const id = await start({ url: `${HOST}/` });
    await run(0, 0);
    await Promise.all([tick(1), tick(1), tick(1)]);
    expect(requests.filter((url) => url.endsWith('sitemap.xml'))).toHaveLength(1);
    expect((await get(id)).counts.found).toBe(3);
  });

  it('is not read when the user does not want it', async () => {
    website('example.com', { '/': '', '/sitemap.xml': sitemap(`${HOST}/a`) });
    const id = await start({ url: `${HOST}/`, sitemap: false });
    await run(0, 3);
    expect(await get(id)).toMatchObject({ status: 'complete', sitemap: false, counts: { found: 1 } });
  });

  it('is read when the start page fails', async () => {
    website('example.com', { '/': { error: 'Target site did not respond' }, '/sitemap.xml': sitemap(`${HOST}/a`), '/a': '' });
    const id = await start({ url: `${HOST}/` });
    await run(0, 4);
    expect(await states(id)).toEqual([['/', 'failed'], ['/a', 'captured']]);
    expect((await pages(id)).data[0].error).toContain('did not respond');
  });
});

describe('a site that refuses WRL', () => {
  const wall = (n, page) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`/${i}`, page]));

  it('is left alone after five refusals in a row', async () => {
    website('example.com', { '/': links(...Array.from({ length: 30 }, (_, i) => `/${i}`)), ...wall(30, { status: 403 }) });
    const id = await start({ url: `${HOST}/` });
    await run(0, 4);
    const crawl = await get(id);
    expect(crawl).toMatchObject({ status: 'stopped', endReason: 'site_refused', counts: { found: 31, captured: 11, leftOut: 20 }, leftOutReasons: { site_refused: 20 } });
    expect(crawl.hosts[0].refused).toEqual({ httpStatus: 403 });
  });

  it('gets the rest of the pages when a page answers in between', async () => {
    website('example.com', { '/': links('/0', '/1', '/2', '/3', '/ok', '/4', '/5', '/6'), ...wall(7, { status: 403 }), '/ok': '' });
    const id = await start({ url: `${HOST}/` });
    await run(0, 4);
    expect(await get(id)).toMatchObject({ status: 'complete', counts: { captured: 9 } });
  });

  it('counts bot checks and missing answers, and pages that failed for other reasons do not', async () => {
    const botCheck = { error: 'Bot check: Cloudflare challenge (title)' };
    const page = Array.from({ length: 14 }, (_, i) => `/${i}`);
    website('example.com', { '/': links(...page), ...wall(14, botCheck), '/6': { error: 'Target site did not respond' }, '/8': { error: 'net::ERR_CONNECTION_REFUSED' } });
    website('example.org', { '/': links(...page), ...wall(14, { error: 'HTML exceeded 15 MB' }) });
    const stopped = await start({ url: `${HOST}/` });
    await run(0, 3);
    const other = await start({ url: 'https://example.org/' });
    await run(4, 8);
    expect(await get(stopped)).toMatchObject({ status: 'stopped', endReason: 'site_refused', hosts: [{ refused: { httpStatus: null } }] });
    expect(await get(other)).toMatchObject({ status: 'complete', counts: { failed: 14 } });
  });

  it('does not end a crawl that has another host', async () => {
    const page = Array.from({ length: 12 }, (_, i) => `https://docs.example.com/${i}`);
    website('example.com', { '/': links(...page, '/a'), '/a': links('/b'), '/b': '' });
    website('docs.example.com', wall(12, { status: 401 }));
    const id = await start({ url: `${HOST}/`, scope: 'subdomains' });
    await run(0, 7);
    expect(await get(id)).toMatchObject({ status: 'complete', leftOutReasons: { site_refused: 2 }, counts: { found: 15 } });
    expect((await states(id)).at(-1)).toEqual(['/b', 'captured']);
  });

  it('ends a list as well, but not the run of a schedule, whose pages the user watches', async () => {
    const urls = Array.from({ length: 20 }, (_, i) => `${HOST}/${i}`);
    website('example.com', wall(20, { status: 403 }));
    const list = await start({ urls, scope: 'list' });
    await run(0, 4);
    expect(await get(list)).toMatchObject({ status: 'stopped', endReason: 'site_refused', counts: { captured: 10, leftOut: 10 }, hosts: [] });

    const scheduleId = await seedSchedule();
    const { id } = await createCrawl(env.DB, { tenantId: 'default', scheduleId, scope: 'list', urls, now: new Date(T0) });
    await run(5, 8);
    expect(await get(id)).toMatchObject({ status: 'complete', scheduleId, counts: { captured: 20 } });
  });

  it('is slowed down to one page a minute after a 429, for as long as it asks', async () => {
    const page = Array.from({ length: 30 }, (_, i) => `/${i}`);
    website('example.com', { '/': links(...page), '/0': { status: 429, headers: { 'retry-after': '180' } } });
    const id = await start({ url: `${HOST}/` });
    const minutes = await run(0, 6);
    expect(minutes.map((m) => m.length)).toEqual([1, 10, 1, 1, 1, 10, 7]);
    expect((await get(id)).status).toBe('running');
  });

  it('is slowed down for 10 minutes when it names no time, for every account', async () => {
    const page = Array.from({ length: 30 }, (_, i) => `/${i}`);
    website('example.com', { '/': links(...page), '/0': { status: 503 }, '/z': links(...page.map((p) => `/z${p}`)) });
    const id = await start({ url: `${HOST}/` });
    await run(0, 1);
    await start({ url: `${HOST}/z` }, OTHER_KEY);
    const minutes = await run(2, 13);
    expect(minutes.slice(0, 9).map((m) => m.length)).toEqual(Array(9).fill(1));
    expect(minutes.slice(10).map((m) => m.length)).toEqual([10, 10]);
    // For the clock of the API no minute has passed
    expect((await get(id)).hosts[0].startsPerMinute).toBe(1);
  });
});

describe('the pace', () => {
  const page = Array.from({ length: 30 }, (_, i) => `/${i}`);

  it('is 10 pages a minute for a host, over all accounts', async () => {
    website('example.com', { '/': links(...page), '/z': links(...page.map((p) => `/z${p}`)) });
    await start({ url: `${HOST}/` });
    await start({ url: `${HOST}/z` }, OTHER_KEY);
    await run(0, 0);
    await tick(1);
    const tenants = sent.map((m) => m.body.tenantId);
    expect(tenants).toHaveLength(10);
    expect(tenants.filter((t) => t === 'other')).toHaveLength(5);
  });

  it('holds when ticks overlap', async () => {
    website('example.com', { '/': links(...page) });
    await start({ url: `${HOST}/`, maxPages: 8 });
    await run(0, 0);
    await Promise.all([tick(1), tick(1), tick(1)]);
    expect(sent).toHaveLength(7);
    await consume();
    await env.DB.prepare('UPDATE crawls SET max_pages = 100').run();
    await Promise.all([tick(2), tick(2), tick(2)]);
    expect(sent).toHaveLength(10);
  });

  // Starts pages behind the back of a tick that has already chosen its own
  async function startElsewhere(tenantId, urls) {
    const { id } = await createCrawl(env.DB, { tenantId, scope: 'list', urls, now: new Date(T0) });
    await env.DB.prepare("UPDATE crawl_pages SET state = 'capturing', started_at = ? WHERE crawl_id = ?").bind(new Date(T0 + MINUTE).toISOString(), id).run();
  }
  const eight = (host) => Array.from({ length: 8 }, (_, i) => `https://${host}/x${i}`);

  it.each([
    ['of the host', 2, () => startElsewhere('other', eight('example.com'))],
    ['of the account', 2, () => startElsewhere('default', eight('elsewhere.example'))],
    ['of all accounts', 4, () => startElsewhere('other', eight('elsewhere.example'))],
    ['of the crawl', 3, () => env.DB.prepare('UPDATE crawls SET max_pages = 4').run()],
    ['nobody else reached', 10, async () => {}],
  ])('keeps the limit %s when it was reached after a tick chose its pages', async (_name, started, meanwhile) => {
    website('example.com', { '/': links(...page) });
    await start({ url: `${HOST}/`, sitemap: false });
    await run(0, 0);
    // The check for dangerous addresses comes right before the start
    testEnv.GOOGLE_WEB_RISK_API_KEY = 'test-key';
    testEnv.RUN_SLOTS = '12';
    let first = true;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      if (first) await meanwhile();
      first = false;
      return Response.json({});
    });
    await tick(1);
    expect(sent).toHaveLength(started);
  });

  it('is only that of the account on a host it has verified', async () => {
    await own('example.com');
    await env.DB.prepare(`UPDATE tenants SET config = '{"rateLimit":{"capture":{"limit":15,"period":60}}}' WHERE id = 'default'`).run();
    website('example.com', { '/robots.txt': 'User-agent: *\nCrawl-delay: 60', '/': links(...page) });
    const id = await start({ url: `${HOST}/` });
    await run(0, 0);
    await tick(1);
    expect(sent).toHaveLength(15);
    expect((await get(id)).hosts[0].startsPerMinute).toBe(15);
  });
});

describe('the quota', () => {
  const page = Array.from({ length: 30 }, (_, i) => `/${i}`);

  it('makes a crawl wait, and it goes on after a payment method was added', async () => {
    await env.DB.prepare(
      "INSERT INTO notification_preferences (tenant_id, email, email_verified, email_source) VALUES ('default', 'user@example.com', 1, 'manual')",
    ).run();
    website('example.com', { '/': links(...page) });
    await useCaptures('default', 195);
    const id = await start({ url: `${HOST}/` });
    expect((await run(0, 3)).flat()).toHaveLength(5);
    const waiting = await get(id);
    expect(waiting).toMatchObject({ status: 'waiting', endReason: null, counts: { captured: 5, queued: 26 }, estimatedEndAt: null });
    const days = (Date.parse(waiting.waitingUntil) - T0) / DAY;
    expect(days).toBeGreaterThanOrEqual(7);
    expect(days).toBeLessThan(7.01);
    expect(emails.map((m) => m.notificationType)).toEqual(['crawl_finished']);

    await run(4, 6);
    expect(emails).toHaveLength(1);
    await pay();
    expect((await run(7, 7)).flat()).toHaveLength(10);
    expect(await get(id)).toMatchObject({ status: 'running', waitingUntil: null });
  });

  it('ends a crawl that waited for 7 days', async () => {
    website('example.com', { '/': links(...page) });
    await useCaptures('default', 199);
    const id = await start({ url: `${HOST}/` });
    await run(0, 1);
    await tick(7 * 24 * 60 - 5);
    expect((await get(id)).status).toBe('waiting');
    await tick(7 * 24 * 60 + 5);
    expect(await get(id)).toMatchObject({ status: 'stopped', endReason: 'quota', leftOutReasons: { quota: 30 } });
  });

  it('does not count the time a crawl waited toward its 7 days', async () => {
    website('example.com', { '/': links(...page) });
    await useCaptures('default', 199);
    const id = await start({ url: `${HOST}/` });
    await run(0, 1);
    await env.DB.prepare("UPDATE usage_counters SET capture_count = 100 WHERE tenant_id = 'default'").run();
    await tick(6 * 24 * 60);
    expect(await get(id)).toMatchObject({ status: 'running', waitingUntil: null });
    await consume();
    await tick(8 * 24 * 60);
    expect((await get(id)).endReason).toBeNull();
    await consume();
    await tick(14 * 24 * 60 + 5);
    expect((await get(id)).endReason).toBe('time_limit');
  });

  it('says when a second wait ends: 14 days after the start at the latest', async () => {
    website('example.com', { '/': links(...page) });
    await useCaptures('default', 199);
    const id = await start({ url: `${HOST}/` });
    await run(0, 1);
    const used = (count) => env.DB.prepare("UPDATE usage_counters SET capture_count = ? WHERE tenant_id = 'default'").bind(count).run();
    await used(100);
    await tick(6 * 24 * 60);
    await consume();
    await used(200);
    await tick(8 * 24 * 60);
    const again = await get(id);
    expect(again.status).toBe('waiting');
    expect(Date.parse(again.waitingUntil) - Date.parse(again.createdAt)).toBe(14 * DAY);
  });

  describe('and a monthly limit', () => {
    const limit = (cents) => env.DB.prepare("UPDATE tenants SET monthly_limit_cents = ? WHERE id = 'default'").bind(cents).run();

    it('makes a crawl wait at the limit, says so in the email, and it goes on after the limit was raised', async () => {
      await env.DB.prepare(
        "INSERT INTO notification_preferences (tenant_id, email, email_verified, email_source) VALUES ('default', 'user@example.com', 1, 'manual')",
      ).run();
      website('example.com', { '/': links(...page) });
      await pay();
      await limit(25);
      await useCaptures('default', 195);
      const id = await start({ url: `${HOST}/` });
      expect((await run(0, 3)).flat()).toHaveLength(10);
      expect(await get(id)).toMatchObject({ status: 'waiting', counts: { captured: 10, queued: 21 } });
      expect(emails.map((m) => m.notificationType)).toEqual(['crawl_finished']);
      expect(emails[0].text).toContain('The monthly limit of EUR 0.25 is reached, and at least 21 pages are left.');
      expect(emails[0].text).toContain('With a higher limit the crawl goes on by itself. The 21 pages cost about EUR 1.05: ');

      await limit(500);
      expect((await run(7, 7)).flat()).toHaveLength(10);
      expect((await get(id)).status).toBe('running');
    });

    it('is not passed by ticks that run at the same time', async () => {
      website('example.com', { '/': links(...page) });
      await pay();
      await limit(20);
      await useCaptures('default', 200);
      await start({ url: `${HOST}/` });
      await run(0, 0);
      await Promise.all([tick(1), tick(1), tick(1)]);
      expect(sent).toHaveLength(3);
    });

    it('counts the qualified timestamps that a crawl asks for', async () => {
      website('example.com', { '/': links(...page) });
      await pay();
      await limit(500);
      await seedUsageCounter(env.DB, { tenantId: 'default', period: computePeriod(), captureCount: 298, eidasCaptureCount: 50 });
      const id = await start({ url: `${HOST}/` });
      await env.DB.prepare('UPDATE crawls SET qualified_timestamp = 1').run();
      await tick(0);
      expect(sent).toEqual([]);
      expect((await get(id)).status).toBe('waiting');
    });
  });

  it('ends a crawl when the account may not capture any more', async () => {
    website('example.com', { '/': links(...page) });
    const id = await start({ url: `${HOST}/` });
    await run(0, 0);
    await env.DB.prepare("UPDATE tenants SET billing_status = 'blocked' WHERE id = 'default'").run();
    await tick(1);
    await tick(2);
    expect(await get(id)).toMatchObject({ status: 'stopped', endReason: 'account', leftOutReasons: { account: 30 } });
  });
});

describe('POST /v1/crawls', () => {
  it('answers with the crawl and what it can cost', async () => {
    const { status, json } = await post({ url: 'https://old.example.edu/', maxPages: 300, name: 'old.example.edu before shutdown' });
    expect(status).toBe(202);
    expect(json).toMatchObject({
      id: expect.stringMatching(/^crl_[a-f0-9]{32}$/), name: 'old.example.edu before shutdown', status: 'running', endReason: null,
      counts: { found: 1, queued: 1, capturing: 0, captured: 0, failed: 0, leftOut: 0 }, finishedAt: null,
      estimate: {
        captures: 300, atMost: true, minutes: 30, cost: { currency: 'EUR', amount: 5, qualifiedTimestamps: 0 },
        free: { perMonth: 200, leftThisMonth: 200 }, hasPaymentMethod: false,
      },
    });
    expect(Date.parse(json.estimatedEndAt) - Date.parse(json.createdAt)).toBe(30 * MINUTE);
  });

  it('refuses a wrong body', async () => {
    expect(await post('{')).toMatchObject({ status: 400, json: { detail: 'Request body must be valid JSON' } });
    expect(await post({})).toMatchObject({ status: 400, json: { detail: "Field 'url' or 'urls' is required" } });
    expect(await post(JSON.stringify({ url: `${HOST}/${'a'.repeat(1024 * 1024)}` }))).toMatchObject({ status: 413, json: { detail: 'Request body is larger than 1 MB' } });
    expect(await post({ url: 'http://127.0.0.1/' })).toMatchObject({ status: 422 });
    const noType = await handleCreateCrawl(new Request('https://api.example.test/v1/crawls', {
      method: 'POST', body: '{}', headers: { Authorization: `Bearer ${TEST_TENANT_KEY}`, 'Content-Type': 'text/plain' },
    }), testEnv, createExecutionContext(), [], deps);
    expect(noType.status).toBe(415);
  });

  it('refuses an account without captures left, and one that is blocked', async () => {
    await useCaptures('default', 200);
    expect(await post({ url: `${HOST}/` })).toMatchObject({ status: 429, json: { limitType: 'quota', detail: expect.stringContaining('Free tier limit reached (200/200)') } });
    await env.DB.prepare("UPDATE tenants SET billing_status = 'blocked' WHERE id = 'default'").run();
    expect(await post({ url: `${HOST}/` })).toMatchObject({ status: 403, json: { detail: "This account is blocked because a bill isn't paid. Pay it on the Billing page of the dashboard." } });
    expect((await call(handleListCrawls)).json.data).toEqual([]);
  });

  it('counts as one request of the capture rate limit', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now()); // the limit counts by the minute of the clock
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await post({ url: `https://${i}.example/`, maxPages: 1000 })).status);
    expect(statuses).toEqual([...Array(10).fill(202), 429]);
  });

  it('needs a key that may capture', async () => {
    const readKey = 'wrl_live_' + 'c'.repeat(43);
    await seedApiKey(env.DB, readKey, { tenantId: 'default', scopes: ['read'] });
    expect((await post({ url: `${HOST}/` }, readKey)).status).toBe(403);
    expect((await post({ url: `${HOST}/` }, 'wrl_live_' + 'z'.repeat(43))).status).toBe(401);
    expect((await call(handleListCrawls, { key: readKey })).status).toBe(200);
  });
});

describe('POST /v1/crawls/estimate', () => {
  const estimate = (body) => call(handleEstimateCrawl, { method: 'POST', path: '/v1/crawls/estimate', body });

  it('reads robots.txt and the sitemap, and captures nothing', async () => {
    website('example.com', { '/robots.txt': 'User-agent: *\nCrawl-delay: 30', '/sitemap.xml': sitemap(`${HOST}/a`, `${HOST}/b`, 'https://other.example/') });
    expect(await estimate({ url: `${HOST}/`, maxPages: 100 })).toMatchObject({
      status: 200,
      json: {
        captures: 100, atMost: true, minutes: 50, sitemapPages: 2,
        robots: [{ host: 'example.com', status: 200, startAllowed: true, crawlDelay: 30 }],
        cost: { currency: 'EUR', amount: 0, qualifiedTimestamps: 0 }, free: { perMonth: 200, leftThisMonth: 200 }, hasPaymentMethod: false,
      },
    });
    expect((await call(handleListCrawls)).json.data).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('says when a site has no sitemap, and what robots.txt does not allow', async () => {
    website('example.com', { '/robots.txt': 'User-agent: *\nDisallow: /' });
    expect((await estimate({ url: `${HOST}/` })).json).toMatchObject({ sitemapPages: null, robots: [{ startAllowed: false }] });
    website('example.com', { '/robots.txt': { status: 500 } });
    expect((await estimate({ url: `${HOST}/` })).json).toMatchObject({ robots: [{ host: 'example.com', status: 500, startAllowed: null, crawlDelay: null }] });
  });

  it('knows the number of pages of a list', async () => {
    const urls = Array.from({ length: 25 }, (_, i) => `${HOST}/${i}`);
    expect((await estimate({ urls, scope: 'list' })).json).toMatchObject({ captures: 25, atMost: false, minutes: 3, sitemapPages: null, robots: [] });
    expect(requests).toEqual([]);
  });

  it('counts from the free captures that the account has, and those in progress as used', async () => {
    await env.DB.prepare("UPDATE tenants SET config = ? WHERE id = 'default'").bind(JSON.stringify({ quotas: { capturesPerMonth: 500 } })).run();
    const { id } = (await call(handleCreateCrawl, { method: 'POST', body: { urls: [`${HOST}/1`, `${HOST}/2`], scope: 'list' } })).json;
    await tick();
    expect((await pages(id)).data.map((page) => page.state)).toEqual(['capturing', 'capturing']);
    expect((await estimate({ url: `${HOST}/` })).json.free).toEqual({ perMonth: 500, leftThisMonth: 498 });
  });

  it('works without captures left, and has its own rate limit', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now()); // the limit counts by the minute of the clock
    await useCaptures('default', 200);
    expect((await estimate({ url: `${HOST}/`, maxPages: 100 })).json).toMatchObject({ cost: { amount: 5 }, free: { leftThisMonth: 0 } });
    const statuses = [];
    for (let i = 0; i < 10; i++) statuses.push((await estimate({ url: `${HOST}/` })).status);
    expect(statuses).toEqual([...Array(9).fill(200), 429]);
  });
});

describe('POST /v1/crawls/{id}/cancel', () => {
  it('leaves out the pages that wait and lets the others finish', async () => {
    website('example.com', { '/': links(...Array.from({ length: 30 }, (_, i) => `/${i}`)), '/0': links('/late') });
    const id = await start({ url: `${HOST}/` });
    await run(0, 0);
    await tick(1);
    const answer = await cancel(id);
    expect(answer).toMatchObject({ status: 200, json: { id, status: 'cancelled', endReason: 'cancelled', counts: { queued: 0, capturing: 10, leftOut: 20 } } });
    expect((await cancel(id)).status).toBe(409);
    await consume();
    await tick(2);
    expect(await get(id)).toMatchObject({ status: 'cancelled', finishedAt: expect.any(String), counts: { found: 31, captured: 11, leftOut: 20 }, leftOutReasons: { cancelled: 20 } });
    expect((await run(3, 4)).flat()).toEqual([]);
  });

  it('answers 409 for a crawl that has ended', async () => {
    const id = await start({ url: `${HOST}/`, sitemap: false });
    await run(0, 2);
    expect(await cancel(id)).toMatchObject({ status: 409, json: { detail: 'This crawl has already ended (complete).' } });
  });
});

describe('another account', () => {
  it('gets 404 for the crawl, its pages and cancel, and does not see it in the list', async () => {
    const id = await start({ url: `${HOST}/` });
    const notFound = { status: 404, detail: 'Crawl not found' };
    expect(await get(id, OTHER_KEY)).toMatchObject(notFound);
    expect(await pages(id, '', OTHER_KEY)).toMatchObject(notFound);
    expect((await cancel(id, OTHER_KEY)).json).toMatchObject(notFound);
    expect((await call(handleListCrawls, { key: OTHER_KEY })).json.data).toEqual([]);
    expect(await get('crl_' + '0'.repeat(32))).toMatchObject(notFound);
    expect((await get(id)).status).toBe('running');
  });
});

describe('GET /v1/crawls', () => {
  const list = async (query = '') => (await call(handleListCrawls, { path: `/v1/crawls${query}` }));

  it('lists crawls newest first, page by page and by status', async () => {
    const ids = [];
    for (const host of ['a', 'b', 'c']) {
      ids.push(await start({ url: `https://${host}.example/`, sitemap: false }));
      await env.DB.prepare('UPDATE crawls SET created_at = ? WHERE id = ?').bind(new Date(T0 + ids.length * 1000).toISOString(), ids.at(-1)).run();
    }
    await cancel(ids[1]);
    expect((await list()).json).toMatchObject({ data: [{ id: ids[2] }, { id: ids[1] }, { id: ids[0] }], next: null });
    const first = (await list('?limit=2')).json;
    expect(first.data.map((c) => c.id)).toEqual([ids[2], ids[1]]);
    expect((await list(`?limit=2&before=${first.next}`)).json).toMatchObject({ data: [{ id: ids[0] }], next: null });
    expect((await list('?status=cancelled')).json.data.map((c) => c.id)).toEqual([ids[1]]);
    expect((await list('?status=running')).json.data.map((c) => c.id)).toEqual([ids[2], ids[0]]);
    expect((await list('?status=done')).status).toBe(400);
    expect((await list('?limit=0')).status).toBe(400);
    expect((await list('?before=yesterday')).status).toBe(400);
  });

  it('gives each crawl once when several started at the same time', async () => {
    const ids = [];
    for (const host of ['a', 'b', 'c']) ids.push(await start({ url: `https://${host}.example/`, sitemap: false }));
    await env.DB.prepare('UPDATE crawls SET created_at = ?').bind(new Date(T0).toISOString()).run();
    const seen = [];
    let next = '';
    while (next !== null) {
      const { json } = await list(`?limit=1${next && `&before=${encodeURIComponent(next)}`}`);
      seen.push(...json.data.map((c) => c.id));
      next = json.next;
    }
    expect(seen.sort()).toEqual(ids.sort());
  });

  it('has the runs of list schedules only when asked for the schedule', async () => {
    const scheduleId = await seedSchedule();
    const { id } = await createCrawl(env.DB, { tenantId: 'default', scheduleId, scope: 'list', urls: [`${HOST}/`], now: new Date(T0) });
    expect((await list()).json.data).toEqual([]);
    expect((await list(`?schedule_id=${scheduleId}`)).json.data).toMatchObject([{ id, scheduleId }]);
    expect((await list('?schedule_id=x')).status).toBe(400);
  });
});

describe('GET /v1/crawls/{id}/pages', () => {
  it('filters by state and reason, and goes page by page', async () => {
    website('example.com', { '/': links('/a.png', '/b', '/c.css', '/wp-login.php') });
    const id = await start({ url: `${HOST}/` });
    await run(0, 2);
    const urls = async (query) => (await pages(id, query)).data.map((p) => new URL(p.url).pathname);
    expect(await urls('?state=left_out')).toEqual(['/a.png', '/c.css', '/wp-login.php']);
    expect(await urls('?state=left_out&reason=file_type')).toEqual(['/a.png', '/c.css']);
    const first = await pages(id, '?limit=2');
    expect(first.data).toHaveLength(2);
    expect(first.next).toBe(2);
    expect(await urls('?limit=2&after=2')).toEqual(['/b', '/c.css']);
    expect((await pages(id, '?limit=5000')).next).toBeNull();
    for (const query of ['?state=x', '?reason=x', '?limit=5001', '?after=-1']) expect((await pages(id, query)).status).toBe(400);
  });

  it('shows a page as the capture and the verification page know it', async () => {
    website('example.com', { '/': '' });
    const id = await start({ url: `${HOST}/` });
    await run(0, 1);
    const wacz = JSON.stringify({ key: 'captures/x.wacz', bundleHash: `sha256:${'a'.repeat(64)}`, size: 1 });
    await env.DB.prepare("UPDATE captures SET wacz = ?, render = json_set(render, '$.title', 'Home') WHERE crawl_id = ?").bind(wacz, id).run();
    const [page] = (await pages(id)).data;
    expect(page).toEqual({
      n: 1, url: `${HOST}/`, state: 'captured', reason: null, change: null, error: null, depth: 0, foundOn: null, foundBy: 'start',
      captureId: expect.stringMatching(/^cap_/), httpStatus: 200, title: 'Home', finalUrl: null, duplicateOf: null,
      capturedAt: '2026-01-01T00:00:00.000Z', bundleHash: `sha256:${'a'.repeat(64)}`,
      verifyUrl: `https://api.webresourceledger.com/v1/verify/${page.captureId}`,
    });
  });
});

describe('GET /v1/captures', () => {
  const captures = async (query, key = TEST_TENANT_KEY) => {
    const response = await SELF.fetch(`https://api.example.test/v1/captures${query}`, { headers: { Authorization: `Bearer ${key}` } });
    return { status: response.status, json: await response.json() };
  };

  it('filters by crawl and by changed text', async () => {
    website('example.com', { '/': links('/a') });
    const id = await start({ url: `${HOST}/` });
    await start({ url: 'https://example.org/' });
    await run(0, 1);
    const own = (await captures(`?crawl_id=${id}`)).json.data;
    expect(own.map((c) => c.url).sort()).toEqual([`${HOST}/`, `${HOST}/a`]);
    expect((await captures('?changed=true')).json.data).toEqual([]);
    await env.DB.prepare('UPDATE captures SET text_changed = 1 WHERE id = ?').bind(own[0].id).run();
    expect((await captures(`?crawl_id=${id}&changed=true`)).json.data.map((c) => c.id)).toEqual([own[0].id]);
    expect((await captures(`?crawl_id=${id}`, OTHER_KEY)).json.data).toEqual([]);
    expect((await captures('?crawl_id=crl_1')).status).toBe(400);
    expect((await captures('?changed=yes')).status).toBe(400);
  });
});

describe('the page history', () => {
  it('says that a crawl made a capture', async () => {
    const id = await start({ url: `${HOST}/`, sitemap: false });
    await run(0, 1);
    const response = await SELF.fetch(`https://api.example.test/v1/sites/example.com/history?url=${encodeURIComponent(`${HOST}/`)}`, { headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` } });
    const json = await response.json();
    expect(JSON.stringify(json)).toContain((await pages(id)).data[0].captureId);
    expect(JSON.stringify(json)).toContain('"source":"crawl"');
  });
});

describe('the routes', () => {
  it('need a key', async () => {
    const id = 'crl_' + 'a'.repeat(32);
    const routes = [['GET', ''], ['POST', ''], ['POST', '/estimate'], ['GET', `/${id}`], ['GET', `/${id}/pages`], ['POST', `/${id}/cancel`]];
    for (const [method, path] of routes) {
      const response = await SELF.fetch(`https://api.example.test/v1/crawls${path}`, { method, headers: method === 'POST' ? { 'Content-Type': 'application/json' } : {} });
      expect([method, path, response.status]).toEqual([method, path, 401]);
    }
  });
});
