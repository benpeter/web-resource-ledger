// tva
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../extension/lib/api.js';

const KEY = `wrl_live_${'k'.repeat(43)}`;

function fake(routes) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, ...init });
    const answer = routes[`${init.method ?? 'GET'} ${new URL(url).pathname}`];
    if (!answer) throw new TypeError('Failed to fetch');
    const { status = 200, body = {}, headers = {} } = typeof answer === 'function' ? answer(init) : answer;
    return new Response(JSON.stringify(body), { status, headers });
  };
  return { calls, api: createApi({ origin: 'https://api.test', fetch, today: () => '2026-12-24' }) };
}

const signedIn = { body: { authenticated: true, user: { displayName: 'ada', tosAcceptedAt: '2026-01-01T00:00:00Z' } } };

test('connect creates a capture key with the WRL session and remembers whose it is', async () => {
  const { api, calls } = fake({
    'GET /auth/session': signedIn,
    'POST /v1/account/keys': { status: 201, body: { key: KEY, keyHash: 'h'.repeat(64), name: 'Chrome extension 2026-12-24' } },
  });
  assert.deepEqual(await api.connect(), {
    status: 'connected',
    account: { key: KEY, keyHash: 'h'.repeat(64), keyName: 'Chrome extension 2026-12-24', name: 'ada' },
  });
  assert.equal(calls[1].credentials, 'include');
  assert.equal(calls[1].headers['X-WRL-CSRF'], '1');
  assert.deepEqual(JSON.parse(calls[1].body), { name: 'Chrome extension 2026-12-24', scopes: ['capture'] });
});

test('connect says what is missing', async () => {
  const connect = (session, keys) => fake({ 'GET /auth/session': session, 'POST /v1/account/keys': keys }).api.connect();
  assert.equal((await connect({ body: { authenticated: false } })).status, 'signedOut');
  assert.equal((await connect({ body: { authenticated: true, user: { displayName: 'ada', tosAcceptedAt: null } } })).status, 'terms');
  assert.equal((await connect(signedIn, { status: 409 })).status, 'keyLimit');
  assert.equal((await connect(signedIn, { status: 401 })).status, 'signedOut');
  assert.equal((await connect(signedIn, { status: 500 })).status, 'error');
  assert.equal((await connect({ status: 429 })).status, 'busy');
  assert.equal((await connect(undefined)).status, 'unreachable');
});

test('who is signed in is asked without creating anything', async () => {
  const { api, calls } = fake({ 'GET /auth/session': signedIn });
  assert.equal(await api.signedInAs(), 'ada');
  assert.equal(calls.length, 1);
  assert.equal(await fake({ 'GET /auth/session': { body: { authenticated: false } } }).api.signedInAs(), null);
  assert.equal(await fake({}).api.signedInAs(), null);
});

test('a pasted key is checked with a request that captures nothing', async () => {
  const check = (answer, key = KEY) => fake({ 'POST /v1/captures/batch': answer }).api.checkKey(key);
  const { api, calls } = fake({ 'POST /v1/captures/batch': { status: 400 } });
  assert.deepEqual(await api.checkKey(`  ${KEY}\n`), { status: 'connected', account: { key: KEY, name: null } });
  assert.deepEqual(JSON.parse(calls[0].body), {});
  assert.equal((await check({ status: 401 })).status, 'invalid');
  assert.equal((await check({ status: 403 })).status, 'readOnly');
  assert.equal((await check(undefined)).status, 'unreachable');
  assert.equal((await check({ status: 500 })).status, 'error');
  const typo = fake({});
  assert.equal((await typo.api.checkKey('hello')).status, 'invalid');
  assert.equal(typo.calls.length, 0);
});

test('disconnect revokes the key it created, never a pasted one', async () => {
  const account = { key: KEY, keyHash: 'a'.repeat(64) };
  const route = `DELETE /v1/account/keys/${account.keyHash}`;
  const { api, calls } = fake({ [route]: { status: 200 } });
  assert.equal(await api.revoke(account), 'revoked');
  assert.equal(calls[0].credentials, 'include');
  assert.equal(await fake({ [route]: { status: 404 } }).api.revoke(account), 'revoked'); // in the dashboard already
  assert.equal(await fake({ [route]: { status: 409 } }).api.revoke(account), 'onlyKey'); // WRL keeps the last key
  assert.equal(await fake({ [route]: { status: 401 } }).api.revoke(account), 'failed');
  assert.equal(await fake({}).api.revoke(account), 'failed');
  const pasted = fake({});
  assert.equal(await pasted.api.revoke({ key: KEY, name: null }), 'pasted');
  assert.equal(pasted.calls.length, 0);
});

test('captures are sent with the key and without cookies', async () => {
  const { api, calls } = fake({
    'POST /v1/captures/batch': { status: 207, body: { items: [] }, headers: { 'X-RateLimit-Limit': '10', 'X-RateLimit-Remaining': '8', 'X-RateLimit-Reset': '41' } },
  });
  assert.deepEqual(await api.send(KEY, ['https://a.test/', 'https://b.test/'], null), {
    status: 207, body: { items: [] }, limit: 10, remaining: 8, reset: 41, retryAfter: null,
  });
  assert.equal(calls[0].credentials, 'omit');
  assert.equal(calls[0].headers.Authorization, `Bearer ${KEY}`);
  assert.deepEqual(JSON.parse(calls[0].body), { urls: [{ url: 'https://a.test/' }, { url: 'https://b.test/' }] });
});

test('the qualified timestamp choice is sent when there is one', async () => {
  const { api, calls } = fake({ 'POST /v1/captures/batch': { status: 207 } });
  await api.send(KEY, ['https://a.test/'], true);
  await api.send(KEY, ['https://a.test/'], false);
  assert.equal(JSON.parse(calls[0].body).qualifiedTimestamp, true);
  assert.equal(JSON.parse(calls[1].body).qualifiedTimestamp, false);
});

test('an answer that is not JSON still has its status', async () => {
  const api = createApi({ origin: 'https://api.test', fetch: async () => new Response('<html>', { status: 502, headers: { 'Retry-After': '7' } }) });
  assert.deepEqual(await api.send(KEY, ['https://a.test/'], null), { status: 502, body: null, limit: null, remaining: null, reset: null, retryAfter: 7 });
});

test('the status is asked with the key if there is one, and usage needs it', async () => {
  const id = `cap_${'0'.repeat(32)}`;
  const { api, calls } = fake({ [`GET /v1/captures/${id}/status`]: { body: { status: 'pending' } }, 'GET /v1/account/usage': { body: { captures: { used: 1 } } } });
  assert.deepEqual(await api.status(KEY, id), { status: 200, body: { status: 'pending' } });
  await api.status(null, id);
  assert.equal(calls[0].headers.Authorization, `Bearer ${KEY}`);
  assert.equal(calls[1].headers.Authorization, undefined);
  assert.ok(calls.every((c) => c.credentials === 'omit'));
  assert.deepEqual(await api.usage(KEY), { captures: { used: 1 } });
  assert.equal(await fake({}).api.usage(KEY), null);
});
