// tva
// Only like is compared with like (phase 0350): a capture is compared with the
// last one in a window of the same size. A capture in a window of 390 x 844
// between two of 1280 x 720 made two versions of a page nobody had edited. A
// capture on which the site refused WRL or showed only a login form is no
// version of the page either.
import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, getSiteSummary } from '../src/db.js';
import { detectChange, backfillTextHashes } from '../src/change-detection.js';
import { reportChange } from '../src/change-notifications.js';
import { saveWatch } from '../src/change-watches.js';
import { handleMcp } from '../src/mcp.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';
import { cleanDb, seedApiKey, TEST_TENANT_KEY } from './fixtures.js';

const TENANT = 'default';
const PAGE = 'https://example.com/';
const DESKTOP = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };
const id = (n) => 'cap_' + String(n).padStart(32, '0');
const at = (n) => new Date(Date.parse('2026-12-20T08:00:00.000Z') + n * 60_000).toISOString();

/** Capture n of the page, made n minutes after 08:00, with the steps the queue consumer runs after it. */
async function capture(n, text, { viewport, status = 200, loginWall = 'none', url = PAGE, detect = true } = {}) {
  await createCapture(env.DB, id(n), url, null, TENANT);
  const html = `captures/${id(n)}/rendered.html`;
  await env.BUCKET.put(html, `<html><body>${text}</body></html>`);
  await completeCapture(env.DB, id(n), { html }, null, 'full', { httpStatus: status, loginWall }, viewport ? { viewport } : null);
  await env.DB.prepare('UPDATE captures SET created_at = ?, completed_at = ? WHERE id = ?').bind(at(n), at(n), id(n)).run();
  if (!detect) return null;
  await detectChange(env, id(n));
  return reportChange(env, id(n));
}

const flags = async () => (await env.DB.prepare('SELECT text_changed FROM captures ORDER BY created_at').all()).results.map((r) => r.text_changed);
const get = async (path) => (await SELF.fetch(`https://worker.test${path}`, { headers: { Authorization: 'Bearer test-api-key-for-vitest' } })).json();
const history = (query = {}) => get('/v1/sites/example.com/history?' + new URLSearchParams({ url: PAGE, ...query }));

async function mcp(name, args) {
  const ctx = createExecutionContext();
  const res = await handleMcp(new Request('https://worker.test/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${TEST_TENANT_KEY}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  }), env, ctx);
  await waitOnExecutionContext(ctx);
  return (await res.json()).result.content[0].text;
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: TENANT, scopes: ['capture', 'read'] });
});

describe('a phone capture between two desktop captures', () => {
  beforeEach(async () => {
    await capture(1, 'Sale 1 / of 2'); // from before WRL recorded the window: 1280 x 720
    await capture(2, 'Sale 1 / of 4', { viewport: PHONE });
    await capture(3, 'Sale 1 / of 2', { viewport: DESKTOP });
    await capture(4, 'Sale 1 / of 4', { viewport: PHONE });
  });

  it('changes nothing: each is compared with the last one of its size', async () => {
    expect(await flags()).toEqual([null, null, 0, 0]);
    const { results } = await env.DB.prepare("SELECT json_extract(change_summary, '$.previousCaptureId') AS prev FROM captures ORDER BY created_at").all();
    expect(results.map((r) => r.prev)).toEqual([null, null, id(1), id(2)]);
  });

  it('is one version in the list of pages, and no change of the site', async () => {
    const pages = await get('/v1/sites/example.com/pages');
    expect(pages.data[0]).toMatchObject({ captures: 4, versions: 1 });
    expect((await getSiteSummary(env.DB, TENANT, 'example.com')).lastChangeAt).toBeNull();
    expect((await get('/v1/sites/example.com/changes')).changes).toEqual([]);
  });

  it('shows in the history which window a version had', async () => {
    const h = await history();
    expect(h.captures).toBe(4);
    expect(h.versions.map((v) => [v.number, v.viewport, v.captures.map((c) => c.id)])).toEqual([
      [1, PHONE, [id(4), id(2)]],
      [1, DESKTOP, [id(3), id(1)]],
    ]);
  });

  it('counts the versions of each size when the page is edited', async () => {
    await capture(5, 'Christmas 1 / of 2', { viewport: DESKTOP });
    await capture(6, 'Christmas 1 / of 4', { viewport: PHONE });
    expect((await get('/v1/sites/example.com/pages')).data[0]).toMatchObject({ captures: 6, versions: 2 });
    const { changes } = await get('/v1/sites/example.com/changes');
    expect(changes.map((c) => [c.captureId, c.previousCaptureId, c.version, c.viewport])).toEqual([
      [id(6), id(4), 2, PHONE],
      [id(5), id(3), 2, DESKTOP],
    ]);
    const h = await history();
    expect(h.versions.map((v) => [v.number, v.viewport.width])).toEqual([[2, 390], [2, 1280], [1, 390], [1, 1280]]);
    expect(h.versions[0].changeFromPrevious).toMatchObject({ baseId: id(4), targetId: id(6) });
    expect(h.versions[1].changeFromPrevious).toMatchObject({ baseId: id(3), targetId: id(5) });
  });

  it('answers "what did it say then" with the last capture, and the next one of its size', async () => {
    const { before, after, sameText } = (await history({ at: '2026-12-20T08:02:30Z' })).at;
    expect([before.id, after.id, sameText]).toEqual([id(2), id(4), true]);
    expect(before.viewport).toEqual(PHONE);
    const desktop = (await history({ at: '2026-12-20T08:01:30Z' })).at;
    expect([desktop.before.id, desktop.after.id, desktop.sameText]).toEqual([id(1), id(3), true]);
    // After the last phone capture there is only one of the other size
    await capture(5, 'Sale 1 / of 2', { viewport: DESKTOP });
    const late = (await history({ at: '2026-12-20T08:04:30Z' })).at;
    expect([late.before.id, late.after.id, late.sameText]).toEqual([id(4), id(5), null]);
  });

  it('is named in the answers of the MCP tools', async () => {
    expect(await mcp('get_page_history', { url: PAGE })).toMatch(/Version 1 \(window 390 x 844\)/);
    await capture(5, 'Christmas 1 / of 4', { viewport: PHONE });
    expect(await mcp('list_site_changes', { host: 'example.com' })).toMatch(/version 2 \(window 390 x 844\)/);
  });
});

describe('captures in two sizes without one on both sides', () => {
  it('says nothing about the text', async () => {
    await capture(1, 'a', { viewport: DESKTOP });
    await capture(3, 'b', { viewport: PHONE });
    const { before, after, sameText } = (await history({ at: '2026-12-20T08:02:00Z' })).at;
    expect([before.id, after.id, sameText]).toEqual([id(1), id(3), null]);
  });
});

describe('a capture without the page', () => {
  it.each([
    ['a refusal', { status: 403 }, 'HTTP 403'],
    ['too many requests', { status: 429 }, 'HTTP 429'],
    ['a login form', { loginWall: 'form' }, 'Login asked for'],
  ])('is no version: %s', async (_, facts, label) => {
    await capture(1, 'Prices from 10 EUR');
    await capture(2, 'Access denied, ray 8f1', facts);
    await capture(3, 'Prices from 10 EUR');
    expect(await flags()).toEqual([null, null, 0]);
    expect((await get('/v1/sites/example.com/pages')).data[0]).toMatchObject({ captures: 3, versions: 1 });
    expect((await get('/v1/sites/example.com/changes')).changes).toEqual([]);
    const h = await history();
    expect(h.captures).toBe(3);
    expect(h.versions).toHaveLength(1);
    expect(h.withoutPage).toMatchObject([{ id: id(2), warnings: [{ label }] }]);
    expect(await mcp('get_page_history', { url: PAGE })).toContain(`1 capture(s) without the page, latest: ${id(2)}`);
  });

  it('starts version 1 with the first capture that shows the page', async () => {
    await capture(1, 'Access denied', { status: 403 });
    await capture(2, 'Prices');
    expect((await get('/v1/sites/example.com/pages')).data[0]).toMatchObject({ captures: 2, versions: 1 });
    expect((await history()).versions).toMatchObject([{ number: 1, captures: [{ id: id(2) }] }]);
  });

  it('still counts a page that is gone, and one behind a login dialog', async () => {
    await capture(1, 'Prices');
    await capture(2, 'Not found', { status: 404 });
    await capture(3, 'Prices and a dialog', { loginWall: 'dialog' });
    expect((await get('/v1/sites/example.com/pages')).data[0].versions).toBe(3);
  });
});

describe('the backfill of old captures', () => {
  it('compares like with like too', async () => {
    await env.KV.delete('backfill:text-hash');
    await capture(1, 'a', { viewport: DESKTOP, detect: false });
    await capture(2, 'b', { viewport: PHONE, detect: false });
    await capture(3, 'denied', { status: 403, detect: false });
    await capture(4, 'a', { viewport: DESKTOP, detect: false });
    await backfillTextHashes(env);
    expect(await flags()).toEqual([null, null, null, 0]);
  });
});

describe('change notifications', () => {
  const watch = () => saveWatch(env.DB, TENANT, 'page', PAGE, { email: 'daily' }, new Date(at(0)));

  it('report no change for another window, a refusal or a login form', async () => {
    await watch();
    expect(await capture(1, 'one two three')).toBeNull();
    expect(await capture(2, 'other words on a phone', { viewport: PHONE })).toBeNull();
    expect(await capture(3, 'log in here', { loginWall: 'form' })).toBeNull();
    expect(await capture(4, 'one two three', { viewport: DESKTOP })).toBeNull();
    expect(await capture(5, 'other words on a phone', { viewport: PHONE })).toBeNull();
  });

  it('report a change in each size against the last report of that size', async () => {
    await watch();
    await capture(1, 'one two three');
    await capture(2, 'phone one two', { viewport: PHONE });
    expect(await capture(3, 'one two four')).toMatchObject({ kind: 'text', previousCaptureId: id(1) });
    expect(await capture(4, 'phone one six', { viewport: PHONE })).toMatchObject({ kind: 'text', previousCaptureId: id(2) });
    expect(await capture(5, 'one two four')).toBeNull();
    expect(await capture(6, 'phone one six', { viewport: PHONE })).toBeNull();
  });
});

describe('dashboard', () => {
  const sites = (name) => new Function(`${SITES_JS}\nreturn ${name};`)();
  const version = (number, viewport, n) => ({ number, viewport, textHash: 'sha256:t', captures: [{ id: id(n), completedAt: at(n), source: 'request', httpStatus: 200, renderQuality: 'full', bundleHash: 'sha256:b', verifyUrl: 'v' }] });
  const both = {
    url: PAGE, captures: 4, attempts: [],
    versions: [version(2, DESKTOP, 4), version(1, PHONE, 3), version(1, DESKTOP, 1)],
    withoutPage: [{ id: id(2), completedAt: at(2), source: 'schedule', httpStatus: 403, renderQuality: 'full', bundleHash: 'sha256:c', verifyUrl: 'v2', viewport: DESKTOP, warnings: [{ code: 'http_error', label: 'HTTP 403' }] }],
  };

  it('names the window where it is not the usual one', () => {
    const label = sites('sites_versionLabel');
    expect(label(both.versions[0])).toBe('Version 2');
    expect(label(both.versions[1])).toBe('Version 1 \u00b7 window 390 x 844');
    const item = { url: PAGE, path: '/', at: at(3), captureId: id(3), version: 2, previousCaptureId: id(1), httpStatus: 200 };
    expect(sites('sites_changeItem')({ ...item, viewport: PHONE }, 'example.com').version).toBe('version 2 (window 390 x 844)');
    expect(sites('sites_changeItem')({ ...item, viewport: DESKTOP }, 'example.com').version).toBe('version 2');
  });

  it('counts the versions of each size', () => {
    const counts = sites('sites_historyCounts');
    expect(counts(both)).toBe('4 captures \u00b7 2 versions \u00b7 1 version in a window of 390 x 844');
    expect(counts({ captures: 1, versions: [version(1, DESKTOP, 1)] })).toBe('1 capture \u00b7 1 version');
    expect(counts({ captures: 2, versions: [] })).toBe('2 captures \u00b7 0 versions');
  });

  it('has the window and the captures without the page in the CSV', () => {
    const rows = sites('sites_historyCsv')(both).split('\n');
    expect(rows[0]).toBe('captured_at,capture_id,url,version,source,text_hash,bundle_hash,http_status,render_quality,verify_url,window,title');
    expect(rows[2]).toBe(`${at(2)},${id(2)},${PAGE},,schedule,,sha256:c,403,full,v2,1280 x 720,`);
    expect(rows[3]).toBe(`${at(3)},${id(3)},${PAGE},1,request,sha256:t,sha256:b,200,full,v,390 x 844,`);
  });

  it('offers them to compare a capture with, newest first', () => {
    const list = new Function(`${DETAIL_VIEW_JS}\nreturn detail_compareCaptures;`)()(both);
    expect(list.map((c) => c.id)).toEqual([id(4), id(3), id(2), id(1)]);
    expect(list[1].viewport).toEqual(PHONE);
  });
});
