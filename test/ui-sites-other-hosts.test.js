// tva
/**
 * Sites PR 42 (UX re-review findings 2, 3 and 10): Add a site answered "The
 * sitemap lists 0 pages" when the sitemap's pages were on the www twin (or
 * another host name) and offered no way on; it turned on the daily check
 * without saying so; the "Last check" line said "36 without a capture, 2
 * captured, 34 not captured" without the reason.
 */

import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { previewSiteSitemap } from '../src/site-check.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { cleanDb } from './fixtures.js';

const PUBLIC_DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const lead = evalFromSource(SITES_JS, 'sites_sitemapLead');
const checkSummary = evalFromSource(SITES_JS, 'sites_checkSummary');
const dailyNote = evalFromSource(SITES_JS, 'sites_dailyNote');

beforeEach(async () => {
  await cleanDb(env.DB);
});

describe('sitemap preview: other host names', () => {
  it('names the most frequent other host', async () => {
    const xml = '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
      + ['https://www.example.com/a', 'https://www.example.com/b', 'https://cdn.example.net/x'].map((u) => `<url><loc>${u}</loc></url>`).join('') + '</urlset>';
    const fetchImpl = async () => new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
    const out = await previewSiteSitemap(env, 'default', 'example.com', 'https://example.com/sitemap.xml', { fetchImpl, resolvers: PUBLIC_DNS });
    expect(out.body).toMatchObject({ pages: 0, otherHosts: 3, topOtherHost: 'www.example.com' });
  });
});

describe('Add a site quote', () => {
  it('no page on the host: says so and names the other host', () => {
    expect(lead({ host: 'example.com', pages: 0, newPages: 0, otherHosts: 312, topOtherHost: 'www.example.com' }, null))
      .toBe('The sitemap lists 312 pages, none of them on example.com. For WRL a site is one host name. Did you mean www.example.com?');
  });

  it('no page at all', () => {
    expect(lead({ host: 'example.com', pages: 0, newPages: 0, otherHosts: 0, topOtherHost: null }, null)).toBe('The sitemap lists no pages.');
  });

  it('some pages on other host names: counts them as left out', () => {
    expect(lead({ host: 'example.com', pages: 10, newPages: 10, otherHosts: 4, topOtherHost: 'blog.example.com' }, null))
      .toBe('The sitemap lists 10 pages. 4 more are on other host names and are left out.');
  });

  it('says that the daily check is turned on', () => {
    expect(dailyNote()).toBe('WRL then reads the sitemap once a day and captures new pages and those it dates later than their last capture, at most 100 per check.');
    expect(SITES_JS).toContain('sites_dailyNote()');
    expect(SITES_JS).toContain("useOther.textContent = 'Use ' + ");
  });
});

describe('Last check line', () => {
  it('no page on the host', () => {
    expect(checkSummary({ pagesRead: 0, otherHosts: 50 }, true))
      .toBe('The sitemap lists 50 pages, none of them on this host name. For WRL a site is one host name.');
  });

  it('gives the reason for pages left out', () => {
    expect(checkSummary({
      pagesRead: 36, newPages: 36, captured: 2, leftOutCount: 34,
      leftOut: [{ url: 'u1', reason: 'over the limit of 2 captures per check' }, { url: 'u2', reason: 'over the limit of 2 captures per check' }],
    }, false)).toBe('36 pages in the sitemap, 36 without a capture, 2 captures started, 34 not captured (over the limit of 2 captures per check).');
  });
});
