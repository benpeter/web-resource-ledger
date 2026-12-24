// tva
// Schedules have no limit of their own (phase 0288). An operator can set one for
// an account with schedules.maxSchedules; deleting a schedule then frees a slot.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { seedApiKey, seedSchedule, cleanDb, TEST_TENANT_KEY, TEST_ADMIN_KEY } from './fixtures.js';

const AUTH = `Bearer ${TEST_TENANT_KEY}`;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let ipCounter = 200;
function nextIp() {
  ipCounter += 1;
  return `10.1.0.${ipCounter % 256}`;
}

// Use an IP-based URL that passes SSRF validation.
const VALID_URL = 'https://93.184.216.34/';

function createSchedule(body = {}) {
  return SELF.fetch('https://worker.test/v1/schedules', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: AUTH,
      'CF-Connecting-IP': nextIp(),
    },
    body: JSON.stringify({
      url: VALID_URL,
      cron: '0 * * * *',
      name: 'limit test',
      ...body,
    }),
  });
}

function deleteSchedule(scheduleId) {
  return SELF.fetch(`https://worker.test/v1/schedules/${scheduleId}`, {
    method: 'DELETE',
    headers: {
      Authorization: AUTH,
      'CF-Connecting-IP': nextIp(),
    },
  });
}

function scheduleId(n) {
  return 'sch_' + n.toString(16).padStart(32, '0');
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(async () => {
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default', scopes: ['capture', 'read'] });
});

// ---------------------------------------------------------------------------
// No limit unless the operator sets one (phase 0288)
// ---------------------------------------------------------------------------

describe('schedule limit -- none by default', () => {
  it('creates an eleventh schedule', async () => {
    for (let i = 1; i <= 10; i++) {
      await seedSchedule(env.DB, scheduleId(i), { tenantId: 'default' });
    }
    const res = await createSchedule({ name: 'the eleventh' });
    expect(res.status).toBe(201);
  });

  it('GET /v1/schedules reports null', async () => {
    const res = await SELF.fetch('https://worker.test/v1/schedules', {
      headers: { Authorization: AUTH, 'CF-Connecting-IP': nextIp() },
    });
    expect(res.status).toBe(200);
    expect((await res.json()).limit).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Custom limit via tenant config override
// ---------------------------------------------------------------------------

describe('schedule limit -- custom tenant config override', () => {
  it('enforces custom limit when tenant config sets maxSchedules', async () => {
    // Set tenant config with a limit of 3
    await env.DB.prepare(
      `INSERT INTO tenants (id, config, updated_at, updated_by)
       VALUES ('default', ?, ?, 'test')
       ON CONFLICT(id) DO UPDATE SET
         config = excluded.config,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`,
    ).bind(
      JSON.stringify({ schedules: { maxSchedules: 3 } }),
      new Date().toISOString(),
    ).run();

    // Seed 3 schedules
    for (let i = 1; i <= 3; i++) {
      await seedSchedule(env.DB, scheduleId(i), { tenantId: 'default' });
    }

    // 4th should be rejected
    const res = await createSchedule({ name: 'over custom limit' });
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.detail).toBe('Schedule limit reached (3). Delete an existing schedule to create a new one.');
    expect(body.limitType).toBe('schedules');

    // Deleting one frees a slot
    expect((await deleteSchedule(scheduleId(1))).status).toBe(200);
    expect((await createSchedule({ name: 'after delete' })).status).toBe(201);
  });
});

// ---------------------------------------------------------------------------
// Custom limit via the admin config API
// ---------------------------------------------------------------------------

function putTenantConfig(config) {
  return SELF.fetch('https://worker.test/v1/admin/tenants/default/config', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TEST_ADMIN_KEY}`,
      'CF-Connecting-IP': nextIp(),
    },
    body: JSON.stringify(config),
  });
}

describe('schedule limit -- admin config API', () => {
  it('sets maxSchedules and the new limit applies', async () => {
    const putRes = await putTenantConfig({ schedules: { maxSchedules: 3 } });
    expect(putRes.status).toBe(200);

    for (let i = 1; i <= 3; i++) {
      await seedSchedule(env.DB, scheduleId(i), { tenantId: 'default' });
    }
    const res = await createSchedule({ name: 'over admin limit' });
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.detail).toContain('3');
  });

  it('GET /v1/schedules reports a limit set by the admin', async () => {
    const putRes = await putTenantConfig({ schedules: { maxSchedules: 25 } });
    expect(putRes.status).toBe(200);

    const res = await SELF.fetch('https://worker.test/v1/schedules', {
      headers: { Authorization: AUTH, 'CF-Connecting-IP': nextIp() },
    });
    const body = await res.json();
    expect(body.limit).toBe(25);
  });

  it('returns 400 when maxSchedules is below 1', async () => {
    const res = await putTenantConfig({ schedules: { maxSchedules: 0 } });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.detail).toBe('schedules.maxSchedules must be a positive integer');
  });

  it('takes a limit above 100', async () => {
    expect((await putTenantConfig({ schedules: { maxSchedules: 500 } })).status).toBe(200);
  });
});
