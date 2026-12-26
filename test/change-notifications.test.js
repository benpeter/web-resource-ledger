// tva
// Change notifications (phase 0310): which captures count as a change, what
// they are compared with, which setting applies, the routes for the settings
// and the webhook event capture.changed.
//
// version() stores a capture as the pipeline does and runs the two steps the
// queue consumer runs after it: detectChange, then reportChange.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createCapture, completeCapture, deleteTenantRows, upsertNotificationPreferences } from '../src/db.js';
import { detectChange } from '../src/change-detection.js';
import { reportChange } from '../src/change-notifications.js';
import { saveWatch, MAX_WATCHES } from '../src/change-watches.js';
import { purgeChangeEvents, runRetentionJobs } from '../src/retention.js';
import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from '../src/webhook-signing.js';
import { handleWebhookMessage } from '../src/webhook-dispatch.js';
import { seedApiKey, seedSchedule, seedWebhook, cleanDb, TEST_TENANT_KEY, TEST_TENANT_KEY_B, TEST_SCHEDULE_ID } from './fixtures.js';

const PAGE = 'https://example.com/pricing';
const HOOK = 'whk_' + 'a'.repeat(32);
const T0 = Date.parse('2026-12-26T08:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const capId = (n) => 'cap_' + String(n).padStart(32, '0');
const at = (hour) => new Date(T0 + hour * HOUR).toISOString();
const words = (n, word = 'w') => Array.from({ length: n }, (_, i) => `${word}${i}`).join(' ');

let sent;
let testEnv;

/** Capture n of the page, taken n hours after T0. Returns what reportChange found. */
async function version(n, body, {
  status = 200, url = PAGE, quality = 'full', render = {}, scheduleId = null, tenantId = 'default', head = '', file = null,
} = {}) {
  const id = capId(n);
  await createCapture(env.DB, id, url, '1.2.3.4', tenantId, scheduleId);
  await env.DB.prepare('UPDATE captures SET created_at = ? WHERE id = ?').bind(at(n), id).run();
  const prefix = `captures/${id}`;
  const artifacts = { headers: `${prefix}/headers.json`, [file ? 'resource' : 'html']: `${prefix}/${file ? 'resource' : 'rendered.html'}` };
  await env.BUCKET.put(artifacts.headers, JSON.stringify({ status, headers: { date: at(n) } }));
  await env.BUCKET.put(artifacts.resource ?? artifacts.html, file ?? `<html><head>${head}</head><body>${body}</body></html>`);
  await completeCapture(env.DB, id, artifacts, null, quality, { httpStatus: status, ...render });
  await detectChange(env, id);
  return reportChange(testEnv, id);
}

const watch = (scope, target, fields = {}, hour = 0.5) => saveWatch(env.DB, 'default', scope, target, fields, new Date(T0 + hour * HOUR));
const watchPage = (fields, hour) => watch('page', PAGE, fields, hour);
const hook = (events = ['capture.changed'], extra = {}) => seedWebhook(env.DB, HOOK, { events, ...extra });
const events = async () => (await env.DB.prepare('SELECT * FROM change_events ORDER BY created_at, rowid').all()).results;
const payloads = () => sent.map((m) => JSON.parse(m.payload));

beforeEach(async () => {
  sent = [];
  testEnv = { ...env, WEBHOOK_QUEUE: { async send(message) { sent.push(message); } } };
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default', scopes: ['capture', 'read'] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('what counts as a change', () => {
  it('writes and sends nothing without a setting and without a webhook for the event', async () => {
    await hook(['capture.complete']);
    await version(1, 'Team plan $49');
    expect(await version(2, 'Team plan $59')).toBeNull();
    expect(await events()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('reports another text with the words and the place that differ', async () => {
    await watchPage();
    expect(await version(1, 'Plans Team plan $49 per month, billed yearly')).toBeNull();
    await version(2, 'Plans Team plan $59 per month, billed yearly');
    expect(await events()).toMatchObject([{
      capture_id: capId(2), previous_capture_id: capId(1), crawl_id: null, url: PAGE, kind: 'text',
      added_words: 1, removed_words: 1, http_status: 200, previous_status: 200,
      before_text: 'Plans Team plan $49 per month, billed yearly',
      after_text: 'Plans Team plan $59 per month, billed yearly',
    }]);
  });

  it('does not count other scripts, headers and attributes with the same text', async () => {
    await watchPage();
    await version(1, '<p class="a">Team plan $49</p>', { head: '<script>build = 1</script>' });
    expect(await version(2, '<p class="b">Team plan $49</p>', { head: '<script>build = 2</script>' })).toBeNull();
    expect(await events()).toEqual([]);
  });

  it('adds up small steps until they reach minWords', async () => {
    await watchPage({ minWords: 5 });
    await version(1, words(40));
    expect(await version(2, `${words(40)} ${words(4, 'new')}`)).toBeNull();
    await version(3, `${words(40)} ${words(8, 'new')}`);
    expect(await events()).toMatchObject([{ capture_id: capId(3), previous_capture_id: capId(1), added_words: 8, removed_words: 0 }]);
  });

  it('counts the larger of added and removed words', async () => {
    await watchPage({ minWords: 5 });
    await version(1, words(40));
    await version(2, words(35));
    expect(await events()).toMatchObject([{ added_words: 0, removed_words: 5 }]);
  });

  it('does not report a page that goes back to the version reported last', async () => {
    await watchPage({ minWords: 5 });
    await version(1, words(40));
    await version(2, `${words(40)} ${words(6, 'new')}`);
    await version(3, `${words(40)} ${words(4, 'new')}`);
    expect(await version(4, `${words(40)} ${words(6, 'new')}`)).toBeNull();
    expect((await events()).map((e) => e.capture_id)).toEqual([capId(2)]);
  });

  it('ignores numbers if asked, and shows the real ones when another word changes', async () => {
    await version(1, 'It is 12:01 and 1,204 people wait');
    await watchPage({ ignoreNumbers: true }, 1.5);
    await watch('page', 'https://example.com/clock', {}, 0);
    expect(await version(2, 'It is 12:02 and 999 people wait')).toBeNull();
    await version(3, 'It is 12:03 and 998 people left');
    expect(await events()).toMatchObject([{
      added_words: 1, removed_words: 1,
      before_text: 'It is 12:01 and 1,204 people wait', after_text: 'It is 12:03 and 998 people left',
    }]);

    await version(4, 'It is 12:01', { url: 'https://example.com/clock' });
    await version(5, 'It is 12:02', { url: 'https://example.com/clock' });
    expect((await events()).map((e) => e.capture_id)).toEqual([capId(3), capId(5)]);
  });

  it('leaves out the elements that match ignoreSelectors', async () => {
    await watchPage({ ignoreSelectors: ['.clock', '#ad > p'] });
    await version(1, '<h1>News</h1><b class="clock">noon</b><div id="ad"><p>Buy one</p></div>');
    expect(await version(2, '<h1>News</h1><b class="clock">midnight</b><div id="ad"><p>Buy two</p></div>')).toBeNull();
    await version(3, '<h1>Old news</h1><b class="clock">noon</b><div id="ad"><p>Buy one</p></div>');
    expect(await events()).toMatchObject([{ capture_id: capId(3), before_text: 'News', after_text: 'Old news' }]);
  });

  it('does not compare a partial capture, and compares the next full one', async () => {
    await watchPage();
    await version(1, 'one two three');
    expect(await version(2, 'one', { quality: 'partial' })).toBeNull();
    expect(await version(3, 'one two three')).toBeNull();
    await version(4, 'one two three four');
    expect(await events()).toMatchObject([{ capture_id: capId(4), previous_capture_id: capId(1) }]);
  });

  it('compares a capture that is partial only because the picture has a blank part', async () => {
    const blank = { quality: 'partial', render: { timedOut: false, subresourceLimitReached: false, sizeLimitReached: false, screenshotBlank: [{ from: 752, to: 6361 }] } };
    await watchPage();
    await hook();
    await version(1, 'one two three', blank);
    expect(await version(2, 'one two four', blank)).toMatchObject({ kind: 'text', previousCaptureId: capId(1) });
    expect(await events()).toMatchObject([{ capture_id: capId(2), previous_capture_id: capId(1), added_words: 1, removed_words: 1 }]);
    expect(payloads()).toHaveLength(1);
    // Here the page also ran out of time, so its text may be cut off
    expect(await version(3, 'one', { ...blank, render: { ...blank.render, timedOut: true } })).toBeNull();
  });

  it('does not report the first capture of a page', async () => {
    await watchPage();
    await hook();
    expect(await version(1, 'Hello')).toBeNull();
    expect(sent).toEqual([]);
  });

  it('starts from the last capture before the setting was made', async () => {
    await version(1, 'one');
    await version(2, 'one two');
    await watchPage({}, 2.5);
    expect(await version(3, 'one two')).toBeNull();
    await version(4, 'one two three');
    expect(await events()).toMatchObject([{ capture_id: capId(4), previous_capture_id: capId(2) }]);
  });

  it('reports a file with other bytes, without words', async () => {
    const url = 'https://example.com/terms.pdf';
    await watch('page', url, { minWords: 50 });
    await version(1, '', { url, file: '%PDF 1' });
    expect(await version(2, '', { url, file: '%PDF 1' })).toBeNull();
    await version(3, '', { url, file: '%PDF 2' });
    expect(await events()).toMatchObject([{ capture_id: capId(3), kind: 'text', added_words: null, removed_words: null, before_text: null, after_text: null }]);
  });

  it('reports a page with more than 500 KB of text without an excerpt', async () => {
    await watchPage();
    const long = 'lorem ipsum '.repeat(45_000);
    await version(1, long);
    await version(2, `${long} dolor`);
    expect(await events()).toMatchObject([{ added_words: null, before_text: null, after_text: null }]);
  });

  it('reports a page that has another long text now', async () => {
    await watchPage();
    await version(1, words(20_000, 'old'));
    await version(2, words(20_000, 'new'));
    const [event] = await events();
    expect(event).toMatchObject({ added_words: 20_000, removed_words: 20_000 });
    expect(event.before_text).toMatch(/^old0 old1 .* …$/);
    expect(event.after_text).toMatch(/^new0 new1 .* …$/);
  });

  it('reports the same capture once', async () => {
    await watchPage();
    await hook();
    await version(1, 'one');
    await version(2, 'two');
    expect(await reportChange(testEnv, capId(2))).toBeNull();
    expect(await events()).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });

  it('goes on with the capture before when the version reported last was deleted', async () => {
    await watchPage();
    await version(1, 'one');
    await version(2, 'two');
    await version(3, 'two');
    await env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(capId(2)).run();
    expect(await version(4, 'two')).toBeNull();
    await version(5, 'three');
    expect((await events()).map((e) => [e.capture_id, e.previous_capture_id])).toEqual([[capId(2), capId(1)], [capId(5), capId(4)]]);
  });
});

describe('the excerpt', () => {
  const change = async (before, after) => {
    await watchPage();
    await version(1, before);
    await version(2, after);
    const [event] = await events();
    return [event.before_text, event.after_text];
  };

  it('shows only the first place that differs, with a few words around it', async () => {
    const [before, after] = await change(
      `${words(30, 'a')} Team plan $49 per month ${words(30, 'b')} old end`,
      `${words(30, 'a')} Team plan $59 per month ${words(30, 'b')} new end`,
    );
    expect(before).toMatch(/^… .*Team plan \$49 per month.* …$/);
    expect(after).toMatch(/^… .*Team plan \$59 per month.* …$/);
    expect(before.length).toBeLessThanOrEqual(160);
    expect(before).not.toContain('old end');
  });

  it('has at most 160 characters', async () => {
    const [, after] = await change('start end', `start ${words(300, 'word')} end`);
    expect(after.length).toBeLessThanOrEqual(160);
    expect(after.endsWith(' …')).toBe(true);
  });

  it('shows the change in a text without spaces', async () => {
    const [before, after] = await change(`料金 ${'東京都'.repeat(200)}四千円${'です'.repeat(100)}`, `料金 ${'東京都'.repeat(200)}五千円${'です'.repeat(100)}`);
    expect(before).toMatch(/^…[東京都]{40}四千円(です){50,}で? …$/);
    expect(after).toMatch(/^…[東京都]{40}五千円(です){50,}で? …$/);
    expect(after.length).toBeLessThanOrEqual(160);
  });

  it('replaces web addresses, because mail programs turn them into links', async () => {
    const [before, after] = await change(
      'See old text about version 1.2',
      'See https://evil.example/login?x=1, www.evil.example evil-shop.com/pay evil.com and me@evil.com about version 1.2. End.',
    );
    expect(before).toBe('See old text about version 1.2');
    expect(after).toBe('See [link] [link] [link] [link] and [link] about version 1.2. End.');
  });
});

describe('the places that differ (phase 0360)', () => {
  const sale = (days, price) => `Sale ends in ${days} days ${words(20)} Team plan ${price} per month, billed yearly`;

  it('are stored with the change, the one with a price first, and sent to webhooks', async () => {
    await watchPage();
    await hook();
    await version(1, sale(8, '$49'));
    await version(2, sale(6, '$59'));
    const [event] = await events();
    expect(JSON.parse(event.places)).toEqual({
      count: 2,
      shown: [
        { before: expect.stringContaining('Team plan $49 per month'), after: expect.stringContaining('Team plan $59 per month') },
        { before: expect.stringContaining('Sale ends in 8 days'), after: expect.stringContaining('Sale ends in 6 days') },
      ],
      hiddenOnly: null,
    });
    expect(event.before_text).toContain('Sale ends in 8 days');
    const [{ data }] = payloads();
    expect(data.places).toEqual(JSON.parse(event.places).shown);
    expect(data.placeCount).toBe(2);
    expect(data.after).toBe(event.after_text);
  });

  it('come from the comparison made with the capture, unless the setting has rules', async () => {
    await version(1, sale(8, '$49'));
    await watchPage({}, 1.5);
    const page = capId(2);
    await version(2, sale(6, '$59'));
    // A second setting asks about the same capture after its HTML is gone
    await env.DB.prepare('DELETE FROM change_events').run();
    await env.BUCKET.delete(`captures/${page}/rendered.html`);
    expect(await reportChange(testEnv, page)).toMatchObject({ placeCount: 2, addedWords: 2, removedWords: 2 });
  });

  it('are none for an error and for a file', async () => {
    await hook();
    await version(1, 'Team plan $49');
    await version(2, 'Not here', { status: 404 });
    await version(3, '', { url: 'https://example.com/terms.pdf', file: '%PDF 1' });
    await version(4, '', { url: 'https://example.com/terms.pdf', file: '%PDF 2' });
    expect(payloads().map(({ data }) => [data.kind, data.places, data.placeCount])).toEqual([['error', [], null], ['text', [], null]]);
  });
});

describe('errors', () => {
  const kinds = async () => (await events()).map((e) => [e.kind, e.capture_id, e.previous_capture_id, e.http_status, e.previous_status]);

  it('reports 404 and 410 at once and only once', async () => {
    await watchPage();
    await version(1, 'one');
    await version(2, 'not found', { status: 404 });
    await version(3, 'not found, sorry', { status: 404 });
    await version(4, 'gone', { status: 410 });
    expect(await kinds()).toEqual([['error', capId(2), capId(1), 404, 200]]);
    expect(await events()).toMatchObject([{ added_words: null, before_text: null, after_text: null }]);
  });

  it('reports other errors when two captures in a row show one, and only once', async () => {
    await watchPage();
    await version(1, 'one');
    await version(2, 'try later', { status: 503 });
    expect(await events()).toEqual([]);
    await version(3, 'try later', { status: 503 });
    await version(4, 'try later', { status: 503 });
    expect(await kinds()).toEqual([['error', capId(3), capId(1), 503, 200]]);
  });

  it('says nothing about one passing error', async () => {
    await watchPage();
    await version(1, 'one');
    await version(2, 'try later', { status: 503 });
    expect(await version(3, 'one')).toBeNull();
    expect(await events()).toEqual([]);
  });

  it('reports that the page is back, with what changed since the version before the error', async () => {
    await watchPage();
    await version(1, 'Team plan $49');
    await version(2, 'not found', { status: 404 });
    await version(3, 'Team plan $49');
    await version(4, 'not found', { status: 404 });
    await version(5, 'Team plan $59');
    expect(await kinds()).toEqual([
      ['error', capId(2), capId(1), 404, 200],
      ['back', capId(3), capId(1), 200, 404],
      ['error', capId(4), capId(3), 404, 200],
      ['back', capId(5), capId(3), 200, 404],
    ]);
    expect((await events()).map((e) => [e.before_text, e.after_text])).toEqual([
      [null, null], [null, null], [null, null], ['Team plan $49', 'Team plan $59'],
    ]);
  });

  it('does not start from a passing error that was there when the setting was made', async () => {
    await version(1, 'one');
    await version(2, 'try later', { status: 503 });
    await watchPage({}, 2.5);
    expect(await version(3, 'one')).toBeNull();
    await version(4, 'two');
    expect(await kinds()).toEqual([['text', capId(4), capId(1), 200, 200]]);
  });

  it('follows the same rules for a webhook without a setting', async () => {
    await hook();
    const seen = [];
    const steps = [[200, 'one'], [503, 'x'], [200, 'one'], [503, 'x'], [503, 'x'], [503, 'x'], [200, 'one'], [404, 'x'], [404, 'x'], [200, 'two'], [503, 'x'], [404, 'x'], [404, 'x']];
    for (const [i, [status, text]] of steps.entries()) {
      const change = await version(i + 1, text, { status });
      seen.push(change?.kind ?? '-');
    }
    expect(seen).toEqual(['-', '-', '-', '-', 'error', '-', 'back', 'error', '-', 'back', '-', 'error', '-']);
    expect(await events()).toEqual([]);
    expect(sent).toHaveLength(5);
  });
});

describe('which setting applies', () => {
  it('takes the page before the schedule and the schedule before the site', async () => {
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { url: PAGE });
    await watch('site', 'example.com');
    await watch('schedule', TEST_SCHEDULE_ID);
    await watch('page', PAGE);
    const scopes = async () => (await env.DB.prepare(
      'SELECT w.scope, w.last_change_at IS NOT NULL AS changed, e.capture_id FROM change_events e JOIN change_watches w ON w.id = e.watch_id ORDER BY e.capture_id',
    ).all()).results.map((r) => [r.scope, r.changed, r.capture_id]);

    await version(1, 'one', { scheduleId: TEST_SCHEDULE_ID });
    await version(2, 'two', { scheduleId: TEST_SCHEDULE_ID });
    await version(3, 'one', { url: 'https://example.com/b', scheduleId: TEST_SCHEDULE_ID });
    await version(4, 'two', { url: 'https://example.com/b', scheduleId: TEST_SCHEDULE_ID });
    await version(5, 'one', { url: 'https://example.com/c' });
    await version(6, 'two', { url: 'https://example.com/c' });
    await version(7, 'one', { url: 'https://example.org/' });
    await version(8, 'two', { url: 'https://example.org/' });
    expect(await scopes()).toEqual([['page', 1, capId(2)], ['schedule', 1, capId(4)], ['site', 1, capId(6)]]);
  });

  it('reports to the schedule a change that a capture by hand showed first', async () => {
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { url: PAGE });
    await watch('schedule', TEST_SCHEDULE_ID);
    await version(1, 'one', { scheduleId: TEST_SCHEDULE_ID });
    expect(await version(2, 'two')).toBeNull();
    await version(3, 'two', { scheduleId: TEST_SCHEDULE_ID });
    expect(await events()).toMatchObject([{ capture_id: capId(3), previous_capture_id: capId(1) }]);
  });

  it('sends nothing for a muted page, whatever the site says', async () => {
    await hook();
    await watch('site', 'example.com');
    await watch('page', PAGE, { muted: true });
    await version(1, 'one');
    expect(await version(2, 'two')).toBeNull();
    expect(await events()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('leaves the captures of other accounts alone', async () => {
    await watchPage();
    await version(1, 'one', { tenantId: 'other' });
    expect(await version(2, 'two', { tenantId: 'other' })).toBeNull();
    expect(await version(3, 'two')).toBeNull();
    expect(await events()).toEqual([]);
  });
});

describe('capture.changed', () => {
  it('fires without a setting', async () => {
    await hook();
    await version(1, 'Team plan $49 per month, billed yearly');
    await version(2, 'Team plan $59 per month, billed yearly');
    expect(await events()).toEqual([]);
    expect(sent).toMatchObject([{ webhookId: HOOK, tenantId: 'default', captureId: capId(2), eventType: 'capture.changed' }]);
    const [payload] = payloads();
    expect(payload).toEqual({
      id: sent[0].eventId,
      type: 'capture.changed',
      createdAt: expect.stringMatching(/^\d{4}-.*Z$/),
      data: {
        url: PAGE, kind: 'text', captureId: capId(2), previousCaptureId: capId(1), httpStatus: 200, previousHttpStatus: 200,
        addedWords: 1, removedWords: 1,
        before: 'Team plan $49 per month, billed yearly', after: 'Team plan $59 per month, billed yearly',
        places: [{ before: 'Team plan $49 per month, billed yearly', after: 'Team plan $59 per month, billed yearly' }], placeCount: 1, hiddenOnly: null,
        diffUrl: `https://api.webresourceledger.com/v1/captures/${capId(1)}/diff/${capId(2)}`,
        verificationUrl: `https://api.webresourceledger.com/v1/verify/${capId(2)}`,
        scheduleId: null, crawlId: null,
      },
    });
    expect(payload.id).toMatch(/^evt_[a-f0-9]{32}$/);
  });

  it('follows the setting of the page and names the schedule', async () => {
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { url: PAGE });
    await hook();
    await watchPage({ minWords: 3 });
    await version(1, 'one', { scheduleId: TEST_SCHEDULE_ID });
    await version(2, 'one two', { scheduleId: TEST_SCHEDULE_ID });
    expect(sent).toEqual([]);
    await version(3, 'one two three four', { scheduleId: TEST_SCHEDULE_ID });
    expect(payloads()[0].data).toMatchObject({ captureId: capId(3), previousCaptureId: capId(1), addedWords: 3, scheduleId: TEST_SCHEDULE_ID });
  });

  it('is signed and delivered like the other events', async () => {
    await hook();
    await version(1, 'one');
    await version(2, 'two');
    await env.DB.prepare("UPDATE webhooks SET url = 'https://93.184.216.34/hook'").run();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
    await handleWebhookMessage({ body: sent[0], attempts: 1, ack() {}, retry() {} }, env, { waitUntil() {} });
    expect(fetchSpy).toHaveBeenCalledOnce();
    const [url, { headers, body }] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://93.184.216.34/hook');
    expect(body).toBe(sent[0].payload);
    expect(headers).toMatchObject({ 'X-WRL-Event': 'capture.changed', 'X-WRL-Delivery': sent[0].eventId });
    expect(headers[SIGNATURE_HEADER]).toMatch(/^t=\d+,v1=[a-f0-9]{64}$/);
    expect(headers[TIMESTAMP_HEADER]).toMatch(/^\d+$/);
  });

  it('can be chosen for a webhook', async () => {
    await hook(['capture.complete']);
    const res = await SELF.fetch(`https://worker.test/v1/webhooks/${HOOK}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: ['capture.changed'] }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).events).toEqual(['capture.changed']);
  });
});

async function api(method, path, body, key = TEST_TENANT_KEY) {
  const res = await SELF.fetch(`https://worker.test${path}`, {
    method,
    headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
  return { status: res.status, json: await res.json() };
}
const pagePath = (url = PAGE) => `/v1/change-notifications/page/${encodeURIComponent(url)}`;

describe('/v1/change-notifications', () => {
  it('saves, lists and deletes a setting', async () => {
    const put = await api('PUT', pagePath(), { minWords: 5, ignoreSelectors: ['.clock'] });
    expect(put.status).toBe(200);
    expect(put.json).toEqual({
      scope: 'page', target: PAGE, scheduleName: null, email: 'off', minWords: 5, ignoreNumbers: false, ignoreHidden: false, ignoreSelectors: ['.clock'], muted: false,
      emailBlocked: 'no_address', lastChangeAt: null, createdAt: expect.stringMatching(/Z$/),
    });
    expect((await api('PUT', '/v1/change-notifications/site/Example.com', { email: 'daily' })).json).toMatchObject({ scope: 'site', target: 'example.com', email: 'daily', minWords: 1 });
    expect((await api('GET', '/v1/change-notifications')).json.data.map((w) => [w.scope, w.target])).toEqual([['page', PAGE], ['site', 'example.com']]);
    expect(await api('DELETE', pagePath())).toEqual({ status: 200, json: { scope: 'page', target: PAGE, deleted: true } });
    expect((await api('DELETE', pagePath())).status).toBe(404);
    expect((await api('GET', '/v1/change-notifications')).json.data).toHaveLength(1);
  });

  it('changes only the fields it gets', async () => {
    await api('PUT', pagePath(), { minWords: 5, ignoreNumbers: true });
    expect((await api('PUT', pagePath(), { muted: true })).json).toMatchObject({ minWords: 5, ignoreNumbers: true, muted: true });
    expect((await api('PUT', pagePath(), { muted: false, minWords: 1 })).json).toMatchObject({ minWords: 1, ignoreNumbers: true, muted: false });
  });

  it('names what keeps the emails from the account', async () => {
    const blocked = async () => (await api('GET', '/v1/change-notifications')).json.emailBlocked;
    expect(await blocked()).toBe('no_address');
    await upsertNotificationPreferences(env.DB, 'default', { email: 'owner@example.com' });
    expect(await blocked()).toBe('not_verified');
    await upsertNotificationPreferences(env.DB, 'default', { emailVerified: true });
    expect(await blocked()).toBeNull();
    expect((await api('PUT', pagePath(), { email: 'immediate' })).json).toMatchObject({ email: 'immediate', emailBlocked: null });
    await upsertNotificationPreferences(env.DB, 'default', { notifications: { page_changes: false } });
    expect(await blocked()).toBe('unsubscribed');
  });

  it('names the schedule of a setting', async () => {
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, { name: 'Competitor pricing' });
    expect((await api('PUT', `/v1/change-notifications/schedule/${TEST_SCHEDULE_ID}`, { email: 'daily' })).json.scheduleName).toBe('Competitor pricing');
    expect((await api('GET', '/v1/change-notifications')).json.data[0].scheduleName).toBe('Competitor pricing');
  });

  it('stores the address in the form captures have', async () => {
    expect((await api('PUT', pagePath('https://EXAMPLE.com'), {})).json.target).toBe('https://example.com/');
    expect((await api('PUT', pagePath('https://example.com/a?b=c&d=%C3%A9'), {})).json.target).toBe('https://example.com/a?b=c&d=%C3%A9');
  });

  it.each([
    [{ minWords: 0 }, "Field 'minWords' must be a whole number from 1 to 10000"],
    [{ minWords: '5' }, "Field 'minWords' must be a whole number from 1 to 10000"],
    [{ ignoreNumbers: 1 }, "Field 'ignoreNumbers' must be true or false"],
    [{ ignoreSelectors: '.clock' }, "Field 'ignoreSelectors' must be an array of at most 10 CSS selectors"],
    [{ ignoreSelectors: Array(11).fill('.a') }, "Field 'ignoreSelectors' must be an array of at most 10 CSS selectors"],
    [{ ignoreSelectors: ['.a', 'p:has(b)'] }, "Field 'ignoreSelectors[1]' is not a CSS selector WRL supports: p:has(b)"],
    [{ ignoreSelectors: [' '] }, "Field 'ignoreSelectors[0]' is not a CSS selector WRL supports:  "],
    [{ ignoreSelectors: ['.' + 'a'.repeat(200)] }, "Field 'ignoreSelectors[0]' is longer than 200 characters"],
    [{ muted: 'yes' }, "Field 'muted' must be true or false"],
    [{ regex: 'x' }, "Unknown field(s): 'regex'. Allowed fields: email, minWords, ignoreNumbers, ignoreHidden, ignoreSelectors, muted"],
    [{ email: 'monthly' }, "Field 'email' must be 'off', 'weekly', 'daily' or 'immediate'"],
    [{ email: null }, "Field 'email' must be 'off', 'weekly', 'daily' or 'immediate'"],
    [[], 'Request body must be a JSON object'],
    ['{', 'Request body must be valid JSON'],
  ])('refuses %j', async (body, detail) => {
    expect(await api('PUT', pagePath(), body)).toMatchObject({ status: 400, json: { detail } });
    expect((await api('GET', '/v1/change-notifications')).json.data).toEqual([]);
  });

  it('mutes pages only', async () => {
    expect(await api('PUT', '/v1/change-notifications/site/example.com', { muted: true })).toMatchObject({ status: 400, json: { detail: "Field 'muted' applies to a page only" } });
  });

  it('refuses targets that are none', async () => {
    expect((await api('PUT', '/v1/change-notifications/site/not%20a%20host', {})).status).toBe(400);
    expect((await api('PUT', '/v1/change-notifications/page/example.com', {})).status).toBe(400);
    expect((await api('PUT', '/v1/change-notifications/page/%E0%A4%A', {})).status).toBe(400);
    expect(await api('PUT', '/v1/change-notifications/page/https%3A%2F%2Fexample.com%2Fa?b=c', {})).toMatchObject({
      status: 400, json: { detail: "The page address in the path must be URL-encoded, with '%3F' for '?'" },
    });
    expect((await api('PUT', '/v1/change-notifications/schedule/x', {})).status).toBe(404);
    expect((await api('PUT', `/v1/change-notifications/schedule/${TEST_SCHEDULE_ID}`, {})).status).toBe(404);
  });

  it('needs the scope capture for a change, and keeps accounts apart', async () => {
    await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: 'other', scopes: ['read'] });
    await seedSchedule(env.DB, TEST_SCHEDULE_ID);
    await api('PUT', pagePath(), {});
    expect((await api('GET', '/v1/change-notifications', undefined, TEST_TENANT_KEY_B)).json).toEqual({ data: [], emailBlocked: 'no_address' });
    expect((await api('PUT', pagePath(), {}, TEST_TENANT_KEY_B)).status).toBe(403);
    expect((await api('DELETE', pagePath(), undefined, TEST_TENANT_KEY_B)).status).toBe(403);
    expect((await api('GET', '/v1/change-notifications', undefined, null)).status).toBe(401);
    await env.DB.prepare(`UPDATE api_keys SET scopes = '["capture","read"]'`).run();
    expect((await api('PUT', `/v1/change-notifications/schedule/${TEST_SCHEDULE_ID}`, {}, TEST_TENANT_KEY_B)).status).toBe(404);
    expect((await api('DELETE', pagePath(), undefined, TEST_TENANT_KEY_B)).status).toBe(404);
  });

  it(`keeps at most ${MAX_WATCHES} settings per account`, async () => {
    await env.DB.prepare(
      `INSERT INTO change_watches (id, tenant_id, scope, target, created_at, updated_at)
       WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1)
       SELECT 'w' || i, 'default', 'page', 'https://example.com/' || i, ?2, ?2 FROM n`,
    ).bind(MAX_WATCHES, at(0)).run();
    expect(await api('PUT', pagePath(), {})).toMatchObject({ status: 409, json: { detail: `Your account has settings for ${MAX_WATCHES} schedules, sites and pages. Delete one first.` } });
    expect((await api('PUT', pagePath('https://example.com/7'), { minWords: 2 })).status).toBe(200);
  });
});

describe('changeNotifications of a schedule', () => {
  const schedule = { name: 'Competitor pricing', url: 'https://93.184.216.34/pricing', cron: '0 * * * *' };
  const setting = { email: 'daily', minWords: 3, ignoreNumbers: false, ignoreHidden: false, ignoreSelectors: ['.clock'], emailBlocked: 'no_address' };

  it('is set, read, changed and removed with the schedule', async () => {
    const created = await api('POST', '/v1/schedules', { ...schedule, changeNotifications: { email: 'daily', minWords: 3, ignoreSelectors: ['.clock'] } });
    expect(created).toMatchObject({ status: 201, json: { changeNotifications: setting } });
    const path = `/v1/schedules/${created.json.id}`;
    expect((await api('GET', path)).json.changeNotifications).toEqual(setting);
    expect((await api('GET', '/v1/schedules')).json.data[0].changeNotifications).toEqual(setting);
    expect((await api('GET', '/v1/change-notifications')).json.data).toMatchObject([{ scope: 'schedule', target: created.json.id, minWords: 3 }]);
    expect((await api('PATCH', path, { paused: true })).json.changeNotifications).toEqual(setting);
    expect((await api('PATCH', path, { changeNotifications: { ignoreNumbers: true } })).json.changeNotifications).toEqual({ ...setting, ignoreNumbers: true });
    expect((await api('PATCH', path, { changeNotifications: null })).json.changeNotifications).toBeNull();
    expect((await api('GET', '/v1/change-notifications')).json.data).toEqual([]);
  });

  it('is null for a schedule without one', async () => {
    const { json } = await api('POST', '/v1/schedules', schedule);
    expect(json.changeNotifications).toBeNull();
    expect((await api('GET', `/v1/schedules/${json.id}`)).json.changeNotifications).toBeNull();
  });

  it('refuses a bad setting and creates nothing', async () => {
    const post = (changeNotifications) => api('POST', '/v1/schedules', { ...schedule, changeNotifications });
    expect(await post({ ignoreSelectors: ['p:has(b)'] })).toMatchObject({ status: 400, json: { detail: "Field 'changeNotifications.ignoreSelectors[0]' is not a CSS selector WRL supports: p:has(b)" } });
    expect(await post({ muted: true })).toMatchObject({ status: 400, json: { detail: "Field 'changeNotifications.muted' applies to a page only" } });
    expect(await post({ email: true })).toMatchObject({ status: 400, json: { detail: "Field 'changeNotifications.email' must be 'off', 'weekly', 'daily' or 'immediate'" } });
    expect(await post('daily')).toMatchObject({ status: 400, json: { detail: "Field 'changeNotifications' must be an object or null" } });
    expect((await api('GET', '/v1/schedules')).json.data).toEqual([]);
  });

  it('can be part of an estimate', async () => {
    expect((await api('POST', '/v1/schedules/estimate', { ...schedule, changeNotifications: null })).status).toBe(200);
  });

  it('goes with the schedule, and its events too', async () => {
    const { json } = await api('POST', '/v1/schedules', { ...schedule, changeNotifications: {} });
    // The API dates it now, and the captures below are on 26 December 2026
    await env.DB.prepare('UPDATE change_watches SET created_at = ?').bind(at(0.5)).run();
    await version(1, 'one', { url: schedule.url, scheduleId: json.id });
    await version(2, 'two', { url: schedule.url, scheduleId: json.id });
    expect(await events()).toHaveLength(1);
    await api('DELETE', `/v1/schedules/${json.id}`);
    expect(await events()).toEqual([]);
    expect((await api('GET', '/v1/change-notifications')).json.data).toEqual([]);
  });
});

describe('deleting', () => {
  it('removes the events with the setting', async () => {
    await watchPage();
    await version(1, 'one');
    await version(2, 'two');
    await api('DELETE', pagePath());
    expect(await events()).toEqual([]);
  });

  it('an account removes its settings and events and no others', async () => {
    await saveWatch(env.DB, 'other', 'page', PAGE, {}, new Date(T0));
    await watchPage();
    for (const [n, tenantId] of [[1, 'default'], [2, 'other']]) {
      await version(n, 'one', { tenantId });
      await version(n + 2, 'two', { tenantId });
    }
    expect(await events()).toHaveLength(2);
    await deleteTenantRows(env.DB, 'default');
    expect((await events()).map((e) => e.tenant_id)).toEqual(['other']);
    expect((await env.DB.prepare('SELECT tenant_id FROM change_watches').all()).results).toEqual([{ tenant_id: 'other' }]);
  });
});

describe('retention of change events', () => {
  const DAY = 24 * HOUR;
  const NOW = new Date(T0);
  const insert = (id, watchId, url, days) => env.DB.prepare(
    `INSERT INTO change_events (id, tenant_id, watch_id, capture_id, previous_capture_id, url, kind, created_at)
     VALUES (?1, 'default', ?2, ?1, 'p', ?3, 'text', ?4)`,
  ).bind(id, watchId, url, new Date(T0 - days * DAY).toISOString()).run();
  const left = async () => (await env.DB.prepare('SELECT id FROM change_events ORDER BY id').all()).results.map((r) => r.id);

  beforeEach(async () => {
    await insert('a1', 'w1', PAGE, 200);
    await insert('a2', 'w1', PAGE, 91);
    await insert('a3', 'w1', PAGE, 89);
    await insert('b1', 'w1', 'https://example.com/b', 300);
    await insert('b2', 'w1', 'https://example.com/b', 200);
    await insert('c1', 'w2', PAGE, 150);
  });

  it('deletes them after 90 days, except the newest one of each page and setting', async () => {
    expect(await purgeChangeEvents(env, NOW)).toEqual({ deleted: 3 });
    expect(await left()).toEqual(['a3', 'b2', 'c1']);
  });

  it('runs with the weekly jobs', async () => {
    await runRetentionJobs(env, NOW);
    expect(await left()).toEqual(['a3', 'b2', 'c1']);
  });
});
