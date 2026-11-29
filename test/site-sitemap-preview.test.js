// tva
// Sites PR 32 (docs review, code note 3): Add a site counted pages through
// POST /v1/sitemap, which reads 10 child sitemaps, keeps 200 URLs and counts
// other hosts in `total`, while a check reads 50 child sitemaps and 5,000 URLs
// of the site's host. For a large sitemap index the page count, the cost line
// and the first run's maxCaptures were too low. POST /v1/sites/{host}/sitemap
// reads like a check and creates no settings.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, getSiteSettings } from '../src/db.js';
import { previewSiteSitemap } from '../src/site-check.js';
import { cleanDb } from './fixtures.js';

const PUBLIC_DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
const XML = { headers: { 'Content-Type': 'application/xml' } };
const CHILDREN = Array.from({ length: 12 }, (_, i) => `https://big.example.com/sitemap-${i}.xml`);

function fetchImpl(url) {
  const u = String(url);
  if (u.endsWith('/sitemap.xml')) {
    return new Response('<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
      + CHILDREN.map((c) => `<sitemap><loc>${c}</loc></sitemap>`).join('') + '</sitemapindex>', XML);
  }
  const i = CHILDREN.indexOf(u);
  if (i >= 0) {
    const locs = [`https://big.example.com/p${i}a`, `https://big.example.com/p${i}b`];
    if (i === 0) locs.push('https://elsewhere.example.org/x');
    return new Response('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
      + locs.map((l) => `<url><loc>${l}</loc>${i < 3 ? '<lastmod>2026-11-01</lastmod>' : ''}</url>`).join('') + '</urlset>', XML);
  }
  return new Response('not found', { status: 404 });
}

beforeEach(async () => {
  await cleanDb(env.DB);
  const id = 'cap_' + '8'.repeat(32);
  await createCapture(env.DB, id, 'https://big.example.com/p0a', '1.2.3.4', 'default');
  await completeCapture(env.DB, id, { html: `captures/${id}/rendered.html` }, null, 'full', { httpStatus: 200 });
});

describe('previewSiteSitemap', () => {
  it('reads the sitemap as a check does and counts only the site', async () => {
    const out = await previewSiteSitemap(env, 'default', 'big.example.com', 'https://big.example.com/sitemap.xml', { fetchImpl, resolvers: PUBLIC_DNS });
    expect(out.ok).toBe(true);
    expect(out.body).toMatchObject({
      host: 'big.example.com',
      sitemapUrl: 'https://big.example.com/sitemap.xml',
      pages: 24,
      newPages: 23,
      withLastmod: 6,
      otherHosts: 1,
      truncated: false,
    });
  });

  it('creates no settings', async () => {
    await previewSiteSitemap(env, 'default', 'big.example.com', 'https://big.example.com/sitemap.xml', { fetchImpl, resolvers: PUBLIC_DNS });
    expect(await getSiteSettings(env.DB, 'default', 'big.example.com')).toBeNull();
  });

  it('passes a sitemap error on', async () => {
    const out = await previewSiteSitemap(env, 'default', 'big.example.com', 'https://big.example.com/missing.xml', { fetchImpl, resolvers: PUBLIC_DNS });
    expect(out.ok).toBe(false);
    expect(out.status).toBeGreaterThanOrEqual(400);
  });
});

describe('POST /v1/sites/{host}/sitemap', () => {
  it('needs an API key', async () => {
    const res = await SELF.fetch('https://worker.test/v1/sites/big.example.com/sitemap', { method: 'POST' });
    expect(res.status).toBe(401);
  });

  it('rejects a host that is not one', async () => {
    const res = await SELF.fetch('https://worker.test/v1/sites/not_a_host/sitemap', {
      method: 'POST', headers: { Authorization: 'Bearer test-api-key-for-vitest' },
    });
    expect(res.status).toBe(400);
  });
});
