// tva
// Sites, PR 13: site ownership. An account proves it controls a site by
// putting a token online at /.well-known/wrl-site-verification.txt, or in a
// DNS TXT record at _wrl.{host}. WRL looks again every 30 days (daily after a
// miss) and drops the proof after three misses in a row. A public page
// history will need it.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { upsertSiteSettings, getSiteSettings } from '../src/db.js';
import { checkOwnership, verifySiteOwnership, runDueOwnershipRechecks } from '../src/ownership.js';
import { cleanDb, seedApiKey } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const TENANT = 'default';
const PUBLIC_DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
const DAY = 24 * 60 * 60 * 1000;
const TOKEN = 'wrl-site-verification=' + 'ab'.repeat(16);

/** A fake internet: the file on the site, and a DNS over HTTPS answer. */
function web({ file = null, txt = [], redirect = null } = {}) {
  return async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith('https://cloudflare-dns.com/dns-query')) {
      return Response.json({ Status: 0, Answer: txt.map((t) => ({ type: 16, data: `"${t}"` })) });
    }
    if (url.endsWith('/.well-known/wrl-site-verification.txt')) {
      if (redirect) return new Response(null, { status: 301, headers: { Location: redirect } });
      return file === null ? new Response('not found', { status: 404 }) : new Response(file);
    }
    return new Response('not found', { status: 404 });
  };
}

const deps = (opts) => ({ fetchImpl: web(opts), resolvers: PUBLIC_DNS });

async function api(path, method = 'GET', auth = AUTH) {
  return SELF.fetch(`https://worker.test${path}`, { method, headers: { Authorization: auth } });
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO tenants (id) VALUES ('default')").run();
});

describe('the ownership token', () => {
  it('is created once and shown with where to put it', async () => {
    const res = await api('/v1/sites/example.com/ownership', 'POST');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ownership.status).toBe('unverified');
    expect(body.ownership.token).toMatch(/^wrl-site-verification=[0-9a-f]{32}$/);
    expect(body.ownership.fileUrl).toBe('https://example.com/.well-known/wrl-site-verification.txt');
    expect(body.ownership.dnsName).toBe('_wrl.example.com');
    const again = await (await api('/v1/sites/example.com/ownership', 'POST')).json();
    expect(again.ownership.token).toBe(body.ownership.token);
  });

  it('is part of the site settings', async () => {
    await api('/v1/sites/example.com/ownership', 'POST');
    const site = await (await api('/v1/sites/example.com')).json();
    expect(site.settings.ownership.status).toBe('unverified');
    expect(site.settings.ownership.token).toMatch(/^wrl-site-verification=/);
  });

  it('needs the capture scope', async () => {
    await seedApiKey(env.DB, 'read-only-key', { tenantId: TENANT, scopes: ['read'] });
    const res = await api('/v1/sites/example.com/ownership', 'POST', 'Bearer read-only-key');
    expect(res.status).toBe(403);
  });

  it('is dropped with the proof by DELETE', async () => {
    const first = await (await api('/v1/sites/example.com/ownership', 'POST')).json();
    expect((await api('/v1/sites/example.com/ownership', 'DELETE')).status).toBe(204);
    const site = await (await api('/v1/sites/example.com')).json();
    expect(site.settings.ownership).toBeNull();
    const next = await (await api('/v1/sites/example.com/ownership', 'POST')).json();
    expect(next.ownership.token).not.toBe(first.ownership.token);
  });
});

describe('checkOwnership', () => {
  it('finds the token in the file', async () => {
    const out = await checkOwnership('example.com', TOKEN, deps({ file: `${TOKEN}\n` }));
    expect(out).toEqual({ ok: true, method: 'file' });
  });

  it('finds the token in a DNS TXT record when the file is missing', async () => {
    const out = await checkOwnership('example.com', TOKEN, deps({ txt: ['v=spf1 -all', TOKEN] }));
    expect(out).toEqual({ ok: true, method: 'dns' });
  });

  it('says what it looked at when neither has the token', async () => {
    const out = await checkOwnership('example.com', TOKEN, deps({ file: 'something else' }));
    expect(out.ok).toBe(false);
    expect(out.detail).toContain('https://example.com/.well-known/wrl-site-verification.txt');
    expect(out.detail).toContain('_wrl.example.com');
  });

  it('does not follow the file to another host', async () => {
    const out = await checkOwnership('example.com', TOKEN, deps({ redirect: 'https://elsewhere.example/.well-known/wrl-site-verification.txt' }));
    expect(out.ok).toBe(false);
    expect(out.detail).toContain('redirected to another host');
  });
});

describe('verifySiteOwnership and rechecks', () => {
  async function siteWithToken() {
    await upsertSiteSettings(env.DB, TENANT, 'example.com', {});
    await api('/v1/sites/example.com/ownership', 'POST');
    return getSiteSettings(env.DB, TENANT, 'example.com');
  }

  it('records the proof and its method', async () => {
    const site = await siteWithToken();
    const out = await verifySiteOwnership(env, site, deps({ file: site.ownership.token }), new Date('2026-12-01T10:00:00Z'));
    expect(out.status).toBe('verified');
    const shown = await (await api('/v1/sites/example.com')).json();
    expect(shown.settings.ownership).toMatchObject({ status: 'verified', method: 'file', verifiedAt: '2026-12-01T10:00:00.000Z' });
  });

  it('keeps an unverified site unverified with the reason', async () => {
    const site = await siteWithToken();
    const out = await verifySiteOwnership(env, site, deps({}), new Date('2026-12-01T10:00:00Z'));
    expect(out.status).toBe('unverified');
    expect(out.lastError).toContain('wrl-site-verification.txt');
  });

  it('looks again after 30 days, daily after a miss, and drops the proof after three misses', async () => {
    const site = await siteWithToken();
    const t0 = new Date('2026-12-01T10:00:00Z');
    await verifySiteOwnership(env, site, deps({ file: site.ownership.token }), t0);

    expect(await runDueOwnershipRechecks(env, new Date(t0.getTime() + 29 * DAY), deps({}))).toEqual([]);
    expect(await runDueOwnershipRechecks(env, new Date(t0.getTime() + 31 * DAY), deps({}))).toEqual(['example.com']);
    let shown = (await getSiteSettings(env.DB, TENANT, 'example.com')).ownership;
    expect(shown.status).toBe('verified');
    expect(shown.failures).toBe(1);

    expect(await runDueOwnershipRechecks(env, new Date(t0.getTime() + 31.5 * DAY), deps({}))).toEqual([]);
    await runDueOwnershipRechecks(env, new Date(t0.getTime() + 32 * DAY), deps({}));
    await runDueOwnershipRechecks(env, new Date(t0.getTime() + 33 * DAY), deps({}));
    shown = (await getSiteSettings(env.DB, TENANT, 'example.com')).ownership;
    expect(shown.status).toBe('unverified');
    expect(shown.verifiedAt).toBeNull();
  });

  it('a recheck that finds the token resets the misses', async () => {
    const site = await siteWithToken();
    const t0 = new Date('2026-12-01T10:00:00Z');
    await verifySiteOwnership(env, site, deps({ file: site.ownership.token }), t0);
    await runDueOwnershipRechecks(env, new Date(t0.getTime() + 31 * DAY), deps({}));
    await runDueOwnershipRechecks(env, new Date(t0.getTime() + 32 * DAY), deps({ txt: [site.ownership.token] }));
    const shown = (await getSiteSettings(env.DB, TENANT, 'example.com')).ownership;
    expect(shown).toMatchObject({ status: 'verified', method: 'dns', failures: 0 });
  });
});
