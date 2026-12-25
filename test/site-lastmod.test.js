// tva
// Sites, PR 9: checks that find edited pages. The sitemap's <lastmod> says
// when a page last changed; a check captures a page again when its lastmod is
// later than its latest capture. New pages come first, then changed ones,
// within the cap. A date without a time counts from the start of that day in
// UTC, so a page captured later that day isn't captured again.

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, upsertSiteSettings, getSiteSettings } from '../src/db.js';
import { parseSitemap, readSitemap } from '../src/sitemap.js';
import { runSiteCheck } from '../src/site-check.js';
import { cleanDb } from './fixtures.js';

const TENANT = 'default';
const PUBLIC_DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
const id = (n) => 'cap_' + String(n).padStart(32, '0');

function sitemap(entries) {
  return '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
    + entries.map(([loc, lastmod]) => `<url><loc>${loc}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`).join('')
    + '</urlset>';
}

function sitemapFetch(entries) {
  return async (url) => (String(url).endsWith('/sitemap.xml')
    ? new Response(sitemap(entries), { headers: { 'Content-Type': 'application/xml' } })
    : new Response('not found', { status: 404 }));
}

async function seed(n, url, at, status = 'complete') {
  await createCapture(env.DB, id(n), url, '1.2.3.4', TENANT);
  if (status === 'complete') await completeCapture(env.DB, id(n), { html: `captures/${id(n)}/rendered.html` });
  await env.DB.prepare('UPDATE captures SET created_at = ? WHERE id = ?').bind(at, id(n)).run();
}

async function site(cap = 100) {
  await upsertSiteSettings(env.DB, TENANT, 'example.com', { maxCapturesPerCheck: cap }, new Date().toISOString());
  return getSiteSettings(env.DB, TENANT, 'example.com');
}

async function check(entries, cap) {
  const ctx = createExecutionContext();
  const result = await runSiteCheck(env, ctx, await site(cap), { resolvers: PUBLIC_DNS, fetchImpl: sitemapFetch(entries) });
  await waitOnExecutionContext(ctx);
  return result;
}

async function checkCaptures() {
  const { results } = await env.DB.prepare("SELECT url FROM captures WHERE tenant_id = ? AND source = 'check' ORDER BY url").bind(TENANT).all();
  return results.map((r) => r.url);
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO tenants (id) VALUES ('default')").run();
});

describe('parseSitemap lastmod', () => {
  it('reads lastmod as a date and as a date with time, as UTC', () => {
    const { entries } = parseSitemap(sitemap([
      ['https://example.com/a', '2026-11-20'],
      ['https://example.com/b', '2026-11-20T10:30:00+01:00'],
      ['https://example.com/c', null],
      ['https://example.com/d', 'yesterday'],
    ]));
    expect(entries).toEqual([
      { loc: 'https://example.com/a', lastmod: '2026-11-20T00:00:00.000Z' },
      { loc: 'https://example.com/b', lastmod: '2026-11-20T09:30:00.000Z' },
      { loc: 'https://example.com/c', lastmod: null },
      { loc: 'https://example.com/d', lastmod: null },
    ]);
  });

  it('readSitemap returns the lastmod of each URL that has one', async () => {
    const read = await readSitemap('https://example.com/sitemap.xml', {
      resolvers: PUBLIC_DNS,
      fetchImpl: sitemapFetch([['https://example.com/a', '2026-11-20'], ['https://example.com/b', null]]),
    });
    expect(read.ok).toBe(true);
    expect(read.lastmod).toEqual({ 'https://example.com/a': '2026-11-20T00:00:00.000Z' });
  });
});

describe('runSiteCheck with lastmod', () => {
  it('captures a page again when its lastmod is later than its latest capture', async () => {
    await seed(1, 'https://example.com/edited', '2026-11-01T10:00:00.000Z');
    await seed(2, 'https://example.com/same', '2026-11-01T10:00:00.000Z');
    const result = await check([
      ['https://example.com/edited', '2026-11-20T08:00:00Z'],
      ['https://example.com/same', '2026-10-01'],
    ]);
    expect(result).toMatchObject({ pagesRead: 2, newPages: 0, changedPages: 1, captured: 1, withLastmod: 2 });
    expect(await checkCaptures()).toEqual(['https://example.com/edited']);
  });

  it('a date without a time counts from the start of that day', async () => {
    await seed(1, 'https://example.com/a', '2026-11-20T10:00:00.000Z');
    const result = await check([['https://example.com/a', '2026-11-20']]);
    expect(result.changedPages).toBe(0);
  });

  it('a page captured by hand and then listed with a later lastmod is captured again', async () => {
    await seed(1, 'https://example.com/a', '2026-11-20T10:00:00.000Z');
    await seed(2, 'https://example.com/a', '2026-11-21T10:00:00.000Z');
    const result = await check([['https://example.com/a', '2026-11-22T00:00:00Z']]);
    expect(result.changedPages).toBe(1);
  });

  it('a pending capture newer than the lastmod counts as captured', async () => {
    await seed(1, 'https://example.com/a', '2026-11-01T10:00:00.000Z');
    await seed(2, 'https://example.com/a', '2026-11-25T10:00:00.000Z', 'pending');
    const result = await check([['https://example.com/a', '2026-11-20']]);
    expect(result.changedPages).toBe(0);
  });

  it('a sitemap without lastmod finds only new pages', async () => {
    await seed(1, 'https://example.com/a', '2026-11-01T10:00:00.000Z');
    const result = await check([['https://example.com/a', null], ['https://example.com/new', null]]);
    expect(result).toMatchObject({ newPages: 1, changedPages: 0, captured: 1, withLastmod: 0 });
  });

  it('the cap takes new pages first, then the most recently changed', async () => {
    await seed(1, 'https://example.com/old1', '2026-11-01T10:00:00.000Z');
    await seed(2, 'https://example.com/old2', '2026-11-01T10:00:00.000Z');
    const result = await check([
      ['https://example.com/old1', '2026-11-10'],
      ['https://example.com/old2', '2026-11-20'],
      ['https://example.com/new', null],
    ], 2);
    expect(await checkCaptures()).toEqual(['https://example.com/new', 'https://example.com/old2']);
    expect(result.leftOut).toEqual([{ url: 'https://example.com/old1', reason: 'over the limit of 2 captures per check' }]);
    expect(result).toMatchObject({ newPages: 1, changedPages: 2, captured: 2, leftOutCount: 1 });
  });

  it('notes a sitemap that seems to stamp all pages with the build time', async () => {
    for (let n = 1; n <= 6; n++) await seed(n, `https://example.com/p${n}`, '2026-11-01T10:00:00.000Z');
    const entries = [1, 2, 3, 4, 5, 6].map((n) => [`https://example.com/p${n}`, '2026-11-29T06:00:00Z']);
    expect(await check(entries, 2)).toMatchObject({ allStamped: true, stampedPages: 6 });
    expect(await check([['https://example.com/p1', '2026-11-30T06:00:00Z']], 2)).toMatchObject({ allStamped: false, stampedPages: 0 });
  });
});
