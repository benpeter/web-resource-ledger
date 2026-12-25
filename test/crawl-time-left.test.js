// tva
// The time left of a crawl comes from its own pace, and there is none while it waits
// for other captures (phase 0352). It is read from the last start, so it doesn't move
// with the clock.

import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCrawl } from '../src/crawls.js';
import { describeCrawls, getCrawlRow, UNCHECKED } from '../src/crawl-store.js';
import { seedApiKey, cleanDb, TEST_TENANT_KEY } from './fixtures.js';

const MINUTE = 60 * 1000;
const T0 = Date.parse('2026-06-10T10:00:00.000Z');
const at = (minute) => new Date(T0 + minute * MINUTE);

const pagesOn = (host, count) => Array.from({ length: count }, (_, i) => `https://${host}/${i + 1}`);
const list = async (count, host = 'example.com') => (await createCrawl(env.DB, { tenantId: 'default', scope: 'list', urls: pagesOn(host, count), now: at(0) })).id;

/** Pages that started: { minute: [first n, last n] } */
async function startPages(id, minutes, state = 'captured') {
  for (const [minute, [from, to]] of Object.entries(minutes)) {
    await env.DB.prepare('UPDATE crawl_pages SET state = ?, started_at = ? WHERE crawl_id = ? AND n BETWEEN ? AND ?')
      .bind(state, at(Number(minute)).toISOString(), id, from, to).run();
  }
}

async function show(id, minute) {
  const [crawl] = await describeCrawls(env, 'default', [await getCrawlRow(env.DB, 'default', id)], at(minute));
  return [crawl.estimatedEndAt && (Date.parse(crawl.estimatedEndAt) - T0) / MINUTE, crawl.waitingForOthers];
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default', scopes: ['capture', 'read'] });
});

describe('the time left', () => {
  it('is the pace of the account before the first page has started', async () => {
    expect(await show(await list(25), 0)).toEqual([3, false]);
  });

  it('comes from the pages started so far, and stays the same until the next one starts', async () => {
    const id = await list(25);
    // 5 pages in 5 minutes, so the other 20 take 20 minutes
    await startPages(id, { 1: [1, 1], 2: [2, 2], 3: [3, 3], 4: [4, 4], 5: [5, 5] });
    expect(await show(id, 5)).toEqual([25, false]);
    expect(await show(id, 6.5)).toEqual([25, false]);
  });

  it('is never less than the pace of the account and the host allow', async () => {
    const id = await list(60);
    await env.DB.prepare("UPDATE tenants SET config = '{\"rateLimit\":{\"capture\":{\"limit\":30,\"period\":60}}}' WHERE id = 'default'").run();
    await startPages(id, { 1: [1, 30] });
    expect(await show(id, 1)).toEqual([4, false]);
  });

  it('does not count the start page, which has to be read before others can start', async () => {
    const { id } = await createCrawl(env.DB, { tenantId: 'default', scope: 'host', urls: ['https://example.com/'], maxPages: 31, now: at(0) });
    await env.DB.prepare(
      "INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, depth, found_by) SELECT ?, value, 'https://example.com/' || value, 'https://example.com/' || value, 'example.com', 1, 'link' FROM json_each(?)",
    ).bind(id, JSON.stringify(Array.from({ length: 30 }, (_, i) => i + 2))).run();
    await startPages(id, { 1: [1, 1], 2: [2, 11] });
    expect(await show(id, 2)).toEqual([4, false]);
  });

  it('is not given when it has passed', async () => {
    const id = await list(3);
    await startPages(id, { 1: [1, 3] }, 'capturing');
    expect(await show(id, 1)).toEqual([2, false]);
    expect(await show(id, 2.5)).toEqual([null, false]);
  });
});

describe('a crawl that waits for other captures', () => {
  it('says so when pages wait and none has started for three minutes', async () => {
    const id = await list(25);
    await startPages(id, { 1: [1, 5] });
    expect((await show(id, 3))[1]).toBe(false);
    expect(await show(id, 5)).toEqual([null, true]);
  });

  it('says so when it has not started at all', async () => {
    expect(await show(await list(25), 4)).toEqual([null, true]);
  });

  it('is not one that waits for the delay of the site, for robots.txt or for its last captures', async () => {
    const slow = await list(9, 'slow.example');
    await env.DB.prepare('UPDATE crawls SET hosts = ? WHERE id = ?').bind(JSON.stringify({ 'slow.example': { robots: { crawlDelay: 600 } } }), slow).run();
    await startPages(slow, { 1: [1, 1] });
    expect(await show(slow, 8)).toEqual([81, false]);
    expect(await show(slow, 15)).toEqual([null, true]);

    const unread = await list(9, 'unread.example');
    await env.DB.prepare('UPDATE crawl_pages SET reason = ? WHERE crawl_id = ?').bind(UNCHECKED, unread).run();
    expect(await show(unread, 8)).toEqual([null, false]);

    const last = await list(2, 'last.example');
    await startPages(last, { 1: [1, 2] }, 'capturing');
    expect(await show(last, 8)).toEqual([null, false]);

    const full = await list(5, 'full.example');
    await env.DB.prepare('UPDATE crawls SET max_pages = 2 WHERE id = ?').bind(full).run();
    await startPages(full, { 1: [1, 2] }, 'capturing');
    expect(await show(full, 8)).toEqual([null, false]);
  });
});
