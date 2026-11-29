// tva
// Sites, PR 11: emails for site owners. The weekly digest gets a part per
// site with settings, and "Site check problems" tells the owner when a check
// left pages out or the sitemap could not be read three checks in a row, at
// most once a month per site, with its own switch.

import { randomBytes } from 'node:crypto';
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { upsertSiteSettings, getSiteSettings } from '../src/db.js';
import { runSiteCheck } from '../src/site-check.js';
import { handleWeeklyDigest } from '../src/notifications.js';
import { cleanDb } from './fixtures.js';

const TENANT = 'default';
const PUBLIC_DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
const DAY = 24 * 60 * 60 * 1000;

async function seedPrefs(tenantId, { siteCheckProblems = 1 } = {}) {
  await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId).run();
  await env.DB.prepare(`
    INSERT OR REPLACE INTO notification_preferences
      (tenant_id, email, email_verified,
       notify_capture_failure, notify_approaching_limit, notify_limit_reached,
       notify_invoice_generated, notify_payment_failure, notify_weekly_digest,
       notify_site_check_problems)
    VALUES (?, 'owner@example.com', 1, 1, 1, 1, 1, 1, 1, ?)
  `).bind(tenantId, siteCheckProblems).run();
}

function emailEnv(sent) {
  return {
    ...env,
    EMAIL_QUEUE: { send: async (msg) => { sent.push(msg); } },
    WEBHOOK_QUEUE: { send: async () => {} },
  };
}

function sitemapFetch(urls) {
  return async (url) => (String(url).endsWith('/sitemap.xml')
    ? new Response('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
      + urls.map((u) => `<url><loc>${u}</loc></url>`).join('') + '</urlset>', { headers: { 'Content-Type': 'application/xml' } })
    : new Response('not found', { status: 404 }));
}

const brokenSitemap = async () => new Response('gone', { status: 404 });

async function check(sent, fetchImpl, settings = {}) {
  await upsertSiteSettings(env.DB, TENANT, 'example.com', settings);
  const site = await getSiteSettings(env.DB, TENANT, 'example.com');
  const ctx = createExecutionContext();
  const result = await runSiteCheck(emailEnv(sent), ctx, site, { resolvers: PUBLIC_DNS, fetchImpl });
  await waitOnExecutionContext(ctx);
  return result;
}

const problems = (sent) => sent.filter((m) => m.notificationType === 'site_check_problems');

beforeEach(async () => {
  await cleanDb(env.DB);
  await seedPrefs(TENANT);
});

describe('site check problems', () => {
  it('tells the owner when a check left pages out', async () => {
    const sent = [];
    await check(sent, sitemapFetch(['https://example.com/a', 'https://example.com/b', 'https://example.com/c']), { maxCapturesPerCheck: 1 });
    const mail = problems(sent);
    expect(mail).toHaveLength(1);
    expect(mail[0].subject).toContain('example.com');
    expect(mail[0].text).toContain('2 pages were left out');
    expect(mail[0].text).toContain('over the limit of 1 captures per check');
    expect(mail[0].text).toContain('/ui#/sites/example.com');
  });

  it('sends it once a month per site', async () => {
    const sent = [];
    const fetchImpl = sitemapFetch(['https://example.com/a', 'https://example.com/b', 'https://example.com/c']);
    await check(sent, fetchImpl, { maxCapturesPerCheck: 1 });
    await check(sent, fetchImpl, { maxCapturesPerCheck: 1 });
    expect(problems(sent)).toHaveLength(1);
  });

  it('says nothing when the check took every page', async () => {
    const sent = [];
    await check(sent, sitemapFetch(['https://example.com/a']), { maxCapturesPerCheck: 5 });
    expect(problems(sent)).toHaveLength(0);
  });

  it('tells the owner after the sitemap failed three checks in a row', async () => {
    const sent = [];
    await check(sent, brokenSitemap);
    await check(sent, brokenSitemap);
    expect(problems(sent)).toHaveLength(0);
    await check(sent, brokenSitemap);
    const mail = problems(sent);
    expect(mail).toHaveLength(1);
    expect(mail[0].text).toContain('could not be read on the last 3 checks');
    expect(mail[0].text).toContain('https://example.com/sitemap.xml');
  });

  it('starts counting again after a check that read the sitemap', async () => {
    const sent = [];
    await check(sent, brokenSitemap);
    await check(sent, brokenSitemap);
    await check(sent, sitemapFetch([]));
    await check(sent, brokenSitemap);
    await check(sent, brokenSitemap);
    expect(problems(sent)).toHaveLength(0);
  });

  it('can be turned off', async () => {
    await seedPrefs(TENANT, { siteCheckProblems: 0 });
    const sent = [];
    await check(sent, sitemapFetch(['https://example.com/a', 'https://example.com/b']), { maxCapturesPerCheck: 1 });
    expect(problems(sent)).toHaveLength(0);
  });
});

describe('weekly digest, sites part', () => {
  async function insertCapture(url, { daysAgo, status = 'complete', textChanged = null }) {
    const at = new Date(Date.now() - daysAgo * DAY).toISOString();
    await env.DB.prepare(
      `INSERT INTO captures (id, tenant_id, url, host, ip, status, created_at, text_changed)
       VALUES (?, ?, ?, 'example.com', null, ?, ?, ?)`,
    ).bind('cap_' + randomBytes(16).toString('hex'), TENANT, url, status, at, textChanged).run();
  }

  it('lists what happened on each site with settings', async () => {
    await upsertSiteSettings(env.DB, TENANT, 'example.com', {});
    await insertCapture('https://example.com/a', { daysAgo: 10 });
    await insertCapture('https://example.com/a', { daysAgo: 3, textChanged: 1 });
    await insertCapture('https://example.com/b', { daysAgo: 3, status: 'failed' });
    await insertCapture('https://example.com/c', { daysAgo: 2 });

    const sent = [];
    await handleWeeklyDigest(emailEnv(sent));
    const digest = sent.filter((m) => m.notificationType === 'weekly_digest');
    expect(digest).toHaveLength(1);
    const text = digest[0].text;
    expect(text).toContain('SITES');
    expect(text).toContain('example.com');
    expect(text).toContain('Captures: 3  Text changed: 1  New pages: 2  Need attention: 1');
    expect(text).toContain('  Text changed on https://example.com/a');
    expect(text).toContain('/ui#/sites/example.com');
    expect(digest[0].html).toContain('example.com');
  });

  it('names at most five changed pages, then a count', async () => {
    await upsertSiteSettings(env.DB, TENANT, 'example.com', {});
    for (let i = 1; i <= 7; i += 1) {
      await insertCapture(`https://example.com/p${i}`, { daysAgo: 20 });
      await insertCapture(`https://example.com/p${i}`, { daysAgo: 1, textChanged: 1 });
    }
    const sent = [];
    await handleWeeklyDigest(emailEnv(sent));
    const text = sent.find((m) => m.notificationType === 'weekly_digest').text;
    expect(text.match(/Text changed on /g)).toHaveLength(5);
    expect(text).toContain('and 2 more');
  });

  it('has no sites part without site settings', async () => {
    await insertCapture('https://example.com/a', { daysAgo: 2 });
    const sent = [];
    await handleWeeklyDigest(emailEnv(sent));
    const text = sent.find((m) => m.notificationType === 'weekly_digest').text;
    expect(text).not.toContain('SITES');
  });
});
