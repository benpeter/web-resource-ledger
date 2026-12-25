/**
 * Failure reasons users can act on (phase 0121).
 *
 * - A capture keeps the reason of its last failed attempt, so a capture that
 *   runs out of retries says why instead of "permanently failed after all
 *   retry attempts".
 * - A Cloudflare challenge page fails the capture instead of being signed and
 *   stored as if it were the page (GH #317).
 * - Network and screenshot errors get plain messages.
 * - The dashboard shows the reason in the capture list.
 */
import { env, createExecutionContext, createMessageBatch, getQueueResult } from 'cloudflare:test';
import { fetchMock } from './fetch-mock.js';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import worker from '../src/index.js';
import { performCapture, categorizeError, classifyBotCheck, browserErrorReason, browserUserAgent, CAPTURE_MAX_ATTEMPTS } from '../src/capture.js';
import { createCapture, getCapture, recordAttemptError, completeCapture } from '../src/db.js';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';
import { TEST_URL, TEST_IP } from './fixtures.js';

const BOT_CHECK_MESSAGE =
  'The site showed a Cloudflare bot check instead of the page, so WRL did not capture it. Failed captures are not counted or billed.';

function capId() {
  return 'cap_' + crypto.randomUUID().replace(/-/g, '');
}

async function rawError(captureId) {
  const row = await env.DB.prepare('SELECT status, error FROM captures WHERE id = ?').bind(captureId).first();
  return row;
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM captures').run();
  fetchMock.activate();
  fetchMock.disableNetConnect();
  // Header fetch runs alongside rendering; answer it so it never hits the network.
  fetchMock.get(new URL(TEST_URL).origin).intercept({ path: () => true, method: () => true }).reply(200, '', { headers: { 'content-type': 'text/html' } }).persist();
});

afterEach(() => {
  fetchMock.deactivate();
});

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

describe('categorizeError -- messages users can act on', () => {
  it('explains a blank page instead of quoting the internal reason code', () => {
    const r = categorizeError(new Error('Captured page is not target content (blank-page)'));
    expect(r.message).toBe('The page loaded but showed nothing (blank page)');
    expect(r.retryable).toBe(false);
  });

  it('names the status when the site answered a blank page with an error', () => {
    const r = categorizeError(new Error('Captured page is not target content (blank-page, http 403)'));
    expect(r.message).toBe('The site answered HTTP 403 and the page showed nothing (blank page)');
    expect(r.retryable).toBe(false);
  });

  it('explains a browser error page', () => {
    const r = categorizeError(new Error('Captured page is not target content (chromium-error-page)'));
    expect(r.message).toBe('The browser showed an error page instead of the site');
    expect(r.retryable).toBe(false);
  });

  // Phase 0306: x.com answers WRL's browser HTTP 403 with nothing in it, and
  // Chromium then shows its own error page.
  it('says that the site refused when it answered 401, 403 or 451 with nothing in it', () => {
    for (const status of [401, 403, 451]) {
      expect(categorizeError(new Error(`Captured page is not target content (chromium-error-page, http ${status})`))).toEqual({
        message: `The site refused WRL's browser (HTTP ${status})`,
        retryable: false,
      });
    }
  });

  it('names any other status of an answer with nothing in it, and retries 429 and 5xx', () => {
    const outcome = (status) => categorizeError(new Error(`Captured page is not target content (chromium-error-page, http ${status})`));
    expect(outcome(404)).toEqual({ message: 'The site answered HTTP 404 with an empty page', retryable: false });
    expect(outcome(429)).toEqual({ message: 'The site answered HTTP 429 with an empty page', retryable: true });
    expect(outcome(503)).toEqual({ message: 'The site answered HTTP 503 with an empty page', retryable: true });
  });

  it('says that a site has no working https, and does not try again', () => {
    expect(categorizeError(new Error('Site without https, refused by the browser'))).toEqual({
      message: 'This site has no working https, and the browser WRL uses refuses such sites',
      retryable: false,
    });
  });

  it("a Cloudflare block page is named as such, not as a bot check", () => {
    expect(categorizeError(new Error('Bot check: Cloudflare block page (title, error-details)'))).toEqual({
      message: 'The site showed a Cloudflare block page instead of the page, so WRL did not capture it. Failed captures are not counted or billed.',
      retryable: false,
    });
  });

  it('a bot check fails for good with a message that says what happened and what it costs', () => {
    expect(categorizeError(new Error('Bot check: Cloudflare challenge (title, challenge-platform)'))).toEqual({
      message: BOT_CHECK_MESSAGE,
      retryable: false,
    });
  });

  it('a DataDome bot check is named as DataDome, not Cloudflare (backlog #100)', () => {
    expect(categorizeError(new Error('Bot check: DataDome challenge (datadome-config, captcha-delivery)'))).toEqual({
      message: 'The site showed a DataDome bot check instead of the page, so WRL did not capture it. Failed captures are not counted or billed.',
      retryable: false,
    });
  });

  it('a screenshot the browser could not take is named as such and retried', () => {
    expect(
      categorizeError(new Error('page.screenshot: Protocol error (Page.captureScreenshot): Unable to capture screenshot')),
    ).toEqual({ message: 'The browser could not take a screenshot of this page', retryable: true });
  });

  it('a screenshot that takes longer than its time limit is a screenshot failure, not a page that did not load', () => {
    const err = new Error('page.screenshot: Timeout 90000ms exceeded.\nCall log:\n  - taking page screenshot\n  - waiting for fonts to load...\n  - fonts loaded\n');
    err.name = 'TimeoutError';
    expect(categorizeError(err)).toEqual({ message: 'The browser could not take a screenshot of this page', retryable: true });
  });

  it('a page that stops answering before the screenshot is a screenshot failure', () => {
    expect(categorizeError(new Error('The page stopped answering before the screenshot'))).toEqual({
      message: 'The browser could not take a screenshot of this page',
      retryable: true,
    });
  });

  it('an address that does not resolve is named', () => {
    expect(categorizeError(new Error('page.goto: net::ERR_NAME_NOT_RESOLVED at https://nope.invalid/'))).toEqual({
      message: "The site's address could not be found (DNS)",
      retryable: true,
    });
  });

  it('a refused connection is named', () => {
    expect(categorizeError(new Error('page.goto: net::ERR_CONNECTION_REFUSED at https://x.example/'))).toEqual({
      message: 'The site refused the connection',
      retryable: true,
    });
  });

  it('an invalid TLS certificate fails for good, since retrying cannot fix it', () => {
    expect(categorizeError(new Error('page.goto: net::ERR_CERT_DATE_INVALID at https://x.example/'))).toEqual({
      message: "The site's TLS certificate is not valid",
      retryable: false,
    });
  });

  it('a page that stops answering during the scroll is named', () => {
    expect(categorizeError(new Error('The page stopped answering while it was scrolled'))).toEqual({
      message: 'The page stopped answering while WRL scrolled it',
      retryable: true,
    });
  });

  it('a page that stops answering during the checks before the scroll is named', () => {
    expect(categorizeError(new Error('The page stopped answering while it was checked'))).toEqual({
      message: 'The page stopped answering while WRL checked it',
      retryable: true,
    });
  });

  it('other navigation errors keep the general message', () => {
    expect(categorizeError(new Error('page.goto: net::ERR_ABORTED at https://x.example/'))).toEqual({
      message: "WRL's browser could not open this address",
      retryable: true,
    });
  });

  // Phase 0371: nasa.gov/image-of-the-day failed twice with "Capture could not
  // be completed", because Playwright wrote "Page crashed" on the last attempt
  it('says that the tab crashed, however Playwright writes it', () => {
    for (const text of ['page.goto: Page crashed\nCall log:\n  - navigating to "https://x.example/", waiting until "load"\n', 'page.goto: Navigation failed because page crashed!', 'page.evaluate: Target crashed ']) {
      expect(categorizeError(new Error(text))).toEqual({
        message: 'The browser tab crashed on this page, often because the page needs too much memory',
        retryable: true,
      });
    }
  });

  it('says how large the page is when that is over the limit', () => {
    const error = Object.assign(new Error('page.evaluate: Target crashed '), { pageBytes: 285126534 });
    expect(categorizeError(error)).toEqual({
      message: 'The browser tab crashed on this page, often because the page needs too much memory. The files of this page add up to 272 MB',
      retryable: true,
    });
  });

  it('says that the site closed the connection', () => {
    for (const code of ['ERR_CONNECTION_RESET', 'ERR_CONNECTION_CLOSED', 'ERR_EMPTY_RESPONSE', 'ERR_HTTP2_PROTOCOL_ERROR']) {
      expect(categorizeError(new Error(`page.goto: net::${code} at https://x.example/`))).toEqual({
        message: 'The site closed the connection before it sent the page',
        retryable: true,
      });
    }
  });

  it('says that the page stopped answering when its content could not be read', () => {
    expect(categorizeError(new Error('Content extraction timeout'))).toEqual({
      message: 'The page stopped answering while WRL read it',
      retryable: true,
    });
  });

  it('says in plain words when the browser is the problem', () => {
    const message = (text) => categorizeError(new Error(text)).message;
    for (const text of ['Target closed', 'browser has been closed', 'Session expired', 'Protocol error (Runtime.callFunctionOn): Session not found.', 'connect ECONNREFUSED 127.0.0.1:9222']) {
      expect(message(text)).toBe("WRL's browser stopped before the capture was done");
    }
    expect(message('No browser session available: session pool is at capacity')).toBe('WRL had no browser free for this capture');
    expect(message('Render deadline exceeded')).toBe('The capture was not done after 10 minutes, so WRL stopped it');
  });

  it('admits it when WRL does not know the reason', () => {
    expect(categorizeError(new Error('something new'))).toEqual({
      message: 'The capture failed, and WRL does not know why',
      retryable: true,
    });
  });
});

// ---------------------------------------------------------------------------
// Challenge detection
// ---------------------------------------------------------------------------

describe('classifyBotCheck -- two signals before a page counts as a challenge', () => {
  it('the Cloudflare challenge title plus its script is a challenge', () => {
    const r = classifyBotCheck({ title: 'Just a moment...', hasChallengeOptions: false, hasChallengeScript: true, hasChallengeMarkup: false });
    expect(r.detected).toBe(true);
    expect(r.vendor).toBe('cloudflare');
    expect(r.signals).toEqual(['title', 'challenge-platform']);
  });

  it('the old "Attention Required" title plus challenge options is a challenge', () => {
    const r = classifyBotCheck({ title: 'Attention Required! | Cloudflare', hasChallengeOptions: true, hasChallengeScript: false, hasChallengeMarkup: false });
    expect(r.detected).toBe(true);
  });

  it('script and markup without the title is a challenge (localized titles)', () => {
    const r = classifyBotCheck({ title: 'Un instant…', hasChallengeOptions: false, hasChallengeScript: true, hasChallengeMarkup: true });
    expect(r.detected).toBe(true);
  });

  it('the title alone is not enough (a blog post can be called "Just a moment...")', () => {
    const r = classifyBotCheck({ title: 'Just a moment...', hasChallengeOptions: false, hasChallengeScript: false, hasChallengeMarkup: false });
    expect(r.detected).toBe(false);
  });

  it('a normal page is not a challenge', () => {
    const r = classifyBotCheck({ title: 'Example Domain', hasChallengeOptions: false, hasChallengeScript: false, hasChallengeMarkup: false });
    expect(r.detected).toBe(false);
    expect(r.signals).toEqual([]);
  });

  // "Sorry, you have been blocked" (ituporanga.sc.gov.br, 2026-12-24): the
  // title of the old captcha page and none of the challenge parts.
  it('the Cloudflare block page is one, by its title and its error details', () => {
    const r = classifyBotCheck({ title: 'Attention Required! | Cloudflare', hasChallengeOptions: false, hasChallengeScript: false, hasChallengeMarkup: false, hasErrorDetails: true });
    expect(r).toEqual({ detected: true, blocked: true, vendor: 'cloudflare', signals: ['title', 'error-details'] });
  });

  it("Cloudflare's other error pages are not: their error details come without that title, even next to its script", () => {
    const r = classifyBotCheck({ title: 'example.com | 522: Connection timed out', hasChallengeOptions: false, hasChallengeScript: true, hasChallengeMarkup: false, hasErrorDetails: true });
    expect(r.detected).toBe(false);
  });

  it('a challenge that also has error details counts as a challenge', () => {
    const r = classifyBotCheck({ title: 'Attention Required! | Cloudflare', hasChallengeOptions: true, hasChallengeScript: true, hasChallengeMarkup: false, hasErrorDetails: true });
    expect(r.detected).toBe(true);
    expect(r.blocked).toBe(false);
  });

  // nytimes.com and etsy.com answer WRL's browser with a 403 DataDome page:
  // `var dd={...}` and a script from ct.captcha-delivery.com that puts the
  // captcha in an iframe (backlog #100, checked 2026-11-25).
  it("DataDome's config plus its captcha script is a DataDome challenge", () => {
    const r = classifyBotCheck({ title: 'nytimes.com', hasChallengeOptions: false, hasChallengeScript: false, hasChallengeMarkup: false, hasDataDomeConfig: true, hasDataDomeCaptcha: true });
    expect(r.detected).toBe(true);
    expect(r.vendor).toBe('datadome');
    expect(r.signals).toEqual(['datadome-config', 'captcha-delivery']);
  });

  it("DataDome's captcha script alone is not enough", () => {
    const r = classifyBotCheck({ title: 'etsy.com', hasChallengeOptions: false, hasChallengeScript: false, hasChallengeMarkup: false, hasDataDomeConfig: false, hasDataDomeCaptcha: true });
    expect(r.detected).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Chromium's own error page
// ---------------------------------------------------------------------------

describe('browserErrorReason -- why Chromium shows its own error page', () => {
  const blocked = 'page.goto: net::ERR_BLOCKED_BY_CLIENT at http://textfiles.com/';

  it('names the status of an answer of 400 or higher', () => {
    expect(browserErrorReason({ url: 'https://x.com/NASA', errorText: 'net::ERR_HTTP_RESPONSE_CODE_FAILURE', httpStatus: 403, blockedByWrl: false }))
      .toBe('Captured page is not target content (chromium-error-page, http 403)');
  });

  it('names no status when nothing answered, or when the last answer was fine', () => {
    expect(browserErrorReason({ url: 'https://example.com/', errorText: 'net::ERR_CONNECTION_REFUSED', httpStatus: null, blockedByWrl: false })).toBeNull();
    expect(browserErrorReason({ url: 'https://example.com/', errorText: undefined, httpStatus: 200, blockedByWrl: false })).toBeNull();
    // An error answer whose script then goes to a host that does not answer
    expect(browserErrorReason({ url: 'https://example.com/', errorText: 'net::ERR_CONNECTION_REFUSED', httpStatus: 404, blockedByWrl: false })).toBeNull();
  });

  it('recognises the block of a site without https', () => {
    expect(browserErrorReason({ url: 'http://textfiles.com/', errorText: blocked, httpStatus: null, blockedByWrl: false }))
      .toBe('Site without https, refused by the browser');
  });

  it('does not say so when WRL blocked requests itself, or for an https address', () => {
    expect(browserErrorReason({ url: 'http://textfiles.com/', errorText: blocked, httpStatus: null, blockedByWrl: true })).toBeNull();
    expect(browserErrorReason({ url: 'https://textfiles.com/', errorText: blocked, httpStatus: null, blockedByWrl: false })).toBeNull();
  });
});

describe('browserUserAgent -- the version of the browser that runs', () => {
  it('names the major version, as Chrome does', () => {
    expect(browserUserAgent('159.0.8154.112')).toBe('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36');
    expect(browserUserAgent('HeadlessChrome/126.0.6478.182')).toContain(' Chrome/126.0.0.0 ');
  });

  it('leaves the choice to the browser library when the version is not a version', () => {
    expect(browserUserAgent('')).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// The reason survives retries
// ---------------------------------------------------------------------------

describe('performCapture -- keeps the reason of a failed attempt', () => {
  it('a retryable failure stays pending and stores the reason for later', async () => {
    const id = capId();
    await createCapture(env.DB, id, TEST_URL, TEST_IP, 'default');
    const screenshotFails = async () => {
      throw new Error('page.screenshot: Protocol error (Page.captureScreenshot): Unable to capture screenshot');
    };

    const result = await performCapture(env, TEST_URL, TEST_IP, id, 'default', undefined, screenshotFails);

    expect(result).toMatchObject({ ok: false, retryable: true });
    expect(await rawError(id)).toEqual({ status: 'pending', error: 'The browser could not take a screenshot of this page' });
  });

  it('a fault on the side of WRL is stored as such', async () => {
    const id = capId();
    await createCapture(env.DB, id, TEST_URL, TEST_IP, 'default');
    const rendered = async () => ({ screenshot: new Uint8Array([1]), html: '<p>Rates</p>', partial: false, render: null, consent: null });
    const full = { ...env, BUCKET: { put: async () => { throw new Error('storage is down'); }, get: async () => null } };

    const result = await performCapture(full, TEST_URL, TEST_IP, id, 'default', undefined, rendered);

    expect(result).toMatchObject({ ok: false, retryable: true });
    expect(await rawError(id)).toEqual({ status: 'pending', error: 'A fault at WRL, not at the site, stopped this capture' });
  });

  it('a pending capture does not show an error to users yet', async () => {
    const id = capId();
    await createCapture(env.DB, id, TEST_URL, TEST_IP, 'default');
    await recordAttemptError(env.DB, id, 'Page did not finish loading within 20 seconds');

    const record = await getCapture(env.DB, id);
    expect(record.status).toBe('pending');
    expect(record.error).toBeNull();
  });

  it('a bot check fails the capture at once with the bot-check message', async () => {
    const id = capId();
    await createCapture(env.DB, id, TEST_URL, TEST_IP, 'default');
    const challenge = async () => {
      throw new Error('Bot check: Cloudflare challenge (title, challenge-platform)');
    };

    const result = await performCapture(env, TEST_URL, TEST_IP, id, 'default', undefined, challenge);

    expect(result).toMatchObject({ ok: false, retryable: false });
    const record = await getCapture(env.DB, id);
    expect(record.status).toBe('failed');
    expect(record.error).toBe(BOT_CHECK_MESSAGE);
    expect(record.retryable).toBe(false);
  });

  it('a capture that completes after a failed attempt carries no stale error', async () => {
    const id = capId();
    await createCapture(env.DB, id, TEST_URL, TEST_IP, 'default');
    await recordAttemptError(env.DB, id, "WRL's browser stopped before the capture was done");
    await completeCapture(env.DB, id, { screenshot: 'x', html: 'y' });

    expect(await rawError(id)).toEqual({ status: 'complete', error: null });
  });
});

describe('dead-letter queue -- the final failure names the last reason', () => {
  async function runDlq(captureId) {
    const batch = createMessageBatch('wrl-captures-dlq', [{
      id: crypto.randomUUID(),
      timestamp: new Date(),
      attempts: 1,
      body: { captureId, url: TEST_URL, ip: TEST_IP, tenantId: 'default', enqueuedAt: Date.now() },
    }]);
    const ctx = createExecutionContext();
    await worker.queue(batch, env, ctx);
    await getQueueResult(batch, ctx);
  }

  it('uses the last attempt reason and says how often WRL tried', async () => {
    const id = capId();
    await createCapture(env.DB, id, TEST_URL, TEST_IP, 'default');
    await recordAttemptError(env.DB, id, 'The browser could not take a screenshot of this page');

    await runDlq(id);

    const record = await getCapture(env.DB, id);
    expect(record.status).toBe('failed');
    expect(record.error).toBe(`The browser could not take a screenshot of this page. WRL tried ${CAPTURE_MAX_ATTEMPTS} times.`);
  });

  it('falls back to a plain message when no attempt recorded a reason', async () => {
    const id = capId();
    await createCapture(env.DB, id, TEST_URL, TEST_IP, 'default');

    await runDlq(id);

    const record = await getCapture(env.DB, id);
    expect(record.status).toBe('failed');
    expect(record.error).toBe(`The capture failed ${CAPTURE_MAX_ATTEMPTS} times without a recorded reason.`);
  });

  it('WRL tries 4 times: one delivery plus max_retries = 3 in wrangler.toml', () => {
    expect(CAPTURE_MAX_ATTEMPTS).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

describe('dashboard capture list -- shows why a capture failed', () => {
  const submit_failReason = (capture) =>
    new Function(SUBMIT_VIEW_JS + '\nreturn submit_failReason;')()(capture);

  it('shows the stored reason for a failed capture', () => {
    expect(submit_failReason({ status: 'failed', error: 'The site refused the connection' })).toBe('The site refused the connection');
  });

  it('says so when a failed capture has no reason', () => {
    expect(submit_failReason({ status: 'failed', error: null })).toBe('No reason was recorded.');
  });

  it('shows nothing for captures that did not fail', () => {
    expect(submit_failReason({ status: 'complete', error: null })).toBeNull();
    expect(submit_failReason({ status: 'pending', error: null })).toBeNull();
  });
});
