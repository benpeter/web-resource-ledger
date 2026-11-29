// tva
// Sites, PR 10: the site.check_complete webhook event. A webhook subscribed
// to it hears about every site check: what the check read, found and
// captured, or why the sitemap could not be read.

import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { upsertSiteSettings, getSiteSettings } from '../src/db.js';
import { runSiteCheck } from '../src/site-check.js';
import { seedWebhook, cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const TENANT = 'default';
const PUBLIC_DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };

function sitemapFetch(urls) {
  return async (url) => (String(url).endsWith('/sitemap.xml')
    ? new Response('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
      + urls.map((u) => `<url><loc>${u}</loc></url>`).join('') + '</urlset>', { headers: { 'Content-Type': 'application/xml' } })
    : new Response('not found', { status: 404 }));
}

async function runCheck(fetchImpl) {
  await upsertSiteSettings(env.DB, TENANT, 'example.com', { maxCapturesPerCheck: 1 });
  const site = await getSiteSettings(env.DB, TENANT, 'example.com');
  const sent = [];
  const testEnv = { ...env, WEBHOOK_QUEUE: { send: async (m) => { sent.push(m); } } };
  const ctx = createExecutionContext();
  await runSiteCheck(testEnv, ctx, site, { resolvers: PUBLIC_DNS, fetchImpl });
  await waitOnExecutionContext(ctx);
  return sent;
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO tenants (id) VALUES ('default')").run();
});

describe('site.check_complete', () => {
  it('can be chosen for a webhook', async () => {
    const whk = 'whk_' + 'c'.repeat(32);
    await seedWebhook(env.DB, whk, { tenantId: TENANT, events: ['capture.complete'], active: true });
    const res = await SELF.fetch(`https://worker.test/v1/webhooks/${whk}`, {
      method: 'PATCH',
      headers: { Authorization: AUTH, 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: ['capture.complete', 'site.check_complete'] }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).events).toEqual(['capture.complete', 'site.check_complete']);
  });

  it('is sent after a check with what it read and captured', async () => {
    await seedWebhook(env.DB, 'whk_' + 'a'.repeat(32), { tenantId: TENANT, events: ['site.check_complete'], active: true });
    await seedWebhook(env.DB, 'whk_' + 'b'.repeat(32), { tenantId: TENANT, events: ['capture.complete'], active: true });
    const sent = await runCheck(sitemapFetch(['https://example.com/a', 'https://example.com/b']));
    const site = sent.filter((m) => m.eventType === 'site.check_complete');
    expect(site).toHaveLength(1);
    expect(site[0].webhookId).toBe('whk_' + 'a'.repeat(32));
    const payload = JSON.parse(site[0].payload);
    expect(payload.type).toBe('site.check_complete');
    expect(payload.id).toMatch(/^evt_[a-f0-9]{32}$/);
    expect(payload.data).toMatchObject({
      host: 'example.com',
      sitemapUrl: 'https://example.com/sitemap.xml',
      pagesRead: 2,
      newPages: 2,
      changedPages: 0,
      captured: 1,
      leftOutCount: 1,
      error: null,
      siteUrl: 'https://api.webresourceledger.com/v1/sites/example.com',
    });
  });

  it('says when the sitemap could not be read', async () => {
    await seedWebhook(env.DB, 'whk_' + 'a'.repeat(32), { tenantId: TENANT, events: ['site.check_complete'], active: true });
    const sent = await runCheck(async () => new Response('no', { status: 404 }));
    const payload = JSON.parse(sent.find((m) => m.eventType === 'site.check_complete').payload);
    expect(payload.data.error).toMatch(/404/);
    expect(payload.data.captured).toBe(0);
  });

  it('sends nothing without a webhook for the event', async () => {
    const sent = await runCheck(sitemapFetch(['https://example.com/a']));
    expect(sent.filter((m) => m.eventType === 'site.check_complete')).toHaveLength(0);
  });
});
