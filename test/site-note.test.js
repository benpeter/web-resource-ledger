// tva
// Hosts whose captures end the same way every time (phase 0306): the user
// hears it before the capture, in the dashboard form, in the answer of
// POST /v1/captures and from MCP capture_url. The capture still runs.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { knownSite, siteNote } from '../src/site-note.js';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';
import { cleanDb, seedApiKey } from './fixtures.js';

const X_NOTE = "X refuses WRL's browser, so this capture will probably fail. Failed captures are not counted or billed.";
const TELEGRAM_POST = 'https://t.me/durov/1?embed=1&mode=tme';
const TELEGRAM_NOTE = `Telegram shows only a card of the channel at this address, not the post. If the channel is public, this address shows the post: ${TELEGRAM_POST}`;
const TELEGRAM_LIST_NOTE = `Telegram shows many posts at this address, and the screenshot can end before the one you mean. This address shows only that post: ${TELEGRAM_POST}`;

describe('siteNote', () => {
  it('says that X refuses, for the addresses that end at x.com', () => {
    for (const url of ['https://x.com/NASA', 'https://x.com/jack/status/20', 'https://twitter.com/NASA', 'http://www.twitter.com/', 'https://mobile.twitter.com/NASA', 'https://www.x.com/NASA', 'https://x.com./']) {
      expect(siteNote(url), url).toBe(X_NOTE);
    }
  });

  it('says nothing about hosts of X that answer, and about other names', () => {
    for (const url of ['https://platform.twitter.com/embed/Tweet.html?id=20', 'https://publish.x.com/oembed?url=https://x.com/jack/status/20', 'https://docs.x.com/overview', 'https://netflix.com/', 'https://x.com.example.org/', 'https://example.com/?u=https://x.com/NASA']) {
      expect(siteNote(url), url).toBeNull();
    }
  });

  it('names the address that shows a Telegram post', () => {
    expect(siteNote('https://t.me/durov/1')).toBe(TELEGRAM_NOTE);
    expect(siteNote('https://t.me/durov/1/?single')).toBe(TELEGRAM_NOTE);
    expect(siteNote('https://t.me/s/durov/1')).toBe(TELEGRAM_LIST_NOTE);
    expect(siteNote('https://t.me/s/durov/1?before=9')).toBe(TELEGRAM_LIST_NOTE);
  });

  it('says what the sites that ask for a login show', () => {
    const starts = {
      'Instagram shows WRL its login page': ['https://www.instagram.com/nasa/', 'https://instagram.com/p/abc/'],
      'Facebook shows WRL a login dialog and no posts': ['https://www.facebook.com/nasa', 'https://m.facebook.com/nasa', 'https://fb.com/nasa'],
      'TikTok shows WRL a login dialog over a video': ['https://www.tiktok.com/@nasa', 'https://tiktok.com/@nasa/video/1', 'https://vm.tiktok.com/abc/'],
      'YouTube shows WRL part of the page': ['https://www.youtube.com/watch?v=1', 'https://youtu.be/1', 'https://m.youtube.com/@nasa'],
      'LinkedIn shows WRL part of the page': ['https://www.linkedin.com/company/nasa', 'https://de.linkedin.com/in/x'],
      'Threads shows WRL part of the page': ['https://www.threads.net/@nasa', 'https://www.threads.com/@nasa'],
    };
    for (const [start, urls] of Object.entries(starts)) {
      for (const url of urls) {
        expect(siteNote(url)?.startsWith(start), url).toBe(true);
        expect(siteNote(url), url).toMatch(/The capture still counts\.$/);
      }
    }
  });

  it('names www.reddit.com for old.reddit.com', () => {
    expect(knownSite('https://old.reddit.com/r/news/?sort=new').instead).toBe('https://www.reddit.com/r/news/?sort=new');
    expect(siteNote('https://old.reddit.com/r/news/')).toBe('Reddit shows WRL a login page at old.reddit.com. This address shows the posts: https://www.reddit.com/r/news/');
  });

  it('says nothing about other names that look like these sites, and about sites that work', () => {
    for (const url of ['https://www.reddit.com/r/news/', 'https://bsky.app/profile/nasa.gov', 'https://notfacebook.com/', 'https://www.instagram.com.example.org/', 'https://developers.facebook.com/docs', 'https://about.linkedin.com/']) {
      expect(siteNote(url), url).toBeNull();
    }
  });

  it('says nothing about a Telegram address that shows posts, or that is no post', () => {
    for (const url of ['https://t.me/s/telegram', 'https://t.me/durov', 'https://t.me/durov/1?embed=1', TELEGRAM_POST, 'https://t.me/c/1234567/89', 'https://t.me/joinchat/12345abc']) {
      expect(siteNote(url), url).toBeNull();
    }
  });

  it('says nothing about something that is no address', () => {
    expect(siteNote('not a url')).toBeNull();
    expect(siteNote('')).toBeNull();
  });
});

describe('dashboard form', () => {
  const submit = (name) => new Function(SUBMIT_VIEW_JS + '\nreturn ' + name + ';')();

  it('uses the same rule for what is typed in the URL field', () => {
    const noteFor = submit('submit_siteNoteFor');
    expect(noteFor('x.com/NASA')).toBe(X_NOTE);
    expect(noteFor(' https://t.me/durov/1 ')).toBe(TELEGRAM_NOTE);
    expect(noteFor('example.com')).toBe('');
    expect(noteFor('https:')).toBe('');
    expect(noteFor('')).toBe('');
  });
});

describe('answers to a capture request', () => {
  const KEY = 'wrl_live_' + 's'.repeat(43);
  const TENANT = 'site-note';
  let sent;
  let testEnv;
  let worker;
  let handleMcp;

  // x.com has to be a name, and the test must not depend on a name server.
  // The worker is loaded before the tests, so it is loaded again with the mock.
  beforeAll(async () => {
    vi.resetModules();
    vi.doMock('../src/url-validation.js', async (original) => ({
      ...await original(),
      validateUrl: async (url) => ({ ok: true, url: new URL(url).href, ip: '93.184.216.34' }),
    }));
    worker = (await import('../src/index.js')).default;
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
    testEnv = { ...env, CAPTURE_QUEUE: { send: async (body) => { sent.push(body); } } };
  });

  afterEach(async () => {
    await cleanDb(env.DB);
  });

  async function post(url) {
    const ctx = createExecutionContext();
    const res = await worker.fetch(new Request('https://worker.test/v1/captures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}`, 'CF-Connecting-IP': '198.51.100.7' },
      body: JSON.stringify({ url }),
    }), testEnv, ctx);
    await waitOnExecutionContext(ctx);
    return res;
  }

  async function captureUrl(url) {
    const ctx = createExecutionContext();
    const res = await handleMcp(new Request('https://worker.test/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${KEY}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'capture_url', arguments: { url } } }),
    }), testEnv, ctx);
    await waitOnExecutionContext(ctx);
    return (await res.json()).result;
  }

  it('POST /v1/captures takes the capture and carries the note', async () => {
    const res = await post('https://x.com/NASA');
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.siteNote).toBe(X_NOTE);
    expect(body.note).toBe('Use GET /v1/captures to list and search your captures.');
    expect(sent.map((m) => m.url)).toEqual(['https://x.com/NASA']);
  });

  it('POST /v1/captures has no siteNote for any other address', async () => {
    const res = await post('https://example.com/');
    expect(res.status).toBe(202);
    expect(await res.json()).not.toHaveProperty('siteNote');
  });

  it('MCP capture_url takes the capture and carries the note', async () => {
    const result = await captureUrl('https://t.me/durov/1');
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain(`Note: ${TELEGRAM_NOTE}`);
    expect(sent.map((m) => m.url)).toEqual(['https://t.me/durov/1']);
    expect((await captureUrl('https://example.com/')).content[0].text).not.toContain('Note:');
  });
});
