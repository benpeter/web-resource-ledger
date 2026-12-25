/**
 * capture-pipeline.test.js -- Integration tests for the WRL capture pipeline
 *
 * These tests exercise the full pipeline end-to-end:
 *   browser rendering -> R2 artifact storage -> WACZ bundling -> KV status update
 *
 * Integration tests bypass URL validation by calling performCapture() directly
 * with 127.0.0.1 fixture URLs. The test server started by global-setup.js serves
 * controlled HTML fixtures that exercise specific capture behaviors.
 *
 * No fetchMock -- these tests need real network access to the local test server
 * and to the TSA endpoint for timestamp signing.
 *
 * Browser session setup: miniflare's browser binding doesn't implement limits(),
 * so getOrCreateSession() fails on the fallback path. We pre-acquire a session
 * in beforeEach so getOrCreateSession() finds it via sessions() and connects
 * directly, bypassing the limits() call.
 */ // tva

import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach, inject } from 'vitest';
import { acquire, connect } from '@cloudflare/playwright';
import { performCapture, defaultRenderer, checkMoveTarget, takeMoreScreenshots, takePageScreenshot } from '../../src/capture.js';
import { createCapture, getCapture } from '../../src/db.js';
import { performVerification } from '../../src/verify.js';
import { sha256 } from '../../src/warc.js';
import { unzipSync } from 'fflate';
import { watchPageLoad } from '../../src/page-load.js';

// ---------------------------------------------------------------------------
// Browser session pre-acquisition
// ---------------------------------------------------------------------------

/**
 * Pre-acquires a browser session and warms it up with a connect/disconnect
 * cycle. This serves two purposes:
 *   1. Places a free session in the pool so defaultRenderer's
 *      getOrCreateSession() finds it via sessions() instead of calling
 *      limits() (which miniflare doesn't implement).
 *   2. Ensures the browser process is fully ready before the test runs.
 *      Without the warm-up, the first test can race against browser startup
 *      and fail with a 27s timeout.
 */
async function ensureBrowserSession() {
  const session = await acquire(env.BROWSER, { keep_alive: 120000 });
  // Warm-up: connect then disconnect to confirm the browser is ready.
  // After disconnect, the session remains free in the pool (keep_alive).
  const browser = await connect(env.BROWSER, session.sessionId);
  await browser.close();
}

// ---------------------------------------------------------------------------
// KV / R2 cleanup helper
// ---------------------------------------------------------------------------

async function cleanupCapture(captureId) {
  await env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(captureId).run();
  const prefix = `captures/${captureId}`;
  await Promise.all([
    env.BUCKET.delete(`${prefix}/screenshot.png`),
    env.BUCKET.delete(`${prefix}/screenshot-before.png`),
    env.BUCKET.delete(`${prefix}/rendered.html`),
    env.BUCKET.delete(`${prefix}/headers.json`),
  ]);
  // Clean up any WACZ files (content-addressed, can't predict key)
}

// ---------------------------------------------------------------------------
// Colours in a stored screenshot
// ---------------------------------------------------------------------------

/**
 * The colours of a stored screenshot 100 px from the left at the given heights,
 * in CSS pixels from the top. The browser reads the PNG, so a test can tell a section
 * that was drawn from one that stayed blank.
 */
async function screenshotColors(key, tops) {
  const png = new Uint8Array(await (await env.BUCKET.get(key)).arrayBuffer());
  let binary = '';
  for (let i = 0; i < png.length; i += 32768) binary += String.fromCharCode(...png.subarray(i, i + 32768));
  const session = await acquire(env.BROWSER);
  const browser = await connect(env.BROWSER, session.sessionId);
  try {
    const page = await browser.newPage();
    return await page.evaluate(async ({ src, tops }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const scale = img.naturalWidth / 1280;
      return tops.map((top) => {
        context.clearRect(0, 0, 1, 1);
        context.drawImage(img, 100 * scale, top * scale, 1, 1, 0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
      });
    }, { src: `data:image/png;base64,${btoa(binary)}`, tops });
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------------------
// Baseline sanity: fast static page
// ---------------------------------------------------------------------------

describe('integration: fast page -- baseline sanity', () => {
  const captureId = 'cap_0000000000000000000000000000e5a1';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('captures a fast page with full quality', async () => {
    const port = inject('testServerPort');
    await createCapture(env.DB, captureId, `http://127.0.0.1:${port}/fast.html`, '127.0.0.1', 'default');
    await performCapture(env, `http://127.0.0.1:${port}/fast.html`, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('full');
  });

  // A log line is a request to the log endpoint, about 200 ms in production.
  // The renderer writes ten of them per capture.
  it('does not hold the browser while its log lines are delivered', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/fast.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');
    const withoutLogs = (await getCapture(env.DB, captureId)).render.durationMs;
    await cleanupCapture(captureId);

    const slowLogEnv = { ...env, CORALOGIX_ENDPOINT: `http://127.0.0.1:${port}/log-sink?each=400`, CORALOGIX_SEND_KEY: 'test' };
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(slowLogEnv, url, '127.0.0.1', captureId, 'default');
    const record = await getCapture(env.DB, captureId);

    expect(record.status).toBe('complete');
    // Ten lines waited for one after the other would add 4 seconds
    expect(record.render.durationMs - withoutLogs).toBeLessThan(1500);
  });

  it('writes screenshot and html artifacts to R2', async () => {
    const port = inject('testServerPort');
    await createCapture(env.DB, captureId, `http://127.0.0.1:${port}/fast.html`, '127.0.0.1', 'default');
    await performCapture(env, `http://127.0.0.1:${port}/fast.html`, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.artifacts.screenshot).toBeTruthy();
    expect(record.artifacts.html).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// TSA validation: WACZ with timestamp (#66-class)
// ---------------------------------------------------------------------------

describe('integration: fast page -- WACZ and timestamp', () => {
  const captureId = 'cap_0000000000000000000000000000e5a2';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('produces a WACZ with valid timestamp when TSA_URL is configured', async () => {
    const port = inject('testServerPort');
    await createCapture(env.DB, captureId, `http://127.0.0.1:${port}/fast.html`, '127.0.0.1', 'default');
    await performCapture(env, `http://127.0.0.1:${port}/fast.html`, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    // WACZ is produced for full captures when SIGNING_KEY is configured
    expect(record.wacz).toBeTruthy();
    expect(record.wacz.timestampStatus).toBe('present');
    expect(record.wacz.bundleHash).toMatch(/^sha256:/);
  });
});

// ---------------------------------------------------------------------------
// Never-settle page: validates 'load' strategy (#67-class bug detection)
// ---------------------------------------------------------------------------

describe('integration: never-settle page -- load strategy validation', () => {
  const captureId = 'cap_0000000000000000000000000000e5a3';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('captures a page with persistent connections as full (not partial)', async () => {
    // This validates the 'load' strategy. With 'networkidle', this page would
    // timeout because the setInterval keeps firing fetch('/ping') every 200ms.
    const port = inject('testServerPort');
    await createCapture(env.DB, captureId, `http://127.0.0.1:${port}/never-settle.html`, '127.0.0.1', 'default');
    await performCapture(env, `http://127.0.0.1:${port}/never-settle.html`, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('full');
    expect(record.render?.timedOut).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Cookie-banner page: consent injection validation
// ---------------------------------------------------------------------------

describe('integration: cookie-banner page -- consent injection', () => {
  const captureId = 'cap_0000000000000000000000000000e5a4';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('runs consent injection without errors on a clean page', async () => {
    const port = inject('testServerPort');
    await createCapture(env.DB, captureId, `http://127.0.0.1:${port}/cookie-banner.html`, '127.0.0.1', 'default');
    await performCapture(env, `http://127.0.0.1:${port}/cookie-banner.html`, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    // No CMP on test page -- captureSettings.consent.result should be notDetected
    if (record.captureSettings?.consent) {
      expect(record.captureSettings.consent.result).toBe('notDetected');
    }
  });
});

// ---------------------------------------------------------------------------
// Banner that autoconsent only knows from its JSON rules
// ---------------------------------------------------------------------------

describe('integration: page with a banner from autoconsent\'s JSON rules', () => {
  const captureId = 'cap_0000000000000000000000000000e5ae';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('declines a CookieHub banner', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-cookiehub.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.captureSettings?.consent?.result).toBe('success');
    expect(record.captureSettings?.consent?.cmpDetected).toBe('cookiehub');
    expect(record.artifacts.screenshotBefore).toBeDefined();

    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('content-marker');
    expect(html).not.toContain('About cookies on this site.');
  });

  it('declines a banner whose settings take three seconds to open', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-cookiehub.html?slow`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings?.consent?.result).toBe('success');
    expect(record.artifacts.screenshotBefore).toBeDefined();

    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).not.toContain('About cookies on this site.');
  });

  it('waits for a banner that closes some seconds after the refusal', async () => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/consent-closes-late.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings?.consent?.result).toBe('success');
    expect(record.captureSettings?.consent?.cmpDetected).toBe('consentmo');
    expect(await screenshotColors(record.artifacts.screenshotBefore, [700])).toEqual([[0, 0, 255]]);
    expect(await screenshotColors(record.artifacts.screenshot, [700])).toEqual([[255, 255, 255]]);
  });

  it('reports no banner when the consent tool is on the page and shows none', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-cookiehub.html?nobanner`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings?.consent?.result).toBe('notDetected');
    expect(record.captureSettings?.consent?.cmpDetected).toBe('cookiehub');
    expect(record.artifacts.screenshotBefore).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Consent wall no consent library knows (backlog #104, #47)
// ---------------------------------------------------------------------------

describe('integration: consent wall autoconsent has no rule for', () => {
  const captureId = 'cap_0000000000000000000000000000e5af';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('declines when the wall has a decline button', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-wall.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings?.consent).toEqual({
      library: 'wrl-consent-wall', action: 'optOut', route: 'decline', result: 'success', button: 'Reject all',
    });
    expect(record.artifacts.screenshotBefore).toBeDefined();

    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('<p id="outcome">wall-outcome:declined</p>');
    expect(html).not.toContain('<div id="wall">');
  });

  it('leaves no marks of its own on the buttons in the HTML', async () => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/consent-wall.html?reopen`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings.consent.result).toBe('success');
    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('<button>Cookie settings</button>');
    expect(html).not.toContain('data-wrl-');
  });

  it('unticks every choice in the settings and saves, without taking the subscription', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-wall.html?settings`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings?.consent).toEqual({
      library: 'wrl-consent-wall', action: 'optOut', route: 'settings', result: 'success', button: 'Save choices',
    });

    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('<p id="outcome">wall-outcome:saved:none</p>');
    expect(html).not.toContain('<p id="outcome">wall-outcome:subscribed</p>');
  });

  it('takes a link inside a sentence for text, and finds a save button below the screen', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-wall.html?sentence`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings?.consent).toEqual({
      library: 'wrl-consent-wall', action: 'optOut', route: 'settings', result: 'success', button: 'Save choices',
    });

    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('<p id="outcome">wall-outcome:saved:none</p>');
  });

  it('declines on a settings page of its own and captures the page it came back to', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-wall.html?page`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings?.consent).toEqual({
      library: 'wrl-consent-wall', action: 'optOut', route: 'settings', result: 'success', button: 'Reject all and continue',
    });

    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('<title>WRL Integration Test - Consent Wall</title>');
    expect(html).toContain('<p id="outcome">wall-outcome:declined-on-settings-page</p>');
  });

  it('does not call a wall declined when it went away after its settings page alone', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-wall.html?seen`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings?.consent?.result).toBe('failed');
    expect(record.captureSettings?.consent?.library).toBe('@duckduckgo/autoconsent');
    // WRL clicked, so the page changed: the screenshot matches the HTML read after it
    expect(record.artifacts.screenshotBefore).toBeDefined();

    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('<title>WRL Integration Test - Consent Wall</title>');
    expect(html).toContain('<p id="outcome">wall-outcome:none-chosen</p>');
  });

  it('accepts when a refusal only leads to a pay wall, and says so', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-wall.html?paywall`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings?.consent).toEqual({
      library: 'wrl-consent-wall', action: 'acceptAll', route: 'accept', result: 'accepted', button: 'Accept and continue',
    });

    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('<p id="outcome">wall-outcome:accepted-after-refusal</p>');
    expect(html).not.toContain('<p id="outcome">wall-outcome:subscribed</p>');
  });

  it('accepts only when nothing else is left, and says so', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-wall.html?accept`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings?.consent).toEqual({
      library: 'wrl-consent-wall', action: 'acceptAll', route: 'accept', result: 'accepted', button: 'Accept and continue',
    });
    expect(record.artifacts.screenshotBefore).toBeDefined();

    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('<p id="outcome">wall-outcome:accepted</p>');
    expect(html).not.toContain('<p id="outcome">wall-outcome:subscribed</p>');
  });

  // corriere.it: WRL declined, and the site answered with an offer to subscribe
  // over the whole window. That was recorded as a success.
  it('records a pay wall that follows the refusal', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-wall.html?piano`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings.consent).toMatchObject({ library: 'wrl-consent-wall', action: 'optOut', route: 'decline', result: 'paywall', button: 'Reject all' });
    expect(record.render.overlayCoverage).toBe(1);
  });

  it('keeps the success when something else covers the page then', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-wall.html?popup`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings.consent.result).toBe('success');
    expect(record.render).toMatchObject({ overlayCoverage: 1, paywallSignals: ['paywall-element'] });
  });
});

// ---------------------------------------------------------------------------
// Settings dialog whose buttons are in a bar of their own (tradingview.com)
// ---------------------------------------------------------------------------

describe('integration: consent settings dialog with a bar of buttons', () => {
  const captureId = 'cap_0000000000000000000000000000e5c3';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  const capture = async (variant) => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/consent-wall-dialog.html${variant}`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');
    const record = await getCapture(env.DB, captureId);
    return { record, html: await (await env.BUCKET.get(record.artifacts.html)).text() };
  };

  it.each([['at once', ''], ['after 1.6 seconds', '?slow']])('unticks and saves in a dialog that fills %s', async (_, variant) => {
    const { record, html } = await capture(variant);
    expect(record.captureSettings.consent).toEqual({
      library: 'wrl-consent-wall', action: 'optOut', route: 'settings', result: 'success', button: 'Save preferences',
    });
    expect(html).toContain('<p id="outcome">dialog-outcome:saved:none</p>');
    expect(html).not.toContain('<div id="dialog">');
    expect(record.render.overlayCoverage).toBe(0);
  });

  it.each([['the Escape key', '?icons'], ['its own button', '?noescape']])('closes a dialog it can not save with %s', async (_, variant) => {
    const { record, html } = await capture(variant);
    expect(record.captureSettings.consent.result).toBe('failed');
    // The page as it was before the click: the notice, and no dialog over it
    expect(html).toContain('<p id="outcome">dialog-outcome:closed</p>');
    expect(html).toContain('<div id="toast">');
    expect(html).not.toContain('<div id="dialog">');
    expect(record.render.overlayCoverage).toBeLessThan(0.1);
  });
});

// ---------------------------------------------------------------------------
// Banner whose decline button reloads the page
// ---------------------------------------------------------------------------

describe('integration: page that reloads once its cookie banner is dismissed', () => {
  const captureId = 'cap_0000000000000000000000000000e5ad';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('captures the reloaded page with its content, not the page in the middle of reloading', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-reload.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.captureSettings?.consent?.result).toBe('success');
    expect(record.captureSettings?.consent?.cmpDetected).toBe('Cybotcookiebot');
    expect(record.artifacts.screenshotBefore).toBeDefined();

    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('fragment-marker');
    expect(html).not.toContain('We use cookies.');
    expect(record.render?.stages?.postConsentMs).toEqual(expect.any(Number));
  });

  it('captures the reloaded page when the reload starts while the second screenshot is taken', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-reload.html?late`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings?.consent?.result).toBe('success');

    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('fragment-marker');
    expect(html).not.toContain('We use cookies.');
  });

  it('gives the reloaded page its scroll when the reload starts while WRL waits for open requests', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-reload.html?busy`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings?.consent?.result).toBe('success');

    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).not.toContain('We use cookies.');
    expect(html).toContain('fragment-marker');
    expect(html).not.toContain('loading="lazy"');
  });

  it('notices a reload that starts while WRL writes its log line after the wait', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/consent-reload.html?afterwait`;
    const slowLogEnv = { ...env, CORALOGIX_ENDPOINT: `http://127.0.0.1:${port}/log-sink`, CORALOGIX_SEND_KEY: 'test' };
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(slowLogEnv, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.captureSettings?.consent?.result).toBe('success');

    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).not.toContain('We use cookies.');
    expect(html).toContain('fragment-marker');
    expect(html).not.toContain('loading="lazy"');
  });
});

// ---------------------------------------------------------------------------
// Iframe page: multi-frame consent injection (PR #82 follow-up)
// ---------------------------------------------------------------------------

describe('integration: page with iframe -- multi-frame consent injection', () => {
  const captureId = 'cap_0000000000000000000000000000e5a6';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('captures a page containing an iframe with full quality', async () => {
    // Exercises the route handler's main-frame-only cross-domain blocking
    // and consent.js multi-frame autoconsent injection (PR #82 code paths).
    const port = inject('testServerPort');
    await createCapture(env.DB, captureId, `http://127.0.0.1:${port}/with-iframe.html`, '127.0.0.1', 'default');
    await performCapture(env, `http://127.0.0.1:${port}/with-iframe.html`, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('full');
  });

  it('captures rendered HTML that includes iframe content', async () => {
    // Validates the iframe actually loaded (not blocked by route handler).
    // The rendered HTML should contain both the main page marker and the
    // iframe element. The iframe's inner content (fast.html) won't appear
    // in page.content() (same-origin iframes have separate DOMs), but the
    // iframe element itself proves the route handler didn't block it.
    const port = inject('testServerPort');
    await createCapture(env.DB, captureId, `http://127.0.0.1:${port}/with-iframe.html`, '127.0.0.1', 'default');
    await performCapture(env, `http://127.0.0.1:${port}/with-iframe.html`, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    const htmlObj = await env.BUCKET.get(record.artifacts.html);
    const html = await htmlObj.text();
    expect(html).toContain('main-frame-loaded');
    expect(html).toContain('<iframe');
  });
});

// ---------------------------------------------------------------------------
// Timeout budget: stage timings present and within 30s budget
// ---------------------------------------------------------------------------

describe('integration: timeout budget and stage timings', () => {
  const captureId = 'cap_0000000000000000000000000000e5a5';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('completes within the 30s ctx.waitUntil budget', async () => {
    const port = inject('testServerPort');
    await createCapture(env.DB, captureId, `http://127.0.0.1:${port}/fast.html`, '127.0.0.1', 'default');
    await performCapture(env, `http://127.0.0.1:${port}/fast.html`, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.render?.durationMs).toBeLessThan(30000);
  });

  it('stores stage-level timing breakdown in KV record', async () => {
    const port = inject('testServerPort');
    await createCapture(env.DB, captureId, `http://127.0.0.1:${port}/fast.html`, '127.0.0.1', 'default');
    await performCapture(env, `http://127.0.0.1:${port}/fast.html`, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.render?.stages).toBeDefined();
    expect(record.render.stages.navigationMs).toBeDefined();
    expect(record.render.stages.settleMs).toBeDefined();
    expect(record.render.stages.scrollMs).toBeDefined();
    expect(record.render.stages.consentMs).toBeDefined();
    expect(record.render.stages.screenshotMs).toBeDefined();
    expect(record.render.stages.contentMs).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Error page detection: Chromium error page fixture
// ---------------------------------------------------------------------------

describe('integration: error page detection', () => {
  const captureId = 'cap_0000000000000000000000000000e5a7';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('fails capture when page contains Chromium error interstitial', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/error-page.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(false);
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('failed');
    expect(record.error).toBe('The browser showed an error page instead of the site');
  });
});

// ---------------------------------------------------------------------------
// The status the site answered the browser with (backlog #101)
// ---------------------------------------------------------------------------

describe('integration: status of the page response', () => {
  const captureId = 'cap_0000000000000000000000000000e5ab';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('records 200 for a page that loaded normally', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/fast.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.render?.httpStatus).toBe(200);
  });

  it('captures an error page with content and records its status', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/gone.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('full');
    expect(record.render?.httpStatus).toBe(404);
  });

  it('names the status when the site answered with an error and an empty page', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/blocked-blank.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(false);
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('failed');
    expect(record.error).toBe('The site answered HTTP 403 and the page showed nothing (blank page)');
  });

  // With nothing at all in the answer Chromium shows its own error page. The
  // record named that page and not the site's refusal (x.com, phase 0306).
  it('says that the site refused when it answered 403 with nothing in it', async () => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/refused.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result).toMatchObject({ ok: false, retryable: false });
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('failed');
    expect(record.error).toBe("The site refused WRL's browser (HTTP 403)");
  });

  it('names any other status of an empty answer, and tries a 503 again', async () => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/refused.html?status=503`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result).toMatchObject({ ok: false, retryable: true, error: 'The site answered HTTP 503 with an empty page' });
  });

  it("does not sign Cloudflare's block page", async () => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/cloudflare-blocked.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const started = Date.now();
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result).toMatchObject({ ok: false, retryable: false });
    expect((await getCapture(env.DB, captureId)).error).toMatch(/^The site showed a Cloudflare block page instead of the page/);
    // Nothing to wait for, unlike a challenge that may finish by itself
    expect(Date.now() - started).toBeLessThan(8000);
  });

  it("still captures Cloudflare's page for a server that doesn't answer", async () => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/cloudflare-522.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.render.httpStatus).toBe(522);
    expect(await (await env.BUCKET.get(record.artifacts.html)).text()).toContain('<h1 id="cf-marker">Connection timed out</h1>');
  });
});

describe('integration: what the browser says about itself', () => {
  const captureId = 'cap_0000000000000000000000000000e5b1';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => {
    await cleanupCapture(captureId);
  });

  // The browser library names Chrome 119 whatever browser runs (phase 0306)
  it('the user agent has the version and the platform of the client hints', async () => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/request-echo.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    const shown = (id) => html.match(new RegExp(`<p id="${id}">([^<]*)</p>`))[1];
    const hintVersion = shown('hints').match(/Chromium";v="(\d+)"/)[1];
    expect(Number(hintVersion)).toBeGreaterThan(119);
    expect(shown('ua')).toBe(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${hintVersion}.0.0.0 Safari/537.36`);
    expect(shown('platform')).toBe('"Windows"');
  });
});

// ---------------------------------------------------------------------------
// Navigation timeout: the page gets the same steps as one that finished loading
// ---------------------------------------------------------------------------

describe('integration: page whose load event comes after the navigation timeout', () => {
  const captureId = 'cap_0000000000000000000000000000e5ac';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('captures it as partial after settling, scrolling and the consent step', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/slow-load.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('partial');
    expect(record.render?.timedOut).toBe(true);
    expect(record.render?.httpStatus).toBe(200);
    expect(record.render?.stages?.settleMs).toEqual(expect.any(Number));
    expect(record.render?.stages?.scrollMs).toEqual(expect.any(Number));
    expect(record.render?.stages?.consentMs).toEqual(expect.any(Number));
    expect(record.captureSettings?.consent?.result).toBe('notDetected');
  });

  it('fails a blank page instead of storing it as a partial capture', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/slow-blank.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(false);
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('failed');
    expect(record.error).toBe('The page loaded but showed nothing (blank page)');
  });
});

// ---------------------------------------------------------------------------
// Lazy-load triggering: below-fold images
// ---------------------------------------------------------------------------

describe('integration: lazy-load triggering', () => {
  const captureId = 'cap_0000000000000000000000000000e5a8';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('captures page with lazy images and includes scrollMs in stages', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/lazy-images.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('full');
    expect(record.render?.stages?.scrollMs).toBeDefined();
    expect(record.render.stages.scrollMs).toBeGreaterThanOrEqual(0);
  });

  it('rendered HTML contains below-fold content', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/lazy-images.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    const htmlObj = await env.BUCKET.get(record.artifacts.html);
    const html = await htmlObj.text();
    expect(html).toContain('below-fold-marker');
  });
});

// Phase 0331: a popup of a shop hides the product and its price
describe('integration: a popup over the page', () => {
  const captureId = 'cap_0000000000000000000000000000e5c1';
  const GREEN = [0, 128, 0];
  const RED = [255, 0, 0];

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  const capture = async (variant = '') => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/popup-escape.html${variant}`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.render.pageHeight).toBe(9000);
    expect(await screenshotColors(record.artifacts.screenshot, [300])).toEqual([RED]);
    return record;
  };

  it('is gone in a second screenshot after Escape, and the first one keeps it', async () => {
    const record = await capture();
    expect(record.render).toMatchObject({ overlayCoverage: 1, popup: { pressed: 'Escape', closed: true, screenshotHeight: 8000 } });
    expect(await screenshotColors(record.artifacts.screenshotUncovered, [300, 7900])).toEqual([GREEN, GREEN]);
    expect(await screenshotColors(record.artifacts.screenshot2, [500])).toEqual([GREEN]);
    // The HTML is from before
    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('<div id="popup">');
    const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer()));
    expect(JSON.parse(new TextDecoder().decode(files['datapackage.json'])).captureQuality.popup).toEqual(record.render.popup);
    expect(new TextDecoder().decode(files['indexes/index.cdxj'])).toContain('urn:wrl:screenshot:uncovered:');
    expect((await performVerification(env, captureId)).result.verified).toBe(true);
  });

  it('is on record when Escape does not close it', async () => {
    const record = await capture('?stuck');
    expect(record.render.popup).toEqual({ pressed: 'Escape', closed: false });
    expect(record.artifacts.screenshotUncovered).toBeUndefined();
    expect(record.render.moreScreenshots).toEqual([{ from: 8000, to: 9000 }]);
  });

  it('gets no screenshot of another page that Escape leads to', async () => {
    const record = await capture('?moves');
    expect(record.render.popup).toEqual({ pressed: 'Escape', closed: false });
    expect(record.artifacts.screenshotUncovered).toBeUndefined();
    expect(record.render).toMatchObject({ screenshotHeight: 8000, screenshotClipped: true });
    expect(record.render.moreScreenshots).toBeUndefined();
  });

  it('stays when it is an offer to subscribe', async () => {
    const record = await capture('?paywall');
    expect(record.render.popup).toBeUndefined();
    expect(record.artifacts.screenshotUncovered).toBeUndefined();
  });
});

// Phase 0308: many pages draw a section only while it is in the window, so in a
// window of 720 px everything below was blank in the screenshot. WRL makes the
// window as high as the page for the screenshot, unless that changes the page.
describe('integration: sections drawn only while they are in the window', () => {
  const captureId = 'cap_0000000000000000000000000000e5b8';
  const GREEN = [0, 128, 0];
  const WHITE = [255, 255, 255];

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  const capture = async (variant, renderQuality = 'full') => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/drawn-in-view.html${variant}`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe(renderQuality);
    return record;
  };

  it('shows them all', async () => {
    const record = await capture('');
    expect(await screenshotColors(record.artifacts.screenshot, [300, 1500, 3900, 5700])).toEqual([GREEN, GREEN, GREEN, GREEN]);
    expect(record.render.windowHeight).toBe(record.render.pageHeight);
    expect(record.render.pageHeight).toBeGreaterThanOrEqual(6000);
    // The page is in its usual window again for the checks after the screenshot
    expect(record.captureSettings.viewport).toEqual({ width: 1280, height: 720 });
  });

  it('keeps the window when sections are as high as the window', async () => {
    const record = await capture('?window');
    expect(record.render.pageHeight).toBeLessThan(2300);
    expect(record.render.windowHeight).toBe(720);
  });

  // Phase 0329: a popup kept the usual window, and the sections below were blank
  it.each(['?backdrop', '?shadow', '?locked'])('leaves a popup where it is and shows the page below it (%s)', async (variant) => {
    const record = await capture(variant);
    // The backdrop darkens the first window and nothing below it
    const [first, below] = await screenshotColors(record.artifacts.screenshot, [700, 5700]);
    expect(first[1]).toBeLessThan(60);
    expect(below).toEqual(GREEN);
    expect(record.render.windowHeight).toBe(record.render.pageHeight);
    expect(record.render.overlayCoverage).toBeGreaterThanOrEqual(variant === '?shadow' ? 0 : 0.9);
    // What WRL did to hold the popup is not in the signed HTML
    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    if (variant !== '?shadow') expect(html).toContain('<div id="backdrop"><div id="box">');
  });

  it('says so when the part below a popup stays blank', async () => {
    const record = await capture('?dialog', 'partial');
    expect(record.render.windowHeight).toBe(720);
    // The second section reaches into the window. Chrome on a Mac starts the picture
    // again at 4096 px, Chrome on Linux and Cloudflare's browser don't.
    const [blank, ...more] = record.render.screenshotBlank;
    expect([blank.from, more]).toEqual([1200, []]);
    expect(blank.to).toBeGreaterThanOrEqual(4096);
    expect(await screenshotColors(record.artifacts.screenshot, [900, 1300, 4000])).toEqual([GREEN, WHITE, WHITE]);
  });

  it('shows what a growing list adds', async () => {
    const record = await capture('?list');
    expect(record.render.pageHeight).toBeGreaterThanOrEqual(3600);
    expect(await screenshotColors(record.artifacts.screenshot, [300, 2100, 3300])).toEqual([GREEN, GREEN, GREEN]);
  });

  it('answers a cookie wall in the usual window and shows the whole page after it', async () => {
    const record = await capture('?wall');
    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('<p id="clicked">clicked at 720</p>');
    expect(await screenshotColors(record.artifacts.screenshot, [300, 5700])).toEqual([GREEN, GREEN]);
  });
});

// Phase 0373: a page can be as high as the window and scroll inside a box (docs.stripe.com).
// The screenshot ended with the window, and the record said that it was the whole page.
describe('integration: page that scrolls inside a box', () => {
  const captureId = 'cap_0000000000000000000000000000e373';
  const GREEN = [0, 128, 0];
  const BLUE = [0, 0, 255];

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  const capture = async (variant) => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/scrolls-in-box.html?${variant}`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('full');
    return record;
  };

  it.each(['', 'shadow', 'slow'])('shows all of it (?%s)', async (variant) => {
    const record = await capture(variant);
    expect(record.render).toMatchObject({ pageHeight: 3060, screenshotHeight: 3060, windowHeight: 3060, screenshotClipped: false });
    expect(record.render.scrollBox).toBeUndefined();
    expect(await screenshotColors(record.artifacts.screenshot, [30, 200, 900, 3000])).toEqual([BLUE, GREEN, GREEN, GREEN]);
    // The signed HTML is the page's own
    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    if (variant === '') expect(html).toContain('<main id="main"><section');
  });

  it('does not mind more empty space below the end of the page', async () => {
    const record = await capture('space');
    // 216 px of it in the usual window, which stay in the screenshot
    expect(record.render).toMatchObject({ pageHeight: 3277, windowHeight: 3277 });
    expect(record.render.scrollBox).toBeUndefined();
    expect(await screenshotColors(record.artifacts.screenshot, [900, 3000])).toEqual([GREEN, GREEN]);
  });

  it('leaves a popup where it is and shows all of the page below it', async () => {
    const record = await capture('backdrop');
    const [first, below] = await screenshotColors(record.artifacts.screenshot, [600, 2900]);
    expect(first[1]).toBeLessThan(60);
    expect(below).toEqual(GREEN);
    expect(record.render.scrollBox).toBeUndefined();
  });

  it('shows what a list in the box adds', async () => {
    const record = await capture('list');
    expect(record.render).toMatchObject({ pageHeight: 2160, windowHeight: 2160 });
    expect(record.render.scrollBox).toBeUndefined();
    expect(await screenshotColors(record.artifacts.screenshot, [900, 2100])).toEqual([GREEN, GREEN]);
  });

  it('says how much of the box a screenshot of 8,000 px shows', async () => {
    const record = await capture('long');
    expect(record.render).toMatchObject({ windowHeight: 8000, screenshotHeight: 8000, scrollBox: { shown: 7940, height: 9000 } });
    expect(await screenshotColors(record.artifacts.screenshot, [7900])).toEqual([GREEN]);
  });

  it('keeps the usual window when the box stays as it is in a higher one, and says what is missing', async () => {
    const record = await capture('fixed');
    expect(record.render).toMatchObject({ windowHeight: 720, scrollBox: { shown: 600, height: 3000 } });
  });

  it('keeps the usual window when the sections grow with it', async () => {
    const record = await capture('window');
    expect(record.render).toMatchObject({ windowHeight: 720, scrollBox: { shown: 660, height: 7200 } });
  });

  it('says nothing about a menu that scrolls beside the page', async () => {
    const record = await capture('plain');
    expect(record.render.windowHeight).toBe(3060);
    expect(record.render.scrollBox).toBeUndefined();
  });

  it('names a large box on a page that scrolls itself', async () => {
    const record = await capture('terms');
    expect(record.render).toMatchObject({ windowHeight: 3360, scrollBox: { shown: 300, height: 2500 } });
  });
});

// Phase 0330: a picture has 8,000 px at most, and the page goes on in further ones
describe('integration: page longer than one picture', () => {
  const captureId = 'cap_0000000000000000000000000000e5c0';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  const capture = async (variant) => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/long-page.html?${variant}`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('full');
    return record;
  };
  const section = (n) => [n, 100, 0];

  it('goes on where the picture before ends, without what is fixed to the window', async () => {
    const record = await capture('18');
    expect(record.render).toMatchObject({ pageHeight: 18060, screenshotHeight: 18060, screenshotClipped: false });
    expect(record.render.moreScreenshots).toEqual([{ from: 8000, to: 16000 }, { from: 16000, to: 18060 }]);
    // Section 4 begins at 3060 px, 8 at 7060, 9 at 8060, 16 at 15060, 17 at 16060, 18 at 17060
    expect(await screenshotColors(record.artifacts.screenshot, [30, 90, 3990])).toEqual([[255, 0, 0], [0, 0, 255], section(4)]);
    expect(await screenshotColors(record.artifacts.screenshot2, [5, 50, 100, 7990])).toEqual([section(8), section(8), section(9), section(16)]);
    expect(await screenshotColors(record.artifacts.screenshot3, [5, 100, 2050])).toEqual([section(16), section(17), section(18)]);
  });

  it('signs them into the bundle', async () => {
    const record = await capture('18');
    const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer()));
    const datapackage = JSON.parse(new TextDecoder().decode(files['datapackage.json']));
    expect(datapackage.captureQuality.moreScreenshots).toEqual(record.render.moreScreenshots);
    const index = new TextDecoder().decode(files['indexes/index.cdxj']);
    for (const n of [2, 3]) {
      const line = JSON.parse(index.split('\n').find((l) => l.includes(`urn:wrl:screenshot:${n}:`)).replace(/^[^{]*/, ''));
      expect(line.digest).toBe(await sha256(new Uint8Array(await (await env.BUCKET.get(record.artifacts[`screenshot${n}`])).arrayBuffer())));
    }
    expect((await performVerification(env, captureId)).result.verified).toBe(true);
  });

  it('stops after five pictures and says so', async () => {
    const record = await capture('50');
    expect(record.render).toMatchObject({ pageHeight: 50060, screenshotHeight: 40000, screenshotClipped: true });
    expect(record.render.moreScreenshots).toHaveLength(4);
    expect(await screenshotColors(record.artifacts.screenshot5, [7990])).toEqual([section(40)]);
    expect(record.artifacts.screenshot6).toBeUndefined();
  });

  it('stops at a further picture that shows nothing (phase 0375)', async () => {
    const record = await capture('18-wall');
    expect(record.render).toMatchObject({ pageHeight: 18060, screenshotHeight: 8000, screenshotClipped: true });
    expect(record.render.moreScreenshots).toBeUndefined();
    expect(record.render.screenshotBlank).toBeUndefined();
    expect(record.artifacts.screenshot2).toBeUndefined();
  });

  it('follows a page that loads older entries above', async () => {
    const record = await capture('18-above');
    expect(record.render.pageHeight).toBe(18060);
    expect(await screenshotColors(record.artifacts.screenshot2, [5, 100, 7990])).toEqual([section(8), section(9), section(16)]);
    expect(await screenshotColors(record.artifacts.screenshot3, [5, 100])).toEqual([section(16), section(17)]);
  });
});

describe('integration: page whose screenshot crashes the browser (phase 0375)', () => {
  const captureId = 'cap_0000000000000000000000000000e5c1';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  // A local browser doesn't crash at these pages, so the first renderings fail here
  it.each([
    [1, { windowHeight: 8000, moreScreenshots: [{ from: 8000, to: 16000 }, { from: 16000, to: 18060 }] }],
    [2, { windowHeight: 4000, moreScreenshots: [4000, 8000, 12000, 16000].map((from) => ({ from, to: Math.min(from + 4000, 18060) })) }],
  ])('has the whole page at one pixel per CSS pixel after a crash in attempt %i', async (attempt, expected) => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/long-page.html?18`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    let crashed = false;
    const renderer = async (...args) => {
      if (crashed) return defaultRenderer(...args);
      crashed = true;
      throw new Error('page.screenshot: Protocol error (Page.captureScreenshot): Unable to capture screenshot');
    };
    await performCapture(env, url, '127.0.0.1', captureId, 'default', undefined, renderer, attempt);

    const record = await getCapture(env.DB, captureId);
    expect(record.renderQuality).toBe('full');
    expect(record.render).toMatchObject({ screenshotScale: 1, pageHeight: 18060, screenshotHeight: 18060, screenshotClipped: false, ...expected });
    const png = new DataView(await (await env.BUCKET.get(record.artifacts.screenshot)).arrayBuffer());
    expect([png.getUint32(16), png.getUint32(20)]).toEqual([1280, expected.windowHeight]);
    // Sections 2 and 4 begin at 1060 and 3060 px and are drawn only in the window
    expect(await screenshotColors(record.artifacts.screenshot, [1500, 3500])).toEqual([[2, 100, 0], [4, 100, 0]]);
    expect(await screenshotColors(record.artifacts.screenshot2, [500])).toEqual([[expected.windowHeight / 1000 + 1, 100, 0]]);
  });
});

// Chromium draws beyond the window for a screenshot of the page. Cloudflare's browser
// crashes at that on some pages, a local one doesn't, so this looks at what WRL asks for.
it('integration: no screenshot of a long page needs more than the window (phase 0375)', async () => {
  const session = await acquire(env.BROWSER, { keep_alive: 60000 });
  const browser = await connect(env.BROWSER, session.sessionId);
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    await page.goto(`http://127.0.0.1:${inject('testServerPort')}/long-page.html?18`);
    const asked = [];
    const { screenshot } = page;
    page.screenshot = (options) => { asked.push({ fullPage: options.fullPage, clip: options.clip }); return screenshot.call(page, options); };

    const shot = await takePageScreenshot(page);
    const { taken } = await takeMoreScreenshots(page, shot, { usedBytes: 0, freeze: () => {}, keepScreenshot: async () => {}, logLine: () => {} });
    expect(taken).toEqual([{ from: 8000, to: 16000 }, { from: 16000, to: 18060 }]);
    const width = 1280;
    expect(asked).toEqual([
      { clip: { x: 0, y: 0, width, height: 8000 } },
      { clip: { x: 0, y: 0, width, height: 8000 } },
      // The page can't scroll further, so its last part is at the end of the window
      { clip: { x: 0, y: 5940, width, height: 2060 } },
    ]);
  } finally {
    await browser.close();
  }
}, 60_000);

// Phase 0308: on cnn.com the page hangs once "Agree" is clicked, and all four
// attempts failed, each after minutes, with a good screenshot in hand.
describe('integration: page that hangs after its cookie wall was answered', () => {
  const captureId = 'cap_0000000000000000000000000000e5b9';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('signs the screenshot and the HTML from before the click, and says so', async () => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/hangs-after-agree.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('partial');
    expect(record.render.screenshotFallback).toBe('earlier');
    // What WRL clicked stays on record
    expect(record.captureSettings.consent).toEqual({
      library: 'wrl-consent-wall', action: 'acceptAll', route: 'accept', result: 'accepted', button: 'Agree',
    });
    // One screenshot, and the HTML of the same moment
    expect(record.artifacts.screenshotBefore).toBeUndefined();
    expect(await screenshotColors(record.artifacts.screenshot, [300])).toEqual([[0, 128, 0]]);
    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('<h1 id="hang-marker">The page before the click</h1>');
    expect(html).toContain('<div id="wall">');
    // Nothing was read from the page after the click
    expect(record.render.overlayCoverage).toBeUndefined();
    expect(record.render.loginWall).toBeUndefined();
  }, 150000);
});

// Phase 0214 (backlog #50): on staging, spiegel.de's capture kept 302 images
// as lazysizes placeholders (an empty SVG in src, the image in data-src) and
// the screenshot showed blank boxes where article images belong.
describe('integration: lazy-load placeholders', () => {
  const captureId = 'cap_0000000000000000000000000000e5a9';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('fills data-src and data-srcset of images within the screenshot, leaves loaded, hidden and far images alone, and records it', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/lazy-placeholders.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    // \s before the name: data-src="..." contains src="..." as a substring
    expect(html).toMatch(/\ssrc="\/lazy-pixel\.png\?ds=1"/);
    expect(html).toMatch(/\ssrcset="\/lazy-pixel\.png\?pic=1 1x, \/lazy-pixel\.png\?pic=2 2x"/);
    expect(html).toMatch(/\ssrc="\/lazy-pixel\.png\?pic=img"/);
    expect(html).toMatch(/\ssrc="\/lazy-pixel\.png\?real=1"/);
    expect(html).not.toMatch(/\ssrc="\/lazy-pixel\.png\?other=1"/);
    expect(html).not.toMatch(/\ssrc="\/lazy-pixel\.png\?far=1"/);
    expect(html).not.toMatch(/\ssrc="\/lazy-pixel\.png\?menu=1"/);
    expect(record.render.lazyLoad).toEqual({ imagesFilled: 3, scrollCutShort: false });
  });
});

// Phase 0216 (backlog #51): WRL notes, without dismissing anything, what
// still covered the window when the screenshot was taken and what says the
// page is behind a paywall.
describe('integration: overlays and paywall signals', () => {
  const captureId = 'cap_0000000000000000000000000000e5aa';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('records how much of the window fixed elements cover and the paywall signals', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/overlay-paywall.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    // 10 by 10 sample points: the header covers one row (10), the popup 8 by 6 (48)
    expect(record.render.overlayCoverage).toBe(0.58);
    expect(record.render.paywallSignals).toEqual(['isAccessibleForFree', 'paywall-element']);
    // Nothing was dismissed: the popup is still in the HTML
    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    expect(html).toContain('Sign up for our newsletter');
  });

  it('records no coverage and no signals for a plain page', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/fast.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.render.overlayCoverage).toBe(0);
    expect(record.render.paywallSignals).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Caps: subresource count and page size (backlog #98)
// ---------------------------------------------------------------------------

describe('integration: pages that ask the visitor to log in', () => {
  const captureId = 'cap_0000000000000000000000000000e5b2';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  async function render(path) {
    const url = `http://127.0.0.1:${inject('testServerPort')}/${path}`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    return record;
  }

  // Facebook, 2026-12-24: overlayCoverage was 0, because nothing there is
  // position: fixed. The dialog's layer covers the window all the same.
  it('notes a login dialog and what its layer covers', async () => {
    const { render: r, artifacts } = await render('login-wall.html?dialog');
    expect(r.loginWall).toBe('dialog');
    expect(r.overlayCoverage).toBe(1);
    // WRL closed nothing
    expect(await (await env.BUCKET.get(artifacts.html)).text()).toContain('<h2>See more from Example</h2>');
  });

  it('notes a dialog that offers another account for the login', async () => {
    expect((await render('login-wall.html?provider')).render.loginWall).toBe('dialog');
  });

  it('notes a page that is a login form, also inside a shadow root', async () => {
    expect((await render('login-wall.html?form')).render.loginWall).toBe('form');
    await cleanupCapture(captureId);
    expect((await render('login-wall.html?shadow')).render.loginWall).toBe('form');
  });

  it('notes nothing when the page has a login form beside its content', async () => {
    expect((await render('login-wall.html?header')).render.loginWall).toBe('none');
    await cleanupCapture(captureId);
    expect((await render('login-wall.html?sidebar')).render.loginWall).toBe('none');
  });

  // algemeiner.com: 15,000 characters of styles made the popup count as the page
  it('counts a popup whose styles are long, and takes no newsletter for a login', async () => {
    const { render: r } = await render('login-wall.html?newsletter');
    expect(r.overlayCoverage).toBe(1);
    expect(r.loginWall).toBe('none');
  });
});

describe('integration: page over the subresource cap', () => {
  const captureId = 'cap_0000000000000000000000000000e5a9';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('captures the page as partial instead of failing', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/many-resources.html?n=2020`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('partial');
    expect(record.render?.subresourceLimitReached).toBe(true);
    expect(record.render?.timedOut).toBe(false);
    expect(record.render?.waitUntilReached).toBe('load');
  });

  // Phase 0308: a request past the cap fails at once, and a page that asks again
  // at once kept the connection to the browser busy (40 s for this page)
  it('ends the loop of a page that repeats what WRL refuses', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/refetches.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('partial');
    expect(record.render?.subresourceLimitReached).toBe(true);
    const html = await (await env.BUCKET.get(record.artifacts.html)).text();
    const failed = Number(html.match(/<span id="failed">(\d+)<\/span>/)[1]);
    expect(failed).toBeGreaterThan(0);
    expect(failed).toBeLessThanOrEqual(500);
  });

  it('captures a page with 1200 requests whole', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/many-resources.html?n=1200`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('full');
    expect(record.render?.subresourceLimitReached).toBe(false);
  });

  it('records that a fast page stayed under the cap', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/fast.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.renderQuality).toBe('full');
    expect(record.render?.subresourceLimitReached).toBe(false);
  });
});

describe('integration: page over the size cap', () => {
  const captureId = 'cap_0000000000000000000000000000e5aa';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  // Backlog #99: the cap counts announced response sizes, which never reach
  // the Worker, so past it WRL blocks further requests and captures the page
  // as partial, like the request cap
  it('captures a page that loads more than 50 MB as partial', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/huge-loaded.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(true);
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    expect(record.renderQuality).toBe('partial');
    expect(record.render?.sizeLimitReached).toBe(true);
    expect(record.render?.timedOut).toBe(false);
  });

  // Phase 0371: a crash can't be made to happen here, a blank page can
  it('says how large the page is when the capture fails', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/huge-blank.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('failed');
    expect(record.error).toBe('The page loaded but showed nothing (blank page). The files of this page add up to 60 MB');
  });

  it('records that a fast page stayed under the cap', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/fast.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.renderQuality).toBe('full');
    expect(record.render?.sizeLimitReached).toBe(false);
  });
});

// Backlog #99: the rendered HTML is what the Worker holds to build the WACZ
describe('integration: page whose HTML is too large', () => {
  const captureId = 'cap_0000000000000000000000000000e5ab';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  it('fails the capture before reading the HTML into the Worker', async () => {
    const port = inject('testServerPort');
    const url = `http://127.0.0.1:${port}/huge-html.html`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    const result = await performCapture(env, url, '127.0.0.1', captureId, 'default');

    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(false);
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('failed');
    expect(record.error).toBe('The page\'s HTML is larger than 15 MB, more than WRL can sign in one capture');
  });
});

// ---------------------------------------------------------------------------
// The response headers are the ones of the page load (phase 0342)
// ---------------------------------------------------------------------------

describe('integration: response headers', () => {
  const captureId = 'cap_0000000000000000000000000000e5d1';
  const origin = `http://127.0.0.1:${inject('testServerPort')}`;

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  async function headersOf(path) {
    await createCapture(env.DB, captureId, origin + path, '127.0.0.1', 'default');
    await performCapture(env, origin + path, '127.0.0.1', captureId, 'default');
    const record = await getCapture(env.DB, captureId);
    expect(record.status).toBe('complete');
    return { record, headers: await (await env.BUCKET.get(record.artifacts.headers)).json() };
  }
  const courtHits = async () => (await (await fetch(`${origin}/hits`)).json()).filter((hit) => hit === 'court.html').length;

  it('are what the browser got, from one request to the site', async () => {
    const before = await courtHits();
    const { record, headers } = await headersOf('/court.html');
    expect(await courtHits()).toBe(before + 1);
    expect(record.render.httpStatus).toBe(404);
    expect(headers).toMatchObject({
      source: 'browser', url: `${origin}/court.html`, status: 404, statusText: 'Not Found',
      headers: { server: 'Apache', 'content-type': 'text/html; charset=utf-8', 'set-cookie': '[redacted]', 'x-part': 'one, two' },
    });
    expect(JSON.stringify(headers)).not.toContain('secret');
  });

  // The address doesn't say that it is a file, so the browser gets it first
  it.each([
    ['/latin1-text', [0x47, 0x65, 0x62, 0xfc, 0x68, 0x72, 0x0d, 0x0a]],
    ['/bom-json', [...new TextEncoder().encode('\uFEFF{"price":"5 €"}')]],
  ])('come with a file whose bytes are as the server sent them: %s', async (path, bytes) => {
    const { record, headers } = await headersOf(path);
    expect(headers).toMatchObject({ source: 'browser', url: origin + path, status: 200 });
    expect(record.captureSettings).toMatchObject({ method: 'fetch', fetchedBy: 'browser' });
    expect([...new Uint8Array(await (await env.BUCKET.get(record.artifacts.resource)).arrayBuffer())]).toEqual(bytes);
  });

  it('are those of the page a redirect ended at', async () => {
    const { headers } = await headersOf('/moved-to-court');
    expect(headers).toMatchObject({ url: `${origin}/court.html`, status: 404 });
  });
});

// ---------------------------------------------------------------------------
// The way to the page (phase 0343)
// ---------------------------------------------------------------------------

describe('integration: the way to the page', () => {
  const captureId = 'cap_0000000000000000000000000000e5d2';
  const origin = `http://127.0.0.1:${inject('testServerPort')}`;

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  async function settingsOf(path) {
    await createCapture(env.DB, captureId, origin + path, '127.0.0.1', 'default');
    await performCapture(env, origin + path, '127.0.0.1', captureId, 'default', undefined, (rendererEnv, url, id, options) =>
      defaultRenderer(rendererEnv, url, id, { ...options, checkMove: async () => ({ ok: true }) }));
    return (await getCapture(env.DB, captureId)).captureSettings;
  }

  it('records the redirects and the version of the browser', async () => {
    const { pageLoad, browserVersion } = await settingsOf('/moved');
    expect(pageLoad).toEqual({
      steps: [{ url: `${origin}/moved`, status: 301 }, { url: `${origin}/fast.html?from=moved`, status: 200 }],
    });
    expect(browserVersion).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
  });

  it('records where the page went on to by itself', async () => {
    const { pageLoad } = await settingsOf('/script-to-other-host.html?after=1000');
    expect(pageLoad.steps).toEqual([
      { url: `${origin}/script-to-other-host.html?after=1000`, status: 200 },
      { url: `http://localhost:${inject('testServerPort')}/fast.html`, status: 200 },
    ]);
  });

  // Chromium goes to https by itself for every .dev address. The host doesn't
  // exist, so there is no page after that step, and no renderer needed
  it('knows the step to https that the browser made itself', async () => {
    const session = await acquire(env.BROWSER);
    const browser = await connect(env.BROWSER, session.sessionId);
    try {
      const page = await (await browser.newContext()).newPage();
      const load = watchPageLoad(page);
      const step = page.waitForEvent('response');
      await page.goto('http://no-such-host.wrl-test.dev/').catch((err) => expect(err.message).toContain('net::ERR'));
      expect(load.record(await step)).toEqual({ steps: [{ url: 'http://no-such-host.wrl-test.dev/', status: null }] });
    } finally {
      await browser.close();
    }
  });
});

// ---------------------------------------------------------------------------
// Where the page ended up (phase 0291)
// ---------------------------------------------------------------------------

describe('integration: final address of the page', () => {
  const captureId = 'cap_0000000000000000000000000000e5c1';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  // The other host name, "localhost", has no DNS answer here. One renderer
  // lets a page go there, the other gets a private address for it.
  const withCheck = (checkMove) => (rendererEnv, url, id, options) =>
    defaultRenderer(rendererEnv, url, id, { ...options, checkMove });
  const toAnyHost = withCheck(async () => ({ ok: true }));
  const privateHost = { resolve4: async () => ['10.0.0.7'], resolve6: async () => [] };
  const toPublicHosts = withCheck((target, rendererEnv) => checkMoveTarget(target, rendererEnv, { resolvers: privateHost }));

  async function run(path, renderer) {
    const origin = `http://127.0.0.1:${inject('testServerPort')}`;
    const url = `${origin}${path}`;
    await cleanupCapture(captureId);
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default', undefined, renderer);
    const record = await getCapture(env.DB, captureId);
    expect(record.url).toBe(url);
    return { origin, record };
  }

  async function capturePath(path, renderer) {
    const { origin, record } = await run(path, renderer);
    expect(record.status).toBe('complete');
    const read = async (key) => (key ? new Uint8Array(await (await env.BUCKET.get(key)).arrayBuffer()) : null);
    const html = await read(record.artifacts.html);
    return { origin, record, render: record.render, html: html && new TextDecoder().decode(html), screenshot: await read(record.artifacts.screenshot) };
  }

  it('records where a redirect on the same host ended', async () => {
    const { origin, render, html } = await capturePath('/moved');
    expect(html).toContain('Fast Test Page');
    expect(render.finalUrl).toBe(`${origin}/fast.html?from=moved`);
  });

  it('records where a redirect to another host ended', async () => {
    const { render, html } = await capturePath('/moved-to-other-host', toAnyHost);
    expect(html).toContain('Fast Test Page');
    expect(render.finalUrl).toBe(`http://localhost:${inject('testServerPort')}/fast.html`);
  });

  it('fails when a redirect ended at an address WRL does not capture', async () => {
    const { record } = await run('/moved-to-other-host', toPublicHosts);
    expect(record.status).toBe('failed');
    expect(record.error).toBe('The URL redirects to an address WRL does not capture: Host resolves to a private IP address');
  });

  it('records where the page\'s own script went on the same host', async () => {
    const { origin, render, html } = await capturePath('/script-to-same-host.html');
    expect(html).toContain('Fast Test Page');
    expect(render.finalUrl).toBe(`${origin}/fast.html?from=script`);
  });

  // While the page loads, while WRL waits for it and scrolls it, and when WRL
  // has its first screenshot. A capture of this page takes three seconds.
  for (const after of [0, 1000, 2000]) {
    it(`goes along when the page's own script moves to another host after ${after} ms`, async () => {
      const direct = await capturePath('/fast.html');
      const { render, html, screenshot, record } = await capturePath(`/script-to-other-host.html?after=${after}`, toAnyHost);
      expect(render.finalUrl).toBe(`http://localhost:${inject('testServerPort')}/fast.html`);
      expect(html).toContain('Fast Test Page');
      // The screenshot is of the page the HTML is from
      expect(screenshot).toEqual(direct.screenshot);
      expect(record.artifacts.screenshotBefore).toBeUndefined();
    });

    it(`keeps the page when its script wants to go to an address WRL does not open after ${after} ms`, async () => {
      const { render, html } = await capturePath(`/script-to-other-host.html?after=${after}`, toPublicHosts);
      expect(html).toContain('stayed-marker');
      expect(render).not.toHaveProperty('finalUrl');
      // After 0 ms the move ends the page's load, so WRL waits NAV_TIMEOUT_MS for it
    }, 120_000);

    it(`fails when the page moves to an address where nothing answers after ${after} ms`, async () => {
      const { record } = await run(`/script-to-other-host.html?after=${after}&port=59999`, toAnyHost);
      expect(record.status).toBe('failed');
      expect(record.error).toBe('The browser showed an error page instead of the site');
    });
  }

  it('does not follow a link to the terms that a banner calls "Accept"', async () => {
    const { render, html, record } = await capturePath('/consent-wall.html?terms', toAnyHost);
    expect(html).toContain('content-marker');
    expect(render).not.toHaveProperty('finalUrl');
    expect(record.captureSettings?.consent?.library).toBe('@duckduckgo/autoconsent');
  });

  it('records where a redirect to a file ended', async () => {
    const { origin, render } = await capturePath('/moved-to-file');
    expect(render.contentType).toMatch(/^text\/plain/);
    expect(render.finalUrl).toBe(`${origin}/ping`);
  });

  it('records nothing for a page that stayed where it was, whatever characters its address has', async () => {
    const { render } = await capturePath("/fast.html?q=a|b^c'd\"e&f=[g]&h=%7Ei~#part");
    expect(render).not.toHaveProperty('finalUrl');
  });
});

// ---------------------------------------------------------------------------
// integration: file that only the browser gets (phase 0309)
// ---------------------------------------------------------------------------

describe('integration: file that only the browser gets', () => {
  const captureId = 'cap_0000000000000000000000000000e5c2';

  beforeEach(async () => {
    await ensureBrowserSession();
    await cleanupCapture(captureId);
  });
  afterEach(async () => { await cleanupCapture(captureId); });

  // Chromium hands over its viewer page for a PDF, and the file itself for an image
  it.each([
    ['application/pdf', '%PDF-1.7'],
    ['image/png', '\u2030PNG'], // 0x89 in Windows-1252, which "latin1" means here
  ])('signs a file of 24 MB, %s, byte for byte', async (type, start) => {
    const url = `http://127.0.0.1:${inject('testServerPort')}/browser-only-file?mb=24&type=${type}`;
    await createCapture(env.DB, captureId, url, '127.0.0.1', 'default');
    await performCapture(env, url, '127.0.0.1', captureId, 'default');

    const record = await getCapture(env.DB, captureId);
    expect(record.error).toBeFalsy();
    expect(record.status).toBe('complete');
    expect(record.captureSettings).toMatchObject({ method: 'fetch', fetchedBy: 'browser' });
    const bytes = new Uint8Array(await (await env.BUCKET.get(record.artifacts.resource)).arrayBuffer());
    expect(bytes).toHaveLength(24 * 1024 * 1024);
    const text = (from, to) => new TextDecoder('latin1').decode(bytes.subarray(from, to));
    expect(text(0, start.length)).toBe(start);
    expect(text(-3)).toBe('end');
    // Every byte in between, which the server repeats every four bytes
    for (let at = 12; at < bytes.length - 4; at += 4) {
      if (bytes[at] !== 0x57 || bytes[at + 1] !== 0x52 || bytes[at + 2] !== 0x4c || bytes[at + 3] !== 0x2d) throw new Error(`wrong bytes at ${at}`);
    }
  }, 90000);
});
