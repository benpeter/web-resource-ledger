// tva
// Unit tests for the queue() handler in src/index.js.
//
// The queue handler is tested by:
//   1. Writing a pending KV record (simulating what the HTTP producer creates)
//   2. Creating a synthetic MessageBatch via createMessageBatch()
//   3. Calling worker.queue() directly
//   4. Inspecting ack/retry state via getQueueResult()
//   5. Reading KV to verify status transitions
//
// Renderer injection is NOT available here because the queue handler calls
// performCapture() with the default (real) renderer. We rely on the fact that
// the test environment has no real BROWSER binding, so defaultRenderer throws,
// which categorizes as a retryable catch-all. Tests that need to control the
// outcome must manipulate the KV state before running (idempotency tests).
//
// For controlled outcomes we use the stubRenderer-style pattern from
// capture.test.js where renderer injection is available. Queue consumer tests
// focus on the handler plumbing: ack vs retry, DLQ handling, idempotency,
// and message validation.

import { randomBytes } from 'node:crypto';
import {
  env,
  createMessageBatch,
  getQueueResult,
  createExecutionContext,
} from 'cloudflare:test';
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { waitOnExecutionContext } from 'cloudflare:test';
import { fetchMock } from './fetch-mock.js';
import worker from '../src/index.js';
import { createCapture, getCapture, completeCapture, failCapture } from '../src/db.js';
import { seedWebhook } from './fixtures.js';

// src/capture.js imports @cloudflare/playwright on the first browser session
// request. Under Vitest that first import transforms the library (2-3 s), so
// load it before the tests instead of inside a 5 s test timeout.
beforeAll(async () => {
  await import('@cloudflare/playwright');
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeId() {
  return 'cap_' + randomBytes(16).toString('hex');
}

function makeMsg(captureId, overrides = {}) {
  return {
    id: randomBytes(16).toString('hex'),
    timestamp: new Date(),
    attempts: 1,
    body: {
      captureId,
      url: 'https://example.com/',
      ip: '93.184.216.34',
      tenantId: 'default',
      cip: undefined,
      enqueuedAt: Date.now(),
      ...overrides,
    },
  };
}

async function runConsumer(queueName, messages, testEnv = env) {
  const batch = createMessageBatch(queueName, messages);
  const ctx = createExecutionContext();
  await worker.queue(batch, testEnv, ctx);
  return { batch, ctx, result: await getQueueResult(batch, ctx) };
}

// ---------------------------------------------------------------------------
// D1 cleanup between tests -- wipe captures
// ---------------------------------------------------------------------------

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM captures').run();
});

// ---------------------------------------------------------------------------
// 1. Malformed message: missing captureId
// ---------------------------------------------------------------------------

describe('queue consumer -- malformed message', () => {
  it('acks message when captureId is missing', async () => {
    const msg = {
      id: randomBytes(16).toString('hex'),
      timestamp: new Date(),
      attempts: 1,
      body: { url: 'https://example.com/', tenantId: 'default' },
    };
    const { result } = await runConsumer('wrl-captures', [msg]);
    expect(result.explicitAcks).toContain(msg.id);
    expect(result.retryMessages.some(m => m.msgId === msg.id)).toBe(false);
  });

  it('acks message when body is entirely empty', async () => {
    const msg = {
      id: randomBytes(16).toString('hex'),
      timestamp: new Date(),
      attempts: 1,
      body: {},
    };
    const { result } = await runConsumer('wrl-captures', [msg]);
    expect(result.explicitAcks).toContain(msg.id);
  });

  it('acks message when url is missing', async () => {
    const captureId = makeId();
    const msg = {
      id: randomBytes(16).toString('hex'),
      timestamp: new Date(),
      attempts: 1,
      body: { captureId, tenantId: 'default' },
    };
    const { result } = await runConsumer('wrl-captures', [msg]);
    expect(result.explicitAcks).toContain(msg.id);
  });
});

// ---------------------------------------------------------------------------
// 2. Invalid tenantId: tenantId with special chars rejected
// ---------------------------------------------------------------------------

describe('queue consumer -- invalid tenantId', () => {
  it('acks message when tenantId contains special chars', async () => {
    const captureId = makeId();
    const msg = {
      id: randomBytes(16).toString('hex'),
      timestamp: new Date(),
      attempts: 1,
      body: {
        captureId,
        url: 'https://example.com/',
        tenantId: 'bad tenant!@#',
        ip: '93.184.216.34',
        enqueuedAt: Date.now(),
      },
    };
    const { result } = await runConsumer('wrl-captures', [msg]);
    expect(result.explicitAcks).toContain(msg.id);
    expect(result.retryMessages.some(m => m.msgId === msg.id)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 3. Idempotency: already-complete record
// ---------------------------------------------------------------------------

describe('queue consumer -- idempotency: complete record', () => {
  it('acks message when KV record is already complete', async () => {
    const captureId = makeId();
    await createCapture(env.DB, captureId, 'https://example.com/', '93.184.216.34', 'default');
    await completeCapture(env.DB, captureId, {
      screenshot: `captures/${captureId}/screenshot.png`,
      html: `captures/${captureId}/rendered.html`,
    });

    const msg = makeMsg(captureId);
    const { result } = await runConsumer('wrl-captures', [msg]);
    expect(result.explicitAcks).toContain(msg.id);
    expect(result.retryMessages.some(m => m.msgId === msg.id)).toBe(false);

    // KV record should remain complete (not re-processed)
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
  });
});

// ---------------------------------------------------------------------------
// 4. Idempotency: already-failed record
// ---------------------------------------------------------------------------

describe('queue consumer -- idempotency: failed record', () => {
  it('acks message when KV record is already failed', async () => {
    const captureId = makeId();
    await createCapture(env.DB, captureId, 'https://example.com/', '93.184.216.34', 'default');
    await failCapture(env.DB, captureId, 'prior failure', false);

    const msg = makeMsg(captureId);
    const { result } = await runConsumer('wrl-captures', [msg]);
    expect(result.explicitAcks).toContain(msg.id);
    expect(result.retryMessages.some(m => m.msgId === msg.id)).toBe(false);

    // KV record should remain failed (not re-processed)
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('failed');
  });
});

// ---------------------------------------------------------------------------
// 5. Retryable error path: pending KV record, no real browser
// BROWSER is replaced by a binding that refuses every call, so defaultRenderer
// throws at once. (The miniflare binding tries to start a local Chromium, which
// can take longer than the test timeout.) That error is catch-all retryable.
// On first attempt (attempts=1, <4), handler retries.
// ---------------------------------------------------------------------------

const noBrowserEnv = {
  ...env,
  BROWSER: { fetch: async () => { throw new Error('browser unavailable in this test'); } },
};

describe('queue consumer -- retryable path (no real browser)', () => {
  it('retries message on first attempt when performCapture returns retryable', async () => {
    const captureId = makeId();
    await createCapture(env.DB, captureId, 'https://example.com/', '93.184.216.34', 'default');

    const msg = makeMsg(captureId);
    const { result } = await runConsumer('wrl-captures', [msg], noBrowserEnv);

    // retryMessages is an array of { msgId } objects (not plain strings)
    const retried = result.retryMessages.some(m => m.msgId === msg.id);
    const acked = result.explicitAcks.includes(msg.id);
    // First attempt: should retry (not ack), since attempts=1 < 4
    expect(retried).toBe(true);
    expect(acked).toBe(false);
  });

  it('KV record stays pending on retryable failure at attempt 1', async () => {
    const captureId = makeId();
    await createCapture(env.DB, captureId, 'https://example.com/', '93.184.216.34', 'default');

    const msg = makeMsg(captureId, { attempts: 1 });
    await runConsumer('wrl-captures', [msg], noBrowserEnv);

    const record = await getCapture(env.DB, captureId);
    // On a retryable error at attempt 1, KV should remain pending
    expect(record.status).toBe('pending');
  });
});

// ---------------------------------------------------------------------------
// 6. DLQ message: queue name ends with -dlq
//    DLQ handler calls failCapture regardless of message content.
// ---------------------------------------------------------------------------

describe('queue consumer -- DLQ handler', () => {
  it('updates KV to failed when DLQ receives a message with a valid captureId', async () => {
    const captureId = makeId();
    await createCapture(env.DB, captureId, 'https://example.com/', '93.184.216.34', 'default');

    const msg = makeMsg(captureId);
    const { result } = await runConsumer('wrl-captures-dlq', [msg]);

    // DLQ handler always acks
    expect(result.explicitAcks).toContain(msg.id);
    expect(result.retryMessages.some(m => m.msgId === msg.id)).toBe(false);

    // KV should be updated to failed
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('failed');
    expect(record.error).toBeTruthy();
  });

  it('logs when it cannot mark the capture failed, instead of leaving it pending silently', async () => {
    const captureId = makeId();
    await createCapture(env.DB, captureId, 'https://example.com/', '93.184.216.34', 'default');
    const failingDb = new Proxy(env.DB, {
      get(target, prop) {
        if (prop === 'prepare') {
          return (sql) => {
            if (/^\s*UPDATE captures/i.test(sql)) throw new Error('D1 unavailable');
            return target.prepare(sql);
          };
        }
        const value = target[prop];
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok'));
    try {
      const testEnv = {
        ...env,
        DB: failingDb,
        CORALOGIX_ENDPOINT: 'https://ingress.test.coralogix.com/logs/v1/singles',
        CORALOGIX_SEND_KEY: 'test-send-key',
      };
      const msg = makeMsg(captureId);
      const batch = createMessageBatch('wrl-captures-dlq', [msg]);
      const ctx = createExecutionContext();
      await worker.queue(batch, testEnv, ctx);
      const result = await getQueueResult(batch, ctx);
      expect(result.explicitAcks).toContain(msg.id);

      const events = fetchSpy.mock.calls
        .filter(([url]) => String(url).includes('coralogix'))
        .map(([, init]) => JSON.parse(JSON.parse(init.body)[0].text));
      expect(events).toContainEqual(expect.objectContaining({
        event: 'capture.fail_record_fail',
        captureId,
        errorMessage: 'D1 unavailable',
      }));
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('acks DLQ message even when captureId is missing (graceful degradation)', async () => {
    const msg = {
      id: randomBytes(16).toString('hex'),
      timestamp: new Date(),
      attempts: 1,
      body: { url: 'https://example.com/' },
    };
    const { result } = await runConsumer('wrl-captures-dlq', [msg]);
    expect(result.explicitAcks).toContain(msg.id);
  });
});

// ---------------------------------------------------------------------------
// 7. URL validation in consumer
//    The queue handler re-validates the URL from the message body (SSRF guard).
//    Private IP addresses should be acked (dropped), not retried.
// ---------------------------------------------------------------------------

describe('queue consumer -- URL validation', () => {
  it('acks and drops message with private IP url', async () => {
    const captureId = makeId();
    await createCapture(env.DB, captureId, 'http://10.0.0.1/', '10.0.0.1', 'default');

    const msg = {
      id: randomBytes(16).toString('hex'),
      timestamp: new Date(),
      attempts: 1,
      body: {
        captureId,
        url: 'http://10.0.0.1/',
        ip: '10.0.0.1',
        tenantId: 'default',
        enqueuedAt: Date.now(),
      },
    };
    const { result } = await runConsumer('wrl-captures', [msg]);
    expect(result.explicitAcks).toContain(msg.id);
    expect(result.retryMessages.some(m => m.msgId === msg.id)).toBe(false);
  });

  // Phase 0287: such a capture used to stay pending for a day, where it would
  // hold one of the slots for runs and count toward the quota.
  it('fails the capture of a refused address with the reason and reports it', async () => {
    const captureId = makeId();
    await createCapture(env.DB, captureId, 'http://10.0.0.1/', null, 'default');
    const webhookId = 'whk_' + randomBytes(16).toString('hex');
    await seedWebhook(env.DB, webhookId, { tenantId: 'default', events: ['capture.failed'] });
    const hooks = [];
    try {
      const { ctx } = await runConsumer('wrl-captures', [makeMsg(captureId, { url: 'http://10.0.0.1/' })], {
        ...env,
        WEBHOOK_QUEUE: { send: async (m) => { hooks.push(m); }, sendBatch: async (ms) => { hooks.push(...ms.map((m) => m.body)); } },
      });
      await waitOnExecutionContext(ctx);
    } finally {
      await env.DB.prepare('DELETE FROM webhooks WHERE id = ?').bind(webhookId).run();
    }
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('failed');
    expect(record.error).toBe('Host resolves to a private IP address');
    expect(hooks.length).toBe(1);
  });

  it('retries a host that does not resolve, and keeps the reason for the last attempt', async () => {
    const captureId = makeId();
    const url = 'https://no-such-host.invalid/';
    await createCapture(env.DB, captureId, url, null, 'default');
    const msg = makeMsg(captureId, { url });
    const { result } = await runConsumer('wrl-captures', [msg]);
    expect(result.retryMessages.some((m) => m.msgId === msg.id)).toBe(true);
    expect((await getCapture(env.DB, captureId)).status).toBe('pending');

    await runConsumer('wrl-captures-dlq', [makeMsg(captureId, { url })]);
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('failed');
    expect(record.error).toBe('Could not resolve hostname. WRL tried 4 times.');
  });

  it('leaves a finished capture alone when its message comes again and the host is gone', async () => {
    const captureId = makeId();
    const url = 'https://no-such-host.invalid/';
    await createCapture(env.DB, captureId, url, null, 'default');
    await completeCapture(env.DB, captureId, { screenshot: 's', html: 'h' });
    const msg = makeMsg(captureId, { url });
    const { result } = await runConsumer('wrl-captures', [msg]);
    expect(result.explicitAcks).toContain(msg.id);
    expect((await getCapture(env.DB, captureId)).status).toBe('complete');
  });
});

// ---------------------------------------------------------------------------
// Analytics: a permanently failed capture sends a Capture Failed event
// ---------------------------------------------------------------------------

describe('queue consumer -- DLQ analytics event', () => {
  beforeEach(() => {
    fetchMock.activate();
    fetchMock.disableNetConnect();
  });
  afterEach(() => {
    fetchMock.deactivate();
  });

  it('sends Capture Failed to Pirsch with the capture source', async () => {
    const captureId = makeId();
    await createCapture(env.DB, captureId, 'https://example.com/', '198.51.100.7', 'gh-16527634');
    let captured;
    fetchMock.get('https://api.pirsch.io')
      .intercept({ path: '/api/v1/event', method: 'POST' })
      .reply(200, (req) => { captured = JSON.parse(req.body); return 'ok'; });

    const { ctx } = await runConsumer('wrl-captures-dlq', [makeMsg(captureId, { tenantId: 'gh-16527634', source: 'api', ua: 'curl/8.7.1' })]);
    await waitOnExecutionContext(ctx);

    expect(captured?.event_name).toBe('Capture Failed');
    expect(captured.event_meta).toEqual({ source: 'api' });
    expect(captured.user_agent).toBe('curl/8.7.1');
  });
});
