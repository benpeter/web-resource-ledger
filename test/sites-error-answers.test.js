// tva
// Sites PR 47 (UX re-review finding 4): a capture of an error answer (HTTP
// 429 from Wikipedia) became "Version 2", was listed in Recent changes like an
// edit and answered "what did this page say on Nov 28" without a word that it
// is an error page. The views now say so. Since phase 0350 a refusal such as 429
// is no version (test/same-window.test.js), so these tests use 404.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture } from '../src/db.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const id = (n) => 'cap_eee' + String(n).padStart(29, '0');
const URL_ = 'https://example.com/wiki';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

async function seed(n, at, httpStatus, textChanged) {
  await createCapture(env.DB, id(n), URL_, '1.2.3.4', 'default');
  await completeCapture(env.DB, id(n), { html: `captures/${id(n)}/rendered.html` }, null, 'full', { httpStatus });
  await env.DB.prepare('UPDATE captures SET created_at = ?, completed_at = ?, text_changed = ? WHERE id = ?').bind(at, at, textChanged, id(n)).run();
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await seed(1, '2026-11-20T06:00:00.000Z', 200, null);
  await seed(2, '2026-11-27T17:21:00.000Z', 404, 1);
});

describe('changes: HTTP status', () => {
  it('gives each change the HTTP status of its capture', async () => {
    const res = await SELF.fetch('https://worker.test/v1/sites/example.com/changes', { headers: { Authorization: AUTH } });
    const body = await res.json();
    expect(body.changes.map((c) => [c.captureId, c.httpStatus])).toEqual([[id(2), 404]]);
  });

  // Docs re-review (2026-11-29): an agent reading list_site_changes could not
  // tell a site that answered 404 from an edited page.
  it('MCP list_site_changes names the HTTP status of an error answer', async () => {
    const res = await SELF.fetch('http://localhost/mcp', {
      method: 'POST',
      headers: { Authorization: AUTH, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_site_changes', arguments: { host: 'example.com' } } }),
    }).then((r) => r.json());
    expect(res.result.content[0].text).toContain('version 2  HTTP 404  ' + id(2));
  });
});

// Final pass on staging (2026-11-29, P2-2): the date answer's captures had
// no HTTP status, and MCP get_page_history named a 404 capture like a page.
describe('history at a date: HTTP status', () => {
  it('gives the captures around the date their HTTP status', async () => {
    const res = await SELF.fetch('https://worker.test/v1/sites/example.com/history?url=' + encodeURIComponent(URL_) + '&at=2026-11-28', { headers: { Authorization: AUTH } });
    const body = await res.json();
    expect(body.at.before).toMatchObject({ id: id(2), httpStatus: 404 });
    expect(body.at.after).toBeNull();
  });

  it('MCP get_page_history names an error answer', async () => {
    const res = await SELF.fetch('http://localhost/mcp', {
      method: 'POST',
      headers: { Authorization: AUTH, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_page_history', arguments: { url: URL_, at: '2026-11-28' } } }),
    }).then((r) => r.json());
    expect(res.result.content[0].text).toContain(`${id(2)} at 2026-11-27T17:21:00.000Z (version 2, error answer HTTP 404)`);
  });
});

describe('dashboard: error answers', () => {
  const h = {
    url: URL_,
    versions: [
      { number: 2, captures: [{ id: 'cap_2', completedAt: '2026-11-27T17:21:00.000Z', httpStatus: 404 }] },
      { number: 1, captures: [{ id: 'cap_1', completedAt: '2026-11-20T06:00:00.000Z', httpStatus: 200 }] },
    ],
  };

  it('names a version of error answers in its heading', () => {
    const label = evalFromSource(SITES_JS, 'sites_versionLabel');
    expect(label(h.versions[0])).toBe('Version 2 \u00b7 error answer (HTTP 404)');
    expect(label(h.versions[1])).toBe('Version 1');
  });

  it('finds the status of a capture and the last capture before it with a page', () => {
    const status = evalFromSource(SITES_JS, 'sites_captureStatus');
    const lastGood = evalFromSource(SITES_JS, 'sites_lastPageBefore');
    expect(status(h, 'cap_2')).toBe(404);
    expect(lastGood(h, '2026-11-27T17:21:00.000Z').id).toBe('cap_1');
    expect(lastGood(h, '2026-11-20T06:00:00.000Z')).toBe(null);
  });

  it('says so in the date answer and in Recent changes', () => {
    expect(SITES_JS).toContain('It shows an error answer of the site (HTTP ');
    const changeItem = evalFromSource(SITES_JS, 'sites_changeItem');
    expect(changeItem({ url: URL_, path: '/wiki', at: 'x', captureId: 'cap_2', version: 2, previousCaptureId: 'cap_1', httpStatus: 404 }, 'example.com').status).toBe('HTTP 404');
    expect(changeItem({ url: URL_, path: '/wiki', at: 'x', captureId: 'cap_2', version: 2, previousCaptureId: 'cap_1', httpStatus: 200 }, 'example.com').status).toBe('');
  });

  it('adds http_status and render_quality to the history CSV', () => {
    const csv = evalFromSource(SITES_JS, 'sites_historyCsv')({
      url: URL_,
      versions: [{ number: 1, textHash: 'sha256:t', captures: [{ id: 'cap_1', completedAt: 't', source: 'check', bundleHash: 'sha256:b', httpStatus: 404, renderQuality: 'full', verifyUrl: 'v' }] }],
    });
    expect(csv.split('\n')).toEqual([
      'captured_at,capture_id,url,version,source,text_hash,bundle_hash,http_status,render_quality,verify_url,window,title',
      `t,cap_1,${URL_},1,check,sha256:t,sha256:b,404,full,v,1280 x 720,`,
    ]);
  });
});
