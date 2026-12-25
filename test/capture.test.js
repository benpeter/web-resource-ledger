import { env } from 'cloudflare:test';
import { fetchMock } from './fetch-mock.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { performCapture, captureHeaders, categorizeError, parseCloudflareTrace, holdsBackRequest, frozenAfterRequest } from '../src/capture.js';
import { createCapture, getCapture } from '../src/db.js';
import { unzipSync } from 'fflate';
import { PNG_BYTES, TEST_HTML, TEST_URL, TEST_IP, stubRenderer, consentNotDetectedRenderer } from './fixtures.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const TEST_ID = 'cap_ca91001234567890abcdef1234560001';
const TEST_ORIGIN = 'https://example.com';

// ---------------------------------------------------------------------------
// KV / R2 cleanup
// ---------------------------------------------------------------------------

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(TEST_ID).run();
  // Clean up any R2 artifacts from prior test
  const prefix = `captures/${TEST_ID}`;
  await Promise.all([
    env.BUCKET.delete(`${prefix}/screenshot.png`),
    env.BUCKET.delete(`${prefix}/screenshot-before.png`),
    env.BUCKET.delete(`${prefix}/rendered.html`),
    env.BUCKET.delete(`${prefix}/headers.json`),
  ]);
});

// ---------------------------------------------------------------------------
// fetchMock lifecycle
// ---------------------------------------------------------------------------

beforeEach(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect();
});

afterEach(() => {
  fetchMock.deactivate();
});

// ---------------------------------------------------------------------------
// performCapture -- orchestration tests
// ---------------------------------------------------------------------------

// A Wikipedia article crashed Cloudflare's browser at the screenshot in all four
// attempts, because each of them drew the page as large as the first (phase 0375).
describe('performCapture -- a page whose screenshot crashes the browser', () => {
  const LIGHT = { deviceScaleFactor: 1 };
  const LIGHTEST = { deviceScaleFactor: 1, pieceHeight: 4000 };
  const NO_SCREENSHOT = 'page.screenshot: Protocol error (Page.captureScreenshot): Unable to capture screenshot';

  /** Runs one attempt; the renderer fails with each of `errors` in turn, then it works. */
  const run = async (attempt, ...errors) => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const steps = [];
    const renderer = async (...args) => {
      const { viewport, keepScreenshot, ...step } = args[3];
      steps.push(step);
      if (errors.length > 0) throw new Error(errors.shift());
      return stubRenderer(...args);
    };
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, renderer, attempt);
    return { result, steps, record: await getCapture(env.DB, TEST_ID) };
  };

  it.each([[1, {}], [2, LIGHT], [3, LIGHTEST], [4, LIGHTEST]])('attempt %i starts lighter than the one before', async (attempt, step) => {
    expect((await run(attempt)).steps).toEqual([step]);
  });

  it.each([
    NO_SCREENSHOT,
    'page.screenshot: Timeout 90000ms exceeded.',
    'page.evaluate: Target crashed ',
    'The page stopped answering before the screenshot',
  ])('loads it again in the same attempt, one step lighter (%s)', async (error) => {
    const { steps, record } = await run(1, error);
    expect(steps).toEqual([{}, LIGHT]);
    expect(record.status).toBe('complete');
  });

  it('goes on with the next attempt when it crashes again, with the message it had', async () => {
    const { result, steps, record } = await run(2, NO_SCREENSHOT, NO_SCREENSHOT);
    expect(steps).toEqual([LIGHT, LIGHTEST]);
    expect(result).toEqual({ ok: false, retryable: true, error: 'The browser could not take a screenshot of this page' });
    expect(record.status).toBe('pending');
  });

  it('does not repeat the lightest step in the same attempt', async () => {
    expect((await run(4, NO_SCREENSHOT)).steps).toEqual([LIGHTEST]);
  });

  it('does not load a page again that failed for another reason', async () => {
    expect((await run(1, 'Deadline exceeded')).steps).toEqual([{}]);
  });

  it('leaves it to the next attempt when the first one took long', async () => {
    const start = Date.now();
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    let calls = 0;
    const renderer = async () => {
      calls++;
      vi.spyOn(Date, 'now').mockReturnValue(start + 241000);
      throw new Error(NO_SCREENSHOT);
    };
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, renderer, 1);
    vi.restoreAllMocks();
    expect(result.retryable).toBe(true);
    expect(calls).toBe(1);
  });
});

describe('performCapture -- successful capture', () => {
  it('transitions KV status to complete', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('complete');
  });

  it('writes R2 artifacts: screenshot.png and rendered.html', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const screenshot = await env.BUCKET.get(`captures/${TEST_ID}/screenshot.png`);
    await screenshot?.arrayBuffer(); // consume body to satisfy isolated storage
    const html = await env.BUCKET.get(`captures/${TEST_ID}/rendered.html`);
    await html?.text(); // consume body
    expect(screenshot).not.toBeNull();
    expect(html).not.toBeNull();
  });

  it('writes R2 artifact: headers.json', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const headers = await env.BUCKET.get(`captures/${TEST_ID}/headers.json`);
    await headers?.text(); // consume body
    expect(headers).not.toBeNull();
  });

  it('records artifact paths in KV record', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.artifacts.screenshot).toBe(`captures/${TEST_ID}/screenshot.png`);
    expect(record.artifacts.html).toBe(`captures/${TEST_ID}/rendered.html`);
    expect(record.artifacts.headers).toBe(`captures/${TEST_ID}/headers.json`);
  });

  it('keeps the title of the page with what the browser reported (phase 0322)', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const renderer = async (...args) => ({
      ...await stubRenderer(...args), html: '<html><head><title>Tom &amp; Jerry</title></head><body></body></html>', render: { httpStatus: 200 },
    });
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, renderer);
    expect((await getCapture(env.DB, TEST_ID)).render).toEqual({ httpStatus: 200, title: 'Tom & Jerry' });
  });

  it('returns ok with storedBytes', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);
    expect(result.ok).toBe(true);
    expect(result.storedBytes).toBeGreaterThan(0);
  });
});

describe('performCapture -- renderer failure: timeout', () => {
  const timeoutRenderer = async () => {
    throw new Error('Navigation timeout of 25000 ms exceeded');
  };

  it('leaves KV status as pending (retryable -- no KV write)', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, timeoutRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
  });

  it('returns { ok: false, retryable: true } for timeout', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, timeoutRenderer);
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
  });

  it('error message is user-safe (no stack trace) -- returned in result.error', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, timeoutRenderer);
    expect(result.error).toBe('Page did not finish loading within 20 seconds');
    expect(result.error).not.toContain('at ');
    expect(result.error).not.toContain('Error:');
  });
});

describe('performCapture -- renderer failure: HTML size limit (backlog #99)', () => {
  const sizeLimitRenderer = async () => {
    throw new Error('Page HTML exceeded 15 MB size limit');
  };

  it('transitions KV to failed with retryable=false', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, sizeLimitRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('failed');
    expect(record.retryable).toBe(false);
  });

  it('returns { ok: false, retryable: false }', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, sizeLimitRenderer);
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(false);
  });

  it('error message is user-safe', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, sizeLimitRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.error).toBe('The page\'s HTML is larger than 15 MB, more than WRL can sign in one capture');
    expect(record.error).not.toContain('at ');
  });
});

describe('performCapture -- the browser reported no response', () => {
  const noHeadersRenderer = async () => ({ ...await stubRenderer(), headers: null });

  it('capture completes (headers are optional)', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, noHeadersRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('complete');
  });

  it('headers.json R2 artifact is not written without headers', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, noHeadersRenderer);

    const headers = await env.BUCKET.get(`captures/${TEST_ID}/headers.json`);
    expect(headers).toBeNull();
  });

  it('artifacts record omits headers key', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, noHeadersRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.artifacts.headers).toBeUndefined();
  });
});

describe('performCapture -- renderer failure: network', () => {
  const failingRenderer = async () => {
    throw new Error('net::ERR_NAME_NOT_RESOLVED');
  };

  it('leaves KV pending (net::ERR is retryable -- no KV write)', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, failingRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
  });

  it('returns { ok: false, retryable: true }', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, failingRenderer);
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
  });
});

describe('performCapture -- KV terminal state on non-retryable, pending on retryable', () => {
  it('complete on success', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('complete');
  });

  it('pending on retryable renderer error (catch-all -- queue consumer retries)', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, async () => {
      throw new Error('unexpected internal error');
    });
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
  });

  it('pending on retryable navigation error (net::ERR)', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, async () => {
      throw new Error('net::ERR_CONNECTION_REFUSED');
    });
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
  });
});

// ---------------------------------------------------------------------------
// performCapture -- Playwright-specific errors
// ---------------------------------------------------------------------------

describe('performCapture -- Playwright-specific errors', () => {
  it('handles Playwright TimeoutError (name-based detection)', async () => {
    const playwrightTimeout = async () => {
      const err = new Error('page.goto: Timeout 25000ms exceeded');
      err.name = 'TimeoutError';
      throw err;
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, playwrightTimeout);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.error).toBe('Page did not finish loading within 20 seconds');
  });

  it('handles page crash as retryable', async () => {
    const crashRenderer = async () => {
      throw new Error('page.goto: Navigation failed because page crashed!');
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, crashRenderer);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.error).toBe('The browser tab crashed on this page, often because the page needs too much memory');
  });

  it('handles stale session (browser has been closed) as retryable', async () => {
    const staleRenderer = async () => {
      throw new Error('browser has been closed');
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, staleRenderer);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.error).toBe("WRL's browser stopped before the capture was done");
  });

  // Phase 0212 (backlog #15): heavy staging pages crashed the tab during the
  // screenshot, and the message fell through to "Capture could not be completed"
  it('says the tab crashed for Target crashed, and retries', async () => {
    const crashed = async () => {
      throw new Error('page.screenshot: Target crashed \nCall log:\n  - taking page screenshot\n');
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, crashed);
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.error).toBe('The browser tab crashed on this page, often because the page needs too much memory');
  });

  it('handles Target closed as retryable', async () => {
    const targetClosed = async () => {
      throw new Error('Target closed');
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, targetClosed);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.error).toBe("WRL's browser stopped before the capture was done");
  });

  it('handles session pool exhaustion as retryable', async () => {
    const poolExhausted = async () => {
      throw new Error('No browser session available: session pool is at capacity');
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, poolExhausted);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.error).toBe('WRL had no browser free for this capture');
  });
});

// ---------------------------------------------------------------------------
// performCapture -- new Playwright session lifecycle errors (#52)
// ---------------------------------------------------------------------------

describe('performCapture -- session lifecycle errors', () => {
  it('handles "Session expired" as retryable', async () => {
    const renderer = async () => { throw new Error('Session expired'); };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, renderer);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.error).toBe("WRL's browser stopped before the capture was done");
  });

  it('handles "session has been closed" as retryable', async () => {
    const renderer = async () => { throw new Error('session has been closed'); };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, renderer);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.error).toBe("WRL's browser stopped before the capture was done");
  });

  it('handles "Protocol error" as retryable', async () => {
    const renderer = async () => { throw new Error('Protocol error (Runtime.callFunctionOn): Session not found.'); };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, renderer);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.error).toBe("WRL's browser stopped before the capture was done");
  });

  it('handles "Connection refused" as retryable', async () => {
    const renderer = async () => { throw new Error('Connection refused'); };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, renderer);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.error).toBe("WRL's browser stopped before the capture was done");
  });

  it('handles "ECONNREFUSED" as retryable', async () => {
    const renderer = async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:9222'); };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, renderer);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.error).toBe("WRL's browser stopped before the capture was done");
  });
});

// ---------------------------------------------------------------------------
// performCapture -- concurrent execution
// ---------------------------------------------------------------------------

describe('performCapture -- concurrent execution', () => {
  const ID_A = 'cap_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const ID_B = 'cap_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM captures WHERE id IN (?, ?)').bind(ID_A, ID_B).run();
    const prefixA = `captures/${ID_A}`;
    const prefixB = `captures/${ID_B}`;
    await Promise.all([
      env.BUCKET.delete(`${prefixA}/screenshot.png`),
      env.BUCKET.delete(`${prefixA}/screenshot-before.png`),
      env.BUCKET.delete(`${prefixA}/rendered.html`),
      env.BUCKET.delete(`${prefixA}/headers.json`),
      env.BUCKET.delete(`${prefixB}/screenshot.png`),
      env.BUCKET.delete(`${prefixB}/screenshot-before.png`),
      env.BUCKET.delete(`${prefixB}/rendered.html`),
      env.BUCKET.delete(`${prefixB}/headers.json`),
    ]);
  });

  it('two captures with different IDs write separate KV records and R2 artifacts', async () => {
    fetchMock
      .get(TEST_ORIGIN)
      .intercept({ path: '/', method: 'GET' })
      .reply(200, 'ok', { headers: { 'content-type': 'text/html' } })
      .times(2);

    await createCapture(env.DB, ID_A, TEST_URL, TEST_IP, 'default');
    await createCapture(env.DB, ID_B, TEST_URL, TEST_IP, 'default');

    await Promise.all([
      performCapture(env, TEST_URL, TEST_IP, ID_A, 'default', undefined, stubRenderer),
      performCapture(env, TEST_URL, TEST_IP, ID_B, 'default', undefined, stubRenderer),
    ]);

    const recordA = await getCapture(env.DB, ID_A);
    const recordB = await getCapture(env.DB, ID_B);
    expect(recordA.status).toBe('complete');
    expect(recordB.status).toBe('complete');
    // Verify artifacts don't collide
    expect(recordA.artifacts.screenshot).toContain(ID_A);
    expect(recordB.artifacts.screenshot).toContain(ID_B);
  });
});

// ---------------------------------------------------------------------------
// captureHeaders -- unit tests
// ---------------------------------------------------------------------------

describe('captureHeaders -- Set-Cookie redaction', () => {
  it('redacts Set-Cookie value', async () => {
    fetchMock
      .get(TEST_ORIGIN)
      .intercept({ path: '/', method: 'GET' })
      .reply(200, 'ok', {
        headers: {
          'set-cookie': 'session=abc123; Path=/; HttpOnly',
          'content-type': 'text/html',
        },
      });

    const result = await captureHeaders(TEST_URL);
    const setCookieKey = Object.keys(result.headers).find(
      (k) => k.toLowerCase() === 'set-cookie',
    );
    expect(setCookieKey).toBeDefined();
    expect(result.headers[setCookieKey]).toBe('[redacted]');
    expect(result.headers[setCookieKey]).not.toContain('abc123');
  });

  it('does not expose cookie values in any header', async () => {
    fetchMock
      .get(TEST_ORIGIN)
      .intercept({ path: '/', method: 'GET' })
      .reply(200, 'ok', {
        headers: { 'set-cookie': 'token=supersecret; Secure' },
      });

    const result = await captureHeaders(TEST_URL);
    const allValues = Object.values(result.headers).join(' ');
    expect(allValues).not.toContain('supersecret');
  });
});

describe('captureHeaders -- non-sensitive header preservation', () => {
  it('preserves Content-Type header', async () => {
    fetchMock
      .get(TEST_ORIGIN)
      .intercept({ path: '/', method: 'GET' })
      .reply(200, 'ok', {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });

    const result = await captureHeaders(TEST_URL);
    const ctKey = Object.keys(result.headers).find(
      (k) => k.toLowerCase() === 'content-type',
    );
    expect(ctKey).toBeDefined();
    expect(result.headers[ctKey]).toMatch(/text\/html/);
  });
});

describe('captureHeaders -- status and statusText', () => {
  it('captures 200 status', async () => {
    fetchMock
      .get(TEST_ORIGIN)
      .intercept({ path: '/', method: 'GET' })
      .reply(200, 'ok');

    const result = await captureHeaders(TEST_URL);
    expect(result.status).toBe(200);
  });

  it('captures non-200 status', async () => {
    fetchMock
      .get(TEST_ORIGIN)
      .intercept({ path: '/', method: 'GET' })
      .reply(404, 'not found');

    const result = await captureHeaders(TEST_URL);
    expect(result.status).toBe(404);
  });

  it('captures statusText', async () => {
    fetchMock
      .get(TEST_ORIGIN)
      .intercept({ path: '/', method: 'GET' })
      .reply(200, 'ok');

    const result = await captureHeaders(TEST_URL);
    expect(typeof result.statusText).toBe('string');
  });
});

describe('captureHeaders -- redirect:manual behavior', () => {
  it('does not follow 301 redirects (returns 3xx directly)', async () => {
    fetchMock
      .get(TEST_ORIGIN)
      .intercept({ path: '/', method: 'GET' })
      .reply(301, '', {
        headers: { location: 'https://other.example.com/destination' },
      });

    const result = await captureHeaders(TEST_URL);
    // With redirect:'manual', the 3xx response is returned without following
    expect(result.status).toBeGreaterThanOrEqual(300);
    expect(result.status).toBeLessThan(400);
  });
});

describe('captureHeaders -- scheme guard', () => {
  it('throws for non-http/https schemes', async () => {
    await expect(captureHeaders('ftp://example.com/file')).rejects.toThrow(
      'Only http and https URLs are supported',
    );
  });
});

// ---------------------------------------------------------------------------
// Partial capture stub renderers
// ---------------------------------------------------------------------------

const partialRenderer = async () => ({
  screenshot: PNG_BYTES,
  html: TEST_HTML,
  partial: true,
  render: {
    waitUntilReached: 'domcontentloaded',
    timedOut: true,
    durationMs: 25000,
  },
});

const partialLoadRenderer = async () => ({
  screenshot: PNG_BYTES,
  html: TEST_HTML,
  partial: true,
  render: {
    waitUntilReached: 'load',
    timedOut: true,
    durationMs: 25000,
  },
});

const enrichedStubRenderer = async () => ({
  screenshot: PNG_BYTES,
  html: TEST_HTML,
  partial: false,
  render: {
    waitUntilReached: 'load',
    timedOut: false,
    durationMs: 3500,
    settleMs: 500,
    settleReason: 'idle',
  },
});

const stagesFullRenderer = async () => ({
  screenshot: PNG_BYTES,
  html: TEST_HTML,
  partial: false,
  render: {
    waitUntilReached: 'load',
    timedOut: false,
    durationMs: 8200,
    stages: {
      sessionAcquireMs: 120,
      contextSetupMs: 80,
      navigationMs: 3500,
      settleMs: 3010,
      consentMs: 800,
      screenshotMs: 450,
      contentMs: 40,
    },
  },
});

const stagesPartialRenderer = async () => ({
  screenshot: PNG_BYTES,
  html: TEST_HTML,
  partial: true,
  render: {
    waitUntilReached: 'domcontentloaded',
    timedOut: true,
    durationMs: 20500,
    stages: {
      sessionAcquireMs: 150,
      contextSetupMs: 90,
      navigationMs: 20000,
      settleMs: null,
      consentMs: null,
      screenshotMs: 200,
      contentMs: 60,
    },
  },
});

// ---------------------------------------------------------------------------
// performCapture -- partial capture (timeout with DOMContentLoaded)
// ---------------------------------------------------------------------------

describe('performCapture -- partial capture (timeout with DOMContentLoaded)', () => {
  it('transitions KV status to complete', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, partialRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('complete');
  });

  it('sets renderQuality to partial', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, partialRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.renderQuality).toBe('partial');
  });

  it('stores render metadata in KV record', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, partialRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.render.waitUntilReached).toBe('domcontentloaded');
    expect(record.render.timedOut).toBe(true);
    expect(record.render.durationMs).toBe(25000);
  });

  it('writes R2 artifacts: screenshot.png and rendered.html', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, partialRenderer);

    const screenshot = await env.BUCKET.get(`captures/${TEST_ID}/screenshot.png`);
    await screenshot?.arrayBuffer();
    const html = await env.BUCKET.get(`captures/${TEST_ID}/rendered.html`);
    await html?.text();
    expect(screenshot).not.toBeNull();
    expect(html).not.toBeNull();
  });

  it('builds a signed WACZ bundle that records the partial render', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, partialRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.wacz?.key).toBeTruthy();
    const obj = await env.BUCKET.get(record.wacz.key);
    const files = unzipSync(new Uint8Array(await obj.arrayBuffer()));
    const datapackage = JSON.parse(new TextDecoder().decode(files['datapackage.json']));
    expect(datapackage.captureQuality).toEqual({
      renderQuality: 'partial',
      waitUntilReached: 'domcontentloaded',
      timedOut: true,
    });
  });

  it('has the headers of the page', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const { headers } = await stubRenderer();
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, async () => ({ ...await partialRenderer(), headers }));

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.artifacts.headers).toBe(`captures/${TEST_ID}/headers.json`);
  });
});

describe('performCapture -- full capture quality in the WACZ', () => {
  it('signs captureQuality full into datapackage.json', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, consentNotDetectedRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    const obj = await env.BUCKET.get(record.wacz.key);
    const files = unzipSync(new Uint8Array(await obj.arrayBuffer()));
    const datapackage = JSON.parse(new TextDecoder().decode(files['datapackage.json']));
    expect(datapackage.captureQuality).toEqual({
      renderQuality: 'full',
      waitUntilReached: 'load',
      timedOut: false,
    });
  });

  it('stores and signs each further screenshot of a long page (phase 0330)', async () => {
    const second = new Uint8Array([137, 80, 78, 71, 2]);
    const third = new Uint8Array([137, 80, 78, 71, 3]);
    const moreScreenshots = [{ from: 8000, to: 16000 }, { from: 16000, to: 18060 }];
    const longRenderer = async (...args) => {
      const { keepScreenshot } = args[3];
      await keepScreenshot(second);
      await keepScreenshot(third);
      const result = await consentNotDetectedRenderer(...args);
      return { ...result, render: { ...result.render, pageHeight: 18060, screenshotHeight: 18060, screenshotClipped: false, moreScreenshots } };
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const { storedBytes } = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, longRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.artifacts).toMatchObject({ screenshot2: `captures/${TEST_ID}/screenshot-2.png`, screenshot3: `captures/${TEST_ID}/screenshot-3.png` });
    expect(new Uint8Array(await (await env.BUCKET.get(record.artifacts.screenshot3)).arrayBuffer())).toEqual(third);
    const bundle = new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer());
    expect(record.wacz.size).toBe(bundle.byteLength);
    expect(storedBytes).toBeGreaterThan(bundle.byteLength + second.byteLength + third.byteLength);
    const files = unzipSync(bundle);
    const warc = new TextDecoder('latin1').decode(files['archive/data.warc']);
    for (const n of [2, 3]) expect(warc).toMatch(new RegExp(`WARC-Target-URI: urn:wrl:screenshot:${n}:https?://\\S+\r\nWARC-Date: \\S+\r\nContent-Type: image/png\r\nContent-Length: 5\r\n\r\n.PNG\\x0${n}\r\n`));
    expect(JSON.parse(new TextDecoder().decode(files['datapackage.json'])).captureQuality.moreScreenshots).toEqual(moreScreenshots);
  });

  it('records a clipped screenshot and the page height (backlog #32)', async () => {
    const clippedRenderer = async (...args) => {
      const result = await consentNotDetectedRenderer(...args);
      return { ...result, render: { ...result.render, pageHeight: 21860, screenshotHeight: 8000, screenshotClipped: true } };
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, clippedRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.render.screenshotClipped).toBe(true);
    expect(record.render.pageHeight).toBe(21860);
    expect(record.render.screenshotHeight).toBe(8000);
    const obj = await env.BUCKET.get(record.wacz.key);
    const files = unzipSync(new Uint8Array(await obj.arrayBuffer()));
    const datapackage = JSON.parse(new TextDecoder().decode(files['datapackage.json']));
    expect(datapackage.captureQuality).toEqual({
      renderQuality: 'full',
      waitUntilReached: 'load',
      timedOut: false,
      pageHeight: 21860,
      screenshotHeight: 8000,
      screenshotClipped: true,
    });
  });

  it('signs how high the window was, and which screenshot stands in for the last one (phase 0308)', async () => {
    const fallbackRenderer = async (...args) => {
      const result = await consentNotDetectedRenderer(...args);
      return { ...result, partial: true, render: { ...result.render, windowHeight: 5295, screenshotFallback: 'earlier' } };
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, fallbackRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer()));
    expect(JSON.parse(new TextDecoder().decode(files['datapackage.json'])).captureQuality).toEqual({
      renderQuality: 'partial',
      waitUntilReached: 'load',
      timedOut: false,
      windowHeight: 5295,
      screenshotFallback: 'earlier',
    });
  });

  it('signs which part of the screenshot is blank (phase 0329)', async () => {
    const blankRenderer = async (...args) => {
      const result = await consentNotDetectedRenderer(...args);
      return { ...result, partial: true, render: { ...result.render, screenshotBlank: [{ from: 752, to: 6361 }] } };
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, blankRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.render.screenshotBlank).toEqual([{ from: 752, to: 6361 }]);
    const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer()));
    expect(JSON.parse(new TextDecoder().decode(files['datapackage.json'])).captureQuality).toEqual({
      renderQuality: 'partial',
      waitUntilReached: 'load',
      timedOut: false,
      screenshotBlank: [{ from: 752, to: 6361 }],
    });
  });

  it('signs how much of a box that scrolls the screenshot shows (phase 0373)', async () => {
    const boxRenderer = async (...args) => {
      const result = await consentNotDetectedRenderer(...args);
      return { ...result, render: { ...result.render, scrollBox: { shown: 612, height: 2575 } } };
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, boxRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.render.scrollBox).toEqual({ shown: 612, height: 2575 });
    const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer()));
    expect(JSON.parse(new TextDecoder().decode(files['datapackage.json'])).captureQuality.scrollBox).toEqual({ shown: 612, height: 2575 });
  });

  it('signs that the screenshot has one pixel per CSS pixel (phase 0375)', async () => {
    const lightRenderer = async (...args) => {
      const result = await consentNotDetectedRenderer(...args);
      return { ...result, render: { ...result.render, screenshotScale: 1 } };
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, lightRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.renderQuality).toBe('full');
    expect(record.render.screenshotScale).toBe(1);
    const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer()));
    expect(JSON.parse(new TextDecoder().decode(files['datapackage.json'])).captureQuality.screenshotScale).toBe(1);
  });

  it('records a page that hit the subresource cap as partial (backlog #98)', async () => {
    const overCapRenderer = async (...args) => {
      const result = await consentNotDetectedRenderer(...args);
      return { ...result, partial: true, render: { ...result.render, subresourceLimitReached: true } };
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, overCapRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.renderQuality).toBe('partial');
    expect(record.render.subresourceLimitReached).toBe(true);
    const obj = await env.BUCKET.get(record.wacz.key);
    const files = unzipSync(new Uint8Array(await obj.arrayBuffer()));
    const datapackage = JSON.parse(new TextDecoder().decode(files['datapackage.json']));
    expect(datapackage.captureQuality).toEqual({
      renderQuality: 'partial',
      waitUntilReached: 'load',
      timedOut: false,
      subresourceLimitReached: true,
    });
  });

  it('records a page that hit the size cap as partial (backlog #99)', async () => {
    const overCapRenderer = async (...args) => {
      const result = await consentNotDetectedRenderer(...args);
      return { ...result, partial: true, render: { ...result.render, sizeLimitReached: true } };
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, overCapRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.renderQuality).toBe('partial');
    expect(record.render.sizeLimitReached).toBe(true);
    const obj = await env.BUCKET.get(record.wacz.key);
    const files = unzipSync(new Uint8Array(await obj.arrayBuffer()));
    const datapackage = JSON.parse(new TextDecoder().decode(files['datapackage.json']));
    expect(datapackage.captureQuality).toEqual({
      renderQuality: 'partial',
      waitUntilReached: 'load',
      timedOut: false,
      sizeLimitReached: true,
    });
  });
});

// Backlog #105: on ad-heavy pages the screenshot set off hundreds of new
// requests (merriam-webster: 674 during one screenshot, 28 s). Once the page
// has settled and been scrolled, WRL holds back new requests while it takes
// the screenshots; the consent step in between may still load.
describe('holdsBackRequest -- no new loads while WRL takes the screenshots (backlog #105)', () => {
  it('lets every request through before the page is frozen', () => {
    expect(holdsBackRequest({ frozen: false, isMainFrameNavigation: false })).toBe(false);
  });

  it('holds back a request once the page is frozen', () => {
    expect(holdsBackRequest({ frozen: true, isMainFrameNavigation: false })).toBe(true);
  });

  it('lets a navigation of the page itself through, so a reload is not broken', () => {
    expect(holdsBackRequest({ frozen: true, isMainFrameNavigation: true })).toBe(false);
  });

  // The reloaded document loads its scripts, styles and fetches after the
  // navigation request: they must not be held back (integration test
  // "captures the reloaded page when the reload starts while the second
  // screenshot is taken" lost its fetched fragment).
  it('lifts the freeze when the page navigates, so the new document can load', () => {
    expect(frozenAfterRequest({ frozen: true, isMainFrameNavigation: true })).toBe(false);
  });

  it('keeps the freeze for any other request', () => {
    expect(frozenAfterRequest({ frozen: true, isMainFrameNavigation: false })).toBe(true);
    expect(frozenAfterRequest({ frozen: false, isMainFrameNavigation: false })).toBe(false);
  });
});

describe('performCapture -- requests held back during the screenshots (backlog #105)', () => {
  it('records how many and signs it into the WACZ', async () => {
    const heldBackRenderer = async (...args) => {
      const result = await consentNotDetectedRenderer(...args);
      return { ...result, render: { ...result.render, requestsHeldBack: 12 } };
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, heldBackRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.render.requestsHeldBack).toBe(12);
    const obj = await env.BUCKET.get(record.wacz.key);
    const files = unzipSync(new Uint8Array(await obj.arrayBuffer()));
    const datapackage = JSON.parse(new TextDecoder().decode(files['datapackage.json']));
    expect(datapackage.captureQuality.requestsHeldBack).toBe(12);
  });
});

describe('performCapture -- the status the site answered the browser with (backlog #101)', () => {
  it('records it on the capture and signs it into the WACZ', async () => {
    const blockedRenderer = async (...args) => {
      const result = await consentNotDetectedRenderer(...args);
      return { ...result, render: { ...result.render, httpStatus: 403 } };
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, blockedRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('full');
    expect(record.render.httpStatus).toBe(403);
    const obj = await env.BUCKET.get(record.wacz.key);
    const files = unzipSync(new Uint8Array(await obj.arrayBuffer()));
    const datapackage = JSON.parse(new TextDecoder().decode(files['datapackage.json']));
    expect(datapackage.captureQuality).toEqual({
      renderQuality: 'full',
      waitUntilReached: 'load',
      timedOut: false,
      httpStatus: 403,
    });
  });
});

// Cloudflare runs browser sessions in different places, and the place changes
// what a site shows: consent banners in Los Angeles that Dallas doesn't get
// (backlog #108). The renderer reads the session's location from
// https://www.cloudflare.com/cdn-cgi/trace inside the browser.
describe('parseCloudflareTrace', () => {
  it('reads the data center and the country', () => {
    const trace = 'fl=123f45\nh=www.cloudflare.com\nip=203.0.113.9\nts=1764061200.1\nvisit_scheme=https\ncolo=LAX\nhttp=http/2\nloc=US\ntls=TLSv1.3\n';
    expect(parseCloudflareTrace(trace)).toEqual({ colo: 'LAX', country: 'US' });
  });

  it('gives null for anything that is not a trace', () => {
    expect(parseCloudflareTrace('')).toBeNull();
    expect(parseCloudflareTrace(null)).toBeNull();
    expect(parseCloudflareTrace('<html>blocked</html>')).toBeNull();
    expect(parseCloudflareTrace('colo=<script>\nloc=US')).toBeNull();
    expect(parseCloudflareTrace('colo=LAX\nloc=united states')).toBeNull();
  });
});

describe('performCapture -- where the browser loaded the page from (backlog #108)', () => {
  const locatedRenderer = async (...args) => ({
    ...await consentNotDetectedRenderer(...args),
    browserLocation: { colo: 'LAX', country: 'US' },
  });

  it('records it in captureSettings and signs it into the WACZ', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, locatedRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('complete');
    expect(record.captureSettings.browserLocation).toEqual({ colo: 'LAX', country: 'US' });
    expect(record.captureSettings.consent.result).toBe('notDetected');
    const obj = await env.BUCKET.get(record.wacz.key);
    const files = unzipSync(new Uint8Array(await obj.arrayBuffer()));
    const datapackage = JSON.parse(new TextDecoder().decode(files['datapackage.json']));
    expect(datapackage.captureSettings.browserLocation).toEqual({ colo: 'LAX', country: 'US' });
  });

  it('leaves it out when the renderer could not read it', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, consentNotDetectedRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.captureSettings).not.toHaveProperty('browserLocation');
  });
});

// ---------------------------------------------------------------------------
// performCapture -- partial capture with load event
// ---------------------------------------------------------------------------

describe('performCapture -- partial capture with load event', () => {
  it('stores waitUntilReached as load', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, partialLoadRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.render.waitUntilReached).toBe('load');
  });

  it('still sets renderQuality to partial', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, partialLoadRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.renderQuality).toBe('partial');
  });
});

// ---------------------------------------------------------------------------
// performCapture -- partial capture failure paths
// ---------------------------------------------------------------------------

describe('performCapture -- partial capture failure paths', () => {
  it('deadline exceeded in renderer -> KV stays pending, retryable', async () => {
    const deadlineRenderer = async () => {
      throw new Error('Deadline exceeded before partial capture could complete');
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, deadlineRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.error).toBe('Page did not finish loading within 20 seconds');
  });

  it('zero-byte timeout (bot protection) -> KV failed, not retryable', async () => {
    const botBlockRenderer = async () => {
      throw new Error('Target site did not respond (possible bot protection or geo-restriction)');
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, botBlockRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('failed');
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(false);
    expect(record.error).toBe('The site did not respond, possibly because it blocks automated visits or this region');
  });

  it('existing timeout (no DOMContentLoaded) -> KV stays pending, retryable', async () => {
    const timeoutRenderer = async () => {
      throw new Error('Navigation timeout of 25000 ms exceeded');
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, timeoutRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('pending');
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.error).toBe('Page did not finish loading within 20 seconds');
  });
});

// ---------------------------------------------------------------------------
// performCapture -- full capture with render metadata
// ---------------------------------------------------------------------------

describe('performCapture -- full capture with render metadata', () => {
  it('sets renderQuality to full', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, enrichedStubRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.renderQuality).toBe('full');
  });

  it('stores render metadata for full captures', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, enrichedStubRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.render.waitUntilReached).toBe('load');
    expect(record.render.timedOut).toBe(false);
  });

  it('stores settle telemetry in render metadata', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, enrichedStubRenderer);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.render.settleMs).toBe(500);
    expect(record.render.settleReason).toBe('idle');
  });
});

// ---------------------------------------------------------------------------
// performCapture -- legacy renderer (backward compat)
// ---------------------------------------------------------------------------

describe('performCapture -- legacy renderer (backward compat)', () => {
  it('record has renderQuality full', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.renderQuality).toBe('full');
  });

  it('record has no render metadata', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stubRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.render).toBeFalsy();
  });
});

// ---------------------------------------------------------------------------
// performCapture -- stage-level timings
// ---------------------------------------------------------------------------

describe('performCapture -- stage-level timings', () => {
  const STAGE_KEYS = ['sessionAcquireMs', 'contextSetupMs', 'navigationMs', 'settleMs', 'consentMs', 'screenshotMs', 'contentMs'];

  it('stores full-capture stages in KV record', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stagesFullRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.render.stages).toBeDefined();
    for (const key of STAGE_KEYS) {
      expect(typeof record.render.stages[key]).toBe('number');
    }
  });

  it('stores partial-capture stages with null for skipped stages', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, stagesPartialRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.render.stages).toBeDefined();
    expect(record.render.stages.settleMs).toBeNull();
    expect(record.render.stages.consentMs).toBeNull();
    expect(typeof record.render.stages.sessionAcquireMs).toBe('number');
    expect(typeof record.render.stages.navigationMs).toBe('number');
    expect(typeof record.render.stages.screenshotMs).toBe('number');
    expect(typeof record.render.stages.contentMs).toBe('number');
  });

  it('omits stages for legacy renderers without stage data', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, enrichedStubRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.render).toBeDefined();
    expect(record.render.stages).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// performCapture -- consent error in renderer
// ---------------------------------------------------------------------------

describe('performCapture -- consent error in renderer', () => {
  const consentErrorRenderer = async () => ({
    screenshot: PNG_BYTES,
    html: TEST_HTML,
    partial: false,
    render: {
      waitUntilReached: 'load',
      timedOut: false,
      durationMs: 4000,
      settleMs: 500,
      settleReason: 'idle',
    },
    consent: { status: 'failed', cmp: null, durationMs: 0, _error: { name: 'TypeError', message: 'Cannot read properties of null' } },
    screenshotBefore: PNG_BYTES,
  });

  it('capture completes when consent throws', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, consentErrorRenderer);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('complete');
  });

  it('sets renderQuality to full despite consent error', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, consentErrorRenderer);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.renderQuality).toBe('full');
  });

  it('captureSettings shows consent result as failed', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, consentErrorRenderer);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.captureSettings.consent.result).toBe('failed');
  });
});

// Phase 0216 (backlog #51)
describe('performCapture -- why consent failed, overlays and paywall signals', () => {
  it('records failureReason next to a failed consent result', async () => {
    const errorRenderer = async () => ({
      screenshot: PNG_BYTES,
      html: TEST_HTML,
      partial: false,
      render: { waitUntilReached: 'load', timedOut: false, durationMs: 4000, settleMs: 500, settleReason: 'idle' },
      consent: { status: 'failed', cmp: null, durationMs: 0, _error: { name: 'TypeError', message: 'x' } },
      screenshotBefore: PNG_BYTES,
    });
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, errorRenderer);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.captureSettings.consent.result).toBe('failed');
    expect(record.captureSettings.consent.failureReason).toBe('error');
  });

  it('signs overlayCoverage and paywallSignals into the WACZ', async () => {
    const overlayRenderer = async (...args) => {
      const result = await consentNotDetectedRenderer(...args);
      return { ...result, render: { ...result.render, overlayCoverage: 0.58, paywallSignals: ['isAccessibleForFree'] } };
    };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, overlayRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.render.overlayCoverage).toBe(0.58);
    const obj = await env.BUCKET.get(record.wacz.key);
    const files = unzipSync(new Uint8Array(await obj.arrayBuffer()));
    const datapackage = JSON.parse(new TextDecoder().decode(files['datapackage.json']));
    expect(datapackage.captureQuality.overlayCoverage).toBe(0.58);
    expect(datapackage.captureQuality.paywallSignals).toEqual(['isAccessibleForFree']);
  });
});

// ---------------------------------------------------------------------------
// categorizeError -- named export
// ---------------------------------------------------------------------------

describe('categorizeError -- is a named export from capture.js', () => {
  it('is a function', () => {
    expect(typeof categorizeError).toBe('function');
  });

  it('returns retryable: true for timeout errors', () => {
    const result = categorizeError(new Error('Navigation timeout of 25000 ms exceeded'));
    expect(result.retryable).toBe(true);
    expect(typeof result.message).toBe('string');
  });

  it('returns retryable: false for non-retryable errors', () => {
    const result = categorizeError(new Error('Page HTML exceeded 15 MB size limit'));
    expect(result.retryable).toBe(false);
    expect(typeof result.message).toBe('string');
  });

  it('returns retryable: false for render failure (error page detection)', () => {
    const result = categorizeError(new Error('Captured page is not target content (chromium-error-page)'));
    expect(result.retryable).toBe(false);
    expect(result.message).toBe('The browser showed an error page instead of the site');
  });
});

// ---------------------------------------------------------------------------
// performCapture -- error page detection
// ---------------------------------------------------------------------------

describe('performCapture -- error page detection (render failure)', () => {
  const chromiumErrorRenderer = async () => {
    throw new Error('Captured page is not target content (chromium-error-page)');
  };

  const blankPageRenderer = async () => {
    throw new Error('Captured page is not target content (blank-page)');
  };

  it('fails capture as non-retryable for chromium error page', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, chromiumErrorRenderer);

    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(false);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('failed');
    expect(record.error).toBe('The browser showed an error page instead of the site');
  });

  it('fails capture as non-retryable for blank page', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    const result = await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, blankPageRenderer);

    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(false);
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.status).toBe('failed');
    expect(record.error).toBe('The page loaded but showed nothing (blank page)');
  });
});

describe('performCapture -- caller-chosen viewport (backlog #66)', () => {
  it('passes the viewport to the renderer and signs it into captureSettings', async () => {
    let seen;
    const renderer = async (e, u, id, options) => { seen = options; return consentNotDetectedRenderer(e, u, id, options); };
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, renderer, 1, false, { width: 390, height: 844 });

    expect(seen).toEqual({ viewport: { width: 390, height: 844 }, keepScreenshot: expect.any(Function) });
    const record = await getCapture(env.DB, TEST_ID);
    expect(record.captureSettings.viewport).toEqual({ width: 390, height: 844 });
    const obj = await env.BUCKET.get(record.wacz.key);
    const files = unzipSync(new Uint8Array(await obj.arrayBuffer()));
    const datapackage = JSON.parse(new TextDecoder().decode(files['datapackage.json']));
    expect(datapackage.captureSettings.viewport).toEqual({ width: 390, height: 844 });
  });

  it('records the default 1280x720 when the caller did not choose one', async () => {
    await createCapture(env.DB, TEST_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, TEST_ID, 'default', undefined, consentNotDetectedRenderer);

    const record = await getCapture(env.DB, TEST_ID);
    expect(record.captureSettings.viewport).toEqual({ width: 1280, height: 720 });
  });
});
