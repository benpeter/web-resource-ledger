// tva
/**
 * change-notifications.test.js -- a page that changes, end to end (phase 0310)
 *
 * The queue consumer captures a page of the local test server twice with a real
 * browser. Between the two, the price on the page changes. The webhook then gets
 * capture.changed, and a page setting takes the clock on the page out of the comparison.
 *
 * WRL refuses this machine's address, so the page has the name price.localhost and
 * the answer of the DNS server is played, as is the way of WRL's own requests.
 */

import { env, createExecutionContext, createMessageBatch, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach, inject, vi } from 'vitest';
import { acquire, connect } from '@cloudflare/playwright';
import worker from '../../src/index.js';
import { createCapture } from '../../src/db.js';
import { saveWatch } from '../../src/change-watches.js';
import { seedWebhook, cleanDb } from '../fixtures.js';

const HOST = 'price.localhost';
const port = inject('testServerPort');
const page = `http://${HOST}:${port}/price.html`;
let sent;
let testEnv;

/** Puts a warm browser session into the pool, as in capture-pipeline.test.js. */
async function ensureBrowserSession() {
  const session = await acquire(env.BROWSER, { keep_alive: 120000 });
  await (await connect(env.BROWSER, session.sessionId)).close();
}

const setPrice = (price) => fetch(`http://127.0.0.1:${port}/price.html?set=${price}`);

async function capture(n) {
  const captureId = 'cap_' + String(n).padStart(32, '0');
  await createCapture(env.DB, captureId, page, '1.2.3.4', 'default');
  const body = { url: page, ip: '93.184.216.34', captureId, tenantId: 'default', enqueuedAt: Date.now() };
  const ctx = createExecutionContext();
  await worker.queue(createMessageBatch('wrl-captures', [{ id: captureId, timestamp: new Date(), attempts: 1, body }]), testEnv, ctx);
  await waitOnExecutionContext(ctx);
  const row = await env.DB.prepare('SELECT status, error FROM captures WHERE id = ?').bind(captureId).first();
  expect(row).toEqual({ status: 'complete', error: null });
  return captureId;
}

beforeEach(async () => {
  sent = [];
  testEnv = { ...env, WEBHOOK_QUEUE: { async send(message) { sent.push(message); } } };
  await cleanDb(env.DB);
  const send = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input?.url ?? input);
    if (url.host === 'cloudflare-dns.com' && url.searchParams.get('name') === HOST) {
      return Response.json(url.searchParams.get('type') === 'A'
        ? { Status: 0, Question: [{ name: HOST, type: 1 }], Answer: [{ name: HOST, type: 1, TTL: 60, data: '93.184.216.34' }] }
        : { Status: 0, Question: [{ name: HOST, type: 28 }] });
    }
    if (url.hostname !== HOST) return send(input, init);
    url.hostname = '127.0.0.1';
    return send(url.href, init);
  });
  await ensureBrowserSession();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('capture.changed', () => {
  it('reaches the webhook when the page shows another price', async () => {
    await seedWebhook(env.DB, 'whk_' + 'a'.repeat(32), { events: ['capture.complete', 'capture.changed'] });
    await saveWatch(env.DB, 'default', 'page', page, { ignoreSelectors: ['.clock'] }, new Date());
    await setPrice('$49');
    const first = await capture(1);
    await capture(2);
    await setPrice('$59');
    const third = await capture(3);

    expect(sent.map((m) => m.eventType)).toEqual(['capture.complete', 'capture.complete', 'capture.changed', 'capture.complete']);
    expect(JSON.parse(sent[2].payload).data).toMatchObject({
      url: page, kind: 'text', captureId: third, previousCaptureId: first, addedWords: 1, removedWords: 1,
      before: 'Prices Team plan $49 per month', after: 'Prices Team plan $59 per month',
    });
  }, 240_000);
});
