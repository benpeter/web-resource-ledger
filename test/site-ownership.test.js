// tva
// Site ownership (sites PR 13, reworked to the public-history spec in PR 14).
// An account proves it controls a host by putting a token (wrlv_...) on a line
// of /.well-known/wrl-site-verification.txt or in a TXT record at _wrl.{host}.
// Ownership has its own table: DELETE /v1/sites/{host} leaves it alone.
// States: pending, confirmed, failing, ended. WRL checks again every 30 days;
// a definite miss counts, a site that can't be reached is tried again daily
// and counts after 7 days; the third count ends the verification.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { upsertSiteSettings, deleteTenantRows } from '../src/db.js';
import {
  checkFile, checkDns, verifySiteOwnership, runDueOwnershipRechecks, getOwnership,
} from '../src/ownership.js';
import { cleanDb, seedApiKey } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const TENANT = 'default';
const PUBLIC_DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
const DAY = 24 * 60 * 60 * 1000;
const TOKEN = 'wrlv_' + 'A'.repeat(43);
const FILE_URL = 'https://example.com/.well-known/wrl-site-verification.txt';

/**
 * A fake internet. file: a Response, a string (200 text/plain), or null (404).
 * cloudflare/google: DNS-over-HTTPS JSON bodies, or 'fail' for a 502.
 */
function web({ file = null, cloudflare = { Status: 3 }, google = { Status: 3 } } = {}) {
  return async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith('https://cloudflare-dns.com/')) {
      return cloudflare === 'fail' ? new Response('bad gateway', { status: 502 }) : Response.json(cloudflare);
    }
    if (url.startsWith('https://dns.google/')) {
      return google === 'fail' ? new Response('bad gateway', { status: 502 }) : Response.json(google);
    }
    if (url === FILE_URL || url.endsWith('/.well-known/wrl-site-verification.txt')) {
      if (file instanceof Response) return file;
      if (typeof file === 'function') return file(url);
      return file === null ? new Response('not found', { status: 404 }) : new Response(file, { headers: { 'Content-Type': 'text/plain' } });
    }
    return new Response('not found', { status: 404 });
  };
}
const deps = (opts) => ({ fetchImpl: web(opts), resolvers: PUBLIC_DNS });
const txt = (...values) => ({ Status: 0, Answer: values.map((data) => ({ name: '_wrl.example.com', type: 16, data })) });

async function api(path, method = 'GET', { auth = AUTH, body } = {}) {
  return SELF.fetch(`https://worker.test${path}`, {
    method,
    headers: { Authorization: auth, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO tenants (id) VALUES ('default')").run();
  await env.KV.delete('ratelimit:ownership:default:example.com');
});

describe('the ownership token', () => {
  it('is created once, with where to put it', async () => {
    const res = await api('/v1/sites/example.com/ownership', 'POST');
    expect(res.status).toBe(201);
    const { ownership } = await res.json();
    expect(ownership.status).toBe('pending');
    expect(ownership.token).toMatch(/^wrlv_[A-Za-z0-9_-]{43}$/);
    expect(ownership.file).toEqual({ url: FILE_URL, content: ownership.token });
    expect(ownership.dns).toEqual({ name: '_wrl.example.com', type: 'TXT', value: ownership.token });
    const again = await api('/v1/sites/example.com/ownership', 'POST');
    expect(again.status).toBe(200);
    expect((await again.json()).ownership.token).toBe(ownership.token);
  });

  it('differs between two accounts', async () => {
    await seedApiKey(env.DB, 'other-tenant-key', { tenantId: 'other' });
    const a = await (await api('/v1/sites/example.com/ownership', 'POST')).json();
    const b = await (await api('/v1/sites/example.com/ownership', 'POST', { auth: 'Bearer other-tenant-key' })).json();
    expect(a.ownership.token).not.toBe(b.ownership.token);
  });

  it('is refused for a host with a port, and for an 11th host', async () => {
    expect((await api('/v1/sites/example.com:8443/ownership', 'POST')).status).toBe(400);
    for (let i = 1; i <= 10; i += 1) expect((await api(`/v1/sites/s${i}.example.com/ownership`, 'POST')).status).toBe(201);
    expect((await api('/v1/sites/s11.example.com/ownership', 'POST')).status).toBe(409);
  });

  it('needs the capture scope', async () => {
    await seedApiKey(env.DB, 'read-only-key', { tenantId: TENANT, scopes: ['read'] });
    expect((await api('/v1/sites/example.com/ownership', 'POST', { auth: 'Bearer read-only-key' })).status).toBe(403);
  });

  it('shows in GET /v1/sites/{host}, also for a host with only an ownership record', async () => {
    await api('/v1/sites/example.com/ownership', 'POST');
    await seedApiKey(env.DB, 'read-only-key', { tenantId: TENANT, scopes: ['read'] });
    const res = await api('/v1/sites/example.com', 'GET', { auth: 'Bearer read-only-key' });
    expect(res.status).toBe(200);
    expect((await res.json()).ownership.status).toBe('pending');
  });

  it('is removed by DELETE, and the next one is new', async () => {
    await upsertSiteSettings(env.DB, TENANT, 'example.com', {});
    const first = await (await api('/v1/sites/example.com/ownership', 'POST')).json();
    expect((await api('/v1/sites/example.com/ownership', 'DELETE')).status).toBe(204);
    expect((await (await api('/v1/sites/example.com')).json()).ownership).toBeNull();
    const next = await (await api('/v1/sites/example.com/ownership', 'POST')).json();
    expect(next.ownership.token).not.toBe(first.ownership.token);
  });

  it('survives DELETE /v1/sites/{host}', async () => {
    await upsertSiteSettings(env.DB, TENANT, 'example.com', {});
    await api('/v1/sites/example.com/ownership', 'POST');
    expect((await api('/v1/sites/example.com', 'DELETE')).status).toBe(204);
    expect((await (await api('/v1/sites/example.com')).json()).ownership.status).toBe('pending');
  });

  it('goes with the account', async () => {
    await upsertSiteSettings(env.DB, TENANT, 'example.com', {});
    await api('/v1/sites/example.com/ownership', 'POST');
    await deleteTenantRows(env.DB, TENANT);
    expect(await getOwnership(env.DB, TENANT, 'example.com')).toBeNull();
  });

  it('takes 10 checks an hour per host', async () => {
    await api('/v1/sites/example.com/ownership', 'POST');
    // The checks fetch nothing reachable here; only the count matters.
    for (let i = 0; i < 10; i += 1) expect((await api('/v1/sites/example.com/ownership/check', 'POST', { body: { method: 'dns' } })).status).toBe(200);
    const res = await api('/v1/sites/example.com/ownership/check', 'POST', { body: { method: 'dns' } });
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toMatch(/^\d+$/);
  });
});

describe('the file', () => {
  const check = (opts) => checkFile('example.com', TOKEN, deps(opts));

  it('passes with the token on a line of its own among others, with a BOM or CRLF', async () => {
    expect((await check({ file: `other-account-token\n${TOKEN}\n` })).reason).toBe('found');
    expect((await check({ file: `\uFEFF${TOKEN}\r\n` })).reason).toBe('found');
    expect((await check({ file: `  ${TOKEN}  ` })).reason).toBe('found');
  });

  it('fails when the line has more than the token', async () => {
    expect((await check({ file: `token: ${TOKEN}` })).reason).toBe('no_token');
  });

  it('names each kind of miss', async () => {
    expect((await check({ file: null })).reason).toBe('not_found');
    expect((await check({ file: new Response('gone', { status: 410 }) })).reason).toBe('not_found');
    expect((await check({ file: new Response('err', { status: 500 }) })).reason).toBe('http_status');
    expect((await check({ file: new Response('no', { status: 403 }) })).reason).toBe('blocked');
    expect((await check({ file: new Response('slow down', { status: 429 }) })).reason).toBe('blocked');
    expect((await check({ file: new Response('<html>Page not found</html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }) })).reason).toBe('html_page');
    expect((await check({ file: 'x'.repeat(64 * 1024 + 1) })).reason).toBe('too_large');
    expect((await check({ file: () => { throw new Error('connection reset'); } })).reason).toBe('unreachable');
  });

  it('follows a redirect on the same host and names another host', async () => {
    const sameHost = (url) => (url === FILE_URL
      ? new Response(null, { status: 301, headers: { Location: '/files/wrl.txt' } })
      : new Response(TOKEN));
    const fetchImpl = async (input) => {
      const url = String(input);
      return url.includes('/files/wrl.txt') ? new Response(TOKEN) : sameHost(url);
    };
    expect((await checkFile('example.com', TOKEN, { fetchImpl, resolvers: PUBLIC_DNS })).reason).toBe('found');
    const other = await check({ file: new Response(null, { status: 301, headers: { Location: 'https://www.example.com/.well-known/wrl-site-verification.txt' } }) });
    expect(other.reason).toBe('redirect_other_host');
    expect(other.detail).toContain('www.example.com');
  });

  it('refuses a private address', async () => {
    const out = await checkFile('example.com', TOKEN, { fetchImpl: web({ file: TOKEN }), resolvers: { resolve4: async () => ['10.0.0.1'], resolve6: async () => [] } });
    expect(out.reason).toBe('unreachable');
  });
});

describe('the DNS record', () => {
  const check = (opts) => checkDns('example.com', TOKEN, { fetchImpl: web(opts) });

  it('passes quoted, unquoted, split, next to other records, and behind a CNAME', async () => {
    expect((await check({ cloudflare: txt(`"${TOKEN}"`) })).reason).toBe('found');
    expect((await check({ cloudflare: txt(TOKEN) })).reason).toBe('found');
    expect((await check({ cloudflare: txt(`"${TOKEN.slice(0, 20)}" "${TOKEN.slice(20)}"`) })).reason).toBe('found');
    expect((await check({ cloudflare: txt('"v=spf1 -all"', `"${TOKEN}"`) })).reason).toBe('found');
    const cname = { Status: 0, Answer: [{ name: '_wrl.example.com', type: 5, data: 'verify.agency.example.' }, { name: 'verify.agency.example', type: 16, data: `"${TOKEN}"` }] };
    expect((await check({ cloudflare: cname })).reason).toBe('found');
  });

  it('says no_record and no_token', async () => {
    expect((await check({ cloudflare: { Status: 3 } })).reason).toBe('no_record');
    expect((await check({ cloudflare: { Status: 0, Answer: [] } })).reason).toBe('no_record');
    const other = await check({ cloudflare: txt(`"${'z'.repeat(80)}"`) });
    expect(other.reason).toBe('no_token');
    expect(other.detail).toContain('z'.repeat(60));
    expect(other.detail).not.toContain('z'.repeat(61));
  });

  it('asks Google when Cloudflare fails, and says dns_error when both do', async () => {
    expect((await check({ cloudflare: 'fail', google: txt(`"${TOKEN}"`) })).reason).toBe('found');
    expect((await check({ cloudflare: 'fail', google: 'fail' })).reason).toBe('dns_error');
    expect((await check({ cloudflare: { Status: 2 }, google: { Status: 2 } })).reason).toBe('dns_error');
  });
});

describe('a check the owner starts', () => {
  async function pending() {
    await api('/v1/sites/example.com/ownership', 'POST');
    return getOwnership(env.DB, TENANT, 'example.com');
  }

  it('confirms with the method that found the token, file first', async () => {
    const rec = await pending();
    const now = new Date('2026-12-01T10:00:00Z');
    const out = await verifySiteOwnership(env, rec, { deps: deps({ file: rec.token, cloudflare: txt(rec.token) }), now });
    expect(out).toMatchObject({ status: 'confirmed', method: 'file', confirmedAt: now.toISOString(), lastFoundAt: now.toISOString(), failedChecks: 0 });
    expect(out.nextCheckAt).toBe(new Date(now.getTime() + 30 * DAY).toISOString());
    expect(out.lastCheck.ok).toBe(true);
  });

  it('can be limited to one method', async () => {
    const rec = await pending();
    const out = await verifySiteOwnership(env, rec, { method: 'dns', deps: deps({ file: rec.token }) });
    expect(out.status).toBe('pending');
    expect(out.lastCheck.results).toEqual([expect.objectContaining({ method: 'dns', reason: 'no_record' })]);
  });

  it('keeps a pending site pending with both reasons', async () => {
    const rec = await pending();
    const out = await verifySiteOwnership(env, rec, { deps: deps({}) });
    expect(out.status).toBe('pending');
    expect(out.lastCheck.results.map((r) => r.reason)).toEqual(['not_found', 'no_record']);
  });
});

describe('the 30-day checks', () => {
  const t0 = new Date('2026-12-01T10:00:00Z');
  const at = (days) => new Date(t0.getTime() + days * DAY);
  const state = () => getOwnership(env.DB, TENANT, 'example.com');

  async function confirmed() {
    await api('/v1/sites/example.com/ownership', 'POST');
    const rec = await state();
    await verifySiteOwnership(env, rec, { deps: deps({ file: rec.token }), now: t0 });
    return rec.token;
  }

  it('come 30 days after the last answer', async () => {
    await confirmed();
    expect(await runDueOwnershipRechecks(env, at(29.9), deps({}))).toEqual([]);
    expect(await runDueOwnershipRechecks(env, at(30), deps({}))).toEqual(['example.com']);
  });

  it('a definite miss counts, the third ends the verification', async () => {
    await confirmed();
    await runDueOwnershipRechecks(env, at(30), deps({}));
    expect(await state()).toMatchObject({ status: 'failing', failedChecks: 1 });
    expect((await state()).nextCheckAt).toBe(at(60).toISOString());
    await runDueOwnershipRechecks(env, at(60), deps({}));
    expect((await state()).failedChecks).toBe(2);
    await runDueOwnershipRechecks(env, at(90), deps({}));
    const ended = await state();
    expect(ended.status).toBe('ended');
    expect(ended.endedAt).toBe(at(90).toISOString());
    expect(await runDueOwnershipRechecks(env, at(200), deps({}))).toEqual([]);
  });

  it('a site that cannot be reached is tried daily and counts after 7 days', async () => {
    const token = await confirmed();
    const down = deps({ file: () => { throw new Error('timeout'); }, cloudflare: { Status: 3 } });
    await runDueOwnershipRechecks(env, at(30), down);
    expect(await state()).toMatchObject({ status: 'confirmed', failedChecks: 0 });
    expect((await state()).nextCheckAt).toBe(at(31).toISOString());
    for (let d = 31; d <= 36; d += 1) await runDueOwnershipRechecks(env, at(d), down);
    expect((await state()).failedChecks).toBe(0);
    await runDueOwnershipRechecks(env, at(37), down);
    expect(await state()).toMatchObject({ status: 'failing', failedChecks: 1 });
    await runDueOwnershipRechecks(env, at(67), deps({ file: token }));
    expect(await state()).toMatchObject({ status: 'confirmed', failedChecks: 0, method: 'file' });
  });

  it('GET /v1/sites/{host} says since when the site could not be reached', async () => {
    await confirmed();
    const down = deps({ file: () => { throw new Error('timeout'); }, cloudflare: { Status: 3 } });
    await runDueOwnershipRechecks(env, at(30), down);
    const body = await (await api('/v1/sites/example.com')).json();
    expect(body.ownership.unreachableSince).toBe(at(30).toISOString());
    await runDueOwnershipRechecks(env, at(31), deps({ file: (await state()).token }));
    const after = await (await api('/v1/sites/example.com')).json();
    expect(after.ownership.unreachableSince).toBeNull();
  });

  it('an owner check that finds the token brings back an ended verification', async () => {
    await confirmed();
    for (const d of [30, 60, 90]) await runDueOwnershipRechecks(env, at(d), deps({}));
    const rec = await state();
    expect(rec.status).toBe('ended');
    const out = await verifySiteOwnership(env, rec, { deps: deps({ cloudflare: txt(rec.token) }), now: at(100) });
    expect(out).toMatchObject({ status: 'confirmed', method: 'dns', failedChecks: 0, endedAt: null, confirmedAt: at(100).toISOString() });
  });

  it('the cron takes at most 20 sites a run', async () => {
    for (let i = 1; i <= 10; i += 1) await api(`/v1/sites/s${i}.example.com/ownership`, 'POST');
    await seedApiKey(env.DB, 'other-tenant-key', { tenantId: 'other' });
    for (let i = 11; i <= 22; i += 1) await api(`/v1/sites/s${i}.example.com/ownership`, 'POST', { auth: 'Bearer other-tenant-key' });
    await env.DB.prepare("UPDATE site_ownership SET confirmed_at = ?, next_check_at = ?").bind(t0.toISOString(), t0.toISOString()).run();
    expect((await runDueOwnershipRechecks(env, at(1), deps({}))).length).toBe(20);
  });
});
