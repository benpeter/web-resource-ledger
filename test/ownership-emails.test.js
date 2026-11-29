// tva
// Sites, PR 16: emails about site ownership. A 30-day check that counts a
// miss tells the owner ("check 1 of 3", "check 2 of 3") with what WRL saw
// at the file and the DNS record; the third ends the verification and says
// so. A check the owner starts sends nothing, and a check that finds the
// token sends nothing. The switch is "Site ownership" on the Notifications page.

import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createSiteOwnership } from '../src/db.js';
import { verifySiteOwnership, runDueOwnershipRechecks, getOwnership } from '../src/ownership.js';
import { cleanDb } from './fixtures.js';

const TENANT = 'default';
const PUBLIC_DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
const DAY = 24 * 60 * 60 * 1000;
const TOKEN = 'wrlv_' + 'B'.repeat(43);
const FILE_URL = 'https://example.com/.well-known/wrl-site-verification.txt';

async function seedPrefs({ siteOwnership = 1 } = {}) {
  await env.DB.prepare(`
    INSERT OR REPLACE INTO notification_preferences
      (tenant_id, email, email_verified,
       notify_capture_failure, notify_approaching_limit, notify_limit_reached,
       notify_invoice_generated, notify_payment_failure, notify_weekly_digest,
       notify_site_check_problems, notify_site_ownership)
    VALUES (?, 'owner@example.com', 1, 1, 1, 1, 1, 1, 1, 1, ?)
  `).bind(TENANT, siteOwnership).run();
}

function emailEnv(sent) {
  return { ...env, EMAIL_QUEUE: { send: async (msg) => { sent.push(msg); } } };
}

/** The file answers with `file` (a string with 200, or null for 404); no TXT record. */
function deps(file) {
  return {
    resolvers: PUBLIC_DNS,
    fetchImpl: async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith('https://cloudflare-dns.com/') || url.startsWith('https://dns.google/')) return Response.json({ Status: 3 });
      if (url === FILE_URL) return file === null ? new Response('not found', { status: 404 }) : new Response(file, { headers: { 'Content-Type': 'text/plain' } });
      return new Response('not found', { status: 404 });
    },
  };
}

const t0 = new Date('2026-12-01T10:00:00Z');
const at = (days) => new Date(t0.getTime() + days * DAY);
const ownershipMail = (sent) => sent.filter((m) => m.notificationType === 'site_ownership');

async function confirmed() {
  await createSiteOwnership(env.DB, TENANT, 'example.com', TOKEN, t0.toISOString());
  await verifySiteOwnership(env, await getOwnership(env.DB, TENANT, 'example.com'), { deps: deps(TOKEN), now: t0 });
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO tenants (id) VALUES ('default')").run();
  await seedPrefs();
});

describe('ownership emails', () => {
  it('a missed 30-day check tells the owner what WRL saw and when it looks again', async () => {
    await confirmed();
    const sent = [];
    await runDueOwnershipRechecks(emailEnv(sent), at(30), deps(null));
    const mail = ownershipMail(sent);
    expect(mail).toHaveLength(1);
    expect(mail[0].subject).toBe('WRL did not find the ownership token on example.com (check 1 of 3)');
    expect(mail[0].text).toContain('WRL looked for your ownership token on example.com and did not find it.');
    expect(mail[0].text).toContain(`File: ${FILE_URL} answered with HTTP 404.`);
    expect(mail[0].text).toContain('When the token is missing on three checks in a row, verification ends.');
    expect(mail[0].text).not.toContain('public history');
    expect(mail[0].text).toContain('/ui#/sites/example.com/settings');
  });

  it('the second miss says it is the last chance', async () => {
    await confirmed();
    const sent = [];
    await runDueOwnershipRechecks(emailEnv(sent), at(30), deps(null));
    await runDueOwnershipRechecks(emailEnv(sent), at(60), deps('something else'));
    const mail = ownershipMail(sent);
    expect(mail).toHaveLength(2);
    expect(mail[1].subject).toBe('WRL did not find the ownership token on example.com (check 2 of 3)');
    expect(mail[1].text).toContain(`File: ${FILE_URL} is there, but the token is not in it.`);
    expect(mail[1].text).toContain('If the token is still missing then, verification ends.');
  });

  it('the third miss ends the verification and says so', async () => {
    await confirmed();
    const sent = [];
    for (const d of [30, 60, 90]) await runDueOwnershipRechecks(emailEnv(sent), at(d), deps(null));
    const mail = ownershipMail(sent);
    expect(mail).toHaveLength(3);
    expect(mail[2].subject).toBe('Ownership verification of example.com has ended');
    expect(mail[2].text).toContain('The ownership token was missing on three checks in a row');
    expect(mail[2].text).toContain('Your captures are untouched.');
  });

  it('a site that cannot be reached sends nothing until it counts', async () => {
    await confirmed();
    const sent = [];
    const down = { resolvers: PUBLIC_DNS, fetchImpl: async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith('https://cloudflare-dns.com/') || url.startsWith('https://dns.google/')) return Response.json({ Status: 3 });
      throw new Error('timeout');
    } };
    for (let d = 30; d <= 36; d += 1) await runDueOwnershipRechecks(emailEnv(sent), at(d), down);
    expect(ownershipMail(sent)).toHaveLength(0);
    await runDueOwnershipRechecks(emailEnv(sent), at(37), down);
    const mail = ownershipMail(sent);
    expect(mail).toHaveLength(1);
    expect(mail[0].text).toContain('WRL could not reach example.com for 7 days');
  });

  it('a check the owner starts and a check that finds the token send nothing', async () => {
    await confirmed();
    const sent = [];
    const rec = await getOwnership(env.DB, TENANT, 'example.com');
    await verifySiteOwnership(emailEnv(sent), rec, { deps: deps(null), now: at(5) });
    await runDueOwnershipRechecks(emailEnv(sent), at(30), deps(TOKEN));
    expect(ownershipMail(sent)).toHaveLength(0);
  });

  it('can be turned off', async () => {
    await seedPrefs({ siteOwnership: 0 });
    await confirmed();
    const sent = [];
    await runDueOwnershipRechecks(emailEnv(sent), at(30), deps(null));
    expect(ownershipMail(sent)).toHaveLength(0);
  });
});
