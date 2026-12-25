// tva
// How many sites an account can set up (phase 0353): 10, or 100 with a payment
// method. The list says how many are in use, and the answer at the limit says what
// to do.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { listSitesDueForCheck } from '../src/db.js';
import { cleanDb, seedCapture } from './fixtures.js';

const NOW = '2026-12-25T10:00:00.000Z';

async function api(method, path, body) {
  const res = await SELF.fetch(`https://worker.test${path}`, {
    method, headers: { Authorization: 'Bearer test-api-key-for-vitest', 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, json: res.status === 204 ? null : await res.json() };
}

const setUp = (count, tenantId = 'default', fields = '') => env.DB.prepare(
  `INSERT INTO sites (tenant_id, host, sitemap_url, created_at, updated_at) SELECT ?1, 's' || value || '${fields}.example', 'https://x.example/sitemap.xml', ?2, ?2
   FROM json_each(?3)`,
).bind(tenantId, NOW, JSON.stringify(Array.from({ length: count }, (_, i) => String(i + 1)))).run();
const pay = () => env.DB.prepare('UPDATE tenants SET payment_method_added_at = ?').bind(NOW).run();

beforeEach(async () => {
  await cleanDb(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO tenants (id) VALUES ('default'), ('other')").run();
});

describe('how many sites an account can set up', () => {
  it('is 10 without a payment method, and the answer says what to do', async () => {
    await setUp(9);
    await setUp(50, 'other');
    expect((await api('PUT', '/v1/sites/tenth.example', {})).status).toBe(200);
    const { status, json } = await api('PUT', '/v1/sites/eleventh.example', { dailyCheck: true });
    expect(status).toBe(409);
    expect(json.detail).toBe('Your account has 10 sites set up, the most without a payment method. Add one in the dashboard under Billing to set up 100, or remove a site you no longer need with DELETE /v1/sites/{host}. Its captures stay.');
    expect((await api('POST', '/v1/sites/eleventh.example/hook')).status).toBe(409);
    expect((await api('POST', '/v1/sites/eleventh.example/check', {})).status).toBe(409);
    // A site that is set up can still be changed
    expect((await api('PUT', '/v1/sites/tenth.example', { dailyCheck: true })).status).toBe(200);
  });

  it('is 100 with a payment method', async () => {
    await pay();
    await setUp(99);
    expect((await api('PUT', '/v1/sites/last.example', {})).status).toBe(200);
    const { status, json } = await api('PUT', '/v1/sites/more.example', {});
    expect([status, json.detail]).toEqual([409, 'Your account has 100 sites set up, the most it can have. Remove one you no longer need with DELETE /v1/sites/{host}. Its captures stay.']);
  });

  it('is in the list of sites with the number in use', async () => {
    await seedCapture(env.DB, 'cap_' + 'a'.repeat(32), { url: 'https://captured.example/' });
    await setUp(7);
    expect((await api('GET', '/v1/sites')).json).toMatchObject({ used: 7, limit: 10 });
    await pay();
    expect((await api('GET', '/v1/sites')).json).toMatchObject({ used: 7, limit: 100 });
  });
});

describe('the list of 100 sites', () => {
  it('counts the pages that need attention in one round trip', async () => {
    await pay();
    await setUp(100);
    for (const n of [1, 2]) {
      const id = 'cap_' + String(n).padStart(32, '0');
      await seedCapture(env.DB, id, { url: `https://s${n}.example/` });
      await env.DB.prepare("UPDATE captures SET host = ?, status = 'failed' WHERE id = ?").bind(`s${n}.example`, id).run();
    }
    const { json } = await api('GET', '/v1/sites');
    expect(json.data).toHaveLength(100);
    expect(json.data.filter((s) => s.attention === 1).map((s) => s.host).sort()).toEqual(['s1.example', 's2.example']);
  });
});

describe('the checks of one tick', () => {
  const due = async (now) => (await listSitesDueForCheck(env.DB, new Date(now))).map((s) => s.host);

  it('are up to 5 that somebody asked for and 5 daily ones, so neither waits for the other', async () => {
    await setUp(40);
    await env.DB.prepare("UPDATE sites SET daily_check = 1, last_check_at = '2026-12-24T09:00:00.000Z'").run();
    for (const host of ['s31', 's32', 's33', 's34', 's35', 's36']) {
      await env.DB.prepare("UPDATE sites SET last_check_at = '2026-12-25T09:00:00.000Z', check_requested_at = '2026-12-25T09:59:00.000Z' WHERE host = ?").bind(`${host}.example`).run();
    }
    const hosts = await due(NOW);
    expect(hosts).toHaveLength(10);
    expect(hosts.slice(0, 5).every((host) => /^s3[1-6]\./.test(host))).toBe(true);
    expect(hosts.slice(5).some((host) => /^s3[1-6]\./.test(host))).toBe(false);
  });
});
