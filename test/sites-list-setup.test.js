// tva
// Sites PR 28 (UX review on staging, finding 7): GET /v1/sites read the
// captures only, so a site with settings sat among test captures, and one
// with settings and no capture yet was not listed at all. Sites with settings
// now come first, with how they are kept current, how many pages need
// attention and the ownership status.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, failCapture, upsertSiteSettings, setSiteHookTokenHash, createSiteOwnership } from '../src/db.js';
import { cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const id = (n) => 'cap_' + String(9000 + n).padStart(32, '0');

async function seed(n, url, { status = 'complete', tenant = 'default' } = {}) {
  await createCapture(env.DB, id(n), url, '1.2.3.4', tenant);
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
  // Three hosts with captures; only shop.example.com has settings.
  for (let i = 1; i <= 4; i++) await seed(i, `https://tests.example.net/p${i}`);
  await seed(5, 'https://shop.example.com/');
  await seed(6, 'https://shop.example.com/cart', { status: 'failed' });
  await seed(7, 'https://other.example.org/');
  await upsertSiteSettings(env.DB, 'default', 'shop.example.com', { dailyCheck: true });
  await setSiteHookTokenHash(env.DB, 'default', 'shop.example.com', 'hash-1', '2026-11-29T10:00:00.000Z');
  await createSiteOwnership(env.DB, 'default', 'shop.example.com', 'wrlv_' + 'a'.repeat(43), '2026-11-29T10:00:00.000Z');
  await env.DB.prepare("UPDATE site_ownership SET confirmed_at = '2026-11-29T10:05:00.000Z' WHERE host = 'shop.example.com'").run();
  // A site with settings and no capture yet.
  await upsertSiteSettings(env.DB, 'default', 'new.example.com', {});
});

describe('GET /v1/sites with settings', () => {
  it('lists sites with settings first, then the rest by pages', async () => {
    expect((await list()).map((s) => s.host)).toEqual(['shop.example.com', 'new.example.com', 'tests.example.net', 'other.example.org']);
  });

  it('says how a site with settings is kept current and what needs attention', async () => {
    const shop = (await list()).find((s) => s.host === 'shop.example.com');
    expect(shop).toMatchObject({ pages: 2, captures: 1, keptCurrent: { onPublish: true, dailyCheck: true }, attention: 1, ownership: 'confirmed' });
  });

  it('lists a site with settings and no capture', async () => {
    const fresh = (await list()).find((s) => s.host === 'new.example.com');
    expect(fresh).toEqual({ host: 'new.example.com', pages: 0, captures: 0, capturedPages: 0, sitemapPages: null, lastCaptureAt: null, keptCurrent: { onPublish: false, dailyCheck: false }, attention: 0, ownership: null });
  });

  it('gives sites without settings null for these fields', async () => {
    const tests = (await list()).find((s) => s.host === 'tests.example.net');
    expect(tests).toMatchObject({ pages: 4, keptCurrent: null, attention: null, ownership: null });
  });
});
