// tva
// Sites, PR 5: site settings, the publish hook and site checks.
//
// - PUT/DELETE /v1/sites/{host} keep a site's settings (sitemap, daily check,
//   cap per check); GET /v1/sites/{host} shows them.
// - POST /v1/sites/{host}/hook creates or rotates a secret hook URL;
//   POST /v1/hooks/site/{token} captures the URLs in its body, or asks for a
//   check when it names none.
// - A check reads the sitemap and captures the pages that have no capture yet,
//   up to the cap; the minute cron runs requested checks (at most one per site
//   per 5 minutes) and daily checks.
//
// URL validation needs DNS, which the local test runtime doesn't have, so the
// capture functions take resolvers and a fetch function; the endpoint tests
// stick to paths that don't resolve names.

import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, getSiteSettings, computePeriod } from '../src/db.js';
import { parseHookBody, capturePages, runSiteCheck, runDueSiteChecks, hashHookToken } from '../src/site-check.js';
import { cleanDb, seedCapture, seedUsageCounter } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const TENANT = 'default';
const PUBLIC_DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
const id = (n) => 'cap_' + String(n).padStart(32, '0');

function api(method, path, body) {
  const init = { method, headers: { Authorization: AUTH } };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  return SELF.fetch(`https://worker.test${path}`, init);
}

function sitemapFetch(urls, { lastmod } = {}) {
  return async (url) => {
    if (!String(url).endsWith('/sitemap.xml')) return new Response('not found', { status: 404 });
    const body = '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
      + urls.map((u) => `<url><loc>${u}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`).join('')
      + '</urlset>';
    return new Response(body, { headers: { 'Content-Type': 'application/xml' } });
  };
}

async function seedComplete(n, url) {
  await createCapture(env.DB, id(n), url, '1.2.3.4', TENANT);
  await completeCapture(env.DB, id(n), { html: `captures/${id(n)}/rendered.html` });
}

async function capturesOf(host) {
  const { results } = await env.DB.prepare('SELECT url, source, status FROM captures WHERE tenant_id = ? AND host = ? ORDER BY url').bind(TENANT, host).all();
  return results;
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO tenants (id) VALUES ('default')").run();
});

describe('PUT, GET and DELETE /v1/sites/{host}', () => {
  it('keeps the settings with defaults and shows them on GET, before any capture', async () => {
    const put = await api('PUT', '/v1/sites/example.com', { dailyCheck: true });
    expect(put.status).toBe(200);
    expect(await put.json()).toMatchObject({
      host: 'example.com',
      settings: { sitemapUrl: 'https://example.com/sitemap.xml', dailyCheck: true, maxCapturesPerCheck: 100, hookDelaySeconds: 60, hook: null, lastCheck: null },
    });
    const get = await (await api('GET', '/v1/sites/example.com')).json();
    expect(get.pages).toBe(0);
    expect(get.settings.dailyCheck).toBe(true);
  });

  it('changes only the fields given', async () => {
    await api('PUT', '/v1/sites/example.com', { dailyCheck: true });
    const body = await (await api('PUT', '/v1/sites/example.com', { maxCapturesPerCheck: 20 })).json();
    expect(body.settings).toMatchObject({ dailyCheck: true, maxCapturesPerCheck: 20 });
  });

  it('refuses a sitemap on another host, bad numbers and unknown fields', async () => {
    for (const body of [
      { sitemapUrl: 'https://other.example/sitemap.xml' },
      { sitemapUrl: 'not a url' },
      { maxCapturesPerCheck: 0 },
      { maxCapturesPerCheck: 1001 },
      { hookDelaySeconds: 601 },
      { dailyCheck: 'yes' },
      { colour: 'blue' },
    ]) {
      expect((await api('PUT', '/v1/sites/example.com', body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it('allows settings for 10 sites', async () => {
    for (let i = 0; i < 10; i++) expect((await api('PUT', `/v1/sites/s${i}.example`, {})).status).toBe(200);
    const res = await api('PUT', '/v1/sites/s10.example', {});
    expect(res.status).toBe(409);
    expect((await api('PUT', '/v1/sites/s3.example', { dailyCheck: true })).status).toBe(200);
  });

  it('DELETE removes the settings and the hook and keeps the captures', async () => {
    await seedComplete(1, 'https://example.com/');
    await api('PUT', '/v1/sites/example.com', {});
    await api('POST', '/v1/sites/example.com/hook');
    expect((await api('DELETE', '/v1/sites/example.com')).status).toBe(204);
    expect(await getSiteSettings(env.DB, TENANT, 'example.com')).toBeNull();
    const get = await (await api('GET', '/v1/sites/example.com')).json();
    expect(get.settings).toBeNull();
    expect(get.pages).toBe(1);
    expect((await api('DELETE', '/v1/sites/example.com')).status).toBe(404);
  });

  it('needs the capture scope for changes', async () => {
    const res = await SELF.fetch('https://worker.test/v1/sites/example.com', { method: 'PUT', body: '{}' });
    expect(res.status).toBe(401);
  });
});

describe('the publish hook', () => {
  async function createHook() {
    const res = await api('POST', '/v1/sites/example.com/hook');
    expect(res.status).toBe(201);
    return (await res.json()).hookUrl;
  }

  it('creates a hook URL that is shown once and stored hashed; creating it sets the site up', async () => {
    const hookUrl = await createHook();
    expect(hookUrl).toMatch(/^https:\/\/worker\.test\/v1\/hooks\/site\/wrlh_[A-Za-z0-9_-]{43}$/);
    const token = hookUrl.split('/').pop();
    const row = await env.DB.prepare('SELECT hook_token_hash FROM sites WHERE host = ?').bind('example.com').first();
    expect(row.hook_token_hash).toBe(await hashHookToken(token));
    const get = await (await api('GET', '/v1/sites/example.com')).json();
    expect(get.settings.hook).toMatchObject({ lastCallAt: null });
    expect(JSON.stringify(get)).not.toContain(token);
  });

  it('a call without URLs asks for a check', async () => {
    const hookUrl = await createHook();
    const res = await SELF.fetch(hookUrl, { method: 'POST', body: JSON.stringify({ event: 'deploy_succeeded', site: { name: 'x' } }), headers: { 'Content-Type': 'application/json' } });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ site: 'example.com', mode: 'check', status: 'queued' });
    const site = await getSiteSettings(env.DB, TENANT, 'example.com');
    expect(site.checkRequestedAt).toBeTruthy();
    expect(site.hook.lastCallAt).toBeTruthy();
  });

  it('rejects URLs on other hosts one by one', async () => {
    const hookUrl = await createHook();
    const res = await SELF.fetch(hookUrl, { method: 'POST', body: JSON.stringify({ urls: ['https://other.example/a'] }) });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body).toMatchObject({ site: 'example.com', mode: 'urls', accepted: 0 });
    expect(body.rejected).toEqual([{ url: 'https://other.example/a', reason: 'not on example.com' }]);
  });

  it('answers 404 for an unknown or rotated token and 405 for GET', async () => {
    const first = await createHook();
    const second = await createHook();
    expect(second).not.toBe(first);
    expect((await SELF.fetch(first, { method: 'POST' })).status).toBe(404);
    expect((await SELF.fetch(second, { method: 'GET' })).status).toBe(405);
    expect((await SELF.fetch(second, { method: 'POST' })).status).toBe(202);
  });

  it('DELETE /v1/sites/{host}/hook turns the hook off', async () => {
    const hookUrl = await createHook();
    expect((await api('DELETE', '/v1/sites/example.com/hook')).status).toBe(204);
    expect((await SELF.fetch(hookUrl, { method: 'POST' })).status).toBe(404);
  });

  it('answers 413 for a body over 256 KB', async () => {
    const hookUrl = await createHook();
    const res = await SELF.fetch(hookUrl, { method: 'POST', body: 'x'.repeat(256 * 1024 + 1) });
    expect(res.status).toBe(413);
  });
});

describe('parseHookBody', () => {
  it('reads urls, urlList (IndexNow) and one URL per line, and resolves paths against the site', () => {
    expect(parseHookBody('{"urls":["https://example.com/a","/b"]}', 'example.com').urls).toEqual(['https://example.com/a', 'https://example.com/b']);
    expect(parseHookBody('{"urlList":["https://example.com/a"]}', 'example.com').urls).toEqual(['https://example.com/a']);
    expect(parseHookBody('https://example.com/a\n\n/b\n', 'example.com').urls).toEqual(['https://example.com/a', 'https://example.com/b']);
  });

  it('treats any other body as a request for a check', () => {
    expect(parseHookBody('', 'example.com')).toEqual({ urls: null, rejected: [] });
    expect(parseHookBody('{"payload":{"deploy":1}}', 'example.com').urls).toBeNull();
  });

  it('rejects other hosts, non-http schemes and more than 100 URLs', () => {
    const r = parseHookBody('{"urls":["https://other.example/","ftp://example.com/","http://example.com/ok"]}', 'example.com');
    expect(r.urls).toEqual(['http://example.com/ok']);
    expect(r.rejected.map((x) => x.reason)).toEqual(['not on example.com', 'not an http or https URL']);
    const many = JSON.stringify({ urls: Array.from({ length: 101 }, (_, i) => `/p${i}`) });
    expect(parseHookBody(many, 'example.com').error).toMatch(/100/);
  });
});

describe('capturePages', () => {
  it('creates captures with their source, skips pages captured in the last 2 minutes and queues the rest', async () => {
    await seedComplete(1, 'https://example.com/recent');
    const ctx = createExecutionContext();
    const result = await capturePages(env, ctx, {
      tenantId: TENANT, host: 'example.com', source: 'publish',
      urls: ['https://example.com/new', 'https://example.com/recent'],
      delaySeconds: 60,
    }, { resolvers: PUBLIC_DNS });
    await waitOnExecutionContext(ctx);
    expect(result.accepted.map((a) => a.url)).toEqual(['https://example.com/new']);
    expect(result.skipped).toEqual([{ url: 'https://example.com/recent', reason: 'captured less than 2 minutes ago' }]);
    expect(await capturesOf('example.com')).toEqual([
      { url: 'https://example.com/new', source: 'publish', status: 'pending' },
      { url: 'https://example.com/recent', source: null, status: 'complete' },
    ]);
  });

  it('captures what the free quota allows and lists the rest', async () => {
    await seedUsageCounter(env.DB, { tenantId: TENANT, period: computePeriod(), captureCount: 198 });
    const ctx = createExecutionContext();
    const result = await capturePages(env, ctx, {
      tenantId: TENANT, host: 'example.com', source: 'check',
      urls: ['https://example.com/a', 'https://example.com/b', 'https://example.com/c'],
    }, { resolvers: PUBLIC_DNS });
    await waitOnExecutionContext(ctx);
    expect(result.accepted.length).toBe(2);
    expect(result.leftOut).toEqual([{ url: 'https://example.com/c', reason: 'monthly capture quota used up' }]);
  });

  it('counts captures that are still pending as used', async () => {
    await seedUsageCounter(env.DB, { tenantId: TENANT, period: computePeriod(), captureCount: 197 });
    for (const i of [1, 2]) {
      await seedCapture(env.DB, 'cap_' + String(i).repeat(32), { tenantId: TENANT, url: `https://example.org/${i}`, status: 'pending' });
    }
    const ctx = createExecutionContext();
    const result = await capturePages(env, ctx, {
      tenantId: TENANT, host: 'example.com', source: 'check',
      urls: ['https://example.com/a', 'https://example.com/b'],
    }, { resolvers: PUBLIC_DNS });
    await waitOnExecutionContext(ctx);
    expect(result.accepted.map((a) => a.url)).toEqual(['https://example.com/a']);
    expect(result.leftOut).toEqual([{ url: 'https://example.com/b', reason: 'monthly capture quota used up' }]);
  });
});

describe('runSiteCheck', () => {
  it('captures the sitemap pages that have no capture yet, on the site only, up to the cap', async () => {
    await seedComplete(1, 'https://example.com/old');
    await api('PUT', '/v1/sites/example.com', { maxCapturesPerCheck: 2 });
    const site = await getSiteSettings(env.DB, TENANT, 'example.com');
    const ctx = createExecutionContext();
    const result = await runSiteCheck(env, ctx, site, {
      resolvers: PUBLIC_DNS,
      fetchImpl: sitemapFetch(['https://example.com/old', 'https://example.com/a', 'https://example.com/b', 'https://example.com/c', 'https://elsewhere.example/x']),
    });
    await waitOnExecutionContext(ctx);
    expect(result).toMatchObject({ pagesRead: 4, otherHosts: 1, newPages: 3, captured: 2 });
    expect(result.leftOut).toEqual([{ url: 'https://example.com/c', reason: 'over the limit of 2 captures per check' }]);
    const sources = (await capturesOf('example.com')).filter((c) => c.source === 'check').map((c) => c.url);
    expect(sources).toEqual(['https://example.com/a', 'https://example.com/b']);
    const stored = await getSiteSettings(env.DB, TENANT, 'example.com');
    expect(stored.lastCheck).toMatchObject({ captured: 2, newPages: 3 });
    expect(stored.lastCheckAt).toBeTruthy();
  });

  it('records a sitemap that cannot be read', async () => {
    await api('PUT', '/v1/sites/example.com', {});
    const site = await getSiteSettings(env.DB, TENANT, 'example.com');
    const result = await runSiteCheck(env, createExecutionContext(), site, { resolvers: PUBLIC_DNS, fetchImpl: async () => new Response('no', { status: 404 }) });
    expect(result.error).toMatch(/404/);
    expect((await getSiteSettings(env.DB, TENANT, 'example.com')).lastCheck.error).toMatch(/404/);
  });
});

describe('runDueSiteChecks', () => {
  const deps = { resolvers: PUBLIC_DNS, fetchImpl: sitemapFetch(['https://example.com/a']) };

  it('runs a requested check once, then waits 5 minutes before the next', async () => {
    await api('PUT', '/v1/sites/example.com', {});
    await env.DB.prepare("UPDATE sites SET check_requested_at = '2026-11-29T10:00:00.000Z'").run();
    let ran = await runDueSiteChecks(env, createExecutionContext(), new Date('2026-11-29T10:01:00.000Z'), deps);
    expect(ran).toEqual(['example.com']);
    await env.DB.prepare("UPDATE sites SET check_requested_at = '2026-11-29T10:02:00.000Z'").run();
    ran = await runDueSiteChecks(env, createExecutionContext(), new Date('2026-11-29T10:03:00.000Z'), deps);
    expect(ran).toEqual([]);
    ran = await runDueSiteChecks(env, createExecutionContext(), new Date('2026-11-29T10:06:30.000Z'), deps);
    expect(ran).toEqual(['example.com']);
    ran = await runDueSiteChecks(env, createExecutionContext(), new Date('2026-11-29T10:20:00.000Z'), deps);
    expect(ran).toEqual([]);
  });

  it('runs a daily check 24 hours after the last one', async () => {
    await api('PUT', '/v1/sites/example.com', { dailyCheck: true });
    expect(await runDueSiteChecks(env, createExecutionContext(), new Date('2026-11-29T10:00:00.000Z'), deps)).toEqual(['example.com']);
    expect(await runDueSiteChecks(env, createExecutionContext(), new Date('2026-11-30T09:00:00.000Z'), deps)).toEqual([]);
    expect(await runDueSiteChecks(env, createExecutionContext(), new Date('2026-11-30T10:00:00.000Z'), deps)).toEqual(['example.com']);
  });

  it('leaves sites without a request or daily check alone', async () => {
    await api('PUT', '/v1/sites/example.com', {});
    expect(await runDueSiteChecks(env, createExecutionContext(), new Date(), deps)).toEqual([]);
  });
});

describe('POST /v1/sites/{host}/check and MCP check_site', () => {
  it('the API asks for a check like a hook call without URLs', async () => {
    const res = await api('POST', '/v1/sites/example.com/check');
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ site: 'example.com', mode: 'check', status: 'queued' });
    expect((await getSiteSettings(env.DB, TENANT, 'example.com')).checkRequestedAt).toBeTruthy();
  });

  it('MCP check_site asks for a check', async () => {
    const res = await SELF.fetch('http://localhost/mcp', {
      method: 'POST',
      headers: { Authorization: AUTH, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'check_site', arguments: { host: 'example.com' } } }),
    });
    const text = (await res.json()).result.content[0].text;
    expect(text.toLowerCase()).toContain('check');
    expect((await getSiteSettings(env.DB, TENANT, 'example.com')).checkRequestedAt).toBeTruthy();
  });
});
