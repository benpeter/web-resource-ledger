// tva
// Leaving WRL (phase 0356): an owner deletes the account in Settings, has 30 days
// to take that back, and then the hourly job removes everything.
import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TEST_TENANT_KEY, TEST_TENANT_KEY_B, cleanDb, createTestSession, seedApiKey, seedCapture } from './fixtures.js';
import { fetchMock } from './fetch-mock.js';
import { upsertNotificationPreferences } from '../src/db.js';
import { checkQuota } from '../src/quotas.js';
import { handleKeepAccount, handleRequestDeletion, purgeDueAccounts } from '../src/account-deletion.js';

const TENANT = 'gh-99001';
const OTHER = 'gh-2002';
const ORIGIN = 'https://worker.test';
const LOGS = 'https://logs.test/';
const DAY_MS = 24 * 60 * 60 * 1000;
const cap = (n) => 'cap_' + String(n).padStart(32, '0');
const hash = (c) => 'sha256:' + String(c).padStart(64, '0');

let cookie;
let logs = [];
let emails = [];

const send = (method, path, { body, headers = {} } = {}) => SELF.fetch(ORIGIN + path, {
  method, headers: { Cookie: cookie, 'X-WRL-CSRF': '1', 'Content-Type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}),
});
const ask = (confirm) => send('POST', '/v1/account/deletion', { body: { confirm } });
const one = (sql, ...args) => env.DB.prepare(sql).bind(...args).first();
const requested = async (tenantId = TENANT) => (await one('SELECT deletion_requested_at AS at FROM tenants WHERE id = ?', tenantId))?.at;
const daysAgo = (days, tenantId = TENANT) => env.DB.prepare('UPDATE tenants SET deletion_requested_at = ? WHERE id = ?')
  .bind(new Date(Date.now() - days * DAY_MS).toISOString(), tenantId).run();
const event = (name) => logs.flatMap((body) => JSON.parse(body)).map((entry) => entry.text).filter((entry) => entry.includes(name));
const vars = (more = {}) => ({
  ...env, CORALOGIX_ENDPOINT: LOGS, CORALOGIX_SEND_KEY: 'k', VERIFICATION_BASE_URL: 'https://api.webresourceledger.com',
  EMAIL_QUEUE: { async send(message) { emails.push(message); } }, ...more,
});

/** Calls the handler itself, to see the email it sends. */
async function call(handler, session, body) {
  const ctx = createExecutionContext();
  const request = new Request(`${ORIGIN}/v1/account/deletion`, {
    method: 'POST', headers: { 'X-WRL-CSRF': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}),
  });
  const response = await handler(request, { ...vars(), _session: { tenantId: TENANT, authMethod: 'session', ...session } }, ctx, []);
  await waitOnExecutionContext(ctx);
  return response;
}

async function stored(n, tenantId = TENANT) {
  const id = cap(n);
  const artifacts = { screenshot: `captures/${id}/screenshot.png`, html: `captures/${id}/rendered.html` };
  const wacz = { key: `captures/${hash(n)}.wacz`, bundleHash: hash('b' + n), size: 1 };
  await seedCapture(env.DB, id, { tenantId, status: 'complete', url: `https://example.com/${n}`, artifacts, wacz });
  const keys = [...Object.values(artifacts), wacz.key];
  for (const key of keys) await env.BUCKET.put(key, 'x');
  return keys;
}

beforeEach(async () => {
  await cleanDb(env.DB);
  for (const { key } of (await env.BUCKET.list()).objects) await env.BUCKET.delete(key);
  ({ cookie } = await createTestSession(env.DB, env, { githubId: 99001 }));
  await env.DB.prepare("UPDATE github_users SET tos_accepted_at = '2026-12-01T00:00:00Z'").run();
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: TENANT });
  await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: OTHER });
  logs = [];
  emails = [];
  fetchMock.deactivate();
  fetchMock.activate();
  fetchMock.disableNetConnect();
  fetchMock.get(new URL(LOGS).origin).intercept({ path: '/', method: 'POST' })
    .reply(200, ({ body }) => { logs.push(body); return '{}'; }).persist();
});
afterEach(() => fetchMock.deactivate());

describe('POST /v1/account/deletion', () => {
  it('needs a session and the CSRF header, an API key is not enough', async () => {
    const withKey = await SELF.fetch(`${ORIGIN}/v1/account/deletion`, {
      method: 'POST', headers: { Authorization: `Bearer ${TEST_TENANT_KEY}`, 'X-WRL-CSRF': '1' }, body: '{"confirm":"testuser"}',
    });
    expect(withKey.status).toBe(401);
    const noCsrf = await SELF.fetch(`${ORIGIN}/v1/account/deletion`, { method: 'POST', headers: { Cookie: cookie }, body: '{"confirm":"testuser"}' });
    expect(noCsrf.status).toBe(403);
    expect(await requested()).toBeNull();
  });

  it('does nothing until the name of the account is typed', async () => {
    for (const confirm of ['', 'someone-else', TENANT]) {
      const res = await ask(confirm);
      expect(res.status).toBe(400);
      expect((await res.json()).detail).toBe("Field 'confirm' must be the name of your account: testuser");
    }
    expect((await send('POST', '/v1/account/deletion', { body: { confirm: 'testuser', now: true } })).status).toBe(400);
    expect(await requested()).toBeNull();
  });

  it('starts the 30 days, stops captures at once and keeps reading open', async () => {
    await stored(1);
    const res = await ask(' TestUser ');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Date.parse(body.deletesAt) - Date.parse(body.deletionRequestedAt)).toBe(30 * DAY_MS);
    expect(await requested()).toBe(body.deletionRequestedAt);

    const { user } = await (await send('GET', '/auth/session')).json();
    expect(user.deletesAt).toBe(body.deletesAt);

    const refused = await SELF.fetch(`${ORIGIN}/v1/captures`, {
      method: 'POST', headers: { Authorization: `Bearer ${TEST_TENANT_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ url: 'https://93.184.216.34/' }),
    });
    expect(refused.status).toBe(403);
    expect((await refused.json()).detail).toBe(
      `This account is scheduled for deletion on ${body.deletesAt.slice(0, 10)} and can't capture. To keep the account, sign in to the dashboard before that day.`,
    );
    // The keys still read, for a download with a script
    const list = await SELF.fetch(`${ORIGIN}/v1/captures`, { headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` } });
    expect((await list.json()).data).toHaveLength(1);
  });

  it('writes to the address of the email sign-in, once', async () => {
    const session = { email: 'anna@example.com', githubLogin: null };
    await env.DB.prepare("INSERT INTO email_users (email, tenant_id) VALUES ('anna@example.com', ?)").bind(TENANT).run();
    const first = await (await call(handleRequestDeletion, session, { confirm: 'anna@example.com' })).json();
    expect(first.emailTo).toBe('anna@example.com');
    expect(emails).toHaveLength(1);
    const [{ to, subject, text, html, notificationType, unsubscribeUrl }] = emails;
    const day = new Date(first.deletesAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    expect(to).toBe('anna@example.com');
    expect(notificationType).toBe('account_deletion');
    expect(subject).toBe(`Your WRL account will be deleted on ${day}`);
    expect(text).toContain('https://api.webresourceledger.com/ui#/settings');
    expect(text).toContain('Keep account');
    expect(unsubscribeUrl).toBeUndefined();
    expect(html).not.toContain('Unsubscribe');

    // Asking again keeps the first date and sends nothing
    const again = await (await call(handleRequestDeletion, session, { confirm: 'anna@example.com' })).json();
    expect(again.deletionRequestedAt).toBe(first.deletionRequestedAt);
    expect(emails).toHaveLength(1);
  });

  it('writes to the verified address for notifications after a GitHub sign-in, and says when there is none', async () => {
    const session = { githubLogin: 'testuser', email: null };
    await upsertNotificationPreferences(env.DB, TENANT, { email: 'unverified@example.com', emailVerified: false, emailSource: 'manual' });
    expect((await (await call(handleRequestDeletion, session, { confirm: 'testuser' })).json()).emailTo).toBeNull();
    expect(emails).toHaveLength(0);

    await call(handleKeepAccount, session);
    await upsertNotificationPreferences(env.DB, TENANT, { email: 'verified@example.com', emailVerified: true, emailSource: 'manual' });
    expect((await (await call(handleRequestDeletion, session, { confirm: 'testuser' })).json()).emailTo).toBe('verified@example.com');
    expect(emails.map(({ to }) => to)).toEqual(['verified@example.com']);
  });

  it('starts the 30 days also when the email cannot be sent, and says so', async () => {
    await env.DB.prepare("INSERT INTO email_users (email, tenant_id) VALUES ('anna@example.com', ?)").bind(TENANT).run();
    const ctx = createExecutionContext();
    const request = new Request(`${ORIGIN}/v1/account/deletion`, { method: 'POST', headers: { 'X-WRL-CSRF': '1', 'Content-Type': 'application/json' }, body: '{"confirm":"testuser"}' });
    const broken = { ...vars({ EMAIL_QUEUE: { async send() { throw new Error('queue down'); } } }), _session: { tenantId: TENANT, githubLogin: 'testuser' } };
    const res = await handleRequestDeletion(request, broken, ctx, []);
    await waitOnExecutionContext(ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).emailTo).toBeNull();
    expect(await requested()).not.toBeNull();
    expect(event('account.email_fail')).toHaveLength(1);
  });
});

describe('DELETE /v1/account/deletion', () => {
  it('keeps the account, which captures again with the same keys', async () => {
    await ask('testuser');
    const res = await send('DELETE', '/v1/account/deletion');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deletionRequestedAt: null });
    expect((await checkQuota(env.DB, TENANT, 1)).allowed).toBe(true);
    expect((await (await send('GET', '/auth/session')).json()).user.deletesAt).toBeUndefined();
    const list = await SELF.fetch(`${ORIGIN}/v1/captures`, { headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` } });
    expect(list.status).toBe(200);
  });

  it('is too late after 30 days, when files may be gone already', async () => {
    await daysAgo(31);
    const res = await send('DELETE', '/v1/account/deletion');
    expect(res.status).toBe(409);
    expect((await res.json()).detail).toBe('The 30 days are over. WRL is deleting this account.');
    expect(await requested()).not.toBeNull();
  });
});

describe('the hourly job', () => {
  const zone = { CLOUDFLARE_ZONE_ID: 'zone', CLOUDFLARE_CACHE_PURGE_TOKEN: 'token', STRIPE_SECRET_KEY: 'sk_test' };
  const purges = [];
  const answerPurge = () => {
    purges.length = 0;
    fetchMock.get('https://api.cloudflare.com').intercept({ path: '/client/v4/zones/zone/purge_cache', method: 'POST' })
      .reply(200, ({ body }) => { purges.push(JSON.parse(body)); return { success: true }; }).persist();
  };

  it('removes an account 30 days after the request, tells its owner, and touches no other', async () => {
    answerPurge();
    await env.DB.prepare("INSERT INTO email_users (email, tenant_id) VALUES ('anna@example.com', ?)").bind(TENANT).run();
    const gone = await stored(1);
    // A file of an attempt that failed, which the row doesn't name
    await env.BUCKET.put(`captures/${cap(1)}/screenshot-before.png`, 'x');
    const kept = await stored(2, OTHER);
    await env.KV.put(`first_key:${TENANT}`, 'wrl_live_raw');

    await daysAgo(29);
    await daysAgo(10, OTHER);
    await purgeDueAccounts(vars(zone), new Date());
    expect(await requested()).not.toBeNull();

    await daysAgo(30);
    await purgeDueAccounts(vars(zone), new Date());
    expect(await one('SELECT id FROM tenants WHERE id = ?', TENANT)).toBeNull();
    for (const table of ['captures', 'api_keys', 'sessions', 'github_users', 'email_users']) {
      expect((await one(`SELECT COUNT(*) AS n FROM ${table} WHERE tenant_id = ?`, TENANT)).n, table).toBe(0);
    }
    for (const key of [...gone, `captures/${cap(1)}/screenshot-before.png`]) expect(await env.BUCKET.head(key), key).toBeNull();
    expect(await env.KV.get(`first_key:${TENANT}`)).toBeNull();
    expect(purges).toEqual([{ purge_everything: true }]);
    expect(emails.map(({ to, subject }) => [to, subject])).toEqual([['anna@example.com', 'Your WRL account is deleted']]);
    expect(event('account.purged')).toHaveLength(1);

    expect(await requested(OTHER)).not.toBeNull();
    for (const key of kept) expect(await env.BUCKET.head(key), key).not.toBeNull();
    // Signing in again starts at nothing
    expect((await (await send('GET', '/auth/session')).json()).authenticated).toBe(false);
  });

  it('deletes the customer at Stripe too, and tries again in an hour when Stripe has an error', async () => {
    answerPurge();
    await env.DB.prepare("UPDATE tenants SET stripe_customer_id = 'cus_123' WHERE id = ?").bind(TENANT).run();
    await stored(1);
    await daysAgo(31);
    const stripe = fetchMock.get('https://api.stripe.com');
    stripe.intercept({ path: '/v1/customers/cus_123', method: 'DELETE' }).reply(500, { error: { message: 'down' } });
    await purgeDueAccounts(vars(zone), new Date());
    // The captures don't wait for Stripe. The row does, because it has the ID of the customer.
    expect((await one('SELECT COUNT(*) AS n FROM captures WHERE tenant_id = ?', TENANT)).n).toBe(0);
    expect(await requested()).not.toBeNull();
    expect(event('account.purge_fail')).toHaveLength(1);

    // 404: the customer went in an earlier run that stopped after this step
    stripe.intercept({ path: '/v1/customers/cus_123', method: 'DELETE' }).reply(404, { error: { message: 'No such customer' } });
    await purgeDueAccounts(vars(zone), new Date());
    expect(await one('SELECT id FROM tenants WHERE id = ?', TENANT)).toBeNull();
  });

  it('goes on in the next hour with an account that has more captures than one run takes', async () => {
    answerPurge();
    for (const n of [1, 2, 3]) await stored(n);
    await daysAgo(31);
    await purgeDueAccounts(vars(zone), new Date(), 2);
    expect((await one('SELECT COUNT(*) AS n FROM captures WHERE tenant_id = ?', TENANT)).n).toBe(1);
    expect(await requested()).not.toBeNull();
    expect(emails).toHaveLength(0);

    await purgeDueAccounts(vars(zone), new Date(), 2);
    expect(await one('SELECT id FROM tenants WHERE id = ?', TENANT)).toBeNull();
    expect(emails).toHaveLength(0); // no address on record
  });

  it('logs an error of the cache purge and has deleted the account all the same', async () => {
    fetchMock.get('https://api.cloudflare.com').intercept({ path: '/client/v4/zones/zone/purge_cache', method: 'POST' }).reply(500, { success: false });
    await daysAgo(31);
    await purgeDueAccounts(vars(zone), new Date());
    expect(await one('SELECT id FROM tenants WHERE id = ?', TENANT)).toBeNull();
    expect(event('account.cache_purge_fail')).toHaveLength(1);
  });
});
