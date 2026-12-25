// tva
// An owner deletes a capture (phase 0355): what goes, what stays, and what a
// link to it answers afterwards. Requests go through the real Worker with
// miniflare's D1 and R2. The signed list of a crawl is in crawl-manifest.test.js.
import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import worker from '../src/index.js';
import { completeCapture, computePeriod, createCapture } from '../src/db.js';
import { detectChange } from '../src/change-detection.js';
import { reportChange } from '../src/change-notifications.js';
import { saveWatch } from '../src/change-watches.js';
import { purgeExpiredCaptures } from '../src/retention.js';
import { TEST_TENANT_KEY, TEST_TENANT_KEY_B, cleanDb, createTestSession, seedApiKey, seedCapture, seedUsageCounter } from './fixtures.js';
import { fetchMock } from './fetch-mock.js';

const TENANT = 'gh-1001';
const READ_KEY = 'wrl_live_' + 'r'.repeat(43);
const ORIGIN = 'https://api.webresourceledger.com';
const PAGE = 'https://shop.example.com/team/anna-schmidt';
const cap = (n) => 'cap_' + String(n).padStart(32, '0');
const hash = (n) => 'sha256:' + String(n).padStart(64, '0');
const at = (hour) => `2026-12-24T${String(hour).padStart(2, '0')}:00:00.000Z`;
const waczKey = (n) => `captures/${hash(900 + n)}.wacz`;

function call(method, path, { key = TEST_TENANT_KEY, headers = {}, body } = {}) {
  return SELF.fetch(ORIGIN + path, {
    method,
    headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
/** Deletes a capture and waits for what goes on after the answer. */
async function remove(n, { key = TEST_TENANT_KEY, headers = {}, vars = {} } = {}) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`${ORIGIN}/v1/captures/${cap(n)}`, {
    method: 'DELETE', headers: { Host: 'api.webresourceledger.com', ...(key ? { Authorization: `Bearer ${key}` } : {}), ...headers },
  }), { ...env, ...vars }, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}
const count = async (sql, ...args) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).bind(...args).first()).n;
const stored = async (n) => (await env.BUCKET.list({ prefix: `captures/${cap(n)}/` })).objects.length + ((await env.BUCKET.head(waczKey(n))) ? 1 : 0);

/** A capture of a page with its files, compared with the one before it, as the queue leaves it. */
async function capture(n, words, { url = PAGE, tenantId = TENANT, render = { httpStatus: 200 }, viewport } = {}) {
  const id = cap(n);
  await createCapture(env.DB, id, url, '1.2.3.4', tenantId);
  const artifacts = { screenshot: `captures/${id}/screenshot.png`, html: `captures/${id}/rendered.html`, text: `captures/${id}/text.txt`, headers: `captures/${id}/headers.json` };
  await env.BUCKET.put(artifacts.screenshot, 'png');
  await env.BUCKET.put(artifacts.html, `<html><body>${words}</body></html>`);
  await env.BUCKET.put(artifacts.text, words);
  await env.BUCKET.put(artifacts.headers, '{}');
  await env.BUCKET.put(waczKey(n), 'wacz');
  await completeCapture(env.DB, id, artifacts, { key: waczKey(n), bundleHash: hash(n), size: 4, timestampStatus: 'present' }, 'full', render, viewport ? { viewport } : null);
  await env.DB.prepare('UPDATE captures SET created_at = ?, completed_at = ? WHERE id = ?').bind(at(n), at(n), id).run();
  await detectChange(env, id);
  return id;
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: TENANT });
  await seedApiKey(env.DB, READ_KEY, { tenantId: TENANT, scopes: ['read'] });
  await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: 'gh-2002' });
});

describe('DELETE /v1/captures/{id}', () => {
  it('takes the capture, its files, its words and its place in the list away', async () => {
    await capture(1, 'Anna Schmidt, sales');
    await capture(2, 'Our prices', { url: 'https://shop.example.com/pricing' });
    expect(await stored(1)).toBe(5);

    const res = await remove(1);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');

    expect(await stored(1)).toBe(0);
    expect(await stored(2)).toBe(5);
    expect(await count('captures WHERE id = ?', cap(1))).toBe(0);
    expect(await count('search_texts')).toBe(1);
    const list = await (await call('GET', '/v1/captures')).json();
    expect(list.data.map((c) => c.id)).toEqual([cap(2)]);
    expect((await (await call('GET', '/v1/captures?q=schmidt')).json()).data).toEqual([]);
  });

  it('keeps the ID, the times and the hashes, and not the address', async () => {
    await capture(1, 'Anna Schmidt, sales');
    await remove(1);
    const kept = await env.DB.prepare('SELECT * FROM deleted_captures').all();
    expect(kept.results).toEqual([{
      id: cap(1), tenant_id: TENANT, crawl_id: null, completed_at: at(1), bundle_hash: hash(1), wacz_sha256: hash(901), deleted_at: expect.stringMatching(/^20\d\d-/),
    }]);
    expect(JSON.stringify(kept.results)).not.toContain('schmidt');
  });

  it('takes the files of an attempt before the last one away too', async () => {
    await capture(1, 'Text');
    await env.BUCKET.put(`captures/${cap(1)}/screenshot-before.png`, 'left from the first attempt');
    await remove(1);
    expect(await stored(1)).toBe(0);
  });

  it('leaves a signed file that another capture has too', async () => {
    await capture(1, 'Same');
    await capture(2, 'Same', { url: 'https://shop.example.com/pricing' });
    await env.DB.prepare("UPDATE captures SET wacz = json_set(wacz, '$.key', ?) WHERE id = ?").bind(waczKey(1), cap(2)).run();
    await remove(1);
    expect(await env.BUCKET.head(waczKey(1))).not.toBeNull();
  });

  it('leaves the cases of the capture, whose other items keep their numbers', async () => {
    await capture(1, 'One');
    await capture(2, 'Two', { url: 'https://shop.example.com/pricing' });
    const { id } = await (await call('POST', '/v1/cases', { body: { name: 'Northwind' } })).json();
    await call('POST', `/v1/cases/${id}/captures`, { body: { captureIds: [cap(1)], note: 'Anna Schmidt again' } });
    await call('POST', `/v1/cases/${id}/captures`, { body: { captureIds: [cap(2)] } });
    await env.DB.prepare('UPDATE cases SET updated_at = ?').bind(at(3)).run();

    await remove(1);
    const record = await (await call('GET', `/v1/cases/${id}`)).json();
    expect(record.captures.map((c) => [c.itemNo, c.id])).toEqual([[2, cap(2)]]);
    expect(record.counts).toMatchObject({ captures: 1, complete: 1 });
    expect(record.updatedAt > at(3)).toBe(true);
    expect(JSON.stringify(record)).not.toContain('Anna');
  });

  it('does not change what the month has used', async () => {
    await capture(1, 'Text');
    await seedUsageCounter(env.DB, { tenantId: TENANT, period: computePeriod(), captureCount: 7, storageBytes: 4711, apiCallCount: 3, eidasCaptureCount: 2 });
    await remove(1);
    const usage = await env.DB.prepare('SELECT capture_count, storage_bytes, eidas_capture_count FROM usage_counters WHERE tenant_id = ?').bind(TENANT).first();
    expect(usage).toEqual({ capture_count: 7, storage_bytes: 4711, eidas_capture_count: 2 });
  });

  it('deletes a failed capture, which has no hash', async () => {
    await seedCapture(env.DB, cap(1), { tenantId: TENANT, status: 'failed', url: PAGE, failedAt: at(1), error: 'Refused' });
    expect((await remove(1)).status).toBe(204);
    const res = await call('GET', `/v1/captures/${cap(1)}/status`);
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ id: cap(1), completedAt: null, bundleHash: null, waczSha256: null });
  });

  it('works for a signed-in person', async () => {
    await capture(1, 'Text');
    const { cookie } = await createTestSession(env.DB, env, { githubId: 1001, tenantId: TENANT });
    expect((await remove(1, { key: null, headers: { Cookie: cookie } })).status).toBe(204);
  });
});

describe('who can delete a capture', () => {
  it('is not another account, which gets the answer for an unknown capture', async () => {
    await capture(1, 'Text');
    const res = await remove(1, { key: TEST_TENANT_KEY_B });
    expect(res.status).toBe(404);
    expect((await res.json()).detail).toBe('Capture not found');
    expect(await stored(1)).toBe(5);

    await remove(1);
    expect((await remove(1, { key: TEST_TENANT_KEY_B })).status).toBe(404);
    expect((await call('GET', `/v1/captures/${cap(1)}`, { key: TEST_TENANT_KEY_B })).status).toBe(404);
    expect((await remove(1)).status).toBe(410);
  });

  it('is not a key that only reads, and nobody without a key', async () => {
    await capture(1, 'Text');
    expect((await remove(1, { key: READ_KEY })).status).toBe(403);
    expect((await remove(1, { key: null })).status).toBe(401);
    expect(await stored(1)).toBe(5);
  });
});

describe('a capture that can not be deleted', () => {
  it('is one that is running', async () => {
    await createCapture(env.DB, cap(1), PAGE, '1.2.3.4', TENANT);
    const res = await remove(1);
    expect(res.status).toBe(409);
    expect((await res.json()).detail).toBe('This capture is still running. Delete it when it has finished.');
    expect(await count('captures')).toBe(1);
  });

  it('is one that a security check closed: its record has to stay', async () => {
    await capture(1, 'Text');
    await env.DB.prepare("UPDATE captures SET quarantined = 1, quarantine_reason = 'MALWARE', quarantined_at = ? WHERE id = ?").bind(at(2), cap(1)).run();
    const res = await remove(1);
    expect(res.status).toBe(409);
    expect((await res.json()).detail).toBe("A security check closed this capture, so you can't delete it yourself. WRL deletes it 90 days after the check. Questions: hello@webresourceledger.com.");
    expect(await stored(1)).toBe(5);
    expect(await count('deleted_captures')).toBe(0);
  });
});

describe('a link to a deleted capture', () => {
  const GONE = {
    type: 'about:blank', status: 410, title: 'Gone', detail: 'The owner of this capture deleted it on 2026-12-25.',
    id: cap(1), completedAt: at(1), deletedAt: '2026-12-25T10:00:00.000Z', bundleHash: hash(1), waczSha256: hash(901),
  };

  beforeEach(async () => {
    await capture(1, 'Anna Schmidt, sales');
    await remove(1);
    await env.DB.prepare("UPDATE deleted_captures SET deleted_at = '2026-12-25T10:00:00.000Z'").run();
  });

  it('says so with HTTP 410, at every address the capture had', async () => {
    const paths = ['', '/status', '/certificate', ...['screenshot', 'html', 'text', 'headers', 'wacz'].map((name) => `/artifacts/${name}`)].map((end) => `/v1/captures/${cap(1)}${end}`);
    for (const path of [...paths, `/v1/verify/${cap(1)}`]) {
      const res = await call('GET', path, { key: null });
      expect([path, res.status]).toEqual([path, 410]);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual(GONE);
    }
    expect((await call('HEAD', `/v1/verify/${cap(1)}`, { key: null })).status).toBe(410);
    // The owner gets the same, also when a comparison needs the capture
    expect(await (await call('GET', `/v1/captures/${cap(1)}`)).json()).toEqual(GONE);
    await capture(2, 'Anna Schmidt, service');
    expect((await call('GET', `/v1/captures/${cap(1)}/diff/${cap(2)}`)).status).toBe(410);
    expect((await call('GET', `/v1/captures/${cap(2)}/diff/${cap(1)}`)).status).toBe(410);
  });

  it('is a page for people, which has what stays and not the address', async () => {
    const res = await call('GET', `/v1/verify/${cap(1)}`, { key: null, headers: { Accept: 'text/html' } });
    expect(res.status).toBe(410);
    expect(res.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    const html = await res.text();
    expect(html).toContain('<h1>This capture was deleted</h1>');
    expect(html).toContain('Its owner deleted it on 25 Dec 2026, 10:00 UTC.');
    for (const kept of [cap(1), '24 Dec 2026, 01:00 UTC', hash(1), hash(901)]) expect(html).toContain(kept);
    expect(html).toContain('noindex');
    expect(html).not.toMatch(/shop\.example\.com|schmidt|<script/i);
  });

  it('is different from a link to a capture that never was', async () => {
    expect((await call('GET', `/v1/verify/${cap(77)}`, { key: null })).status).toBe(404);
  });
});

describe('the history of the page', () => {
  const summary = async (n) => {
    const row = await env.DB.prepare('SELECT text_changed, change_summary FROM captures WHERE id = ?').bind(cap(n)).first();
    return [row.text_changed, JSON.parse(row.change_summary)?.previousCaptureId ?? null];
  };

  it('compares the next capture with the one before the deleted one', async () => {
    await capture(1, 'Price 49');
    await capture(2, 'Price 59');
    await capture(3, 'Price 59');
    expect(await summary(3)).toEqual([0, cap(2)]);
    await remove(2);
    expect(await summary(3)).toEqual([1, cap(1)]);
  });

  it('starts with the next capture when the first one is deleted', async () => {
    await capture(1, 'Price 49');
    await capture(2, 'Price 59');
    await remove(1);
    expect(await summary(2)).toEqual([null, null]);
  });

  it.each([
    ['a block page', { render: { httpStatus: 403 } }],
    ['a login form', { render: { httpStatus: 200, loginWall: 'form' } }],
    ['a window of another size', { viewport: { width: 390, height: 844 } }],
  ])('passes over a capture of %s to the one that was compared with the deleted one', async (_, other) => {
    await capture(1, 'Price 49');
    await capture(2, 'Price 59');
    await capture(3, 'Something else', other);
    await capture(4, 'Price 59');
    expect(await summary(4)).toEqual([0, cap(2)]);
    await remove(2);
    expect(await summary(4)).toEqual([1, cap(1)]);
    expect(await summary(3)).toEqual([null, null]);
  });

  it('stays as it is when a capture without the page is deleted', async () => {
    await capture(1, 'Price 49');
    await capture(2, 'Access denied', { render: { httpStatus: 403 } });
    await capture(3, 'Price 59');
    // Without its files a second comparison would come to another result
    await env.BUCKET.delete(`captures/${cap(3)}/text.txt`);
    await env.BUCKET.delete(`captures/${cap(3)}/rendered.html`);
    await remove(2);
    expect(await summary(3)).toEqual([1, cap(1)]);
  });

  it('forgets the words of the deleted capture in the changes that were reported', async () => {
    await capture(1, 'The team is Peter');
    await saveWatch(env.DB, TENANT, 'page', PAGE, { email: 'daily' }, new Date(at(1)));
    await capture(2, 'The team is Schmidt');
    await reportChange(env, cap(2));
    await capture(3, 'The team is Meier');
    await reportChange(env, cap(3));
    const events = async () => (await env.DB.prepare('SELECT capture_id, before_text, after_text, places FROM change_events ORDER BY created_at, rowid').all()).results;
    expect(JSON.stringify(await events()).match(/Schmidt/g)).toHaveLength(4);

    await remove(2);
    expect(await events()).toEqual([{ capture_id: cap(3), before_text: null, after_text: expect.stringContaining('Meier'), places: null }]);
  });
});

describe('the words of the deleted capture in the comparison of a later one (phase 0360)', () => {
  const words = async (n) => (await env.DB.prepare('SELECT changed_places FROM captures WHERE id = ?').bind(cap(n)).first()).changed_places;
  const viewport = (n, width) => env.DB.prepare('UPDATE captures SET capture_settings = ? WHERE id = ?').bind(JSON.stringify({ viewport: { width, height: 844 } }), cap(n)).run();

  it('go with it, also when a capture in another window is in between', async () => {
    await capture(1, 'The team is Schmidt');
    await capture(2, 'The team is Schmidt');
    await viewport(2, 390);
    await capture(3, 'The team is Meier');
    expect(await words(3)).toContain('Schmidt');
    await remove(1);
    expect(await words(3)).toBeNull();
  });

  it('go with it when WRL deletes it after its time', async () => {
    await capture(1, 'The team is Schmidt');
    await capture(2, 'The team is Meier');
    expect(await words(2)).toContain('Schmidt');
    await purgeExpiredCaptures({ ...env, CAPTURE_RETENTION_DAYS: '30' }, new Date(Date.parse(at(1)) + 30 * 24 * 60 * 60 * 1000 + 1));
    expect(await count('captures WHERE id = ?', cap(1))).toBe(0);
    expect(await words(2)).toBeNull();
  });
});

describe('the cached verification page and the log', () => {
  const PURGE = '/client/v4/zones/zone-1/purge_cache';
  const LOGS = 'https://logs.test/';
  let logs;
  let purged;

  /** Deletes capture 1 with a zone to purge. */
  function removeWith(purgeStatus) {
    logs = [];
    purged = [];
    fetchMock.activate();
    fetchMock.disableNetConnect();
    fetchMock.get('https://api.cloudflare.com').intercept({ path: PURGE, method: 'POST' })
      .reply(purgeStatus, ({ body }) => { purged.push(JSON.parse(body)); return JSON.stringify({ success: purgeStatus === 200, errors: [] }); });
    fetchMock.get('https://logs.test').intercept({ path: '/', method: 'POST' }).reply(200, ({ body }) => { logs.push(body); return '{}'; }).persist();
    return remove(1, { vars: { CLOUDFLARE_ZONE_ID: 'zone-1', CLOUDFLARE_CACHE_PURGE_TOKEN: 't', CORALOGIX_ENDPOINT: LOGS, CORALOGIX_SEND_KEY: 'k' } });
  }
  afterEach(() => fetchMock.deactivate());

  it('takes the page out of the cache in all places', async () => {
    await capture(1, 'Text');
    expect((await removeWith(200)).status).toBe(204);
    const page = `https://verify.webresourceledger.com/v1/verify/${cap(1)}`;
    expect(purged).toEqual([{ files: [`${page}?_fmt=json`, `${page}?_fmt=html`] }]);
    const line = logs.find((body) => body.includes('capture.deleted'));
    expect(line).toContain(cap(1));
    expect(logs.join('')).not.toContain('shop.example.com');
  });

  it('deletes the capture also when the cache does not answer, and logs that', async () => {
    await capture(1, 'Text');
    expect((await removeWith(500)).status).toBe(204);
    expect(await stored(1)).toBe(0);
    expect(logs.join('')).toContain('capture.purge_fail');
  });
});
