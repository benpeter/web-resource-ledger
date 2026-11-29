// tva
// Sites PR 24 (docs review M7): a check request that arrives while a check is
// running must not be lost. Before, the request kept the time of the earlier
// request the running check served, the check then stored its own (later)
// start time, and no check was due for the deploy that came in meanwhile. A
// maxCaptures sent with that request was cleared by the ending check too.

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { upsertSiteSettings, getSiteSettings, requestSiteCheck, listSitesDueForCheck } from '../src/db.js';
import { runSiteCheck } from '../src/site-check.js';
import { cleanDb } from './fixtures.js';

const TENANT = 'default';
const HOST = 'race.example.com';
const PUBLIC_DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };

const REQUEST_A = '2026-11-29T12:00:10.000Z';
const TICK = '2026-11-29T12:01:00.000Z';
const REQUEST_B = '2026-11-29T12:01:20.000Z';
const LATER = new Date('2026-11-29T12:06:30.000Z');

/** A check whose sitemap read lets a second request arrive meanwhile. */
async function checkWithRequestDuring(firstMax, secondMax) {
  await upsertSiteSettings(env.DB, TENANT, HOST, { maxCapturesPerCheck: 100 });
  await requestSiteCheck(env.DB, TENANT, HOST, REQUEST_A, firstMax);
  const site = await getSiteSettings(env.DB, TENANT, HOST);
  const deps = {
    resolvers: PUBLIC_DNS,
    fetchImpl: async (url) => {
      if (String(url).endsWith('/sitemap.xml')) {
        await requestSiteCheck(env.DB, TENANT, HOST, REQUEST_B, secondMax);
        return new Response('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>',
          { headers: { 'Content-Type': 'application/xml' } });
      }
      return new Response('not found', { status: 404 });
    },
  };
  const ctx = createExecutionContext();
  await runSiteCheck({ ...env, WEBHOOK_QUEUE: { send: async () => {} } }, ctx, site, deps, TICK);
  await waitOnExecutionContext(ctx);
}

async function due() {
  return (await listSitesDueForCheck(env.DB, LATER, 50)).filter((s) => s.host === HOST);
}

describe('a check request that arrives while a check runs', () => {
  beforeEach(async () => { await cleanDb(env.DB); });

  it('leaves the next check due', async () => {
    await checkWithRequestDuring(null, null);
    expect(await due()).toHaveLength(1);
  });

  it('keeps its own maxCaptures for the next check', async () => {
    await checkWithRequestDuring(50, 7);
    const site = await getSiteSettings(env.DB, TENANT, HOST);
    expect(site.checkRequestMax).toBe(7);
    expect(await due()).toHaveLength(1);
  });

  it('does not carry the served maxCaptures over to the next check', async () => {
    await checkWithRequestDuring(50, null);
    const site = await getSiteSettings(env.DB, TENANT, HOST);
    expect(site.checkRequestMax).toBeNull();
  });

  it('a check with no request during it leaves nothing due', async () => {
    await upsertSiteSettings(env.DB, TENANT, HOST, { maxCapturesPerCheck: 100 });
    await requestSiteCheck(env.DB, TENANT, HOST, REQUEST_A, 50);
    const site = await getSiteSettings(env.DB, TENANT, HOST);
    const ctx = createExecutionContext();
    await runSiteCheck({ ...env, WEBHOOK_QUEUE: { send: async () => {} } }, ctx, site, {
      resolvers: PUBLIC_DNS,
      fetchImpl: async () => new Response('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>',
        { headers: { 'Content-Type': 'application/xml' } }),
    }, TICK);
    await waitOnExecutionContext(ctx);
    expect(await due()).toHaveLength(0);
    expect((await getSiteSettings(env.DB, TENANT, HOST)).checkRequestMax).toBeNull();
  });
});
