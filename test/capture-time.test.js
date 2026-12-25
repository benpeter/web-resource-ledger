// tva
// Phase 0320: a capture has one time. The verification page and the certificate
// give the time WRL finished it (completedAt), and it is the time people quote. The
// dashboard, the page history, the CSV files and the emails gave the time it was
// asked for, up to six minutes earlier, and called that "Captured" too.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createCapture, completeCapture, upsertNotificationPreferences } from '../src/db.js';
import { detectChange } from '../src/change-detection.js';
import { sendChangeEmails } from '../src/change-emails.js';
import { reportChange } from '../src/change-notifications.js';
import { saveWatch } from '../src/change-watches.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { DIFF_VIEW_JS } from '../src/ui/ui-diff.js';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';
import { cleanDb } from './fixtures.js';
import { miniDocument } from './mini-dom.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const id = (n) => 'cap_c0' + String(n).padStart(30, '0');
const PAGE = 'https://example.com/pricing';
// Asked for and made, as in production on 25 December
const FIRST = { requested: '2026-12-20T09:00:00.000Z', made: '2026-12-20T09:01:10.000Z' };
const SECOND = { requested: '2026-12-25T14:18:05.000Z', made: '2026-12-25T14:23:41.000Z' };

async function seed(n, { requested, made }, text, textChanged) {
  await createCapture(env.DB, id(n), PAGE, '1.2.3.4', 'default');
  const artifacts = { html: `captures/${id(n)}/rendered.html`, headers: `captures/${id(n)}/headers.json` };
  await env.BUCKET.put(artifacts.html, `<html><body>${text}</body></html>`);
  await env.BUCKET.put(artifacts.headers, '{}');
  await completeCapture(env.DB, id(n), artifacts, null, 'full', { httpStatus: 200 });
  await env.DB.prepare('UPDATE captures SET created_at = ?, completed_at = ?, text_changed = ?, text_hash = ? WHERE id = ?')
    .bind(requested, made, textChanged, `sha256:${n}`, id(n)).run();
}

const get = async (path) => (await SELF.fetch(`https://worker.test${path}`, { headers: { Authorization: AUTH } })).json();
const history = (query = {}) => get('/v1/sites/example.com/history?' + new URLSearchParams({ url: PAGE, ...query }));

async function mcp(name, args) {
  const res = await SELF.fetch('http://localhost/mcp', {
    method: 'POST',
    headers: { Authorization: AUTH, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  return (await res.json()).result.content[0].text;
}

/** Functions of the dashboard script, run on a document of the test. */
function ui(source, names, scope = {}) {
  const globals = { document: miniDocument(), window: {}, ...scope };
  // eslint-disable-next-line no-new-func
  return new Function(...Object.keys(globals), `${source}\nreturn { ${names.join(', ')} };`)(...Object.values(globals));
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await seed(1, FIRST, 'Team plan $49', null);
  await seed(2, SECOND, 'Team plan $59', 1);
});

describe('the time of a capture in the API', () => {
  it('a page history has both times of each capture', async () => {
    const { versions } = await history();
    expect(versions[0].captures[0]).toMatchObject({ createdAt: SECOND.requested, completedAt: SECOND.made });
  });

  it('a version is first and last seen when WRL captured it', async () => {
    const { versions } = await history();
    expect(versions[0]).toMatchObject({ firstSeenAt: SECOND.made, lastSeenAt: SECOND.made });
    expect(versions[1]).toMatchObject({ firstSeenAt: FIRST.made, lastSeenAt: FIRST.made });
  });

  it('the date question goes by the time of the capture: asked for before a moment and made after it is a later capture', async () => {
    const { at } = await history({ at: '2026-12-25T14:20:00Z' });
    expect(at.before).toMatchObject({ id: id(1), createdAt: FIRST.requested, completedAt: FIRST.made });
    expect(at.after).toMatchObject({ id: id(2), createdAt: SECOND.requested, completedAt: SECOND.made });
    expect((await history({ at: '2026-12-25T14:24:00Z' })).at).toMatchObject({ before: { id: id(2) }, after: null });
  });

  it('the date question takes the nearest captures when an earlier request finished last', async () => {
    await seed(3, { requested: '2026-12-25T14:19:00.000Z', made: '2026-12-25T14:20:30.000Z' }, 'Team plan $59', 0);
    const { at } = await history({ at: '2026-12-25T14:21:00Z' });
    expect(at).toMatchObject({ before: { id: id(3) }, after: { id: id(2) } });
    expect((await history()).versions[0]).toMatchObject({ firstSeenAt: '2026-12-25T14:20:30.000Z', lastSeenAt: SECOND.made });
  });

  it('a site and its pages give the times of their captures', async () => {
    const times = { firstCaptureAt: FIRST.made, lastCaptureAt: SECOND.made, lastChangeAt: SECOND.made };
    expect(await get('/v1/sites/example.com')).toMatchObject(times);
    expect((await get('/v1/sites/example.com/pages')).data[0]).toMatchObject(times);
    expect((await get('/v1/sites')).data[0]).toMatchObject({ lastCaptureAt: SECOND.made });
  });

  it('a change has the time of the capture that shows it, and since and before go by it', async () => {
    const all = await get('/v1/sites/example.com/changes');
    expect(all.changes).toMatchObject([{ captureId: id(2), at: SECOND.made }]);
    expect((await get('/v1/sites/example.com/changes?since=2026-12-25T14:20:00Z')).changes).toHaveLength(1);
    expect((await get('/v1/sites/example.com/changes?before=2026-12-25T14:20:00Z')).changes).toHaveLength(0);
  });

  it('a comparison has both times of its captures', async () => {
    const { base, target } = await get(`/v1/captures/${id(1)}/diff/${id(2)}?include=headers`);
    expect(base).toMatchObject({ createdAt: FIRST.requested, completedAt: FIRST.made });
    expect(target).toMatchObject({ createdAt: SECOND.requested, completedAt: SECOND.made });
  });
});

describe('the time of a capture over MCP', () => {
  it('get_page_history gives the time of each capture', async () => {
    const text = await mcp('get_page_history', { url: PAGE, at: '2026-12-26' });
    expect(text).toContain(`${id(2)} at ${SECOND.made} (version 2)`);
    expect(text).toContain(`  ${SECOND.made}  ${id(2)}`);
    expect(text).not.toContain(SECOND.requested);
  });
});

describe('the time of a capture in the email about a change', () => {
  it('is the time on the verification page', async () => {
    const sent = [];
    const testEnv = { ...env, VERIFICATION_BASE_URL: 'https://api.webresourceledger.com', EMAIL_QUEUE: { async send(message) { sent.push(message); } } };
    await upsertNotificationPreferences(env.DB, 'default', { email: 'owner@example.com', emailVerified: true });
    await saveWatch(env.DB, 'default', 'page', PAGE, { email: 'immediate' }, new Date('2026-12-19T00:00:00.000Z'));
    await detectChange(env, id(2));
    expect(await reportChange(testEnv, id(2))).not.toBeNull();
    await sendChangeEmails(testEnv, new Date(Date.now() + 3_600_000));
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain('New capture: 25 Dec 2026, 14:23 UTC\nCompared with: the capture of 20 Dec 2026, 09:01 UTC');
  });
});

describe('the time of a capture in the dashboard', () => {
  const capture = { id: id(2), url: PAGE, status: 'complete', createdAt: SECOND.requested, completedAt: SECOND.made };

  it('the page history shows it on each row and in the CSV', () => {
    const { sites_captureRow: captureRow, sites_historyCsv: csv } = ui(SITES_JS, ['sites_captureRow', 'sites_historyCsv']);
    expect(captureRow({ ...capture, source: 'request', verifyUrl: 'v' }).textContent).toContain('Dec 25, 2026, 14:23 UTC');
    expect(csv({ versions: [{ number: 1, captures: [{ ...capture, source: 'request', verifyUrl: 'v' }] }] }).split('\n')[1]).toMatch(`${SECOND.made},`);
  });

  it('the answer to the date question shows it for both captures', () => {
    const { sites_renderAt: renderAt } = ui(SITES_JS, ['sites_renderAt']);
    const el = miniDocument().createElement('p');
    renderAt(el, {
      before: { id: id(1), createdAt: FIRST.requested, completedAt: FIRST.made, version: 1, httpStatus: 200 },
      after: { id: id(2), createdAt: SECOND.requested, completedAt: SECOND.made, version: 2, httpStatus: 200 },
      sameText: false,
    }, '2026-12-25', '14:20', { versions: [] });
    expect(el.textContent).toContain('is from Dec 20, 2026, 09:01 UTC, version 1.');
    expect(el.textContent).toContain('before the next capture, from Dec 25, 2026, 14:23 UTC.');
  });

  it('a capture page says when it was captured and when it was requested', () => {
    const { buildMetadataSection: build } = ui(DETAIL_VIEW_JS, ['buildMetadataSection'], {
      cases_captureCases: () => miniDocument().createElement('span'), safeUrl: (url) => url,
    });
    const text = build(capture).textContent;
    expect(text).toMatch(/Captured[^]*14:23[^]*Requested[^]*14:18/);
    expect(text).not.toContain('Created');
    expect(build({ id: id(3), url: PAGE, status: 'pending', createdAt: SECOND.requested }).textContent).not.toContain('Captured');
  });

  it('the list to compare a capture with shows it and orders by it', async () => {
    const quick = { id: id(3), url: PAGE, status: 'complete', createdAt: '2026-12-25T14:19:00.000Z', completedAt: '2026-12-25T14:20:30.000Z' };
    const document = miniDocument();
    const { loadCompareCaptures } = ui(DETAIL_VIEW_JS, ['loadCompareCaptures'], {
      document,
      apiFetch: async () => new Response(JSON.stringify({ data: [quick, capture], pagination: { hasMore: false } })),
    });
    const [box, list, more, status] = ['div', 'ul', 'button', 'p'].map((tag) => document.createElement(tag));
    box.appendChild(list);
    loadCompareCaptures(PAGE, capture.id, capture.completedAt, list, more, status, null);
    await vi.waitFor(() => expect(list.textContent).toContain('14:20'));
    expect(list.textContent).toContain('14:23');
    expect(list.querySelector('.compare-picker-item').href).toBe(`#/diff/${quick.id}/${capture.id}`);
  });

  it('the comparison names its columns by it', () => {
    const { diff_labels: labels } = ui(DIFF_VIEW_JS, ['diff_labels']);
    const slow = { createdAt: '2026-12-25T14:18:05.000Z', completedAt: '2026-12-25T14:23:41.000Z' };
    const quick = { createdAt: '2026-12-25T14:19:00.000Z', completedAt: '2026-12-25T14:20:30.000Z' };
    expect(labels(quick, slow)).toEqual(['Earlier capture', 'Later capture']);
  });
});
