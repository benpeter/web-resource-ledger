// tva
// Sites PR 50 (UX re-review, finding 5): the Sites list said "2 pages" for a
// site whose own page says "36 pages in the sitemap · 2 captured", and it
// counted pages whose captures all failed. GET /v1/sites now gives each site
// capturedPages (pages with a complete capture) and sitemapPages (the pages
// the last check read, or null).

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, failCapture, upsertSiteSettings, recordSiteCheck } from '../src/db.js';
import { cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const id = (n) => 'cap_' + String(9100 + n).padStart(32, '0');

async function seed(n, url, { status = 'complete' } = {}) {
  await createCapture(env.DB, id(n), url, '1.2.3.4', 'default');
  if (status === 'complete') await completeCapture(env.DB, id(n), { html: `captures/${id(n)}/rendered.html` }, null, 'full', { httpStatus: 200 });
  else await failCapture(env.DB, id(n), 'timeout', false);
}

async function list() {
  const res = await SELF.fetch('https://worker.test/v1/sites', { headers: { Authorization: AUTH } });
  expect(res.status).toBe(200);
  return (await res.json()).data;
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await seed(1, 'https://shop.example.com/');
  await seed(2, 'https://shop.example.com/');
  await seed(3, 'https://shop.example.com/cart', { status: 'failed' });
  await seed(4, 'https://other.example.org/');
  await upsertSiteSettings(env.DB, 'default', 'shop.example.com', { dailyCheck: true });
  await recordSiteCheck(env.DB, 'default', 'shop.example.com', '2026-11-29T10:00:00.000Z', { at: '2026-11-29T10:00:00.000Z', pagesRead: 36, captured: 0 });
});

describe('GET /v1/sites page counts', () => {
  it('counts pages with a complete capture and the pages of the last sitemap check', async () => {
    const shop = (await list()).find((s) => s.host === 'shop.example.com');
    expect(shop).toMatchObject({ pages: 2, captures: 2, capturedPages: 1, sitemapPages: 36 });
  });

  it('gives sites without a check null for sitemapPages', async () => {
    const other = (await list()).find((s) => s.host === 'other.example.org');
    expect(other).toMatchObject({ pages: 1, captures: 1, capturedPages: 1, sitemapPages: null });
  });

  it('gives null for a check that could not read the sitemap', async () => {
    await recordSiteCheck(env.DB, 'default', 'shop.example.com', '2026-11-29T11:00:00.000Z', { at: '2026-11-29T11:00:00.000Z', error: 'The sitemap answered with HTTP 404' });
    const shop = (await list()).find((s) => s.host === 'shop.example.com');
    expect(shop.sitemapPages).toBeNull();
  });

  it('MCP list_sites names the sitemap count of a site with a check', async () => {
    const res = await SELF.fetch('http://localhost/mcp', {
      method: 'POST',
      headers: { Authorization: AUTH, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_sites', arguments: {} } }),
    }).then((r) => r.json());
    const text = res.result.content[0].text;
    expect(text).toContain('sitemap: 36 pages, 1 captured');
    expect(text.match(/sitemap:/g)).toHaveLength(1);
  });
});
