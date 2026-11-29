// tva
// Sites, PR 19: the first run of a site sends one email when it is done:
// "Your record of example.com: 4 of 5 pages captured", with how many failed.
// A check with maxCaptures (the dashboard's first run) keeps the IDs of the
// captures it started; the minute cron sends the email once none of them is
// pending, or after 24 hours with what finished by then. Switch:
// site_first_run on the Notifications page.

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { upsertSiteSettings, getSiteSettings, requestSiteCheck, completeCapture, failCapture } from '../src/db.js';
import { runSiteCheck, runSiteRunReports } from '../src/site-check.js';
import { cleanDb } from './fixtures.js';

const TENANT = 'default';
const PUBLIC_DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
const PAGES = ['a', 'b', 'c', 'd', 'e'].map((p) => `https://example.com/${p}`);
const HOUR = 60 * 60 * 1000;

async function seedPrefs({ firstRun = 1 } = {}) {
  await env.DB.prepare(`
    INSERT OR REPLACE INTO notification_preferences
      (tenant_id, email, email_verified,
       notify_capture_failure, notify_approaching_limit, notify_limit_reached,
       notify_invoice_generated, notify_payment_failure, notify_weekly_digest,
       notify_site_check_problems, notify_site_ownership, notify_site_first_run)
    VALUES (?, 'owner@example.com', 1, 1, 1, 1, 1, 1, 1, 1, 1, ?)
  `).bind(TENANT, firstRun).run();
}

function emailEnv(sent) {
  return { ...env, EMAIL_QUEUE: { send: async (msg) => { sent.push(msg); } }, WEBHOOK_QUEUE: { send: async () => {} } };
}

const deps = {
  resolvers: PUBLIC_DNS,
  fetchImpl: async (url) => (String(url).endsWith('/sitemap.xml')
    ? new Response('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
      + PAGES.map((u) => `<url><loc>${u}</loc></url>`).join('') + '</urlset>', { headers: { 'Content-Type': 'application/xml' } })
    : new Response('not found', { status: 404 })),
};

/** Runs a check of example.com; with maxCaptures it is a first run. */
async function check(sent, maxCaptures) {
  await upsertSiteSettings(env.DB, TENANT, 'example.com', { maxCapturesPerCheck: 100 });
  if (maxCaptures) await requestSiteCheck(env.DB, TENANT, 'example.com', new Date().toISOString(), maxCaptures);
  const site = await getSiteSettings(env.DB, TENANT, 'example.com');
  const ctx = createExecutionContext();
  const result = await runSiteCheck(emailEnv(sent), ctx, site, deps);
  await waitOnExecutionContext(ctx);
  return result;
}

async function capturesOfRun() {
  const { results } = await env.DB.prepare("SELECT id, url FROM captures WHERE host = 'example.com' ORDER BY url").all();
  return results;
}

async function reports(sent, now = new Date()) {
  const ctx = createExecutionContext();
  await runSiteRunReports(emailEnv(sent), ctx, now);
  await waitOnExecutionContext(ctx);
}

const firstRunMail = (sent) => sent.filter((m) => m.notificationType === 'site_first_run');

beforeEach(async () => {
  await cleanDb(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO tenants (id) VALUES ('default')").run();
  await seedPrefs();
});

describe('the first-run email', () => {
  it('waits while captures of the run are pending, then reports what was captured and what failed', async () => {
    const sent = [];
    await check(sent, 5);
    const caps = await capturesOfRun();
    expect(caps).toHaveLength(5);
    await reports(sent);
    expect(firstRunMail(sent)).toHaveLength(0);

    for (const c of caps.slice(0, 4)) await completeCapture(env.DB, c.id, { html: `captures/${c.id}/rendered.html` });
    await reports(sent);
    expect(firstRunMail(sent)).toHaveLength(0);

    await failCapture(env.DB, caps[4].id, 'timeout', false);
    await reports(sent);
    const mail = firstRunMail(sent);
    expect(mail).toHaveLength(1);
    expect(mail[0].subject).toBe('Your record of example.com: 4 of 5 pages captured');
    expect(mail[0].text).toContain('WRL finished the first run of example.com: 4 of 5 pages are captured, 1 failed.');
    expect(mail[0].text).toContain('/ui#/sites/example.com');

    await reports(sent);
    expect(firstRunMail(sent)).toHaveLength(1);
  });

  it('after 24 hours it reports what finished by then', async () => {
    const sent = [];
    await check(sent, 5);
    const caps = await capturesOfRun();
    for (const c of caps.slice(0, 3)) await completeCapture(env.DB, c.id, { html: `captures/${c.id}/rendered.html` });
    await reports(sent, new Date(Date.now() + 25 * HOUR));
    const mail = firstRunMail(sent);
    expect(mail).toHaveLength(1);
    expect(mail[0].subject).toBe('Your record of example.com: 3 of 5 pages captured');
    expect(mail[0].text).toContain('2 had not finished after 24 hours.');
  });

  it('a check without maxCaptures sends no such email', async () => {
    const sent = [];
    await check(sent, null);
    for (const c of await capturesOfRun()) await completeCapture(env.DB, c.id, { html: `captures/${c.id}/rendered.html` });
    await reports(sent);
    expect(firstRunMail(sent)).toHaveLength(0);
  });

  it('can be turned off', async () => {
    await seedPrefs({ firstRun: 0 });
    const sent = [];
    await check(sent, 5);
    for (const c of await capturesOfRun()) await completeCapture(env.DB, c.id, { html: `captures/${c.id}/rendered.html` });
    await reports(sent);
    expect(firstRunMail(sent)).toHaveLength(0);
    const row = await env.DB.prepare("SELECT run_report FROM sites WHERE host = 'example.com'").first();
    expect(row.run_report).toBeNull();
  });
});
