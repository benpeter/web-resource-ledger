// tva
// One bad line in a publish hook call doesn't lose the others (phase 0351): a
// list in which one line was no address became a request for a sitemap check,
// answered 202, and none of the named pages was captured. `url` instead of
// `urls` ended the same way.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { parseHookBody } from '../src/site-check.js';
import { getSiteSettings } from '../src/db.js';
import { cleanDb, seedApiKey } from './fixtures.js';

const KEY = 'wrl_live_' + 'h'.repeat(43);
const TENANT = 'hook-lines';
const HOST = 'example.com';
// What `git diff --name-only | sed` makes of content/preisübersicht.md
const GIT_QUOTED = '"content/preis\\303\\274bersicht.md"';
const NO_ADDRESS = "not a path starting with '/' or an http(s) URL";

describe('parseHookBody', () => {
  it('takes the good lines of a text list and lists the bad ones', () => {
    expect(parseHookBody(`/block-collection/hero\n${GIT_QUOTED}\n/pricing`, HOST)).toEqual({
      urls: ['https://example.com/block-collection/hero', 'https://example.com/pricing'],
      rejected: [{ url: GIT_QUOTED, reason: NO_ADDRESS }],
    });
  });

  it('keeps an umlaut in a path', () => {
    expect(parseHookBody('/preisübersicht/', HOST).urls).toEqual(['https://example.com/preis%C3%BCbersicht/']);
  });

  it('still reads a text without any address as a request for a check', () => {
    expect(parseHookBody('status: done\nref: main', HOST)).toEqual({ urls: null, rejected: [] });
    expect(parseHookBody(GIT_QUOTED, HOST)).toEqual({ urls: null, rejected: [] });
  });

  it('lists entries of a JSON list that are no text', () => {
    expect(parseHookBody('{"urls":["/a",7,{"url":"/b"}]}', HOST)).toEqual({
      urls: ['https://example.com/a'],
      rejected: [{ url: '7', reason: 'not text' }, { url: '{"url":"/b"}', reason: 'not text' }],
    });
  });

  it('does not take an empty entry for the home page', () => {
    expect(parseHookBody('{"urls":["","  ","/a"]}', HOST)).toEqual({
      urls: ['https://example.com/a'],
      rejected: [{ url: '', reason: 'empty' }, { url: '  ', reason: 'empty' }],
    });
  });

  it('says what is wrong with url, and with urls that is no list', () => {
    expect(parseHookBody('{"url":"https://example.com/a"}', HOST).error).toMatch(/'url'.*\{"urls": \["https:\/\/example\.com\/pricing"\]\}/);
    expect(parseHookBody('{"url":"/a","qualifiedTimestamp":true}', HOST).error).toMatch(/'urls'/);
    expect(parseHookBody('{"urls":"/a"}', HOST).error).toMatch(/'urls' must be a list/);
    expect(parseHookBody('{"urlList":"/a"}', HOST).error).toMatch(/'urlList' must be a list/);
    expect(parseHookBody('{"urls":null}', HOST)).toEqual({ urls: null, rejected: [] });
  });

  it('reads the deploy message of a platform, which can have a url of its own, as a request for a check', () => {
    expect(parseHookBody('{"id":"6a1","site_id":"s","state":"ready","url":"http://example.netlify.app"}', HOST)).toEqual({ urls: null, rejected: [] });
  });
});

describe('the answer of the hook', () => {
  let handlers;
  let handleMcp;
  let sent;
  let testEnv;

  // The hook resolves names; the tests must not depend on a name server.
  beforeAll(async () => {
    vi.resetModules();
    vi.doMock('../src/url-validation.js', async (original) => ({
      ...await original(),
      validateUrl: async (url) => ({ ok: true, url: new URL(url).href, ip: '93.184.216.34' }),
    }));
    handlers = await import('../src/sites.js');
    ({ handleMcp } = await import('../src/mcp.js'));
  });

  afterAll(() => {
    vi.doUnmock('../src/url-validation.js');
    vi.resetModules();
  });

  beforeEach(async () => {
    await cleanDb(env.DB);
    const { keys } = await env.KV.list({ prefix: 'rl:' });
    for (const k of keys) await env.KV.delete(k.name);
    await seedApiKey(env.DB, KEY, { tenantId: TENANT, scopes: ['capture', 'read'] });
    sent = [];
    testEnv = { ...env, CAPTURE_QUEUE: { sendBatch: async (messages) => { sent.push(...messages.map((m) => m.body.url)); } } };
  });

  async function run(handler, path, match, body) {
    const ctx = createExecutionContext();
    const res = await handler(new Request(`https://worker.test${path}`, {
      method: 'POST', headers: { Authorization: `Bearer ${KEY}` }, body,
    }), testEnv, ctx, match);
    await waitOnExecutionContext(ctx);
    return res;
  }

  async function newHook() {
    const res = await run(handlers.handleCreateSiteHook, `/v1/sites/${HOST}/hook`, [null, HOST]);
    const token = (await res.json()).hookUrl.split('/').pop();
    return (body) => run(handlers.handleSiteHook, `/v1/hooks/site/${token}`, [null, token], body);
  }

  it('is 202 with the good lines captured and the bad one named', async () => {
    const call = await newHook();
    const res = await call(`/hero\n${GIT_QUOTED}`);
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({
      mode: 'urls', accepted: 1, captures: [{ url: 'https://example.com/hero' }], rejected: [{ url: GIT_QUOTED, reason: NO_ADDRESS }],
    });
    expect(sent).toEqual(['https://example.com/hero']);
    const site = await getSiteSettings(env.DB, TENANT, HOST);
    expect(site.checkRequestedAt).toBeNull();
    expect(site.hook.lastCall).toEqual({ mode: 'urls', accepted: 1, skipped: 0, rejected: 1, leftOut: 0 });
  });

  it('is 200 when the call starts nothing: an empty list, or pages captured just now', async () => {
    const call = await newHook();
    expect((await call('{"urls":[]}')).status).toBe(200);
    expect((await call('/hero')).status).toBe(202);
    const again = await call('/hero');
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ accepted: 0, skipped: [{ url: 'https://example.com/hero' }] });
    expect(sent).toHaveLength(1);
  });

  it('is 400 with the reasons when no address can be used, and the call is on record', async () => {
    const call = await newHook();
    const res = await call('https://other.example/a\nstatus: done');
    expect(res.status).toBe(400);
    expect(res.headers.get('Content-Type')).toBe('application/problem+json');
    expect(await res.json()).toMatchObject({
      status: 400,
      detail: expect.stringMatching(/nothing/i),
      rejected: [{ url: 'https://other.example/a', reason: 'not on example.com' }, { url: 'status: done', reason: NO_ADDRESS }],
    });
    expect((await getSiteSettings(env.DB, TENANT, HOST)).hook.lastCall).toEqual({ mode: 'urls', accepted: 0, skipped: 0, rejected: 2, leftOut: 0 });
  });

  it('is 400 for url instead of urls', async () => {
    const call = await newHook();
    const res = await call('{"url":"https://example.com/a"}');
    expect(res.status).toBe(400);
    expect((await res.json()).detail).toMatch(/'urls'/);
    expect((await getSiteSettings(env.DB, TENANT, HOST)).checkRequestedAt).toBeNull();
  });

  it('is the same for POST /v1/sites/{host}/check', async () => {
    const res = await run(handlers.handleSiteCheck, `/v1/sites/${HOST}/check`, [null, HOST], '{"urls":["https://other.example/a"]}');
    expect(res.status).toBe(400);
    expect((await res.json()).rejected).toHaveLength(1);
  });

  it('names the reasons in MCP check_site too', async () => {
    const ctx = createExecutionContext();
    const res = await handleMcp(new Request('https://worker.test/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${KEY}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'check_site', arguments: { host: HOST, urls: ['https://other.example/a'] } } }),
    }), testEnv, ctx);
    await waitOnExecutionContext(ctx);
    const { result } = await res.json();
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('https://other.example/a: not on example.com');
  });
});
