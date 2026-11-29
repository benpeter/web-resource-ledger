// tva
// Sites PR 36 (UX review finding 6): a page on record that the sitemap no
// longer lists (removed, renamed, or captured by hand) looked like every
// other page, and the header's "N pages in the sitemap" disagreed with the
// tree without saying why. A check now records those pages in
// lastCheck.notInSitemap (up to 100, sorted) and lastCheck.notInSitemapCount,
// and the dashboard marks them and offers a filter.

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, failCapture, upsertSiteSettings, getSiteSettings } from '../src/db.js';
import { runSiteCheck } from '../src/site-check.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { cleanDb } from './fixtures.js';

const TENANT = 'default';
const PUBLIC_DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
const id = (n) => 'cap_bad' + String(n).padStart(29, '0');

function sitemapFetch(urls) {
  const xml = '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
    + urls.map((u) => `<url><loc>${u}</loc></url>`).join('') + '</urlset>';
  return async (url) => (String(url).endsWith('/sitemap.xml')
    ? new Response(xml, { headers: { 'Content-Type': 'application/xml' } })
    : new Response('not found', { status: 404 }));
}

async function seed(n, url) {
  await createCapture(env.DB, id(n), url, '1.2.3.4', TENANT);
  await completeCapture(env.DB, id(n), { html: `captures/${id(n)}/rendered.html` });
}

async function check(urls) {
  await upsertSiteSettings(env.DB, TENANT, 'example.com', { maxCapturesPerCheck: 1 }, new Date().toISOString());
  const site = await getSiteSettings(env.DB, TENANT, 'example.com');
  const ctx = createExecutionContext();
  const result = await runSiteCheck({ ...env, WEBHOOK_QUEUE: { send: async () => {} } }, ctx, site, { resolvers: PUBLIC_DNS, fetchImpl: sitemapFetch(urls) });
  await waitOnExecutionContext(ctx);
  return result;
}

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO tenants (id) VALUES ('default')").run();
});

describe('check: pages on record that the sitemap does not list', () => {
  it('records them in lastCheck', async () => {
    await seed(1, 'https://example.com/a');
    await seed(2, 'https://example.com/old');
    await seed(3, 'https://example.com/a?utm=x');
    const result = await check(['https://example.com/a']);
    expect(result.notInSitemap).toEqual(['https://example.com/a?utm=x', 'https://example.com/old']);
    expect(result.notInSitemapCount).toBe(2);
    const saved = await getSiteSettings(env.DB, TENANT, 'example.com');
    expect(saved.lastCheck.notInSitemapCount).toBe(2);
  });

  // Sites PR 37: on staging the page outside the sitemap had only a failed
  // capture, and the check left it out.
  it('counts a page whose captures all failed', async () => {
    await seed(1, 'https://example.com/a');
    await createCapture(env.DB, id(2), 'https://example.com/pricing', '1.2.3.4', TENANT);
    await failCapture(env.DB, id(2), 'HTTP 404');
    const result = await check(['https://example.com/a']);
    expect(result.notInSitemap).toEqual(['https://example.com/pricing']);
    expect(result.notInSitemapCount).toBe(1);
  });

  it('records none when the sitemap lists every page on record', async () => {
    await seed(1, 'https://example.com/a');
    const result = await check(['https://example.com/a', 'https://example.com/b']);
    expect(result.notInSitemap).toEqual([]);
    expect(result.notInSitemapCount).toBe(0);
  });
});

describe('dashboard: not in the sitemap', () => {
  const mark = evalFromSource(SITES_JS, 'sites_markNotInSitemap');
  const label = evalFromSource(SITES_JS, 'sites_notInSitemapLabel');

  it('flags the pages the last check named', () => {
    const pages = [{ url: 'https://example.com/a', state: 'on_record' }, { url: 'https://example.com/old', state: 'on_record' }];
    const out = mark(pages, { notInSitemap: ['https://example.com/old'], notInSitemapCount: 1 });
    expect(out.map((p) => !!p.notInSitemap)).toEqual([false, true]);
    expect(pages[1].notInSitemap).toBeUndefined();
  });

  it('leaves pages alone without a check that recorded them', () => {
    const pages = [{ url: 'https://example.com/a', state: 'on_record' }];
    expect(mark(pages, null)).toBe(pages);
    expect(mark(pages, { pagesRead: 3 })).toBe(pages);
  });

  it('labels the filter, with + when the check named more than it kept', () => {
    expect(label(2, { notInSitemap: ['x', 'y'], notInSitemapCount: 2 })).toBe('Not in the sitemap (2)');
    expect(label(100, { notInSitemap: new Array(100), notInSitemapCount: 130 })).toBe('Not in the sitemap (100+)');
  });

  it('filters by the flag and notes it on the row', () => {
    const filter = evalFromSource(SITES_JS, 'sites_filterPages');
    const pages = [{ url: 'https://example.com/a', path: '/a' }, { url: 'https://example.com/old', path: '/old', notInSitemap: true }];
    expect(filter(pages, 'notinsitemap', '', 'example.com').map((p) => p.path)).toEqual(['/old']);
    expect(SITES_JS).toContain("'not in the sitemap'");
  });
});
