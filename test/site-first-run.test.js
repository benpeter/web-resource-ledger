// tva
// Sites, PR 17: the first run of a site is not held back by the cap per
// check, and it doesn't change the cap. POST /v1/sites/{host}/check takes
// {"maxCaptures": n} for that one check (1 to 1,000, as for the cap); the next check uses the
// site's maxCapturesPerCheck again. A publish hook can't raise it.

import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { getSiteSettings } from '../src/db.js';
import { parseHookBody, runDueSiteChecks } from '../src/site-check.js';
import { cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const PUBLIC_DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
const PAGES = ['a', 'b', 'c', 'd', 'e'].map((p) => `https://example.com/${p}`);

function api(method, path, body) {
  const init = { method, headers: { Authorization: AUTH } };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  return SELF.fetch(`https://worker.test${path}`, init);
}

const deps = {
  resolvers: PUBLIC_DNS,
  fetchImpl: async (url) => (String(url).endsWith('/sitemap.xml')
    ? new Response('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
      + PAGES.map((u) => `<url><loc>${u}</loc></url>`).join('') + '</urlset>', { headers: { 'Content-Type': 'application/xml' } })
    : new Response('not found', { status: 404 })),
};

async function runChecks(at) {
  const ctx = createExecutionContext();
  const ran = await runDueSiteChecks(env, ctx, new Date(at), deps);
  await waitOnExecutionContext(ctx);
  return ran;
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO tenants (id) VALUES ('default')").run();
});

describe('maxCaptures for one check', () => {
  it('lets the requested check capture more than the cap, then the cap applies again', async () => {
    await api('PUT', '/v1/sites/example.com', { maxCapturesPerCheck: 2 });
    const res = await api('POST', '/v1/sites/example.com/check', { maxCaptures: 4 });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ site: 'example.com', mode: 'check', status: 'queued', maxCaptures: 4 });
    const shown = await (await api('GET', '/v1/sites/example.com')).json();
    expect(shown.settings.checkRequestMax).toBe(4);
    await runChecks(Date.now() - 20 * 60_000);
    const after = await getSiteSettings(env.DB, 'default', 'example.com');
    expect(after.lastCheck).toMatchObject({ captured: 4 });
    expect(after.lastCheck.leftOut).toEqual([{ url: 'https://example.com/e', reason: 'over the limit of 4 captures per check' }]);
    expect(after.maxCapturesPerCheck).toBe(2);
    expect(after.checkRequestMax).toBeNull();

    await api('POST', '/v1/sites/example.com/check');
    await runChecks(Date.now() + 60_000);
    expect((await getSiteSettings(env.DB, 'default', 'example.com')).lastCheck).toMatchObject({ captured: 1 });
  });

  it('refuses a number outside 1 to 1,000', async () => {
    for (const bad of [0, 1001, 2.5, '10']) {
      const res = await api('POST', '/v1/sites/example.com/check', { maxCaptures: bad });
      expect(res.status).toBe(400);
    }
  });

  it('a publish hook call cannot raise it', async () => {
    const { hookUrl } = await (await api('POST', '/v1/sites/example.com/hook')).json();
    const res = await SELF.fetch(hookUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ maxCaptures: 4 }),
    });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ site: 'example.com', mode: 'check', status: 'queued' });
    expect((await getSiteSettings(env.DB, 'default', 'example.com')).checkRequestMax).toBeNull();
  });

  it('parseHookBody reads maxCaptures from a JSON body without URLs', () => {
    expect(parseHookBody('{"maxCaptures": 300}', 'example.com')).toEqual({ urls: null, rejected: [], maxCaptures: 300 });
    expect(parseHookBody('{"maxCaptures": 9000}', 'example.com').error).toMatch(/1 and 1,000/);
    expect(parseHookBody('', 'example.com')).toEqual({ urls: null, rejected: [] });
  });
});
