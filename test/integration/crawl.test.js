// tva
/**
 * crawl.test.js -- a crawl of a small site, end to end (phase 0292)
 *
 * The Worker's own handlers do everything: POST /v1/crawls, the minute cron, the
 * queue consumer with a real browser, and the pages of the crawl over the API.
 *
 * The site is the local test server under the name crawl.localhost, which browsers
 * send to this machine. WRL refuses this machine's address, so two things are played:
 * the answer of the DNS server, and the way of WRL's own requests to the site.
 * The queue is an array, so the test doesn't wait for delaySeconds.
 */

import { env, createExecutionContext, createMessageBatch, createScheduledController, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach, inject, vi } from 'vitest';
import { acquire, connect } from '@cloudflare/playwright';
import worker from '../../src/index.js';
import { MINUTE_CRON } from '../../src/crons.js';
import { seedApiKey, cleanDb, TEST_TENANT_KEY } from '../fixtures.js';

const site = `http://crawl.localhost:${inject('testServerPort')}/site`;
let sent;
let requests;
let testEnv;

/** Puts a warm browser session into the pool, as in capture-pipeline.test.js. */
async function ensureBrowserSession() {
  const session = await acquire(env.BROWSER, { keep_alive: 120000 });
  await (await connect(env.BROWSER, session.sessionId)).close();
}

async function api(method, path, body) {
  const ctx = createExecutionContext();
  const response = await worker.fetch(new Request(`https://api.example.test/v1/crawls${path}`, {
    method,
    headers: { Authorization: `Bearer ${TEST_TENANT_KEY}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), testEnv, ctx);
  const json = await response.json();
  await waitOnExecutionContext(ctx);
  return { status: response.status, json };
}

async function minute(time) {
  const cron = createExecutionContext();
  await worker.scheduled(createScheduledController({ cron: MINUTE_CRON, scheduledTime: new Date(time) }), testEnv, cron);
  await waitOnExecutionContext(cron);
  for (const { body } of sent.splice(0)) {
    const ctx = createExecutionContext();
    await worker.queue(createMessageBatch('wrl-captures', [{ id: body.captureId, timestamp: new Date(), attempts: 1, body }]), testEnv, ctx);
    await waitOnExecutionContext(ctx);
  }
}

beforeEach(async () => {
  sent = [];
  requests = [];
  testEnv = { ...env, CAPTURE_QUEUE: { async sendBatch(messages) { sent.push(...messages); } } };
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default', scopes: ['capture', 'read'] });
  const send = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input?.url ?? input);
    if (url.host === 'cloudflare-dns.com' && url.searchParams.get('name') === 'crawl.localhost') {
      const name = 'crawl.localhost';
      return Response.json(url.searchParams.get('type') === 'A'
        ? { Status: 0, Question: [{ name, type: 1 }], Answer: [{ name, type: 1, TTL: 60, data: '93.184.216.34' }] }
        : { Status: 0, Question: [{ name, type: 28 }] });
    }
    if (url.hostname !== 'crawl.localhost') return send(input, init);
    requests.push(url.pathname);
    url.hostname = '127.0.0.1';
    return send(url.href, init);
  });
  await ensureBrowserSession();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a crawl', () => {
  it('captures a small site: links, a redirect, robots.txt, a missing page and the sitemap', async () => {
    const { status, json } = await api('POST', '', { url: `${site}/`, pathPrefix: '/site/', maxPages: 20 });
    expect([status, json.detail]).toEqual([202, undefined]);
    const start = Date.now();
    for (let i = 0; i < 6; i++) await minute(start + i * 60_000);

    const { json: crawl } = await api('GET', `/${json.id}`);
    const { json: list } = await api('GET', `/${json.id}/pages`);
    const short = (address) => address && address.slice(site.length);
    expect(list.data.map((p) => [short(p.url), p.reason ?? p.state, p.httpStatus, short(p.finalUrl), short(p.foundOn) ?? p.foundBy])).toEqual([
      ['/', 'captured', 200, null, 'start'],
      ['/about', 'captured', 200, null, '/'],
      ['/old', 'captured', 200, '/new/', '/'],
      ['/missing', 'captured', 404, null, '/'],
      ['/private/a', 'robots', null, null, '/'],
      ['/logo.png', 'file_type', null, null, '/'],
      // A file that people read is captured as a file
      ['/export.csv', 'captured', 200, null, '/'],
      ['/from-script?a=1&b=2', 'captured', 200, null, '/'],
      ['/from-sitemap', 'captured', 200, null, 'sitemap'],
      ['/new/', 'duplicate', null, null, '/old'],
      ['/new/child', 'captured', 200, null, '/old'],
    ]);
    expect(crawl).toMatchObject({
      status: 'complete', endReason: 'all_pages_done', linksOutsideScope: 1,
      counts: { found: 11, queued: 0, capturing: 0, captured: 8, failed: 0, leftOut: 3 },
      leftOutReasons: { robots: 1, file_type: 1, duplicate: 1 },
      hosts: [{ robots: { status: 200, startAllowed: true }, sitemapUrls: 2, sitemapError: null }],
    });
    expect(requests.filter((path) => path === '/robots.txt' || path.endsWith('.xml'))).toEqual(['/robots.txt', '/site/sitemap.xml']);
    const { captureId } = list.data[1];
    const capture = await env.DB.prepare('SELECT source, crawl_id, status, wacz FROM captures WHERE id = ?').bind(captureId).first();
    expect(capture).toMatchObject({ source: 'crawl', crawl_id: json.id, status: 'complete' });
    expect(JSON.parse(capture.wacz).bundleHash).toMatch(/^sha256:/);
    const file = await env.DB.prepare('SELECT artifacts FROM captures WHERE id = ?').bind(list.data[6].captureId).first();
    const csv = await env.BUCKET.get(JSON.parse(file.artifacts).resource);
    expect(await csv.text()).toContain('Reception,100');

    // The signed list, as anyone reads it
    expect(crawl.verifyUrl).toContain(`/v1/verify/${json.id}`);
    const ctx = createExecutionContext();
    const answer = await worker.fetch(new Request(`https://api.example.test/v1/verify/${json.id}`), testEnv, ctx);
    await waitOnExecutionContext(ctx);
    const { verified, checks } = await answer.json();
    expect(verified).toBe(true);
    expect(checks.at(-1)).toEqual({ name: 'captures', status: 'pass', detail: '8 of 8 captures have the hash given in the list' });
  }, 240_000);
});
