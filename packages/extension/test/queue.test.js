// tva
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQueue, summarize, badge, minutesToSend } from '../extension/lib/queue.js';

const T0 = Date.UTC(2026, 11, 24, 12, 0, 0);
const urls = (n) => Array.from({ length: n }, (_, i) => `https://example.com/${i + 1}`);
const headers = { limit: 10, remaining: 0, reset: 40, retryAfter: null };

function setup({ send, status, key = 'k', saved = {} } = {}) {
  const t = { now: T0, key, saved: structuredClone(saved), sent: [], asked: [], n: 0 };
  t.make = () => createQueue({
    load: async () => structuredClone(t.saved),
    save: async (state) => { t.saved = structuredClone(state); },
    getKey: async () => t.key,
    now: () => t.now,
    newId: () => `i${++t.n}`,
    api: {
      send: async (k, list, qualified) => {
        t.sent.push({ list, qualified, at: t.now });
        return send ? send(list, t) : accept(list);
      },
      status: async (k, id) => {
        t.asked.push(id);
        return status ? status(id, t) : { status: 200, body: { status: 'pending' } };
      },
    },
  });
  t.queue = t.make();
  t.states = () => t.saved.items.map((i) => i.state);
  t.reasons = () => t.saved.items.map((i) => i.reason);
  return t;
}
const idFor = (url) => `cap_${url.split('/').pop().padStart(32, '0')}`;
const accept = (list, h = headers) => ({ ...h, status: 207, body: { items: list.map((url) => ({ status: 202, url, id: idFor(url) })) } });

test('one page is sent at once and followed until it is captured', async () => {
  let answer = 'pending';
  const t = setup({ status: async (id) => ({ status: 200, body: { id, status: answer } }) });
  await t.queue.add(urls(1), { qualified: null });
  await t.queue.run();
  assert.deepEqual(t.sent.map((s) => s.list), [urls(1)]);
  assert.deepEqual(t.states(), ['capturing']);
  assert.deepEqual(t.asked, [], 'no capture is done in the first seconds');
  assert.equal(await t.queue.next(), 10_000);
  answer = 'complete';
  t.now += 10_000;
  await t.queue.run();
  assert.deepEqual(t.states(), ['done']);
  assert.equal(t.saved.items[0].captureId, idFor(urls(1)[0]));
  assert.equal(t.saved.items[0].doneAt, t.now);
  assert.equal(await t.queue.next(), null);
});

test('many pages go in steps of what the minute allows, in order', async () => {
  const t = setup();
  await t.queue.add(urls(23), { qualified: null });
  await t.queue.run();
  assert.deepEqual(t.sent.map((s) => s.list.length), [10]);
  await t.queue.run();
  assert.equal(t.sent.length, 1, 'nothing is sent before the minute is over');
  t.now += 40_000;
  await t.queue.run();
  t.now += 40_000;
  await t.queue.run();
  assert.deepEqual(t.sent.map((s) => s.list.length), [10, 10, 3]);
  assert.deepEqual(t.sent.flatMap((s) => s.list), urls(23));
});

test('the rest of a started minute is used, and a higher limit too', async () => {
  const t = setup({ send: (list, s) => accept(list, { limit: 60, remaining: 60 - s.sent.flatMap((x) => x.list).length, reset: 30, retryAfter: null }) });
  await t.queue.add(urls(45), { qualified: null });
  await t.queue.run();
  assert.deepEqual(t.sent.map((s) => s.list.length), [10, 20, 15]);
});

test('a refused minute is waited out, with a smaller step if the limit is lower', async () => {
  const t = setup({ send: (list) => (list.length > 5 ? { status: 429, body: { limitType: 'tenant' }, limit: 5, remaining: 0, reset: 12, retryAfter: 12 } : accept(list, { limit: 5, remaining: 0, reset: 60 })) });
  await t.queue.add(urls(7), { qualified: null });
  await t.queue.run();
  assert.deepEqual(t.states(), Array(7).fill('queued'));
  assert.equal(await t.queue.next(), 12_000);
  t.now += 12_000;
  await t.queue.run();
  assert.deepEqual(t.sent.map((s) => s.list.length), [7, 5]);
});

test('pages with a different timestamp choice do not share a request', async () => {
  const t = setup({ send: (list) => accept(list, { limit: 10, remaining: 5, reset: 40, retryAfter: null }) });
  await t.queue.add(urls(2), { qualified: true });
  await t.queue.add(['https://example.org/3'], { qualified: null });
  await t.queue.run();
  assert.deepEqual(t.sent.map((s) => [s.list.length, s.qualified]), [[2, true], [1, null]]);
});

test('a page the API refuses says why, and the others go on', async () => {
  const t = setup({ send: (list) => ({ ...headers, status: 207, body: { items: [
    { status: 422, url: list[0], error: { status: 422, detail: 'Could not resolve hostname' } },
    { status: 202, url: list[1], id: idFor(list[1]) },
  ] } }) });
  await t.queue.add(urls(2), { qualified: null });
  await t.queue.run();
  assert.deepEqual(t.states(), ['failed', 'capturing']);
  assert.deepEqual(t.reasons()[0], { key: 'failUnresolved' });
});

test('a failed capture keeps the reason the API gives', async () => {
  const t = setup({ status: async () => ({ status: 200, body: { status: 'failed', error: 'The site refused the connection', retryable: true } }) });
  await t.queue.add(urls(1), { qualified: null });
  await t.queue.run();
  t.now += 10_000;
  await t.queue.run();
  assert.deepEqual(t.states(), ['failed']);
  assert.deepEqual(t.reasons(), [{ text: 'The site refused the connection' }]);
});

test('a quarantined and a vanished capture are failures with a reason', async () => {
  for (const [answer, key] of [[{ status: 200, body: { status: 'quarantined' } }, 'failQuarantined'], [{ status: 404, body: {} }, 'failGone']]) {
    const t = setup({ status: async () => answer });
    await t.queue.add(urls(1), { qualified: null });
    await t.queue.run();
    t.now += 10_000;
    await t.queue.run();
    assert.deepEqual(t.reasons(), [{ key }]);
  }
});

test('the free captures that are left are used before the rest fails', async () => {
  const quota = (used) => ({ status: 429, limit: 10, remaining: 0, reset: 9, retryAfter: null, body: { limitType: 'quota', quota: { limit: 200, used, resource: 'captures', resetsAt: '2027-01-01T00:00:00.000Z' } } });
  const t = setup({ send: (list, s) => (s.sent.length === 1 ? quota(197) : s.sent.length === 2 ? accept(list, { ...headers, remaining: 7 }) : quota(200)) });
  await t.queue.add(urls(12), { qualified: null });
  await t.queue.run();
  assert.deepEqual(t.sent.map((s) => s.list.length), [10, 3, 7]);
  assert.deepEqual(t.states(), [...Array(3).fill('capturing'), ...Array(9).fill('failed')]);
  assert.deepEqual(t.reasons()[11], { key: 'failQuota', args: ['200', '2027-01-01T00:00:00.000Z'] });
});

test('full storage and a blocked account fail everything that waits', async () => {
  const storage = setup({ send: () => ({ ...headers, status: 429, body: { limitType: 'quota', quota: { limit: 1, used: 2, resource: 'storage', resetsAt: '2027-01-01T00:00:00.000Z' } } }) });
  await storage.queue.add(urls(12), { qualified: null });
  await storage.queue.run();
  assert.deepEqual(new Set(storage.states()), new Set(['failed']));
  assert.equal(storage.reasons()[0].key, 'failStorage');

  const blocked = setup({ send: () => ({ ...headers, status: 403, body: { detail: 'Account is blocked. Contact support to restore access.' } }) });
  await blocked.queue.add(urls(12), { qualified: null });
  await blocked.queue.run();
  assert.equal(blocked.sent.length, 1);
  assert.deepEqual(blocked.reasons()[11], { text: 'Account is blocked. Contact support to restore access.' });
});

test('a key that no longer works stops the queue until there is a new one', async () => {
  let ok = false;
  const t = setup({ send: (list) => (ok ? accept(list) : { ...headers, status: 401, body: {} }) });
  await t.queue.add(urls(2), { qualified: null });
  await t.queue.run();
  assert.deepEqual(t.states(), ['queued', 'queued']);
  assert.equal(t.saved.needsKey, true);
  assert.equal(await t.queue.next(), null);
  ok = true;
  await t.queue.resume();
  await t.queue.run();
  assert.deepEqual(t.states(), ['capturing', 'capturing']);
});

test('without a key nothing is sent', async () => {
  const t = setup({ key: null });
  await t.queue.add(urls(1), { qualified: null });
  await t.queue.run();
  assert.equal(t.sent.length, 0);
  assert.equal(t.saved.needsKey, true);
});

test('a busy service is tried again, a broken one is not', async () => {
  const busy = setup({ send: () => ({ status: 503, body: {}, limit: null, remaining: null, reset: null, retryAfter: 10 }) });
  await busy.queue.add(urls(1), { qualified: null });
  await busy.queue.run();
  assert.deepEqual(busy.states(), ['queued']);
  assert.equal(await busy.queue.next(), 10_000);
  const broken = setup({ send: () => ({ status: 500, body: {}, limit: null, remaining: null, reset: null, retryAfter: null }) });
  await broken.queue.add(urls(1), { qualified: null });
  await broken.queue.run();
  assert.deepEqual(broken.reasons(), [{ key: 'failServer', args: ['500'] }]);
});

test('without a connection the queue tries every minute and gives up after five', async () => {
  const t = setup({ send: () => { throw new TypeError('Failed to fetch'); } });
  await t.queue.add(urls(1), { qualified: null });
  for (let i = 0; i < 4; i += 1) {
    await t.queue.run();
    assert.deepEqual(t.states(), ['queued']);
    assert.equal(await t.queue.next(), 60_000);
    t.now += 60_000;
  }
  await t.queue.run();
  assert.deepEqual(t.reasons(), [{ key: 'failOffline' }]);
});

test('a request without an answer is not repeated by itself: WRL may have accepted it', async () => {
  const t = setup({ send: () => { throw new DOMException('timed out', 'TimeoutError'); } });
  await t.queue.add(urls(1), { qualified: null });
  await t.queue.run();
  assert.deepEqual(t.reasons(), [{ key: 'failNoAnswer' }]);

  const closed = setup({ saved: { items: [{ id: 'a', url: urls(1)[0], state: 'sending', qualified: null, addedAt: T0 }] } });
  await closed.queue.run();
  assert.equal(closed.sent.length, 0);
  assert.deepEqual(closed.reasons(), [{ key: 'failNoAnswer' }]);
});

test('a new service worker goes on where the last one stopped', async () => {
  const t = setup();
  await t.queue.add(urls(12), { qualified: null });
  await t.queue.run();
  t.now += 41_000;
  await t.make().run();
  assert.deepEqual(t.sent.map((s) => s.list.length), [10, 2]);
});

test('results are asked for every 10 seconds, after 3 minutes every 30, and given up after an hour', async () => {
  const t = setup();
  await t.queue.add(urls(1), { qualified: null });
  await t.queue.run();
  assert.equal(await t.queue.next(), 10_000);
  t.now += 200_000;
  await t.queue.run();
  assert.equal(await t.queue.next(), 30_000);
  t.now += 3_600_000;
  await t.queue.run();
  assert.deepEqual(t.reasons(), [{ key: 'failSlow' }]);
  assert.equal(await t.queue.next(), null);
});

test('a status that cannot be read now is asked again', async () => {
  const t = setup({ status: async () => { throw new TypeError('Failed to fetch'); } });
  await t.queue.add(urls(1), { qualified: null });
  await t.queue.run();
  t.now += 10_000;
  await t.queue.run();
  assert.deepEqual(t.states(), ['capturing']);
  assert.equal(await t.queue.next(), 10_000);
});

test('try again, stop and clear', async () => {
  const t = setup({ send: (list, s) => (s.sent.length === 1 ? { ...headers, status: 207, body: { items: list.map((url) => ({ status: 422, url, error: { detail: 'URL is not valid' } })) } } : accept(list)) });
  const [first] = await t.queue.add(urls(1), { qualified: null });
  await t.queue.run();
  assert.deepEqual(t.states(), ['failed']);
  t.now += 40_000;
  await t.queue.retry(first.id);
  assert.deepEqual([t.saved.items[0].state, t.saved.items[0].reason], ['queued', undefined]);
  await t.queue.run();
  assert.deepEqual(t.states(), ['capturing']);

  await t.queue.add(urls(12).slice(1), { qualified: null, run: 'r' });
  await t.queue.stop();
  assert.deepEqual(t.states(), ['capturing', ...Array(11).fill('failed')]);
  assert.deepEqual(t.reasons()[1], { key: 'failStopped' });

  await t.queue.clear();
  assert.deepEqual(t.states(), ['capturing'], 'what is still running stays');
});

test('200 finished captures are kept, and nothing that is still running is dropped', async () => {
  const old = Array.from({ length: 200 }, (_, i) => ({ id: `o${i}`, url: 'https://old.test/', state: 'done', addedAt: T0 - 1000, doneAt: T0 - 500 }));
  old[0].state = 'capturing';
  const t = setup({ saved: { items: old } });
  await t.queue.add(urls(5), { qualified: null });
  assert.equal(t.saved.items.length, 200);
  assert.equal(t.saved.items[0].id, 'o0');
  assert.equal(t.saved.items.at(-1).url, urls(5)[4]);
});

test('the summary counts, and says when the next pages go', () => {
  const items = [{ state: 'queued' }, { state: 'queued' }, { state: 'sending' }, { state: 'capturing' }, { state: 'done' }, { state: 'failed' }];
  assert.deepEqual(summarize({ items, notBefore: T0 + 35_400 }, T0), { total: 6, waiting: 2, running: 2, done: 1, failed: 1, nextIn: 36 });
  assert.equal(summarize({ items: [{ state: 'done' }], notBefore: T0 + 1 }, T0).nextIn, 0);
});

test('the badge counts what runs, then says how it ended until someone looked', () => {
  const done = { state: 'done', doneAt: T0 };
  const failed = { state: 'failed', doneAt: T0 };
  assert.deepEqual(badge({ items: [{ state: 'queued' }, { state: 'capturing' }, failed] }, 0), { text: '2', kind: 'running' });
  assert.deepEqual(badge({ items: [done, failed] }, T0 - 1), { text: '!', kind: 'failed' });
  assert.deepEqual(badge({ items: [done] }, T0 - 1), { text: '✓', kind: 'done' });
  assert.deepEqual(badge({ items: [done, failed] }, T0), { text: '', kind: 'none' });
  assert.deepEqual(badge({ items: [{ state: 'queued' }], needsKey: true }, 0), { text: '!', kind: 'failed' });
  assert.deepEqual(badge({}, 0), { text: '', kind: 'none' });
});

test('how long sending takes', () => {
  assert.equal(minutesToSend(1), 0);
  assert.equal(minutesToSend(10), 0);
  assert.equal(minutesToSend(11), 1);
  assert.equal(minutesToSend(100), 9);
  assert.equal(minutesToSend(100, 60), 1);
});
