// tva
// Opening about seven capture pages in a row showed the sign-in form:
// /auth/session shared the 10 requests a minute per IP address with the
// sign-in attempts of everybody behind that address (phase 0319).
import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { cleanDb, createTestSession } from './fixtures.js';
import worker from '../src/index.js';

const BASE = 'https://worker.test';

let lastIp = 1; // Distinct range from other test files
const nextIp = () => `10.0.19.${lastIp++}`;

const call = (path, { ip, cookie, method = 'GET', headers = {} }) => SELF.fetch(BASE + path, {
  method,
  headers: { 'CF-Connecting-IP': ip, ...(cookie ? { Cookie: cookie } : {}), ...headers },
});

async function statuses(times, path, options) {
  const seen = [];
  for (let i = 0; i < times; i++) {
    const res = await call(path, options);
    await res.arrayBuffer();
    seen.push(res.status);
  }
  return seen;
}

// The counter is in a worker of its own and starts anew with each minute, so a
// test that is running when the minute ends is done again.
async function inOneMinute(run) {
  const minute = () => Math.floor(Date.now() / 60_000);
  for (;;) {
    const started = minute();
    const seen = await run(nextIp());
    if (minute() === started) return seen;
  }
}

async function signedIn(githubId) {
  const session = await createTestSession(env.DB, env, { githubId });
  await env.DB.prepare("UPDATE github_users SET tos_accepted_at = '2026-01-01T00:00:00.000Z', tos_version = '1.0' WHERE github_id = ?")
    .bind(githubId).run();
  return session;
}

beforeEach(async () => { await cleanDb(env.DB); });

describe('reading your own session and account', () => {
  it('does not use up the sign-in limit of the IP address', async () => {
    const ip = nextIp();
    const { cookie } = await signedIn(1901);
    expect(await statuses(25, '/auth/session', { ip, cookie })).toEqual(Array(25).fill(200));
    expect(await statuses(15, '/v1/account/settings', { ip, cookie })).toEqual(Array(15).fill(200));
    // Everybody else at this address still has all 10
    expect(await statuses(10, '/auth/session', { ip })).toEqual(Array(10).fill(200));
  });

  it('works when others at the address have used up the sign-in limit, and so does signing out', async () => {
    const { cookie, idHash } = await signedIn(1902);
    const { ip, others, session } = await inOneMinute(async (address) => ({
      ip: address,
      others: await statuses(11, '/auth/session', { ip: address }),
      session: await call('/auth/session', { ip: address, cookie }),
    }));
    expect(others.at(-1)).toBe(429);
    expect(session.status).toBe(200);
    expect((await session.json()).authenticated).toBe(true);
    expect(session.headers.get('X-RateLimit-Limit')).toBe('60');
    expect((await call('/auth/logout', { ip, cookie, method: 'POST', headers: { 'X-WRL-CSRF': '1' } })).status).toBe(200);
    expect(await env.DB.prepare('SELECT 1 FROM sessions WHERE id_hash = ?').bind(idHash).first()).toBeNull();
  });

  it('has a limit of its own, 60 a minute for each session', async () => {
    let githubId = 1910;
    const { seen, elsewhere, other } = await inOneMinute(async (ip) => {
      const { cookie } = await signedIn(githubId++);
      const { cookie: otherCookie } = await signedIn(githubId++);
      return {
        seen: await statuses(61, '/auth/session', { ip, cookie }),
        elsewhere: await call('/auth/session', { ip: nextIp(), cookie }),
        other: await call('/auth/session', { ip: nextIp(), cookie: otherCookie }),
      };
    });
    expect(seen.slice(0, 60)).toEqual(Array(60).fill(200));
    expect(seen[60]).toBe(429);
    // A new address doesn't help, and another session is not affected
    expect(elsewhere.status).toBe(429);
    expect(other.status).toBe(200);
  });
});

describe('the limit of 10 a minute per IP address stays', () => {
  it.each([
    ['without a cookie', undefined],
    ['with a cookie that WRL did not sign', `__Host-wrl_session=${'a'.repeat(32)}.${'0'.repeat(64)}`],
    ['with a broken cookie', '__Host-wrl_session=nothing'],
  ])('%s', async (_, cookie) => {
    const seen = await inOneMinute((ip) => statuses(11, '/auth/session', { ip, cookie }));
    expect(seen).toEqual([...Array(10).fill(200), 429]);
  });

  it('for requests that send mail or change the account, also when signed in', async () => {
    const { cookie } = await signedIn(1905);
    const seen = await inOneMinute((ip) => statuses(11, '/v1/account/notifications/resend-verification', {
      ip, cookie, method: 'POST', headers: { 'X-WRL-CSRF': '1' },
    }));
    expect(seen.slice(0, 10)).not.toContain(429);
    expect(seen[10]).toBe(429);
  });

  it('for an API key, also with a session cookie beside it', async () => {
    const { cookie } = await signedIn(1906);
    const seen = await inOneMinute((ip) => statuses(11, '/v1/account/usage', {
      ip, cookie, headers: { Authorization: 'Bearer wrl_live_not-a-key' },
    }));
    expect(seen).toEqual([...Array(10).fill(401), 429]);
  });
});

describe('when the session can not be looked up', () => {
  it.each([
    '/auth/session', '/v1/account/settings', '/v1/captures', '/v1/captures/cap_00000000000000000000000000001907',
    '/v1/cases', '/v1/crawls', '/v1/records', '/v1/schedules', '/v1/sites', '/v1/change-notifications',
  ])('%s says 500, not that nobody is signed in', async (path) => {
    const { cookie } = await signedIn(1907);
    const DB = { prepare() { throw new Error('D1_ERROR: storage is overloaded'); } };
    const ctx = createExecutionContext();
    const res = await worker.fetch(new Request(BASE + path, { headers: { Cookie: cookie, 'CF-Connecting-IP': nextIp() } }), Object.create(env, { DB: { value: DB } }), ctx);
    expect(res.status).toBe(500);
    await waitOnExecutionContext(ctx);
  });
});
