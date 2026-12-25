// tva
// Sites, PR 3: GET /v1/sites, GET /v1/sites/{host}, GET /v1/sites/{host}/pages.
// A site is the account's captures of one host; a page is one URL of it, with
// how many complete captures and versions it has and the state of its latest
// capture.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, failCapture } from '../src/db.js';
import { cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const id = (n) => 'cap_' + String(n).padStart(32, '0');

async function seed(n, url, { at, status = 'complete', textChanged = null, quality = 'full', httpStatus = 200, title, tenant = 'default', quarantined = 0 } = {}) {
  await createCapture(env.DB, id(n), url, '1.2.3.4', tenant);
  if (status === 'complete') {
    await completeCapture(env.DB, id(n), { html: `captures/${id(n)}/rendered.html` }, null, quality, { httpStatus, title });
  } else if (status === 'failed') {
    await failCapture(env.DB, id(n), 'timeout', false);
  }
  await env.DB.prepare('UPDATE captures SET created_at = ?, completed_at = ?, text_changed = ?, quarantined = ? WHERE id = ?')
    .bind(at, status === 'complete' ? at : null, textChanged, quarantined, id(n)).run();
}

function get(path) {
  return SELF.fetch(`https://worker.test${path}`, { headers: { Authorization: AUTH } });
}

beforeEach(async () => {
  await cleanDb(env.DB);
  // example.com: four pages
  await seed(1, 'https://example.com/', { at: '2026-11-01T00:00:00.000Z' });
  await seed(2, 'https://example.com/', { at: '2026-11-02T00:00:00.000Z', textChanged: 0 });
  await seed(3, 'https://example.com/', { at: '2026-11-03T00:00:00.000Z', textChanged: 1, title: 'Example, Inc.' });
  await seed(4, 'http://example.com/pricing', { at: '2026-11-01T00:00:00.000Z' });
  await seed(5, 'https://example.com/blog/a', { at: '2026-11-01T00:00:00.000Z', httpStatus: 404 });
  await seed(6, 'https://example.com/blog/b', { at: '2026-11-01T00:00:00.000Z' });
  await seed(7, 'https://example.com/blog/b', { at: '2026-11-04T00:00:00.000Z', status: 'failed' });
  await seed(8, 'https://example.com/blog/c', { at: '2026-11-05T00:00:00.000Z', status: 'pending' });
  await seed(9, 'https://example.com/slow', { at: '2026-11-01T00:00:00.000Z', quality: 'partial' });
  // another host and another account
  await seed(10, 'https://docs.example.com/', { at: '2026-11-01T00:00:00.000Z' });
  await seed(11, 'https://example.com/secret', { at: '2026-11-01T00:00:00.000Z', tenant: 'other-tenant' });
});

describe('GET /v1/sites', () => {
  it('lists the hosts of the account with pages, captures and the last capture, most pages first', async () => {
    const res = await get('/v1/sites');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.map((s) => s.host)).toEqual(['example.com', 'docs.example.com']);
    expect(body.data[0]).toMatchObject({ host: 'example.com', pages: 6, captures: 7, lastCaptureAt: '2026-11-03T00:00:00.000Z' });
  });

  it('needs authentication', async () => {
    expect((await SELF.fetch('https://worker.test/v1/sites')).status).toBe(401);
  });
});

describe('GET /v1/sites/{host}', () => {
  it('sums the site and counts pages by state', async () => {
    const body = await (await get('/v1/sites/example.com')).json();
    expect(body).toMatchObject({
      host: 'example.com',
      pages: 6,
      captures: 7,
      firstCaptureAt: '2026-11-01T00:00:00.000Z',
      lastCaptureAt: '2026-11-03T00:00:00.000Z',
      lastChangeAt: '2026-11-03T00:00:00.000Z',
      states: { on_record: 2, error_status: 1, failed: 1, capturing: 1, partial: 1, not_captured: 0, quarantined: 0 },
      attention: 3,
    });
  });

  it('answers 404 for a host without captures in the account', async () => {
    const res = await get('/v1/sites/nothing.example');
    expect(res.status).toBe(404);
    expect((await get('/v1/sites/docs.example.com')).status).toBe(200);
  });

  it('answers 400 for something that is not a host', async () => {
    expect((await get('/v1/sites/exa_mple.com')).status).toBe(400);
  });
});

describe('GET /v1/sites/{host}/pages', () => {
  // Retention deletes the oldest captures, and the capture after them keeps its mark (phase 0318).
  it('counts versions as the history of the page does when the captures before are deleted', async () => {
    await env.DB.prepare('DELETE FROM captures WHERE id IN (?, ?)').bind(id(1), id(2)).run();
    const row = async () => (await (await get('/v1/sites/example.com/pages')).json()).data.find((p) => p.path === '/');
    const history = async () => (await (await get('/v1/sites/example.com/history?url=' + encodeURIComponent('https://example.com/'))).json());
    expect(await row()).toMatchObject({ captures: 1, versions: 1, lastChangeAt: '2026-11-03T00:00:00.000Z' });
    await seed(12, 'https://example.com/', { at: '2026-11-02T00:00:00.000Z', status: 'failed' });
    expect(await row()).toMatchObject({ captures: 1, versions: 1, lastChangeAt: '2026-11-03T00:00:00.000Z' });
    expect((await history()).versions).toHaveLength(1);
    expect((await (await get('/v1/sites/example.com')).json()).lastChangeAt).toBeNull();
    await seed(13, 'https://example.com/', { at: '2026-11-04T00:00:00.000Z', textChanged: 1 });
    expect(await row()).toMatchObject({ captures: 2, versions: 2, lastChangeAt: '2026-11-04T00:00:00.000Z' });
    expect((await history()).versions).toHaveLength(2);
  });

  it('has one row per URL, in URL order, with captures, versions and the latest capture', async () => {
    const body = await (await get('/v1/sites/example.com/pages')).json();
    expect(body.data.map((p) => p.url)).toEqual([
      'http://example.com/pricing',
      'https://example.com/',
      'https://example.com/blog/a',
      'https://example.com/blog/b',
      'https://example.com/blog/c',
      'https://example.com/slow',
      // the other tenant's /secret is not here
    ].sort());
    const home = body.data.find((p) => p.url === 'https://example.com/');
    expect(home).toMatchObject({
      path: '/',
      captures: 3,
      versions: 2,
      firstCaptureAt: '2026-11-01T00:00:00.000Z',
      lastCaptureAt: '2026-11-03T00:00:00.000Z',
      lastChangeAt: '2026-11-03T00:00:00.000Z',
      state: 'on_record',
    });
    expect(home.last).toMatchObject({ id: id(3), status: 'complete', httpStatus: 200, renderQuality: 'full' });
    expect(home.last.verifyUrl).toMatch(new RegExp(`/v1/verify/${id(3)}$`));
    expect(body.next).toBeNull();
  });

  it('has the title of the latest capture and of each capture of the history, null without one', async () => {
    const pages = (await (await get('/v1/sites/example.com/pages')).json()).data;
    expect(Object.fromEntries(pages.map((p) => [p.path, p.last.title]))).toEqual({ '/pricing': null, '/': 'Example, Inc.', '/blog/a': null, '/blog/b': null, '/blog/c': null, '/slow': null });
    const history = await (await get('/v1/sites/example.com/history?url=' + encodeURIComponent('https://example.com/'))).json();
    expect(history.versions.map((v) => v.captures.map((c) => c.title))).toEqual([['Example, Inc.'], [null, null]]);
  });

  it('withholds the title of a capture that a security check holds back', async () => {
    await env.DB.prepare('UPDATE captures SET quarantined = 1 WHERE id = ?').bind(id(3)).run();
    const pages = (await (await get('/v1/sites/example.com/pages')).json()).data;
    expect(pages.find((p) => p.path === '/').last).toMatchObject({ id: id(3), title: null });
    const history = await (await get('/v1/sites/example.com/history?url=' + encodeURIComponent('https://example.com/'))).json();
    expect(history.versions[0].captures[0]).toMatchObject({ id: id(3), title: null });
  });

  it('says what state each page is in', async () => {
    const body = await (await get('/v1/sites/example.com/pages')).json();
    const state = Object.fromEntries(body.data.map((p) => [p.path, p.state]));
    expect(state).toEqual({
      '/pricing': 'on_record',
      '/': 'on_record',
      '/blog/a': 'error_status',
      '/blog/b': 'failed',
      '/blog/c': 'capturing',
      '/slow': 'partial',
    });
    const pending = body.data.find((p) => p.path === '/blog/c');
    expect(pending).toMatchObject({ captures: 0, versions: 0, lastCaptureAt: null, lastChangeAt: null });
  });

  it('a page without text changes has one version, last changed at its first capture', async () => {
    const body = await (await get('/v1/sites/example.com/pages')).json();
    expect(body.data.find((p) => p.path === '/pricing')).toMatchObject({ versions: 1, lastChangeAt: '2026-11-01T00:00:00.000Z' });
  });

  it('filters by state, attention and changed', async () => {
    const paths = async (q) => (await (await get(`/v1/sites/example.com/pages?${q}`)).json()).data.map((p) => p.path);
    expect(await paths('state=failed')).toEqual(['/blog/b']);
    expect((await paths('state=attention')).sort()).toEqual(['/blog/a', '/blog/b', '/slow']);
    expect(await paths('state=changed')).toEqual(['/']);
    expect((await get('/v1/sites/example.com/pages?state=bogus')).status).toBe(400);
  });

  it('filters by path prefix, over http and https', async () => {
    const body = await (await get('/v1/sites/example.com/pages?prefix=/blog/')).json();
    expect(body.data.map((p) => p.path)).toEqual(['/blog/a', '/blog/b', '/blog/c']);
    expect((await get('/v1/sites/example.com/pages?prefix=blog')).status).toBe(400);
  });

  it('pages with limit and the next cursor', async () => {
    const first = await (await get('/v1/sites/example.com/pages?limit=4')).json();
    expect(first.data.length).toBe(4);
    expect(first.next).toBe(first.data[3].url);
    const second = await (await get(`/v1/sites/example.com/pages?limit=4&after=${encodeURIComponent(first.next)}`)).json();
    expect(second.data.length).toBe(2);
    expect(second.next).toBeNull();
    expect((await get('/v1/sites/example.com/pages?limit=5001')).status).toBe(400);
  });

  it('shows a quarantined page as quarantined', async () => {
    await env.DB.prepare('UPDATE captures SET quarantined = 1 WHERE id = ?').bind(id(4)).run();
    const body = await (await get('/v1/sites/example.com/pages?state=quarantined')).json();
    expect(body.data.map((p) => p.path)).toEqual(['/pricing']);
  });
});

describe('MCP list_sites and list_site_pages', () => {
  function call(name, args) {
    return SELF.fetch('http://localhost/mcp', {
      method: 'POST',
      headers: { Authorization: AUTH, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } }),
    }).then((r) => r.json());
  }

  it('list_sites names each host with its pages', async () => {
    const text = (await call('list_sites', {})).result.content[0].text;
    expect(text).toContain('example.com');
    expect(text).toContain('docs.example.com');
    expect(text).toMatch(/6 pages/);
  });

  it('list_site_pages lists pages with their state and verify link', async () => {
    const text = (await call('list_site_pages', { host: 'example.com', state: 'attention' })).result.content[0].text;
    expect(text).toContain('/blog/a');
    expect(text).toContain('error_status');
    expect(text).not.toContain('/pricing');
  });

  it('list_site_pages says so for an unknown host', async () => {
    const res = await call('list_site_pages', { host: 'nothing.example' });
    expect(res.result.content[0].text.toLowerCase()).toContain('no captures');
  });
});
