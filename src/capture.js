/*
 * capture.js -- Browser rendering capture pipeline
 *
 * Orchestrates headless Chromium capture of a URL: dual screenshots (before
 * and after cookie consent dismissal), rendered HTML, and the response headers of
 * the page load (page-response.js).
 * Stores artifacts in R2 and updates KV status.
 *
 * Cookie consent handling:
 *   After navigation and the before-screenshot, the renderer injects
 *   @duckduckgo/autoconsent (server-controlled, not caller-supplied) to
 *   detect and dismiss cookie consent banners. If a CMP is found and
 *   dismissed, a second screenshot is taken. Both screenshots and consent
 *   metadata (captureSettings) are included in the WACZ bundle and covered
 *   by the Ed25519 signature. The consent step takes 2s when no consent tool
 *   is detected (up to 6s on a page that keeps the browser busy) and at most
 *   10s when one is (see consent.js). A wall autoconsent has no rule for
 *   is then answered by consent-wall.js, which clicks for up to 15s (plus
 *   the load of a settings page of its own), all within the
 *   15-minute queue consumer wall clock (NAV_TIMEOUT_MS=20s load + 3s settle + 2.5s scroll + 2-10s consent + 0-25s wall + 2s post ≈ 63s worst-case; in practice load fires in 2-5s).
 *   A page that hit the navigation timeout gets the same steps.
 *
 * Called from queue consumer. For retryable errors, does NOT write KV
 * (leaves pending for retry). For non-retryable errors and success, writes
 * terminal KV state. The queue consumer/DLQ handler owns the final
 * failCapture() call when retries exhaust.
 *
 * Rendering is injectable via the `renderer` parameter on performCapture()
 * for unit testing -- no module-scoped mutable state.
 *
 * Session reuse model:
 *   Uses @cloudflare/playwright's acquire/connect pattern. sessions() lists
 *   active browser processes; free sessions (no connectionId) can be claimed
 *   by calling connect(). One free session is picked at random to distribute
 *   contention across concurrent workers. If all sessions are in use and the
 *   pool limit is reached, the capture fails immediately -- no wait loop, to
 *   preserve the 15-minute queue consumer wall clock.
 *   The library is loaded with a dynamic import on the first session request,
 *   so cold starts that never capture (API, verify, /health) skip evaluating
 *   it (test/browser-import-sync.test.js).
 *
 * BrowserContext isolation guarantees:
 *   Each capture creates a fresh BrowserContext and closes it in try/finally.
 *   BrowserContext provides strong isolation: cookies, localStorage,
 *   sessionStorage, IndexedDB, Cache API, and service worker registrations
 *   are all scoped to the context and discarded on context.close().
 *   Service workers are blocked via serviceWorkers:'block' to prevent
 *   persistent registrations from bypassing route interception.
 *
 * Accepted risks (browser-level shared state):
 *   DNS cache, TLS session tickets, and HTTP/2 connection pools are shared
 *   across contexts within a browser process. These are not observable through
 *   capture artifacts (screenshot, rendered HTML, headers) and are not
 *   meaningful in a single-tenant deployment where every capture belongs to
 *   the same account. Cloudflare's gVisor sandbox provides account-level
 *   isolation at the infrastructure layer.
 *
 * Security constraints:
 *   - Never expose stack traces, internal error messages, or KV keys
 *   - context.close() in try/finally is MANDATORY (clears all context state)
 *   - browser.close() disconnects the session; it does NOT kill the process
 *     for connect()-obtained sessions (keep_alive keeps browser hot)
 *   - A page goes on to another host only when that address passes
 *     checkMoveTarget(): its own moves are checked in context.route() before
 *     they load, redirects by a server once the page is there
 *   - Service workers blocked to prevent route bypass
 *   - The Worker's own requests use redirect:'manual' (no unvalidated redirects)
 *   - Set-Cookie values redacted in captured headers
 *   - Scheme guard on captureHeaders() (defence-in-depth)
 *
 * Accepted gaps:
 *   - Same-domain DNS rebinding: a target page that changes its DNS record
 *     mid-session could redirect to an internal IP via same-origin navigation.
 *     Mitigated by NAV_TIMEOUT_MS and the fact that WRL only captures
 *     user-submitted public URLs.
 *   - Cross-origin iframe sub-navigation: iframes can navigate to cross-origin
 *     destinations (e.g. CMP consent frames); only main-frame cross-origin
 *     navigations are checked. Bounded by same-origin policy and MAX_SUBRESOURCES.
 *   Revisit both if multi-tenant deployment is implemented.
 *
 * Tests: test/capture.test.js
 */ // tva

import { completeCapture, failCapture, recordAttemptError, archiveSigningKey } from './db.js';
import { buildWacz } from './wacz.js';
import { pageText } from './change-detection.js';
import { byteLength, bytesOf } from './stored-zip.js';
import { sha256 } from './warc.js';
import { log } from './log.js';
import { pageTitle } from './page-title.js';
import { dismissCookieConsent, consentResult, consentFailureReason, AUTOCONSENT_VERSION } from './consent.js';
import { dismissConsentWall, wallConsentSettings, waitForBannerToClose } from './consent-wall.js';
import { inspectLoginWall } from './login-wall.js';
import { findBlankStretches } from './blank-stretches.js';
import { softwareId } from './build-info.js';
import { DEFAULT_VIEWPORT } from './viewport.js';
import { answerWithin } from './answer-within.js';
import { findHidden } from './hidden-text.js';
import { mayBeFile, responseRecord, withoutCookieValues } from './page-response.js';
import { watchPageLoad } from './page-load.js';
import { validateUrl } from './url-validation.js';
import { checkUrl } from './threat-check.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// 500 until phase 0178 (2026-11-15). Measured on staging with the cap out of
// the way: Guardian 865 requests, Yahoo Finance 1193, NYT 1208,
// Merriam-Webster 1739 (docs/evolution/0178-subresource-cap-partial/outcome.md).
const MAX_SUBRESOURCES = 2000;
// A request WRL refuses fails at once, and some pages ask for it again at once.
// Thousands of these messages kept the connection to the browser so busy that a
// screenshot took a minute (phase 0308). Past this many refusals a page gets no
// answer to a refused request any more, which ends such a loop.
const MAX_REFUSALS = 500;
/** Addresses on other hosts one capture follows its page to. */
const MAX_MOVES = 10;
const MAX_PAGE_BYTES = 50 * 1024 * 1024; // 50 MB
// The rendered HTML is read into the Worker and packed into the WACZ, so it
// counts against Worker memory (128 MB, shared by the captures an isolate runs
// at once). The largest seen by 2026-11-25 was 8.9 MB (backlog #99).
export const MAX_HTML_CHARS = 15_000_000;
export const MAX_PAGE_HEIGHT = 8000;

/**
 * Screenshot height cap for a viewport width: MAX_PAGE_HEIGHT up to 1280 px
 * wide, lower past it, so the screenshot never holds more pixels than a
 * 1280x8000 one (backlog #66). MAX_PAGE_HEIGHT itself can't grow: at 2x scale
 * it is 16000 device pixels, close to Chromium's screenshot limit.
 *
 * @param {number} width  viewport width in CSS pixels
 * @returns {number}
 */
export function screenshotHeightCap(width) {
  return Math.min(MAX_PAGE_HEIGHT, Math.floor((1280 * MAX_PAGE_HEIGHT) / width));
}

// A longer page has further screenshots (phase 0330), at one pixel per CSS pixel: at
// two each of them was 2 to 22 MB, at one 7.5 at most. Five in all show 40,000 px, the whole
// page on 103 of 107 pages. A bundle is read into the Worker as a whole when it is
// verified, so WRL takes no other once all screenshots together have MAX_SCREENSHOT_BYTES.
const MAX_SCREENSHOTS = 5;
const MAX_SCREENSHOT_BYTES = 64 * 1024 * 1024;
const MORE_SCREENSHOTS_MAX_MS = 30000;
// From this share of the window on, what covers the page is a popup (phase 0331). The
// verification page says so from the same share on.
const POPUP_COVERAGE = 0.3;
const POPUP_CLOSE_MAX_MS = 2000;
// Screenshot resolution relative to CSS pixels. 4 until phase 0118 (2026-10-23);
// 2 keeps text sharp and makes screenshots, most of a capture's size, about 4x smaller.
export const DEVICE_SCALE_FACTOR = 2;
const NAV_TIMEOUT_MS = 20000;
const RENDER_DEADLINE_MS = 600000; // 10 min hard cap within 15-min queue consumer budget
const SETTLE_MAX_MS = 3000;
const SETTLE_QUIESCENCE_MS = 500;
const HEADER_FETCH_TIMEOUT_MS = 10000;

// Fetch capture of files that aren't web pages (backlog #58): for an address
// that ends like a file, a request of the Worker gets FETCH_PROBE_MS to say what
// it is before the browser starts.
// A file is held whole in Worker memory to be signed, hence the size limit.
// Measured peak for a file of this size: see docs/evolution/0309-files-25-mb.
const MAX_FETCH_MB = 25;
export const MAX_FETCH_BYTES = MAX_FETCH_MB * 1024 * 1024;
const FILE_TOO_LARGE = `File exceeded ${MAX_FETCH_MB} MB size limit`;
const FILE_NOT_ARRIVED = 'The file did not arrive from the browser';
// How much of a file the page hands over at once. It comes as text in a JSON
// message, which takes several times its size in memory.
const FILE_SLICE_BYTES = 3 * 1024 * 1024;
const FETCH_PROBE_MS = 3000;
// The longest URL WRL captures (url-validation.js). A script can give its page
// a much longer address, and the final address is stored and signed.
const MAX_FINAL_URL_CHARS = 2048;
const FETCH_TIMEOUT_MS = 60000;
const KEEP_ALIVE_MS = 120000; // 2 minutes
const PARTIAL_BUDGET_MS = 120000;
const PARTIAL_CONTENT_TIMEOUT_MS = 1000;
// One delivery plus max_retries = 3 on the capture queue (wrangler.toml).
export const CAPTURE_MAX_ATTEMPTS = 4;
// How long a detected bot check gets to finish by itself before the capture fails.
const BOT_CHECK_WAIT_MS = 8000;
const BOT_CHECK_VENDOR_NAMES = { cloudflare: 'Cloudflare', datadome: 'DataDome' };

// How long one small call to the loaded page may take: the two checks before
// the scroll (browser error page, bot check) and the two calls after it. Each
// is answered in milliseconds unless the page keeps the browser busy.
const PAGE_CHECK_MAX_MS = 15000;
// How long the two small reads may take that a capture cannot go on without:
// the ready state after a navigation timeout and the page's height before a
// screenshot. On dictionary.com the ready state was answered after up to 15
// seconds, so these get twice that. An idle browser session is closed after
// KEEP_ALIVE_MS, which is what a read without a limit ran into.
const PAGE_READ_MAX_MS = 30000;
// How long the page may be searched for hidden text (phase 0379). It took 1 to 5 ms on
// seven pages of up to 8,200 elements. Without the note the capture is as good.
const HIDDEN_TEXT_MAX_MS = 500;

// A page can crash the browser at the screenshot (de.wikipedia.org, phase 0375), and it does
// so again when nothing changes. So each attempt begins one step further down this list,
// and a crash goes on with the next step in the same attempt, unless that attempt has
// taken SAME_ATTEMPT_MAX_MS already. deviceScaleFactor 1 gives the window a quarter of the
// pixels. A screenshot with scale 'css' is only a smaller picture of the same window.
// pieceHeight makes the window and each screenshot lower.
const SCREENSHOT_STEPS = [{}, { deviceScaleFactor: 1 }, { deviceScaleFactor: 1, pieceHeight: 4000 }];
const SAME_ATTEMPT_MAX_MS = 240000;
const TAB_CRASHED = 'The browser tab crashed on this page, often because the page needs too much memory';
const NO_SCREENSHOT = 'The browser could not take a screenshot of this page';

// The window as high as the page (phase 0308). Images that start to load then
// get WINDOW_SETTLE_MAX_MS. The window goes back to its usual height when the page
// grows at once by more than MAX_WINDOW_GROWTH of the screenshot, because
// its sections are sized to the window, or when something fixed to the window
// covers MAX_TALL_COVER of it, which would lay the backdrop of a popup over the
// whole page. A popup that covers that much of the usual window is held at its place
// and size first (phase 0329), and MIN_HELD of what a visitor sees there has to be
// the same in the high window.
// On a page that scrolls inside a box (phase 0373) the box has to get the height that the
// window gains, but for MAX_BOX_LOSS of it, because some pages give a part to what is
// above the box. It has BOX_FOLLOW_MAX_MS for that: docs.stripe.com takes a quarter of a
// second. The record names a box that still hides MIN_BOX_HIDDEN pixels.
const WINDOW_SETTLE_MAX_MS = 2000;
const MAX_WINDOW_GROWTH = 0.05;
const MAX_BOX_LOSS = 0.2;
const BOX_FOLLOW_MAX_MS = 500;
const MIN_BOX_HIDDEN = 100;
const MAX_TALL_COVER = 0.5;
const MIN_HELD = 0.9;
// How long the screenshot of the visible window may take, once the one of the
// whole page has failed.
const WINDOW_SCREENSHOT_MAX_MS = 10000;
// How long to watch for a reload after a cookie banner was dismissed. Sites
// that reload themselves on the choice (theguardian.com) start within this.
const POST_CONSENT_NAV_WAIT_MS = 2000;

// Where a browser session goes out to the web (backlog #108). Cloudflare runs
// sessions in different places (seen: SJC, DFW, LAX), a session keeps its
// place, and the place changes what a site shows, e.g. consent banners in Los
// Angeles that Dallas doesn't get. Read once per session from Cloudflare's
// trace page, in a context of its own, and kept per session in this isolate.
const BROWSER_TRACE_URL = 'https://www.cloudflare.com/cdn-cgi/trace';
const BROWSER_LOCATION_MAX_MS = 6000;
const browserLocations = new Map();
const MAX_KNOWN_SESSIONS = 50;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Orchestrates the full capture pipeline. Called from queue consumer.
 *
 * Runs browser rendering, or fetches a file. On success, stores
 * artifacts in R2 and updates KV to complete. For non-retryable failures,
 * writes KV to failed. For retryable failures, leaves KV pending (caller
 * must ack/retry the queue message and eventually call failCapture on DLQ).
 *
 * @param {{ KV: KVNamespace, BUCKET: R2Bucket, BROWSER: unknown }} env
 * @param {string} url Validated URL string
 * @param {string} ip Resolved IP string (informational)
 * @param {string} captureId Capture ID (e.g. cap_abc123...)
 * @param {string} tenantId Tenant identifier
 * @param {string} [cip] Hashed client IP (undefined when IP_HASH_SEED not configured)
 * @param {Function} [renderer] Injectable rendering function (defaults to defaultRenderer)
 * @param {number} [attempt] Delivery attempt number (1-based, incremented by queue consumer)
 * @param {boolean} [qualifiedTimestamps] Whether to request a qualified (eIDAS) timestamp
 * @returns {Promise<{ ok: true }|{ ok: false, retryable: boolean, error?: string }>}
 */
export async function performCapture(env, url, ip, captureId, tenantId, cip, renderer = defaultRenderer, attempt = 1, qualifiedTimestamps = false, viewport = DEFAULT_VIEWPORT) {
  const start = Date.now();
  await log(env, 3, 'capture', { event: 'capture.start', captureId, tenantId, url, cip, attempt });
  try {
    // A URL that answers 2xx with a type other than HTML is a file: fetch and
    // sign it without a browser, which shows a PDF as a blank page (backlog #58).
    // An address that doesn't end like a file goes straight to the browser, so
    // the site gets one request for its page and not two (phase 0342).
    const probe = mayBeFile(url) ? await Promise.race([
      captureHeaders(url).catch(() => null),
      new Promise((resolve) => { setTimeout(resolve, FETCH_PROBE_MS, undefined); }),
    ]) : null;
    if (isFetchCapture(probe)) {
      return await performFetchCapture(env, url, captureId, tenantId, cip, attempt, qualifiedTimestamps, start);
    }

    // The further screenshots go to storage one by one: those of a long page by their
    // number (phase 0330), and 'uncovered', the one without a popup (phase 0331)
    const furtherScreenshots = [];
    const keepScreenshot = async (bytes, name = String(furtherScreenshots.filter((kept) => kept.name !== 'uncovered').length + 2)) => {
      const key = `captures/${captureId}/screenshot-${name}.png`;
      await env.BUCKET.put(key, bytes);
      furtherScreenshots.push({
        name,
        key,
        byteLength: bytes.byteLength,
        digest: await sha256(bytes),
        read: async () => new Uint8Array(await (await env.BUCKET.get(key)).arrayBuffer()),
      });
    };

    const renderAtStep = async (step) => {
      try {
        return await renderer(env, url, captureId, {
          viewport: { width: viewport.width, height: viewport.height },
          keepScreenshot,
          ...SCREENSHOT_STEPS[step],
        });
      } catch (err) {
        const crashed = [TAB_CRASHED, NO_SCREENSHOT].includes(categorizeError(err).message);
        if (!crashed || !SCREENSHOT_STEPS[step + 1] || step >= attempt || Date.now() - start > SAME_ATTEMPT_MAX_MS) throw err;
        await log(env, 4, 'capture', { event: 'capture.lighter_screenshot', captureId, tenantId, url, cip, attempt, step: step + 1, errorMessage: String(err?.message ?? '').slice(0, 256) });
        return renderAtStep(step + 1);
      }
    };
    const renderWithDeadline = Promise.race([
      renderAtStep(Math.min(attempt, SCREENSHOT_STEPS.length) - 1),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Render deadline exceeded')), RENDER_DEADLINE_MS)),
    ]);
    const [renderResult] = await Promise.allSettled([renderWithDeadline]);

    if (renderResult.status === 'rejected') {
      // The browser got a file as a download: its address doesn't end like a
      // file, or the probe lost its race on a slow server (a 359 MB zip on
      // 2026-11-26, backlog #15). Fetch it with the fetch's own time limit.
      if (String(renderResult.reason?.message ?? '').includes('Download is starting')) {
        await log(env, 3, 'capture', { event: 'capture.download_fallback', captureId, tenantId, cip, attempt });
        return await performFetchCapture(env, url, captureId, tenantId, cip, attempt, qualifiedTimestamps, start);
      }
      const { message, retryable } = categorizeError(renderResult.reason);
      await log(env, 5, 'capture', { event: 'capture.stage.fail', captureId, tenantId, stage: 'browser_render', errorCategory: message, retryable, cip, attempt, errorName: renderResult.reason?.name, errorMessage: String(renderResult.reason?.message ?? '').slice(0, 256) });
      if (retryable) {
        // Keep the reason: if every attempt fails, the final failure names it.
        await recordAttemptError(env.DB, captureId, message);
        return { ok: false, retryable: true, error: message };
      }
      await failCapture(env.DB, captureId, message, retryable);
      return { ok: false, retryable: false };
    }

    // The browser's main response was a file (a site whose bot protection
    // turned the header fetch away): sign the bytes it got (backlog #58)
    if (renderResult.value.file) {
      const { file, browserLocation: fileLocation, browserVersion, pageLoad } = renderResult.value;
      return await completeFileCapture(env, url, captureId, tenantId, cip, qualifiedTimestamps, start, file, {
        fetchedBy: 'browser',
        ...(fileLocation ? { browserLocation: fileLocation } : {}),
        ...(browserVersion ? { browserVersion } : {}),
        ...(pageLoad ? { pageLoad } : {}),
      });
    }

    const { screenshot, html, hidden, partial, render, consent, screenshotBefore, browserLocation, browserVersion, headers, pageLoad } = renderResult.value;
    const renderQuality = partial ? 'partial' : 'full';
    if (!headers) {
      await log(env, 4, 'capture', { event: 'capture.header_fail', captureId, tenantId, cip });
    }

    // Store artifacts in R2
    const prefix = `captures/${captureId}`;
    const text = pageText(html);
    await Promise.all([
      env.BUCKET.put(`${prefix}/screenshot.png`, screenshot),
      screenshotBefore ? env.BUCKET.put(`${prefix}/screenshot-before.png`, screenshotBefore) : Promise.resolve(),
      env.BUCKET.put(`${prefix}/rendered.html`, html, {
        httpMetadata: {
          contentType: 'text/plain',
          contentDisposition: 'attachment; filename="rendered.html"',
        },
      }),
      env.BUCKET.put(`${prefix}/text.txt`, text, { httpMetadata: { contentType: 'text/plain; charset=utf-8' } }),
      hidden ? env.BUCKET.put(`${prefix}/hidden.json`, JSON.stringify(hidden)) : Promise.resolve(),
      headers ? env.BUCKET.put(`${prefix}/headers.json`, JSON.stringify(headers)) : Promise.resolve(),
    ]);

    const artifacts = {
      screenshot: `${prefix}/screenshot.png`,
      ...Object.fromEntries(furtherScreenshots.map(({ name, key }) => [name === 'uncovered' ? 'screenshotUncovered' : `screenshot${name}`, key])),
      ...(screenshotBefore ? { screenshotBefore: `${prefix}/screenshot-before.png` } : {}),
      html: `${prefix}/rendered.html`,
      text: `${prefix}/text.txt`,
      // For the comparison only: not signed, and in no answer (src/hidden-text.js)
      ...(hidden ? { hidden: `${prefix}/hidden.json` } : {}),
      ...(headers ? { headers: `${prefix}/headers.json` } : {}),
    };

    // Build captureSettings. Signed into the bundle, so a verifier can see the
    // viewport the page was rendered at (backlog #66) and where it was loaded
    // from (backlog #108).
    const captureSettings = {
      version: 1,
      viewport: { width: viewport.width, height: viewport.height },
      ...(consent?.wall ? {
        // A wall autoconsent has no rule for, answered by WRL itself (backlog #104, #47)
        consent: { ...wallConsentSettings(consent.wall.route, consent.paywall), button: consent.wall.button },
      } : consent ? {
        consent: {
          library: '@duckduckgo/autoconsent',
          libraryVersion: AUTOCONSENT_VERSION,
          action: 'optOut',
          result: consentResult(consent),
          ...(consentFailureReason(consent) ? { failureReason: consentFailureReason(consent) } : {}),
          ...(consent.cmp ? { cmpDetected: consent.cmp } : {}),
        },
      } : {}),
      ...(browserLocation ? { browserLocation } : {}),
      // Captures without this have headers from a request of the Worker (phase 0342)
      ...(headers ? { headersSource: headers.source } : {}),
      ...(browserVersion ? { browserVersion } : {}),
      ...(pageLoad ? { pageLoad } : {}),
    };

    // Signed into the bundle, so a verifier can tell a partial render from a full one
    const captureQuality = {
      renderQuality,
      ...(render?.waitUntilReached !== undefined ? { waitUntilReached: render.waitUntilReached } : {}),
      ...(render?.timedOut !== undefined ? { timedOut: render.timedOut } : {}),
      ...(render?.subresourceLimitReached !== undefined ? { subresourceLimitReached: render.subresourceLimitReached } : {}),
      ...(render?.sizeLimitReached !== undefined ? { sizeLimitReached: render.sizeLimitReached } : {}),
      ...(render?.requestsHeldBack !== undefined ? { requestsHeldBack: render.requestsHeldBack } : {}),
      ...(render?.overlayCoverage !== undefined ? { overlayCoverage: render.overlayCoverage } : {}),
      ...(render?.paywallSignals !== undefined ? { paywallSignals: render.paywallSignals } : {}),
      ...(render?.loginWall !== undefined ? { loginWall: render.loginWall } : {}),
      ...(render?.httpStatus !== undefined ? { httpStatus: render.httpStatus } : {}),
      ...(render?.finalUrl !== undefined ? { finalUrl: render.finalUrl } : {}),
      ...(render?.screenshotClipped !== undefined ? {
        pageHeight: render.pageHeight,
        screenshotHeight: render.screenshotHeight,
        screenshotClipped: render.screenshotClipped,
      } : {}),
      ...(render?.moreScreenshots !== undefined ? { moreScreenshots: render.moreScreenshots } : {}),
      ...(render?.popup !== undefined ? { popup: render.popup } : {}),
      ...(render?.windowHeight !== undefined ? { windowHeight: render.windowHeight } : {}),
      ...(render?.screenshotScale !== undefined ? { screenshotScale: render.screenshotScale } : {}),
      ...(render?.screenshotFallback !== undefined ? { screenshotFallback: render.screenshotFallback } : {}),
      ...(render?.screenshotBlank !== undefined ? { screenshotBlank: render.screenshotBlank } : {}),
      ...(render?.scrollBox !== undefined ? { scrollBox: render.scrollBox } : {}),
    };

    // For lists. Not in render itself, which is logged: a title is text of the page
    const title = pageTitle(html);

    // WACZ bundling (optional -- degrades gracefully if signing key is absent)
    const waczInfo = await signIntoWacz(env, url, captureId, tenantId, cip, {
      screenshotBefore: screenshotBefore || screenshot,
      screenshotAfter: screenshotBefore ? screenshot : null,
      html,
      title,
      text,
      headers, // null when the browser reported no response
      captureSettings,
      captureQuality,
      moreScreenshots: furtherScreenshots,
    }, qualifiedTimestamps);

    await completeCapture(env.DB, captureId, artifacts, waczInfo, renderQuality, title ? { ...render, title } : render || null, captureSettings);

    if (partial) {
      await log(env, 3, 'capture', {
        event: 'capture.partial',
        captureId,
        tenantId,
        cip,
        renderQuality,
        durationMs: Date.now() - start,
        waczStatus: waczInfo ? 'ok' : 'skipped',
        timestampStatus: waczInfo?.timestampStatus ?? 'skipped',
        render,
        ...(render?.stages ?? {}),
      });
    } else {
      await log(env, 3, 'capture', {
        event: 'capture.success',
        captureId,
        tenantId,
        durationMs: Date.now() - start,
        waczStatus: waczInfo ? 'ok' : 'skipped',
        bundleSize: waczInfo?.size ?? 0,
        renderQuality: 'full',
        cip,
        timestampStatus: waczInfo?.timestampStatus ?? 'skipped',
        qualifiedTimestampStatus: waczInfo?.qualifiedTimestampStatus ?? 'skipped',
        consentStatus: consent?.status ?? null,
        consentCmp: consent?.cmp ?? null,
        consentDurationMs: consent?.durationMs ?? null,
        settleMs: render?.settleMs ?? null,
        settleReason: render?.settleReason ?? null,
        screenshotBytes: screenshot.byteLength,
        screenshotBeforeBytes: screenshotBefore?.byteLength ?? null,
        ...(render?.stages ?? {}),
      });
      if (consent?._error) {
        await log(env, 4, 'capture', {
          event: 'capture.consent_error',
          captureId, tenantId, cip,
          errorClass: consent._error.name,
          errorMessage: consent._error.message,
        });
      }
    }
    const storedBytes = screenshot.byteLength
      + (screenshotBefore ? screenshotBefore.byteLength : 0)
      + byteLength(furtherScreenshots)
      + new TextEncoder().encode(html).byteLength
      + new TextEncoder().encode(text).byteLength
      + (headers ? new TextEncoder().encode(JSON.stringify(headers)).byteLength : 0)
      + (hidden ? JSON.stringify(hidden).length : 0)
      + (waczInfo?.size ?? 0);
    return { ok: true, storedBytes, qualifiedTimestampStatus: waczInfo?.qualifiedTimestampStatus ?? 'skipped' };
  } catch (err) {
    // Catch-all: retryable -- leave KV pending, let queue consumer retry. The site
    // has no part in what fails here: storage, the database, the signature.
    await log(env, 5, 'capture', { event: 'capture.fail', captureId, tenantId, stage: 'catch_all', errorClass: err?.constructor?.name, errorMessage: String(err?.message ?? '').slice(0, 256), cip, attempt });
    const message = 'A fault at WRL, not at the site, stopped this capture';
    await recordAttemptError(env.DB, captureId, message).catch((dbErr) =>
      log(env, 4, 'capture', { event: 'capture.attempt_error_record_fail', captureId, tenantId, errorMessage: String(dbErr?.message ?? '').slice(0, 256) }));
    return { ok: false, retryable: true, error: message };
  }
}

/**
 * Whether a header fetch answer is a file to fetch rather than a page to
 * render: a 2xx status with a content type other than HTML. Redirects,
 * errors and answers without a type go to the browser as before.
 *
 * @param {{ status: number, headers: object } | null | undefined} answer  captureHeaders() result
 * @returns {boolean}
 */
export function isFetchCapture(answer) {
  if (!answer || answer.status < 200 || answer.status > 299) return false;
  const type = String(answer.headers?.['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  return type !== '' && type !== 'text/html' && type !== 'application/xhtml+xml';
}

/**
 * Where the page ended up, when that is not the requested URL: after a
 * redirect, or after the page's own script moved it. Relative links in the
 * page start from here. A fragment alone doesn't count, and neither do
 * characters the browser writes percent-encoded and the request didn't.
 *
 * @param {string} requestedUrl
 * @param {string} pageUrl  what the browser says the page's address is
 * @returns {string | null} null when the page is at the requested URL, or its
 *   address is no http(s) URL or longer than a capture URL may be
 */
export function finalAddress(requestedUrl, pageUrl) {
  if (!URL.canParse(pageUrl)) return null;
  const final = new URL(pageUrl);
  if (final.protocol !== 'http:' && final.protocol !== 'https:') return null;
  final.username = '';
  final.password = '';
  if (final.href.length > MAX_FINAL_URL_CHARS) return null;
  return comparableAddress(final) === comparableAddress(new URL(requestedUrl)) ? null : final.href;
}

function comparableAddress(address) {
  const url = new URL(address);
  url.hash = '';
  try {
    return decodeURI(url.href);
  } catch (err) {
    if (!(err instanceof URIError)) throw err;
    return url.href; // a stray % in the address
  }
}

/**
 * Which browser answer to capture as a file: the response page.goto returned,
 * or, when it returned none, the main-frame response the page saw. page.goto
 * returns no response for a PDF Chromium opens in its viewer (backlog #15).
 *
 * @param {{ status: number, headers: object } | null} navAnswer
 * @param {{ status: number, headers: object } | null} seenAnswer
 * @returns {{ status: number, headers: object } | null}
 */
export function pickFileAnswer(navAnswer, seenAnswer) {
  if (isFetchCapture(navAnswer)) return navAnswer;
  if (!navAnswer && isFetchCapture(seenAnswer)) return seenAnswer;
  return null;
}

/**
 * Whether a file's Content-Length is over MAX_FETCH_BYTES, so it can fail
 * before its bytes are read.
 *
 * @param {object | undefined} headers lower-case response headers
 * @returns {boolean}
 */
export function exceedsFetchLimit(headers) {
  return Number(headers?.['content-length']) > MAX_FETCH_BYTES;
}

/**
 * Response headers as stored in headers.json, with Set-Cookie values redacted.
 *
 * @param {Response} resp
 * @returns {object}
 */
function storedHeaders(resp) {
  return withoutCookieValues(resp.headers.entries());
}

/**
 * GETs a file whole, up to MAX_FETCH_BYTES, without following redirects.
 *
 * @param {string} url
 * @returns {Promise<{ status: number, statusText: string, headers: object, contentType: string, bytes: Uint8Array }>}
 * @throws {Error} When the file is larger than MAX_FETCH_BYTES or the answer is not 2xx
 */
async function fetchResource(url) {
  const resp = await fetch(url, {
    method: 'GET',
    redirect: 'manual',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      'User-Agent': `${softwareId()} (Web Resource Ledger)`,
      'Cache-Control': 'no-cache',
    },
    cf: { cacheTtl: 0 },
  });
  if (resp.status < 200 || resp.status > 299) {
    await resp.body?.cancel();
    throw new Error(`File fetch answered HTTP ${resp.status}`);
  }
  if (Number(resp.headers.get('content-length')) > MAX_FETCH_BYTES) {
    await resp.body?.cancel();
    throw new Error(FILE_TOO_LARGE);
  }
  // One buffer of the announced size, so that the file is in memory once. It
  // grows when the site announced no size, or that of a compressed answer.
  let buffer = new Uint8Array(Number(resp.headers.get('content-length')) || 1024 * 1024);
  let total = 0;
  const reader = resp.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    if (total + value.byteLength > MAX_FETCH_BYTES) {
      await reader.cancel();
      throw new Error(FILE_TOO_LARGE);
    }
    if (total + value.byteLength > buffer.length) {
      const larger = new Uint8Array(Math.min(MAX_FETCH_BYTES, 2 * (total + value.byteLength)));
      larger.set(buffer.subarray(0, total));
      buffer = larger;
    }
    buffer.set(value, total);
    total += value.byteLength;
  }
  return {
    status: resp.status,
    statusText: resp.statusText,
    headers: storedHeaders(resp),
    contentType: resp.headers.get('content-type') ?? 'application/octet-stream',
    bytes: buffer.subarray(0, total),
  };
}

/**
 * Captures a file by fetch (backlog #58), without a browser. Same result
 * shape as performCapture.
 */
async function performFetchCapture(env, url, captureId, tenantId, cip, attempt, qualifiedTimestamps, start) {
  let file;
  try {
    file = await fetchResource(url);
  } catch (err) {
    const { message, retryable } = categorizeError(err);
    await log(env, 5, 'capture', { event: 'capture.stage.fail', captureId, tenantId, stage: 'fetch', errorCategory: message, retryable, cip, attempt, errorName: err?.name, errorMessage: String(err?.message ?? '').slice(0, 256) });
    if (retryable) {
      await recordAttemptError(env.DB, captureId, message);
      return { ok: false, retryable: true, error: message };
    }
    await failCapture(env.DB, captureId, message, retryable);
    return { ok: false, retryable: false };
  }
  return completeFileCapture(env, url, captureId, tenantId, cip, qualifiedTimestamps, start, file, {});
}

/**
 * Completes a capture of a file (backlog #58), fetched by the Worker or loaded
 * by the browser: stores it as the resource artifact with its headers, signs
 * its bytes into the WACZ and marks the capture complete.
 *
 * @param {object} file  { status, statusText, headers, contentType, bytes, finalUrl },
 *   and source and url when the browser loaded it (responseRecord)
 * @param {object} settings  extra captureSettings, e.g. { fetchedBy: 'browser', browserLocation }
 */
async function completeFileCapture(env, url, captureId, tenantId, cip, qualifiedTimestamps, start, file, settings) {
  const prefix = `captures/${captureId}`;
  const headers = { source: file.source, url: file.url, status: file.status, statusText: file.statusText, headers: file.headers };
  const headersJson = JSON.stringify(headers);
  await Promise.all([
    env.BUCKET.put(`${prefix}/resource`, file.bytes, { httpMetadata: { contentType: file.contentType } }),
    env.BUCKET.put(`${prefix}/headers.json`, headersJson),
  ]);
  const artifacts = { resource: `${prefix}/resource`, headers: `${prefix}/headers.json` };
  const captureSettings = { version: 1, method: 'fetch', ...settings };
  const finalUrl = file.finalUrl ? { finalUrl: file.finalUrl } : {};
  const render = { httpStatus: file.status, ...finalUrl, contentType: file.contentType, bytes: file.bytes.byteLength, durationMs: Date.now() - start };
  const captureQuality = { renderQuality: 'full', httpStatus: file.status, ...finalUrl };

  const waczInfo = await signIntoWacz(env, url, captureId, tenantId, cip, {
    resource: { bytes: file.bytes, contentType: file.contentType },
    headers,
    captureSettings,
    captureQuality,
  }, qualifiedTimestamps);

  await completeCapture(env.DB, captureId, artifacts, waczInfo, 'full', render, captureSettings);
  await log(env, 3, 'capture', {
    event: 'capture.success',
    captureId,
    tenantId,
    method: 'fetch',
    fetchedBy: settings.fetchedBy ?? 'worker',
    contentType: file.contentType,
    bytes: file.bytes.byteLength,
    durationMs: Date.now() - start,
    waczStatus: waczInfo ? 'ok' : 'skipped',
    bundleSize: waczInfo?.size ?? 0,
    renderQuality: 'full',
    cip,
    timestampStatus: waczInfo?.timestampStatus ?? 'skipped',
    qualifiedTimestampStatus: waczInfo?.qualifiedTimestampStatus ?? 'skipped',
  });
  const storedBytes = file.bytes.byteLength + new TextEncoder().encode(headersJson).byteLength + (waczInfo?.size ?? 0);
  return { ok: true, storedBytes, qualifiedTimestampStatus: waczInfo?.qualifiedTimestampStatus ?? 'skipped' };
}

/**
 * Whether bytes start with an HTML tag: what Chromium hands over as the body
 * of a PDF it shows in its viewer (backlog #58).
 *
 * @param {Uint8Array|ArrayBuffer} bytes
 * @returns {boolean}
 */
export function startsWithMarkup(bytes) {
  const head = new TextDecoder().decode(new Uint8Array(bytes).subarray(0, 64)).trimStart().toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html');
}

/**
 * Reads the file the page shows, with a second request that has the browser's
 * cookies, in slices of FILE_SLICE_BYTES.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @param {string} fileUrl
 * @returns {Promise<Uint8Array>}
 * @throws {Error} When the file is larger than MAX_FETCH_BYTES or doesn't arrive
 */
async function readFileInPage(page, fileUrl) {
  const file = await answerWithin(page.evaluateHandle(async (address) => {
    const resp = await fetch(address, { credentials: 'include' });
    if (!resp.ok) throw new Error(`File fetch in the browser answered HTTP ${resp.status}`);
    return new Uint8Array(await resp.arrayBuffer());
  }, fileUrl), PAGE_READ_MAX_MS, FILE_NOT_ARRIVED);
  const size = await answerWithin(file.evaluate((bytes) => bytes.byteLength), PAGE_READ_MAX_MS, FILE_NOT_ARRIVED);
  if (size > MAX_FETCH_BYTES) throw new Error(FILE_TOO_LARGE);
  const bytes = new Uint8Array(size);
  for (let at = 0; at < size; at += FILE_SLICE_BYTES) {
    const slice = await answerWithin(file.evaluate((all, [from, to]) => {
      const part = all.subarray(from, to);
      let text = '';
      for (let i = 0; i < part.length; i += 0x8000) text += String.fromCharCode.apply(null, part.subarray(i, i + 0x8000));
      return btoa(text);
    }, [at, at + FILE_SLICE_BYTES]), PAGE_READ_MAX_MS, FILE_NOT_ARRIVED);
    bytes.set(Buffer.from(slice, 'base64'), at);
  }
  return bytes;
}

/**
 * Reads a file the browser received instead of a page: the body of its answer,
 * or the file read again in slices when that isn't to be had. Chromium keeps no
 * body of more than about 10 MB, Cloudflare's browser sends 32 MiB at most, which
 * a file of 24 MB is as text, and for a PDF Chromium hands over its viewer page.
 * A text file it hands over decoded, which changes the bytes unless they were
 * UTF-8 without a byte order mark, so that one is read again first. A site can
 * forbid the page to read it (Content-Security-Policy); then the body has to do.
 *
 * @param {import('@cloudflare/playwright').Response} response
 * @param {import('@cloudflare/playwright').Page} page
 * @param {string} fileUrl  where the file is, after redirects: the page may read only its own host
 * @param {(severity: number, data: object) => void} [logLine]
 * @returns {Promise<Uint8Array>}
 */
export async function readBrowserFile(response, page, fileUrl, logLine = () => {}) {
  if (!/^(image\/(?!svg)|audio\/|video\/|font\/|application\/pdf)/i.test(response.headers()['content-type'] ?? '')) {
    try {
      return await readFileInPage(page, fileUrl);
    } catch (err) {
      if (err.message === FILE_TOO_LARGE) throw err;
      logLine(4, { event: 'render.default.file_reread_fail', errorMessage: String(err?.message ?? '').slice(0, 256) });
    }
  }
  try {
    const bytes = await answerWithin(response.body(), PAGE_READ_MAX_MS, FILE_NOT_ARRIVED);
    if (!startsWithMarkup(bytes)) return bytes;
  } catch (err) {
    if (!/evicted from inspector cache|exceeds 32 MiB/.test(String(err?.message))) throw err;
  }
  return readFileInPage(page, fileUrl);
}

/**
 * Builds the signed WACZ for a capture's artifacts, stores it in R2 and
 * archives the signing key. Returns the capture record's wacz info, or null
 * when no signing key is configured or bundling failed (logged): the capture
 * still completes with its individual artifacts.
 */
async function signIntoWacz(env, url, captureId, tenantId, cip, waczArtifacts, qualifiedTimestamps) {
  try {
    const result = await buildWacz(url, new Date().toISOString(), waczArtifacts, env, { qualifiedTimestamps });
    if (!result) return null;
    const { waczParts, waczHash, bundleHash, publicKeyBase64, keyId, timestampStatus, qualifiedTimestampStatus } = result;
    const size = byteLength(waczParts);
    const { readable, writable } = new FixedLengthStream(size);
    await Promise.all([
      env.BUCKET.put(`captures/${waczHash}.wacz`, readable, {
        httpMetadata: {
          contentType: 'application/wacz+zip',
          contentDisposition: `attachment; filename="${waczHash}.wacz"`,
        },
      }),
      writeParts(writable, waczParts),
    ]);
    // Archive signing key BEFORE completeCapture() -- no race window
    try {
      await archiveSigningKey(env.DB, keyId, publicKeyBase64);
    } catch (err) {
      // Non-fatal: key may already be archived from a prior capture
      await log(env, 4, 'capture', { event: 'capture.key_archive_fail', captureId, tenantId, cip, errorMessage: String(err?.message ?? '').slice(0, 256) });
    }
    return {
      key: `captures/${waczHash}.wacz`,
      bundleHash,
      size,
      keyId,
      timestampStatus,
      qualifiedTimestampStatus,
    };
  } catch (err) {
    // WACZ bundling failed unexpectedly -- capture still completes with individual artifacts
    // Distinguish from "no signing key" path (which returns null, no error)
    await log(env, 4, 'capture', { event: 'capture.wacz_fail', captureId, tenantId, cip, errorMessage: String(err?.message ?? '').slice(0, 256) });
    return null;
  }
}

/** Writes the parts of a bundle to a stream, one after the other. */
async function writeParts(writable, parts) {
  const writer = writable.getWriter();
  for (const part of parts) await writer.write(await bytesOf(part));
  await writer.close();
}

/**
 * Asks an address that ends like a file for its status and headers via Workers
 * fetch, to tell whether it is one. Uses redirect:'manual' to avoid following redirects to unvalidated URLs.
 * Redacts Set-Cookie values for privacy.
 *
 * @param {string} url
 * @returns {Promise<{ status: number, statusText: string, headers: object }>}
 */
export async function captureHeaders(url) {
  // SECURITY: Scheme guard -- defence-in-depth, independent of validateUrl
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported');
  }

  const resp = await fetch(url, {
    method: 'GET',
    redirect: 'manual',
    signal: AbortSignal.timeout(HEADER_FETCH_TIMEOUT_MS),
    headers: {
      'User-Agent': `${softwareId()} (Web Resource Ledger)`,
      'Cache-Control': 'no-cache',
    },
    cf: { cacheTtl: 0 },
  });
  // Only the headers are kept; a 359 MB zip kept streaming otherwise
  try { await resp.body?.cancel(); } catch { /* already closed */ }

  return {
    status: resp.status,
    statusText: resp.statusText,
    headers: storedHeaders(resp),
  };
}

/**
 * The data center and country in the text of https://www.cloudflare.com/cdn-cgi/trace.
 *
 * @param {string | null | undefined} text
 * @returns {{ colo: string, country: string } | null} null unless both are there
 *   as a three-letter data center code and a two-letter country code
 */
export function parseCloudflareTrace(text) {
  if (typeof text !== 'string') return null;
  const field = (name) => text.match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1]?.trim();
  const colo = field('colo');
  const country = field('loc');
  if (!/^[A-Z]{3}$/.test(colo ?? '') || !/^[A-Z]{2}$/.test(country ?? '')) return null;
  return { colo, country };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Acquires a browser session from the Playwright session pool.
 *
 * Prefers reusing a free existing session (picked at random to distribute
 * contention). Falls back to acquiring a new session if the pool has capacity.
 * Throws immediately if no session is available -- no retry loop, to preserve
 * the 15-minute queue consumer wall clock.
 *
 * @param {unknown} browserBinding Cloudflare BROWSER binding
 * @returns {Promise<import('@cloudflare/playwright').Browser>}
 */
export async function getOrCreateSession(browserBinding) {
  const { connect, acquire, sessions, limits } = await import('@cloudflare/playwright');
  // Try to reuse a free existing session
  const activeSessions = await sessions(browserBinding);
  const freeSessions = activeSessions.filter((s) => !s.connectionId);

  if (freeSessions.length > 0) {
    // Pick at random to distribute contention across concurrent workers
    const pick = freeSessions[Math.floor(Math.random() * freeSessions.length)];
    try {
      return await connect(browserBinding, pick.sessionId);
    } catch (err) {
      // Expected: another worker claimed session between list and connect -- fall through
      console.warn('wrl:session_connect_fail', err?.message);
    }
  }

  // No free session available; try acquiring a new one
  const poolLimits = await limits(browserBinding);
  if (poolLimits.allowedBrowserAcquisitions > 0) {
    const session = await acquire(browserBinding, { keep_alive: KEEP_ALIVE_MS });
    return await connect(browserBinding, session.sessionId);
  }

  throw new Error('No browser session available: session pool is at capacity');
}

/**
 * Where the browser session goes out to the web, read from Cloudflare's trace
 * page in a context of its own (no route handler, nothing of the capture).
 * Known sessions are answered from memory. Never throws.
 *
 * @param {import('@cloudflare/playwright').Browser} browser
 * @returns {Promise<{ location: { colo: string, country: string } | null, cached: boolean, error?: string }>}
 */
async function readBrowserLocation(browser) {
  let sessionId = null;
  try { sessionId = browser.sessionId?.() ?? null; } catch { /* sessionless browser */ }
  if (sessionId && browserLocations.has(sessionId)) {
    return { location: browserLocations.get(sessionId), cached: true };
  }
  let context = null;
  let timer;
  let done = false;
  try {
    const read = (async () => {
      context = await browser.newContext();
      // A context that opens after the time is up is closed here; the finally
      // below has already run.
      if (done) { await context.close().catch(() => {}); return null; }
      const page = await context.newPage();
      const resp = await page.goto(BROWSER_TRACE_URL, { timeout: BROWSER_LOCATION_MAX_MS });
      return parseCloudflareTrace(resp ? await resp.text() : null);
    })();
    read.catch(() => {}); // after a timeout nobody awaits it
    const location = await Promise.race([
      read,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('browser location read timed out')), BROWSER_LOCATION_MAX_MS); }),
    ]);
    if (sessionId && location) {
      if (browserLocations.size >= MAX_KNOWN_SESSIONS) browserLocations.delete(browserLocations.keys().next().value);
      browserLocations.set(sessionId, location);
    }
    return { location, cached: false };
  } catch (err) {
    return { location: null, cached: false, error: String(err?.message ?? err).slice(0, 120) };
  } finally {
    done = true;
    clearTimeout(timer);
    if (context) await context.close().catch(() => {});
  }
}

/**
 * Waits for in-flight network requests to drain, up to SETTLE_MAX_MS.
 * Ignores websocket and eventsource resource types (they stay open indefinitely).
 * Resolves when 0 non-ignored requests are in-flight for SETTLE_QUIESCENCE_MS,
 * or at SETTLE_MAX_MS regardless of activity.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @param {number} [maxMs] Hard cap in ms (defaults to SETTLE_MAX_MS)
 * @param {Iterable<object>} [pending] Requests already under way that count
 *   as in-flight too. Without it only requests that start from now on count.
 * @returns {Promise<{ settleMs: number, settleReason: 'idle'|'cap', pendingAtCap: number }>}
 */
function waitForSettle(page, maxMs = SETTLE_MAX_MS, pending = []) {
  const IGNORED_TYPES = new Set(['websocket', 'eventsource']);
  let inFlight = [...pending].filter((req) => !IGNORED_TYPES.has(req.resourceType())).length;
  let quiescenceTimer = null;
  let resolved = false;

  return new Promise((resolve) => {
    const startMs = Date.now();

    const finish = (reason) => {
      if (resolved) return;
      resolved = true;
      if (quiescenceTimer !== null) {
        clearTimeout(quiescenceTimer);
        quiescenceTimer = null;
      }
      resolve({ settleMs: Date.now() - startMs, settleReason: reason, pendingAtCap: inFlight });
    };

    const capTimer = setTimeout(() => finish('cap'), maxMs);

    const checkQuiescence = () => {
      if (inFlight === 0 && quiescenceTimer === null) {
        quiescenceTimer = setTimeout(() => {
          clearTimeout(capTimer);
          finish('idle');
        }, SETTLE_QUIESCENCE_MS);
      }
    };

    const onRequest = (req) => {
      if (IGNORED_TYPES.has(req.resourceType())) return;
      inFlight++;
      if (quiescenceTimer !== null) {
        clearTimeout(quiescenceTimer);
        quiescenceTimer = null;
      }
    };

    const onDone = (req) => {
      if (IGNORED_TYPES.has(req.resourceType())) return;
      inFlight = Math.max(0, inFlight - 1);
      checkQuiescence();
    };

    page.on('request', onRequest);
    page.on('requestfinished', onDone);
    page.on('requestfailed', onDone);

    // Check immediately in case there are already 0 in-flight requests
    checkQuiescence();
  });
}

/**
 * Connects to a browser session, navigates to url, takes before-screenshot,
 * attempts cookie consent dismissal via autoconsent, takes after-screenshot
 * if a CMP was dismissed, and captures rendered HTML. Enforces subresource
 * count and page size limits. Uses BrowserContext for per-capture isolation.
 *
 * NOT exported -- injected as default renderer via performCapture() parameter.
 *
 * @param {object} env Worker environment bindings (uses env.BROWSER + log())
 * @param {string} url
 * @param {string} [captureId] Capture ID for log correlation
 * @param {object} [options]
 * @param {{ width: number, height: number }} [options.viewport]
 * @param {number} [options.deviceScaleFactor] Pixels the browser draws per CSS pixel
 * @param {number} [options.pieceHeight] How much of the page a screenshot shows at most, in
 *   CSS pixels, if that is less than screenshotHeightCap() (phase 0375)
 * @param {(png: Uint8Array, name?: 'uncovered') => Promise<void>} [options.keepScreenshot] Stores
 *   a further screenshot of a long page (phase 0330), or the one without a popup (phase 0331).
 *   Without it there are none.
 * @param {typeof checkMoveTarget} [options.checkMove] Decides whether the page
 *   may go to another host (injectable, because a test server has private
 *   addresses only)
 * @returns {Promise<{ screenshot: Uint8Array, screenshotBefore: Uint8Array|null,
 *   html: string, hidden: { elements: number, flips: number[] }|null, headers: object|null, pageLoad: object|null, browserVersion: string, partial: boolean, render: object, consent: object|null }>}
 */
export async function defaultRenderer(env, url, captureId, { viewport = DEFAULT_VIEWPORT, deviceScaleFactor = DEVICE_SCALE_FACTOR, pieceHeight, keepScreenshot, checkMove = checkMoveTarget } = {}) {
  const renderStart = Date.now();
  // A log line is a request to the log endpoint, about 200 ms. Waiting for
  // each one cost a capture two seconds with the browser session held, and
  // page events that arrived during such a wait were easy to miss. The lines
  // are sent as they happen and waited for once, after the browser is released.
  const logLines = [];
  const logLine = (severity, data) => {
    logLines.push(log(env, severity, 'capture', data));
  };
  const pageLogLine = (severity, data) => logLine(severity, { ...data, url, captureId });
  const browser = await getOrCreateSession(env.BROWSER);
  const tSession = Date.now();

  // Defensive orphan cleanup: close any contexts left by a prior session user
  let orphanContextsClosed = 0;
  for (const ctx of browser.contexts()) {
    await ctx.close();
    orphanContextsClosed++;
  }
  const tLocation = Date.now();
  const located = await readBrowserLocation(browser);
  const browserLocation = located.location;
  logLine(3, {
    event: 'render.default.session_acquired', url, captureId, sessionAcquireMs: tSession - renderStart, orphanContextsClosed, browserVersion: browser.version(),
    colo: browserLocation?.colo ?? null, country: browserLocation?.country ?? null, locationMs: Date.now() - tLocation, locationCached: located.cached,
    ...(located.error ? { locationError: located.error } : {}),
  });

  const userAgent = browserUserAgent(browser.version());
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor,
    serviceWorkers: 'block',
    ...(userAgent ? { userAgent } : {}),
  });

  let timedOut = false;
  let readyState = 'complete';
  let totalBytes = 0;
  let sizeLimitReached = false;
  try {
    // Request interception for isolation and safety limits (context level)
    let subresourceCount = 0;
    // Past either cap the page stops loading more and is captured as partial
    // (backlog #98, #99). The responses never reach the Worker; what does is
    // the rendered HTML, which readHtml() checks before reading it.
    let subresourceLimitReached = false;
    let blockedRequests = 0;
    let refusals = 0;
    const refuse = async (route) => {
      if (++refusals <= MAX_REFUSALS) await route.abort('blockedbyclient');
    };
    // On while WRL takes the screenshots (backlog #105): see holdsBackRequest()
    let networkFrozen = false;
    let requestsHeldBack = 0;
    // Status of the page's own response as the browser got it (backlog #101)
    let httpStatus = null;
    // The main frame's last navigation response: page.goto returns none for a
    // PDF Chromium opens in its viewer, but this listener still sees it
    let mainResponse = null;
    // Why the main frame's last navigation failed, if it did: Chromium's error
    // page says less than this
    let navigationError = null;
    let page = null;
    // Addresses on other hosts the page went to or wants to go to, each
    // checked once
    const checkedMoves = new Map();
    const mayMoveTo = (target) => {
      if (allowsMainFrameNavigation(url, target)) return { ok: true };
      if (!checkedMoves.has(target)) {
        if (checkedMoves.size >= MAX_MOVES) return { ok: false, detail: `More than ${MAX_MOVES} moves` };
        checkedMoves.set(target, checkMove(target, env));
      }
      return checkedMoves.get(target);
    };

    await context.route('**/*', async (route) => {
      // SECURITY: A page that sends the visitor to another host (script, meta
      // refresh) goes there only when WRL would open that address. Redirects
      // by a server never get here: Playwright shows a handler the first
      // address of a chain only, so where the page ended up is checked at the
      // end. Iframe navigations allowed -- needed for CMP consent iframes and
      // bounded by same-origin policy + subresource limits (MAX_SUBRESOURCES).
      if (
        route.request().isNavigationRequest() &&
        !allowsMainFrameNavigation(url, route.request().url())
      ) {
        // Only main-frame navigations are checked. page is null before newPage()
        // resolves; Playwright cannot fire navigation requests on a context
        // with no pages, so the null window is provably safe.
        let isMainFrame = false;
        if (page) {
          try {
            isMainFrame = route.request().frame() === page.mainFrame();
          } catch (err) {
            // frame() throws for detached frames during lifecycle transitions
          }
        }
        if (isMainFrame) {
          const target = route.request().url();
          const move = await mayMoveTo(target);
          if (!move.ok) {
            logLine(3, { event: 'render.default.cross_domain_blocked', url, captureId, blockedUrl: target, reason: move.detail });
            // 'aborted' leaves the page as it is. With 'blockedbyclient'
            // Chromium puts its own error page in its place.
            await route.abort('aborted');
            return;
          }
          logLine(3, { event: 'render.default.cross_domain_move', url, captureId, movedTo: target });
        }
      }

      if (sizeLimitReached || subresourceLimitReached) {
        blockedRequests++;
        await refuse(route);
        return;
      }

      if (networkFrozen) {
        let isMainFrameNavigation = false;
        try {
          isMainFrameNavigation = route.request().isNavigationRequest() && route.request().frame() === page?.mainFrame();
        } catch (err) {
          // frame() throws for detached frames; such a request is not the page's own navigation
        }
        if (holdsBackRequest({ frozen: networkFrozen, isMainFrameNavigation })) {
          requestsHeldBack++;
          await refuse(route);
          return;
        }
        networkFrozen = frozenAfterRequest({ frozen: networkFrozen, isMainFrameNavigation });
      }

      if (subresourceCount >= MAX_SUBRESOURCES) {
        subresourceLimitReached = true;
        blockedRequests++;
        logLine(3, { event: 'render.default.subresource_limit', url, captureId, subresourceCount, totalBytes });
        await refuse(route);
        return;
      }
      subresourceCount++;

      await route.continue();
    });

    page = await context.newPage();
    const pageLoad = watchPageLoad(page);
    const tContext = Date.now();
    logLine(3, { event: 'render.default.context_ready', url, captureId, contextSetupMs: tContext - tSession });

    // What the page is still waiting on, for the nav_timeout log
    const openRequests = new Set();
    page.on('request', (req) => openRequests.add(req));
    page.on('requestfinished', (req) => openRequests.delete(req));
    page.on('requestfailed', (req) => {
      openRequests.delete(req);
      if (!req.isNavigationRequest()) return;
      try {
        if (req.frame() === page.mainFrame()) navigationError = req.failure()?.errorText ?? null;
      } catch (err) {
        // frame() throws for detached frames during lifecycle transitions
      }
    });

    // Response monitoring for total page size
    page.on('response', (resp) => {
      const cl = resp.headers()['content-length'];
      if (cl) totalBytes += parseInt(cl, 10);
      if (totalBytes > MAX_PAGE_BYTES && !sizeLimitReached) {
        sizeLimitReached = true;
        logLine(3, { event: 'render.default.size_limit', url, captureId, subresourceCount, totalBytes });
      }
      // A later navigation of the main frame (a redirect target, a bot check
      // that reloads the page) replaces the earlier status.
      if (resp.request().isNavigationRequest()) {
        try {
          if (resp.frame() === page.mainFrame()) {
            httpStatus = resp.status();
            mainResponse = resp;
            navigationError = null;
          }
        } catch (err) {
          // frame() throws for detached frames during lifecycle transitions
        }
      }
    });

    // Navigate with 20s timeout using 'load' (not 'networkidle' -- ad trackers keep connections alive indefinitely)
    // A page whose HTML is there when the timeout hits goes on through the same
    // steps as a loaded page and ends as a partial capture.
    let navResponse = null;
    const errorPageReason = (errorText) => browserErrorReason({
      url, errorText, httpStatus, blockedByWrl: sizeLimitReached || subresourceLimitReached,
    });
    try {
      navResponse = await page.goto(url, { timeout: NAV_TIMEOUT_MS, waitUntil: 'load' });
      logLine(3, { event: 'render.default.nav_success', url, captureId, navigationMs: Date.now() - tContext, httpStatus, subresourceCount, totalBytes });
    } catch (navError) {
      // An older Chromium says only that its error page interrupted the navigation
      const networkError = navError.message.match(/net::ERR_\w+/)?.[0];
      const refusal = networkError || navError.message.includes('chrome-error://') ? errorPageReason(networkError ?? navigationError) : null;
      if (refusal) {
        logLine(3, { event: 'render.default.nav_refused', url, captureId, navigationMs: Date.now() - tContext, httpStatus, networkError: networkError ?? null });
        throw new Error(refusal);
      }
      if (navError.name !== 'TimeoutError') throw navError;
      // Check if DOM has at least loaded before attempting partial capture
      readyState = await readReadyState(page);
      logLine(3, { event: 'render.default.nav_timeout', url, captureId, navigationMs: Date.now() - tContext, readyState, totalBytes, subresourceCount, openRequestCount: openRequests.size, openRequests: summarizeOpenRequests(openRequests) });
      if (readyState !== 'interactive' && readyState !== 'complete') {
        // Distinguish "page is slow" from "site never sent bytes" (bot protection, geo-block)
        if (totalBytes === 0) {
          logLine(3, { event: 'render.default.nav_no_response', url, captureId, navigationMs: Date.now() - tContext, totalBytes });
          throw new Error('Target site did not respond (possible bot protection or geo-restriction)');
        }
        throw navError;
      }
      timedOut = true;
      logLine(3, { event: 'render.default.partial_start', url, captureId, readyState, budgetMs: PARTIAL_BUDGET_MS });
    }

    // The main response is a file, not a page (backlog #58): its address doesn't
    // end like one, or the site turned the Worker's request away. Hand
    // over the bytes instead of rendering Chromium's empty PDF viewer.
    // page.goto returned no response for a 24 MB PDF on 2026-11-26 (backlog
    // #15), so the response the listener saw counts too.
    const navAnswer = navResponse ? { status: navResponse.status(), headers: navResponse.headers() } : null;
    const seenAnswer = mainResponse ? { status: mainResponse.status(), headers: mainResponse.headers() } : null;
    const fileAnswer = pickFileAnswer(navAnswer, seenAnswer);
    if (fileAnswer) {
      const fileResponse = fileAnswer === navAnswer ? navResponse : mainResponse;
      // Fail before the bytes are read into the Worker (backlog #99)
      if (exceedsFetchLimit(fileAnswer.headers)) throw new Error(FILE_TOO_LARGE);
      const fileMove = await mayMoveTo(fileResponse.url());
      if (!fileMove.ok) throw new Error(`Redirect target refused: ${fileMove.detail}`);
      let bytes = null;
      try {
        bytes = await readBrowserFile(fileResponse, page, fileResponse.url(), pageLogLine);
      } catch (err) {
        if (String(err?.message).includes('File exceeded')) throw err;
        bytes = null;
        logLine(4, { event: 'render.default.file_body_fail', url, captureId, errorMessage: String(err?.message ?? '').slice(0, 256) });
      }
      if (bytes) {
        if (bytes.byteLength > MAX_FETCH_BYTES) throw new Error(FILE_TOO_LARGE);
        const contentType = fileAnswer.headers['content-type'];
        logLine(3, { event: 'render.default.file', url, captureId, contentType, bytes: bytes.byteLength });
        return {
          file: {
            ...await responseRecord(fileResponse, pageLogLine),
            contentType,
            bytes,
            finalUrl: finalAddress(url, fileResponse.url()),
          },
          pageLoad: pageLoad.record(fileResponse),
          browserVersion: browser.version(),
          browserLocation,
        };
      }
    }

    const tNav = Date.now();
    // A page that timed out gets 120s for the steps below (two screenshots of
    // up to 90s each are the long ones). RENDER_DEADLINE_MS covers the rest.
    const partialDeadline = tNav + PARTIAL_BUDGET_MS;

    // Adaptive settle: wait for in-flight requests to drain (or hard cap).
    // Ignores websocket/eventsource (they stay open indefinitely).
    const settle = await waitForSettle(page);

    const tSettle = Date.now();
    logLine(3, { event: 'render.default.settle_complete', url, captureId, settleMs: settle.settleMs, settleReason: settle.settleReason, pendingAtCap: settle.pendingAtCap });

    // Validate rendered page is actual content (not Chromium error / blank)
    const renderCheck = await detectRenderFailure(page);
    if (renderCheck.failed) {
      logLine(3, { event: 'render.default.render_check_fail', url, captureId, reason: renderCheck.reason, httpStatus, navigationError });
      // A bot check whose captcha is an iframe looks blank to the check above
      // (DataDome on nytimes.com and etsy.com): name it instead.
      if (renderCheck.reason === 'blank-page') {
        const blankBotCheck = classifyBotCheck(await readBotCheckSignals(page));
        if (blankBotCheck.detected) {
          logLine(4, { event: 'render.default.bot_check', url, captureId, vendor: blankBotCheck.vendor, signals: blankBotCheck.signals, httpStatus });
          throw new Error(botCheckReason(blankBotCheck));
        }
      }
      if (renderCheck.reason !== 'blank-page') throw new Error(errorPageReason(navigationError) ?? ERROR_PAGE);
      const answeredError = httpStatus >= 400;
      throw new Error(`Captured page is not target content (blank-page${answeredError ? `, http ${httpStatus}` : ''})`);
    }

    // A bot check (Cloudflare challenge) instead of the page: give a JavaScript
    // challenge one chance to finish by itself, as it would for any visitor, and
    // fail the capture if it is still there. Never interact with the check. A
    // block page is Cloudflare's last word, so there is nothing to wait for.
    let botCheck = classifyBotCheck(await readBotCheckSignals(page));
    if (botCheck.detected && !botCheck.blocked) {
      logLine(3, { event: 'render.default.bot_check_wait', url, captureId, vendor: botCheck.vendor, signals: botCheck.signals });
      await page.waitForFunction(
        () => !/^just a moment/i.test(document.title) && !/attention required/i.test(document.title),
        null,
        { timeout: BOT_CHECK_WAIT_MS },
      ).catch(() => {});
      await page.waitForLoadState('load', { timeout: 5000 }).catch(() => {});
      botCheck = classifyBotCheck(await readBotCheckSignals(page));
    }
    if (botCheck.detected) {
      logLine(4, { event: 'render.default.bot_check', url, captureId, vendor: botCheck.vendor, signals: botCheck.signals, httpStatus });
      throw new Error(botCheckReason(botCheck));
    }

    // Trigger lazy-loaded images by scrolling the viewport
    const { scrollMs, steps: scrollSteps, budgetUsedUp: scrollCutShort, imagesFilled } = await triggerLazyLoading(page);
    const tScroll = Date.now();
    logLine(3, { event: 'render.default.lazy_load_complete', url, captureId, scrollMs, scrollSteps, scrollCutShort, imagesFilled });

    // A page that is still loading can hold page.content() back, so the
    // timed-out path gives it one second. The length is read in the page
    // first, so HTML too large for the Worker never gets there. The marks of the
    // cookie wall step (src/consent-wall.js) are WRL's and not the page's. What the page
    // hides is noted right before the HTML is read (src/hidden-text.js), not on the
    // timed-out path: such a capture is not compared.
    const noteHidden = async () => {
      try {
        const { reason, ms, ...note } = await page.evaluate(findHidden, HIDDEN_TEXT_MAX_MS);
        logLine(3, { event: 'render.default.hidden_text', url, captureId, hiddenTextMs: ms, ...(reason ? { reason } : { elements: note.elements, flips: note.flips.length }) });
        return reason ? null : note;
      } catch (err) {
        logLine(4, { event: 'render.default.hidden_text_fail', url, captureId, errorMessage: String(err?.message ?? '').slice(0, 256) });
        return null;
      }
    };
    const checkedContent = async () => {
      const htmlChars = await page.evaluate(() => {
        document.querySelectorAll('[data-wrl-wall]').forEach((el) => el.removeAttribute('data-wrl-wall'));
        return document.documentElement?.outerHTML.length ?? 0;
      });
      if (htmlChars > MAX_HTML_CHARS) {
        logLine(3, { event: 'render.default.html_limit', url, captureId, htmlChars });
        throw new Error('Page HTML exceeded 15 MB size limit');
      }
      const [hidden, html] = await Promise.all([timedOut ? null : noteHidden(), page.content()]);
      return { html, hidden };
    };
    const readHtml = () => {
      if (!timedOut) return answerWithin(checkedContent(), PAGE_READ_MAX_MS, 'The page stopped answering while it was checked');
      const remainingMs = partialDeadline - Date.now();
      if (remainingMs < 200) throw new Error('Deadline exceeded before partial capture could complete');
      return answerWithin(checkedContent(), Math.min(PARTIAL_CONTENT_TIMEOUT_MS, remainingMs), 'Content extraction timeout');
    };
    // The network is open while the window changes, so that sections new in the
    // window load their images, and frozen while the screenshot is taken
    const takeScreenshot = async () => {
      networkFrozen = false;
      const shot = await takePageScreenshot(page, {
        pieceHeight,
        ready: () => { networkFrozen = true; },
        logLine: pageLogLine,
      });
      if (shot.capped) {
        logLine(3, { event: 'render.default.screenshot_capped', url, captureId, originalHeight: shot.pageHeight, cappedHeight: shot.heightCap });
      }
      return shot;
    };
    // What WRL does next in the page, it does in the usual window
    const resetWindow = async () => {
      if (page.viewportSize()?.height === viewport.height) return;
      try {
        await setWindowHeight(page, viewport, viewport.height);
      } catch (err) {
        logLine(4, { event: 'render.default.window_reset_fail', url, captureId, errorMessage: String(err?.message ?? '').slice(0, 256) });
      }
    };

    // Before-screenshot MUST be taken before injecting autoconsent
    const documentInShot = mainResponse;
    const shotBefore = await takeScreenshot();
    const screenshotBefore = shotBefore.screenshot;
    const tShotBefore = Date.now();
    // The HTML of the same moment. It is the capture's HTML when the consent step
    // changes nothing, and what the capture falls back to when the page stops
    // answering afterwards (phase 0308). When it can't be read now, it is read
    // after the consent step.
    let contentBefore = { html: null, hidden: null };
    try {
      contentBefore = await readHtml();
    } catch (err) {
      logLine(3, { event: 'render.default.html_before_fail', url, captureId, errorMessage: String(err?.message ?? '').slice(0, 256) });
    }
    const pageBefore = { shot: shotBefore, ...contentBefore, pageUrl: page.url(), httpStatus, response: mainResponse };
    const tHtmlBefore = Date.now();
    await resetWindow();
    // The consent step may load what it needs, and a site may reload
    networkFrozen = false;
    const tPreConsent = Date.now();
    logLine(3, { event: 'render.default.screenshot_before', url, captureId, screenshotMs: tShotBefore - tScroll, contentMs: tHtmlBefore - tShotBefore, screenshotBytes: screenshotBefore.byteLength, windowHeight: shotBefore.windowHeight });

    // A site may reload itself once the visitor has chosen
    let mainFrameNavigations = 0;
    const countNavigation = (frame) => {
      if (frame === page.mainFrame()) mainFrameNavigations++;
    };
    page.on('framenavigated', countNavigation);

    let consent;
    try {
      consent = await dismissCookieConsent(page);
    } catch (err) {
      // Re-throw browser death errors -- subsequent page calls will also fail
      if (isBrowserDeath(err)) throw err;
      // Consent-specific errors degrade gracefully
      consent = {
        status: 'failed',
        cmp: null,
        popupFound: false,
        durationMs: 0,
        _error: { name: err?.constructor?.name ?? 'Unknown', message: String(err?.message ?? '').slice(0, 256) },
      };
    }
    // A wall autoconsent has no rule for is still on screen: WRL declines it,
    // goes through its settings, or accepts when nothing else is left
    if (consentResult(consent) !== 'success') {
      const wall = await answerConsentWall(page);
      if (wall) {
        logLine(3, { event: 'render.default.consent_wall', url, captureId, status: wall.status, route: wall.route, button: wall.button, clicks: wall.clicks, wallMs: wall.durationMs, errorName: wall._error?.name || null });
        if (wall.status === 'dismissed') {
          consent = { status: 'dismissed', cmp: null, popupFound: true, durationMs: consent.durationMs + wall.durationMs, wall: { route: wall.route, button: wall.button } };
        } else if (wall.status === 'failed') {
          // A wall was there and nobody declined it: say so instead of "no
          // banner". When WRL clicked, the page changed, so it gets the
          // second screenshot too.
          consent = { ...consent, status: 'failed', popupFound: true, pageChanged: (wall.clicks?.length ?? 0) > 0 };
        }
      }
    }
    const tConsent = Date.now();
    logLine(3, { event: 'render.default.consent_result', url, captureId, colo: browserLocation?.colo ?? null, status: consent.status, cmp: consent.cmp, popupFound: consent.popupFound ?? false, consentMs: tConsent - tPreConsent, errorName: consent._error?.name || null });

    // After-screenshot only when consent was successfully dismissed, a consent
    // wall WRL clicked on changed the page, or the page moved on by itself
    // since the screenshot, which then shows another page than the HTML
    let result = pageBefore;
    const consentChangedPage = consent.status === 'dismissed' || consent.pageChanged === true;
    let tookAfterScreenshot = consentChangedPage;
    let postConsentMs = 0;
    let afterScreenshotMs = 0;
    let contentMs = tHtmlBefore - tShotBefore;
    if (!tookAfterScreenshot && mainResponse === documentInShot && result.html === null) {
      const tRead = Date.now();
      try {
        result = { ...pageBefore, ...await readHtml() };
      } catch (err) {
        if (!isNavigating(err)) throw err;
      }
      contentMs += Date.now() - tRead;
    }
    if (mainResponse !== documentInShot || result.html === null) tookAfterScreenshot = true;
    // The page changes once the banner is gone, and some sites reload. Let it
    // come to rest first, so the screenshot doesn't show it halfway there. A
    // reload that starts later, while the screenshot is taken or the HTML is
    // read, gets a second pass on the new document.
    for (let pass = 1; tookAfterScreenshot; pass++) {
      const tPass = Date.now();
      networkFrozen = false;
      await resetWindow();
      // Navigations from here on are the ones the screenshot and the HTML
      // read have to be done over for. The count is taken as soon as the wait
      // is over, before anything else is awaited: a reload that commits
      // between the wait and the count would belong to neither.
      let navigationsBefore = mainFrameNavigations;
      try {
        const reloaded = await settleAfterConsent(page, () => pass > 1 || mainFrameNavigations > 0 || mainResponse !== documentInShot, openRequests);
        navigationsBefore = mainFrameNavigations;
        const banner = consent.status === 'dismissed' ? await waitForBannerToClose(page) : null;
        logLine(3, { event: 'render.default.post_consent', url, captureId, postConsentMs: Date.now() - tPass, reloaded, pass, ...(banner ? { bannerMs: banner.waitedMs, bannerClosed: banner.closed } : {}) });
      } catch (err) {
        // Not worth losing the capture over: the screenshot below still shows the page
        logLine(4, { event: 'render.default.post_consent_fail', url, captureId, errorMessage: String(err?.message ?? '').slice(0, 256) });
      }
      const tSettled = Date.now();
      postConsentMs += tSettled - tPass;

      let tShot = tSettled;
      let failure = null;
      try {
        const shot = await takeScreenshot();
        tShot = Date.now();
        const content = await readHtml();
        // Read with nothing awaited since the HTML, so it is that document's address
        result = { shot, ...content, pageUrl: page.url(), httpStatus, response: mainResponse };
      } catch (err) {
        failure = err;
      }
      afterScreenshotMs += tShot - tSettled;
      contentMs += Date.now() - tShot;

      const navigated = mainFrameNavigations > navigationsBefore || isNavigating(failure);
      if (pass === 1 && navigated) continue;
      if (failure) {
        if (pageBefore.html === null || String(failure.message).includes('HTML exceeded')) throw failure;
        // The page doesn't answer any more, but WRL has the screenshot and the
        // HTML of the moment before (cnn.com, phase 0308)
        logLine(4, { event: 'render.default.earlier_kept', url, captureId, errorMessage: String(failure?.message ?? '').slice(0, 256), consentResult: consentResult(consent), button: consent.wall?.button ?? null });
        result = { ...pageBefore, shot: { ...shotBefore, fallback: 'earlier' } };
      }
      break;
    }
    page.off('framenavigated', countNavigation);
    const { shot, html, hidden, pageUrl } = result;
    const { screenshot } = shot;
    const keptEarlier = shot.fallback === 'earlier';
    const finalUrl = finalAddress(url, pageUrl);
    // The page went on to an address that didn't answer, after the check for
    // Chromium's error page above. pageUrl can be the address from before that
    if (page.url().startsWith('chrome-error:')) throw new Error(errorPageReason(navigationError) ?? ERROR_PAGE);
    // What still covered the window, what says the page is paywalled and
    // whether it asks for a login, as the screenshot shows it (backlog #51,
    // phase 0307). Noted only, nothing is closed. An earlier screenshot shows
    // another moment, so there is nothing to note about it.
    let pageCover = null;
    // Where the screenshot shows nothing though the page has text (phase 0329)
    let screenshotBlank = [];
    if (!keptEarlier) {
      const tBlank = Date.now();
      try {
        screenshotBlank = await answerWithin(findBlankStretches(page, screenshot), PAGE_CHECK_MAX_MS, 'The page stopped answering after the screenshot');
        logLine(3, { event: 'render.default.blank_check', url, captureId, blankCheckMs: Date.now() - tBlank, blankPx: screenshotBlank.reduce((sum, { from, to }) => sum + to - from, 0) });
      } catch (err) {
        logLine(4, { event: 'render.default.blank_check_fail', url, captureId, errorMessage: String(err?.message ?? '').slice(0, 256) });
      }
      try {
        await resetWindow();
        const [cover, loginWall] = await answerWithin(Promise.all([inspectPageCover(page), inspectLoginWall(page)]), PAGE_CHECK_MAX_MS, 'The page stopped answering after the screenshot');
        pageCover = { ...cover, loginWall };
        if (consent.status === 'dismissed' && cover.paywallCovers) consent.paywall = true;
        logLine(3, { event: 'render.default.page_cover', url, captureId, overlayCoverage: cover.overlayCoverage, paywallSignals: cover.paywallSignals, paywallCovers: cover.paywallCovers, loginWall });
      } catch (err) {
        logLine(4, { event: 'render.default.page_cover_fail', url, captureId, errorMessage: String(err?.message ?? '').slice(0, 256) });
      }
    }
    const headers = await responseRecord(result.response, pageLogLine);
    const move = await mayMoveTo(pageUrl);
    if (!move.ok) throw new Error(`Redirect target refused: ${move.detail}`);
    // The page without its popup (phase 0331). The HTML has been read with the popup in
    // it. A login, an offer to subscribe and a cookie wall WRL couldn't answer stay.
    let popup = null;
    let popupBytes = 0;
    let leftPage = false;
    if (keepScreenshot && shot.fallback === null && pageCover?.overlayCoverage >= POPUP_COVERAGE && pageCover.loginWall !== 'dialog'
      && pageCover.paywallSignals.length === 0 && !['failed', 'paywall'].includes(consentResult(consent))) {
      const tPopup = Date.now();
      popup = { pressed: 'Escape', closed: false };
      page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) leftPage = true; });
      try {
        networkFrozen = false;
        const gone = await closeWithEscape(page);
        popup.closed = gone && !leftPage;
        if (popup.closed) {
          const uncovered = await takePageScreenshot(page, { scale: 'css', pieceHeight, ready: () => { networkFrozen = true; }, logLine: pageLogLine });
          if (uncovered.fallback === null && !leftPage) {
            await keepScreenshot(uncovered.screenshot, 'uncovered');
            popup.screenshotHeight = Math.min(uncovered.pageHeight, uncovered.heightCap);
            popupBytes = uncovered.screenshot.byteLength;
          }
        }
      } catch (err) {
        logLine(4, { event: 'render.default.popup_fail', url, captureId, errorMessage: String(err?.message ?? '').slice(0, 256) });
      }
      logLine(3, { event: 'render.default.popup', url, captureId, ...popup, leftPage, popupMs: Date.now() - tPopup, popupBytes });
    }
    // The page below the screenshot (phase 0330). Last of all: WRL scrolls and takes away
    // what is fixed to the window, and nothing reads the page any more after that.
    let moreScreenshots = [];
    let moreScreenshotsMs = 0;
    if (shot.capped && shot.fallback === null && keepScreenshot && !leftPage) {
      const tMore = Date.now();
      const more = await takeMoreScreenshots(page, shot, {
        usedBytes: popupBytes + screenshot.byteLength + (consentChangedPage ? screenshotBefore.byteLength : 0),
        freeze: (frozen) => { networkFrozen = frozen; },
        keepScreenshot,
        logLine: (severity, data) => logLine(severity, { ...data, url, captureId }),
      });
      moreScreenshots = more.taken;
      screenshotBlank.push(...more.blank);
      moreScreenshotsMs = Date.now() - tMore;
    }
    logLine(3, { event: 'render.default.screenshot_after', url, captureId, screenshotMs: afterScreenshotMs, tookAfterScreenshot, screenshotBytes: screenshot.byteLength, windowHeight: shot.windowHeight, fallback: shot.fallback });
    const tContent = Date.now();
    logLine(3, { event: 'render.default.content_extracted', url, captureId, contentMs, htmlLength: html.length });

    const partial = timedOut || subresourceLimitReached || sizeLimitReached || shot.fallback !== null || screenshotBlank.length > 0;
    logLine(3, { event: timedOut ? 'render.default.partial_complete' : 'render.default.complete', url, captureId, durationMs: tContent - renderStart, partial, httpStatus: result.httpStatus, subresourceCount, blockedRequests, requestsHeldBack, totalBytes });
    return {
      screenshot,
      html,
      hidden,
      headers,
      pageLoad: pageLoad.record(result.response),
      browserVersion: browser.version(),
      partial,
      render: {
        waitUntilReached: readyState === 'complete' ? 'load' : 'domcontentloaded',
        timedOut,
        subresourceLimitReached,
        sizeLimitReached,
        requestsHeldBack,
        ...(result.httpStatus !== null ? { httpStatus: result.httpStatus } : {}),
        ...(finalUrl !== null ? { finalUrl } : {}),
        durationMs: tContent - renderStart,
        ...screenshotCoverage(shot, moreScreenshots),
        ...(deviceScaleFactor === 1 || shot.scale === 'css' ? { screenshotScale: 1 } : {}),
        ...(popup ? { popup } : {}),
        ...(screenshotBlank.length > 0 ? { screenshotBlank } : {}),
        settleMs: settle.settleMs,
        settleReason: settle.settleReason,
        lazyLoad: { imagesFilled, scrollCutShort },
        ...(pageCover ? { overlayCoverage: pageCover.overlayCoverage, paywallSignals: pageCover.paywallSignals, loginWall: pageCover.loginWall } : {}),
        stages: {
          sessionAcquireMs: tSession - renderStart,
          contextSetupMs: tContext - tSession,
          navigationMs: tNav - tContext,
          settleMs: tSettle - tNav,
          scrollMs: tScroll - tSettle,
          consentMs: tConsent - tPreConsent,
          ...(tookAfterScreenshot ? { postConsentMs } : {}),
          screenshotMs: (tShotBefore - tScroll) + afterScreenshotMs,
          ...(moreScreenshots.length > 0 ? { moreScreenshotsMs } : {}),
          contentMs,
        },
      },
      consent,
      screenshotBefore: consentChangedPage && !keptEarlier ? screenshotBefore : null,
      ...(browserLocation ? { browserLocation } : {}),
    };
  } catch (err) {
    if (timedOut) {
      logLine(3, { event: 'render.default.partial_fail', url, captureId, errorMessage: String(err?.message ?? '').slice(0, 256) });
    }
    // Why a tab crashes is often the size of the page, so the reason names it
    if (sizeLimitReached && err.message !== FILE_TOO_LARGE) err.pageBytes = totalBytes;
    throw err;
  } finally {
    // MANDATORY: close context before disconnecting to clear all isolation state.
    // Timeout cleanup to prevent hanging on unresponsive browser sessions
    // (e.g., Akamai stalling with 0 bytes) from eating into the queue consumer budget.
    await Promise.race([
      context.close().then(() => browser.close()),
      new Promise((r) => setTimeout(r, 3000)),
    ]).catch((err) => {
      logLine(4, { event: 'render.default.cleanup_fail', url, captureId, errorMessage: String(err?.message ?? '').slice(0, 256) });
    });
    await Promise.all(logLines);
  }
}

/**
 * Whether an error means the browser or the page is gone, so that every later
 * page call would fail too.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
function isBrowserDeath(err) {
  const msg = String(err?.message ?? err ?? '');
  return msg.includes('Target closed') ||
    msg.includes('page was closed') ||
    msg.includes('browser has been closed') ||
    msg.includes('Session expired') ||
    msg.includes('session has been closed') ||
    msg.includes('Protocol error');
}

/**
 * Whether a page call failed because the page was on its way to another
 * document at that moment.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
function isNavigating(err) {
  return /page is navigating|context was destroyed/.test(String(err?.message ?? ''));
}

/**
 * Answers a consent wall still on screen after autoconsent (see
 * consent-wall.js). Errors other than a dead browser leave the capture as it
 * is: the wall then shows in the screenshot, as it did before.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @returns {Promise<null | { status: string, route: string|null, button: string|null, durationMs: number, _error?: object }>}
 */
async function answerConsentWall(page) {
  const start = Date.now();
  try {
    return await dismissConsentWall(page);
  } catch (err) {
    if (isBrowserDeath(err)) throw err;
    return {
      status: 'error',
      route: null,
      button: null,
      durationMs: Date.now() - start,
      _error: { name: err?.constructor?.name ?? 'Unknown', message: String(err?.message ?? '').slice(0, 256) },
    };
  }
}

/**
 * Lets a page come to rest after its cookie banner was dismissed, before the
 * second screenshot. A site that reloads itself on the choice gets the steps of
 * a fresh load again: wait for the load event, for its requests, and scroll
 * for lazy images. Any other page gets the short wait for new requests.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @param {() => boolean} navigated Whether the main frame has navigated since
 *   the consent step began
 * @param {Iterable<object>} openRequests Requests of the page still under way
 * @returns {Promise<boolean>} true when the page reloaded
 */
async function settleAfterConsent(page, navigated, openRequests) {
  const deadline = Date.now() + POST_CONSENT_NAV_WAIT_MS;
  while (!navigated() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!navigated()) {
    await waitForSettle(page);
    // The reload can start during this wait as well (theguardian.com)
    if (!navigated()) return false;
  }
  // A reloaded page that doesn't reach its load event is captured as it stands
  await page.waitForLoadState('load', { timeout: NAV_TIMEOUT_MS }).catch(() => {});
  await waitForSettle(page, SETTLE_MAX_MS, openRequests);
  await triggerLazyLoading(page);
  return true;
}

/**
 * Names the requests a page is still waiting on as "resource type host", each
 * pair once and at most `max` of them. Logged when the load event doesn't come
 * within the navigation timeout, to show which host kept the page from
 * finishing.
 *
 * @param {Iterable<{ url: () => string, resourceType: () => string }>} requests
 * @param {number} [max]
 * @returns {string[]}
 */
export function summarizeOpenRequests(requests, max = 8) {
  const seen = new Set();
  for (const req of requests) {
    seen.add(`${req.resourceType()} ${new URL(req.url()).host}`);
    if (seen.size >= max) break;
  }
  return [...seen];
}

/**
 * What a screenshot from takeCappedScreenshot covers, recorded in the capture's
 * render info and signed into its WACZ (backlog #32). screenshotHeight is
 * stored rather than derived from the cap, so a later change of the cap
 * doesn't misstate older captures.
 *
 * windowHeight says how high the browser window was, because a page can look
 * different in a high one, and screenshotFallback which screenshot took the
 * place of the last one of the whole page: 'window' or 'earlier' (phase 0308).
 *
 * With further screenshots (phase 0330) screenshotHeight is how far down they all reach,
 * and moreScreenshots which part each of them shows.
 *
 * scrollBox is what the screenshot doesn't show because the page scrolls inside a box
 * (phase 0373).
 *
 * @param {{ pageHeight: number|null, capped: boolean, heightCap: number, windowHeight: number, fallback: 'window'|'earlier'|null, scrollBox?: { shown: number, height: number } }} shot
 * @param {Array<{ from: number, to: number }>} moreScreenshots
 */
function screenshotCoverage({ pageHeight, capped, heightCap, windowHeight, fallback, scrollBox }, moreScreenshots) {
  const screenshotHeight = moreScreenshots.at(-1)?.to ?? Math.min(pageHeight ?? heightCap, heightCap);
  return {
    ...(pageHeight !== null ? { pageHeight } : {}),
    screenshotHeight,
    screenshotClipped: capped && (pageHeight === null || screenshotHeight < pageHeight),
    ...(moreScreenshots.length > 0 ? { moreScreenshots } : {}),
    windowHeight,
    ...(fallback ? { screenshotFallback: fallback } : {}),
    ...(scrollBox ? { scrollBox } : {}),
  };
}

/** How far the page is scrolled, and how wide it is. Runs in the page. */
function pageExtent() {
  return { scrolled: scrollY, pageWidth: Math.max(document.body?.scrollWidth ?? 0, document.documentElement.scrollWidth) };
}

/**
 * The options of page.screenshot() for a part of the page: of the window when all of that
 * part is in it. For a screenshot of the page Playwright lets Chromium draw beyond the
 * window (captureBeyondViewport), also when the part would fit, and Cloudflare's browser
 * crashes at that on some pages, such as long Wikipedia articles (phase 0375).
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @param {number} from   in CSS pixels from the top of the document
 * @param {number} to
 * @param {boolean} [whole]  whether that is the page from top to bottom: it is as wide as
 *   the document then, which can be wider than the window
 */
async function screenshotArea(page, from, to, whole = false) {
  const { width, height } = page.viewportSize() ?? DEFAULT_VIEWPORT;
  const { scrolled, pageWidth } = await answerWithin(page.evaluate(pageExtent), PAGE_CHECK_MAX_MS, 'The page stopped answering before the screenshot');
  const y = from - Math.round(scrolled);
  if (y >= 0 && y + to - from <= height && !(whole && pageWidth > width)) return { clip: { x: 0, y, width, height: to - from } };
  return { fullPage: true, ...(whole ? {} : { clip: { x: 0, y: from, width, height: to - from } }) };
}

/**
 * PNG screenshot of the page, limited to the top of the document: the
 * screenshotHeightCap() for the viewport width, MAX_PAGE_HEIGHT pixels at
 * 1280 px wide. Pages taller than about 11,000 px failed with "Unable to capture
 * screenshot" without a limit. The rendered HTML still holds the whole page.
 *
 * Cloudflare's browser sends 32 MiB at most. A page with a drawing or a photo all
 * the way down can be more than that (webrecorder.net). It gets one pixel per CSS
 * pixel instead of DEVICE_SCALE_FACTOR, which still shows all of the page.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @param {number} [timeout] - screenshot timeout in ms
 * @param {(severity: number, data: object) => void} [logLine]
 * @param {'css'} [scale] - one pixel per CSS pixel from the start
 * @param {number} [pieceHeight] - a lower height cap
 * @returns {Promise<{ screenshot: Uint8Array, pageHeight: number, capped: boolean, heightCap: number, scale?: 'css' }>}
 * @throws {Error} When the page does not answer the height measurement within PAGE_READ_MAX_MS
 */
export async function takeCappedScreenshot(page, timeout = 90000, logLine = () => {}, scale, pieceHeight = Infinity) {
  const pageHeight = await readPageHeight(page);
  const width = page.viewportSize()?.width ?? 1280;
  const heightCap = Math.min(screenshotHeightCap(width), pieceHeight);
  const capped = pageHeight > heightCap;
  const area = await screenshotArea(page, 0, Math.min(pageHeight, heightCap), !capped);
  const options = { ...area, type: 'png', timeout, ...(scale ? { scale } : {}) };
  const shot = { pageHeight, capped, heightCap, ...(scale ? { scale } : {}) };
  try {
    return { screenshot: await page.screenshot(options), ...shot };
  } catch (err) {
    if (!String(err?.message).includes('exceeds 32 MiB')) throw err;
    logLine(3, { event: 'render.default.screenshot_too_large', pageHeight });
  }
  return { screenshot: await page.screenshot({ ...options, scale: 'css' }), ...shot, scale: 'css' };
}

/**
 * The height of the document in CSS pixels.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @returns {Promise<number>}
 */
function readPageHeight(page) {
  return answerWithin(page.evaluate(() => Math.max(
    document.body?.scrollHeight ?? 0,
    document.documentElement?.scrollHeight ?? 0,
  )), PAGE_READ_MAX_MS, 'The page stopped answering before the screenshot');
}

/**
 * The box on the page that scrolls and hides the most (phase 0373), or null. Runs in the
 * page. Many pages are as high as the window and scroll in there (docs.stripe.com), so
 * the height of the document says nothing about what they hold.
 *
 * A box counts from half the width of the window on, because a menu beside the text
 * scrolls as well, on most documentation sites. A closed menu over the whole window,
 * which is only invisible, doesn't count either.
 *
 * @returns {{ shown: number, height: number, empty: number } | null}  in CSS pixels; empty
 *   is what the box has below its last element
 */
export function findScrollBox() {
  const all = (root) => [...root.querySelectorAll('*')].flatMap((el) => (el.shadowRoot ? [el, ...all(el.shadowRoot)] : [el]));
  let found = null;
  for (const el of all(document)) {
    const shown = el.clientHeight;
    const height = el.scrollHeight;
    if (shown < 50 || height - shown <= (found ? found.height - found.shown : 0)) continue;
    // readPageHeight() counts these two
    if (el === document.body || el === document.documentElement) continue;
    if (!['auto', 'scroll'].includes(getComputedStyle(el).overflowY)) continue;
    const { left, right } = el.getBoundingClientRect();
    if (Math.min(right, innerWidth) - Math.max(left, 0) < innerWidth / 2) continue;
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    found = { el, shown, height };
  }
  if (!found) return null;
  const { el, shown, height } = found;
  const top = el.getBoundingClientRect().top + el.clientTop - el.scrollTop;
  // A marker of 1 px at the very end tells some pages that a visitor got there
  const end = [...el.querySelectorAll('*')].filter((inner) => !inner.firstElementChild)
    .map((inner) => inner.getBoundingClientRect()).filter((inner) => inner.height > 1)
    .reduce((lowest, inner) => Math.max(lowest, inner.bottom - top), 0);
  return { shown, height, empty: Math.max(0, height - end) };
}

/**
 * findScrollBox(), less the empty space that a higher window adds below the text. Pages
 * on notion.site keep 30% of the window empty there.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @param {{ empty: number } | null} [usualBox]  the box in the usual window
 */
async function readScrollBox(page, usualBox = null) {
  const box = await answerWithin(page.evaluate(findScrollBox), PAGE_CHECK_MAX_MS, 'The page stopped answering before the screenshot');
  if (!box || !usualBox) return box;
  return { ...box, height: Math.round(box.height - Math.max(0, box.empty - usualBox.empty)) };
}

/** Whether the page itself has nothing to scroll in its usual window. Some are a few pixels higher (trello.com). */
const fitsWindow = (pageHeight, usual) => pageHeight <= usual.height * (1 + MAX_WINDOW_GROWTH);

/**
 * Sets the height of the window. A page that keeps the browser busy can leave
 * this unanswered too.
 */
function setWindowHeight(page, { width }, height) {
  return answerWithin(page.setViewportSize({ width, height }), PAGE_CHECK_MAX_MS, 'The page stopped answering before the screenshot');
}

/**
 * What is fixed to the window, and a way to hold it where it is while the window gets
 * higher (phase 0329). Runs in the page; WRL keeps the handle.
 *
 * share() is the share of the window in which something fixed to it lies on top.
 * Unlike overlayCoverage it counts everything fixed, also with a long text or in a
 * shadow root, as many cookie banners are. A page that is fixed itself while its
 * banner is open (theguardian.com) doesn't count.
 *
 * hold() gives everything fixed the place and the size in pixels that it has now, so
 * that a popup and its backdrop stay in the first window and don't grow over the
 * page. Some popups cut the page off at the height of the window as well
 * (allbirds.com, brooklinen.com): a page that is cut off gets its whole height.
 *
 * shareInPlace() says how much of what lay on top before still does.
 *
 * release() takes back everything hold() did.
 *
 * @param {number} grid  points per row and column
 */
export function watchFixedElements(grid) {
  const layers = (height) => Array.from({ length: grid * grid }, (_, i) => {
    const x = (i % grid + 0.5) * innerWidth / grid;
    const y = (Math.floor(i / grid) + 0.5) * height / grid;
    let el = document.elementFromPoint(x, y);
    while (el?.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    while (el && (el === document.body || getComputedStyle(el).position !== 'fixed')) el = el.parentElement ?? el.getRootNode().host;
    return el ?? null;
  });
  const usualHeight = innerHeight;
  const usualLayers = layers(usualHeight);
  const held = [];
  const setStyles = (el, styles) => {
    held.push([el, el.getAttribute('style')]);
    for (const [name, value] of Object.entries(styles)) el.style.setProperty(name, value, 'important');
  };
  const allFixed = (root) => [...root.querySelectorAll('*')].flatMap((el) => {
    const inside = el.shadowRoot ? allFixed(el.shadowRoot) : [];
    if (el === document.body || getComputedStyle(el).position !== 'fixed') return inside;
    const { top, width, height } = el.getBoundingClientRect();
    return width > 0 && height > 0 ? [{ el, top, height: el.offsetHeight }, ...inside] : inside;
  });
  return {
    share: () => layers(innerHeight).filter(Boolean).length / (grid * grid),
    shareInPlace: () => layers(usualHeight).filter((el, i) => el === usualLayers[i]).length / (grid * grid),
    hold: () => {
      for (const { el, top, height } of allFixed(document)) {
        setStyles(el, {
          transition: 'none', top: `${top}px`, bottom: 'auto', 'box-sizing': 'border-box', height: `${height}px`,
          'min-height': '0', 'max-height': 'none', 'margin-top': '0', 'margin-bottom': '0',
        });
        // A transform can move it from there, e.g. up by half its height
        el.style.setProperty('top', `${2 * top - el.getBoundingClientRect().top}px`, 'important');
      }
      // The overflow of the body cuts it off only when the html element has one too
      const { body, documentElement } = document;
      const cutsOff = [documentElement, body].every((el) => getComputedStyle(el).overflowY !== 'visible');
      if (cutsOff && body.clientHeight < body.scrollHeight) {
        setStyles(body, { bottom: 'auto', height: `${body.scrollHeight}px`, 'max-height': 'none' });
      }
    },
    release: () => {
      for (const [el, style] of held.splice(0)) {
        // Chromium leaves an empty attribute when it is removed right after el.style changed
        el.setAttribute('style', style ?? '');
        if (style === null) el.removeAttribute('style');
      }
    },
  };
}

/**
 * Makes the window as high as the page, up to the height of the screenshot.
 * Many pages draw a section only while it is in the window: they fade it in
 * (aljazeera.net), take it out of the document (Mastodon) or use
 * content-visibility (webrecorder.net). In a window of 720 px the rest of the
 * screenshot was blank.
 *
 * A page that looks different in a high window keeps its usual one: see
 * MAX_WINDOW_GROWTH and MAX_TALL_COVER. A list that loads more entries grows as
 * well, but not in the moment the window changes.
 *
 * A page that scrolls inside a box gets a window that is higher by what the box hides
 * (phase 0373). The box is as high as the window leaves it, so it then shows
 * everything, and no style of the page is changed. Where the window gives a part of
 * the new height to something else (groups.google.com), or the box loads more
 * (twitch.tv), it gets higher once more.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @param {{ width: number, height: number }} usual  the window the page was loaded in
 * @param {number} pageHeight
 * @param {import('@cloudflare/playwright').JSHandle} fixed  from watchFixedElements()
 * @param {{ shown: number, height: number, empty: number } | null} usualBox  from readScrollBox()
 * @param {number} [pieceHeight]  how much of the page the screenshot shows at most
 */
async function fitWindowToPage(page, usual, pageHeight, fixed, usualBox, pieceHeight = Infinity) {
  const hiddenIn = (box) => (box ? box.height - box.shown : 0);
  const readHidden = async () => hiddenIn(await readScrollBox(page, usualBox));
  const hidden = fitsWindow(pageHeight, usual) ? hiddenIn(usualBox) : 0;
  const fullHeight = pageHeight + hidden;
  const cap = Math.min(screenshotHeightCap(usual.width), pieceHeight);
  const height = Math.min(fullHeight, cap);
  if (height <= usual.height) return;
  const ask = (question) => answerWithin(fixed.evaluate(question), PAGE_CHECK_MAX_MS, 'The page stopped answering before the screenshot');
  const covered = await ask((elements) => elements.share()) >= MAX_TALL_COVER;
  if (covered) await ask((elements) => elements.hold());
  await setWindowHeight(page, usual, height);
  const readGrowth = async () => await readPageHeight(page) + (hidden > 0 ? await readHidden() : 0) - fullHeight;
  const maxGrowth = hidden > 0 ? (height - usual.height) * MAX_BOX_LOSS : height * MAX_WINDOW_GROWTH;
  let growth = await readGrowth();
  const end = Date.now() + BOX_FOLLOW_MAX_MS;
  while (hidden > 0 && growth > maxGrowth && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 100));
    growth = await readGrowth();
  }
  const changed = (
    growth > maxGrowth ||
    await ask((elements) => elements.share()) >= MAX_TALL_COVER ||
    (covered && await ask((elements) => elements.shareInPlace()) < MIN_HELD)
  );
  if (changed) await setWindowHeight(page, usual, usual.height);
  // For the images of the sections that are in the window now, and half a second
  // at least for the browser to draw them
  await waitForSettle(page, WINDOW_SETTLE_MAX_MS);
  if (changed || hidden === 0 || height === cap) return;
  const rest = await readHidden();
  if (rest === 0) return;
  await setWindowHeight(page, usual, Math.min(height + rest, cap));
  await waitForSettle(page, WINDOW_SETTLE_MAX_MS);
}

/**
 * The box to name on the record: the one that still hides something in the screenshot.
 * On a page that scrolls itself a box counts from a tenth of the height of the page on,
 * because a long article can have a code sample that scrolls.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @param {{ width: number, height: number }} usual  the window the page was loaded in
 * @param {number} pageHeight  in that window
 * @param {{ empty: number } | null} usualBox  from readScrollBox(), in that window
 * @returns {Promise<{ shown: number, height: number } | null>}
 */
async function boxNotShown(page, usual, pageHeight, usualBox) {
  const box = await readScrollBox(page, usualBox);
  const least = fitsWindow(pageHeight, usual) ? MIN_BOX_HIDDEN : pageHeight / 10;
  return box && box.height - box.shown >= least ? { shown: box.shown, height: box.height } : null;
}

/**
 * The screenshot of the page: the whole page down to the height cap, in a window
 * as high as that where the page allows it. When the browser can't take it, the
 * part in the usual window, which often still works on a page that is too heavy
 * for a large screenshot (asahi.com, ynet.co.il). The window can be higher than
 * usual afterwards, so that the HTML can be read as the screenshot shows it.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @param {{ scale?: 'css', pieceHeight?: number, ready?: () => void, logLine?: (severity: number, data: object) => void }} [options]
 *   scale 'css' takes one pixel per CSS pixel; pieceHeight is a lower height cap; ready is called right before a screenshot is taken
 * @returns {Promise<{ screenshot: Uint8Array, pageHeight: number|null, capped: boolean, heightCap: number, windowHeight: number, fallback: 'window'|null, scrollBox?: { shown: number, height: number } }>}
 *   pageHeight is null when the page did not say it
 * @throws {Error} Why the first screenshot failed, when the second one failed too
 */
export async function takePageScreenshot(page, { scale, pieceHeight, ready = () => {}, logLine = () => {} } = {}) {
  const usual = page.viewportSize() ?? DEFAULT_VIEWPORT;
  let pageHeight = null;
  let fixed = null;
  try {
    pageHeight = await readPageHeight(page);
    fixed = await answerWithin(page.evaluateHandle(watchFixedElements, COVER_GRID), PAGE_CHECK_MAX_MS, 'The page stopped answering before the screenshot');
    const usualBox = await readScrollBox(page);
    await fitWindowToPage(page, usual, pageHeight, fixed, usualBox, pieceHeight);
    const scrollBox = await boxNotShown(page, usual, pageHeight, usualBox);
    ready();
    const shot = await takeCappedScreenshot(page, undefined, logLine, scale, pieceHeight);
    return { ...shot, windowHeight: (page.viewportSize() ?? usual).height, fallback: null, ...(scrollBox ? { scrollBox } : {}) };
  } catch (err) {
    if (isNavigating(err)) throw err;
    logLine(4, { event: 'render.default.screenshot_fail', errorMessage: String(err?.message ?? '').slice(0, 256) });
    try {
      if (page.viewportSize()?.height !== usual.height) await setWindowHeight(page, usual, usual.height);
      ready();
      const screenshot = await page.screenshot({ type: 'png', timeout: WINDOW_SCREENSHOT_MAX_MS });
      return { screenshot, pageHeight, capped: true, heightCap: usual.height, windowHeight: usual.height, fallback: 'window' };
    } catch (windowErr) {
      logLine(4, { event: 'render.default.window_screenshot_fail', errorMessage: String(windowErr?.message ?? '').slice(0, 256) });
      throw err;
    }
  } finally {
    // The HTML is read next, and it is the page's own
    if (fixed) {
      await answerWithin(fixed.evaluate((elements) => elements.release()), PAGE_CHECK_MAX_MS, 'The page stopped answering after the screenshot').catch((err) => {
        logLine(4, { event: 'render.default.release_fail', errorMessage: String(err?.message ?? '').slice(0, 256) });
      });
    }
  }
}

/**
 * Presses Escape at a popup over the page and waits until it is gone. Of eight shops with
 * a popup it closed seven (docs/evolution/0331-second-picture-popup).
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @returns {Promise<boolean>}  Whether the popup went away in time
 */
async function closeWithEscape(page) {
  const ask = (call) => answerWithin(call, PAGE_CHECK_MAX_MS, 'The page stopped answering after Escape');
  const end = Date.now() + POPUP_CLOSE_MAX_MS;
  await ask(page.keyboard.press('Escape'));
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, 250));
    if ((await ask(inspectPageCover(page))).overlayCoverage < POPUP_COVERAGE) {
      await new Promise((r) => setTimeout(r, 500)); // it can still be fading out
      return true;
    }
  }
  return false;
}

/**
 * The page below its first screenshot, in pieces of the same height, down to its end or
 * to one of the limits (MAX_SCREENSHOTS, MAX_SCREENSHOT_BYTES, MORE_SCREENSHOTS_MAX_MS).
 * One piece is in memory at a time. When one fails, the ones before it count.
 *
 * WRL scrolls to each piece in the window of the first screenshot, because a page draws
 * and loads its sections there. It ends where the page ended at the first screenshot, so
 * a list that keeps loading doesn't get longer screenshots.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @param {{ pageHeight: number, heightCap: number, windowHeight: number }} shot  the first one
 * @param {object} options
 * @param {number} options.usedBytes  of the screenshots so far
 * @param {(frozen: boolean) => void} options.freeze  whether requests of the page are held back
 * @param {(png: Uint8Array) => Promise<void>} options.keepScreenshot
 * @param {(severity: number, data: object) => void} options.logLine
 * @returns {Promise<{ taken: Array<{ from: number, to: number }>, blank: Array<{ from: number, to: number }> }>}
 */
export async function takeMoreScreenshots(page, { pageHeight, heightCap, windowHeight }, { usedBytes, freeze, keepScreenshot, logLine }) {
  const start = Date.now();
  const taken = [];
  const blank = [];
  const ask = (call) => answerWithin(call, PAGE_CHECK_MAX_MS, 'The page stopped answering before a further screenshot');
  try {
    const { width } = page.viewportSize();
    await setWindowHeight(page, { width }, windowHeight);
    const walk = await ask(page.evaluateHandle(walkDown));
    for (
      let from = heightCap;
      from < pageHeight && taken.length < MAX_SCREENSHOTS - 1 && usedBytes < MAX_SCREENSHOT_BYTES && Date.now() - start < MORE_SCREENSHOTS_MAX_MS;
      from += heightCap
    ) {
      const to = Math.min(from + heightCap, pageHeight);
      freeze(false);
      await ask(walk.evaluate((steps, top) => steps.goTo(top), from));
      await waitForSettle(page, WINDOW_SETTLE_MAX_MS);
      const shift = await ask(walk.evaluate((steps) => steps.arrive()));
      freeze(true);
      const png = await page.screenshot({
        ...await screenshotArea(page, from + shift, to + shift), type: 'png', scale: 'css', timeout: MORE_SCREENSHOTS_MAX_MS,
      });
      const stretches = await ask(findBlankStretches(page, png, from, shift));
      // Nothing to see from top to bottom, and it stays like that further down: the page
      // is behind a cookie wall, for example (corriere.it, phase 0375)
      if (stretches[0]?.from === from && stretches[0].to === to) break;
      await keepScreenshot(png);
      taken.push({ from, to });
      blank.push(...stretches);
      usedBytes += png.byteLength;
    }
  } catch (err) {
    logLine(4, { event: 'render.default.more_screenshots_fail', screenshots: taken.length, errorMessage: String(err?.message ?? '').slice(0, 256) });
  }
  logLine(3, { event: 'render.default.more_screenshots', screenshots: taken.length, moreScreenshotsMs: Date.now() - start, screenshotBytes: usedBytes });
  return { taken, blank };
}

/**
 * Goes down a page in steps, for its further screenshots. Runs in the page; WRL keeps
 * the handle.
 *
 * goTo() scrolls to a place. What is fixed to the window, such as a menu bar or a popup,
 * is in the first screenshot and would cover another part of the page in each of the
 * next, so it is moved out to the side. What sticks to the window goes back to its own
 * place on the page.
 *
 * arrive() does the same with what the page has added meanwhile, and says how far the
 * page has moved since WRL measured it: a Telegram channel loads older posts above. The
 * element at the start of the step shows that.
 */
export function walkDown() {
  let first = null;
  let firstTop = 0;
  let shift = 0;
  const topOf = (el) => el.getBoundingClientRect().top + scrollY;
  const all = (root) => [...root.querySelectorAll('*')].flatMap((el) => (el.shadowRoot ? [el, ...all(el.shadowRoot)] : [el]));
  const setStyles = (el, styles) => {
    for (const [name, value] of Object.entries(styles)) el.style.setProperty(name, value, 'important');
  };
  const putAway = () => {
    for (const el of all(document)) {
      const { position } = getComputedStyle(el);
      if (position === 'fixed' && el !== document.body) setStyles(el, { transition: 'none', animation: 'none', translate: '-300vw' });
      else if (position === 'sticky') setStyles(el, { position: 'relative', inset: 'auto' });
    }
  };
  const follow = () => {
    if (first?.isConnected && first.getClientRects().length > 0) {
      shift += topOf(first) - firstTop;
      firstTop = topOf(first);
    }
  };
  return {
    goTo: (top) => {
      follow();
      scrollTo({ top: top + shift, behavior: 'instant' });
      putAway();
      first = document.elementFromPoint(innerWidth / 2, top + shift - scrollY);
      firstTop = first ? topOf(first) : 0;
    },
    arrive: () => {
      putAway();
      follow();
      return Math.round(shift);
    },
  };
}

/**
 * Reads document.readyState after a navigation timeout, to decide whether
 * there is a page to capture. 'unknown' when the read fails or the page does
 * not answer within PAGE_READ_MAX_MS.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @returns {Promise<string>}
 */
export async function readReadyState(page) {
  return answerWithin(
    page.evaluate(() => document.readyState),
    PAGE_READ_MAX_MS,
    'The page stopped answering while it was checked',
  ).catch(() => 'unknown');
}

/**
 * Checks whether the rendered page is actual content or a browser error /
 * blank page. Called after navigation + settle, before screenshots.
 *
 * Returns { failed: false } for normal pages, or { failed: true, reason }
 * for error pages that should abort the capture as non-retryable.
 *
 * Bot-protection pages (Cloudflare challenge, generic "Access Denied") are
 * NOT detected here — heuristics false-positive too easily. Those are logged
 * as warnings by the caller if needed.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @returns {Promise<{ failed: boolean, reason?: string }>}
 * @throws {Error} When the page does not answer within PAGE_CHECK_MAX_MS
 */
export async function detectRenderFailure(page) {
  return answerWithin(page.evaluate(() => {
    // Chromium error interstitial (dino game page)
    if (document.querySelector('.interstitial-wrapper')) {
      return { failed: true, reason: 'chromium-error-page' };
    }
    // Chromium network error (ERR_* pages)
    const mainMsg = document.querySelector('#main-message h1');
    if (mainMsg) {
      return { failed: true, reason: `chromium-error: ${mainMsg.textContent.trim().slice(0, 100)}` };
    }
    // about: or chrome-error: URL (shouldn't happen but defensive)
    if (location.protocol === 'about:' || location.protocol === 'chrome-error:') {
      return { failed: true, reason: 'browser-error-url' };
    }
    // Blank page (no meaningful content)
    const text = document.body?.innerText?.trim() || '';
    if (text.length === 0 && document.querySelectorAll('img, video, canvas, svg').length === 0) {
      return { failed: true, reason: 'blank-page' };
    }
    return { failed: false };
  }), PAGE_CHECK_MAX_MS, 'The page stopped answering while it was checked');
}

const ERROR_PAGE = 'Captured page is not target content (chromium-error-page)';

/**
 * Why a page ended at Chromium's own error page, when WRL can tell, as the
 * internal error that categorizeError() has words for. Chromium shows that page
 * for an answer of 400 or higher with nothing in it (x.com: 403), and since
 * version 154 it refuses a public site that has no https.
 *
 * @param {{ url: string, errorText?: string|null, httpStatus: number|null, blockedByWrl: boolean }} state
 *   errorText is the network error of the main frame's last navigation;
 *   blockedByWrl says that WRL itself refused requests, with the same error
 * @returns {string|null}
 */
export function browserErrorReason({ url, errorText, httpStatus, blockedByWrl }) {
  if (/ERR_BLOCKED_BY_CLIENT/.test(errorText ?? '') && !blockedByWrl && /^http:/i.test(url)) {
    return 'Site without https, refused by the browser';
  }
  // With any other network error the status is that of an earlier page
  const answered = httpStatus >= 400 && (!errorText || errorText.includes('ERR_HTTP_RESPONSE_CODE_FAILURE'));
  return answered ? `Captured page is not target content (chromium-error-page, http ${httpStatus})` : null;
}

/**
 * The User-Agent for a capture, with the version of the browser that runs.
 * The browser library has a fixed one from 2023 (Chrome/119), next to client
 * hints that name the browser's own version. The platform is the library's:
 * the client hints take theirs from this text, so the two agree.
 *
 * @param {string} version  browser.version(), e.g. 159.0.8154.112
 * @returns {string|undefined}  undefined leaves the library's own
 */
export function browserUserAgent(version) {
  const major = String(version ?? '').match(/(\d+)(?:\.\d+){3}$/)?.[1];
  if (!major) return undefined;
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

/**
 * Whether the page itself may navigate from the target URL to another URL
 * (live test on staging, 2026-11-29). The same origin may, and so may an
 * http page that moves to https on the same host name and default port:
 * Chromium makes that move itself, and blocking it failed every http://
 * capture. Other host names, downgrades and other ports go through
 * checkMoveTarget() first.
 *
 * @param {string} targetUrl - the URL WRL was asked to capture
 * @param {string} navUrl - the main-frame navigation the page starts
 * @returns {boolean}
 */
export function allowsMainFrameNavigation(targetUrl, navUrl) {
  let target;
  let nav;
  try {
    target = new URL(targetUrl);
    nav = new URL(navUrl);
  } catch {
    return false;
  }
  if (nav.origin === target.origin) return true;
  return target.protocol === 'http:' && nav.protocol === 'https:' &&
    nav.hostname === target.hostname && target.port === '' && nav.port === '';
}

/**
 * Whether a page may go on to another host, by its own script or through a
 * server's redirect. The host gets the check of a URL to capture (no private
 * and no unknown address), and Google Web Risk is asked about the address.
 * The limits on length and encoding for a URL to capture don't apply, because
 * sign-in pages have long, doubly encoded addresses.
 *
 * @param {string} targetUrl  http(s) address the page goes to
 * @param {object} env
 * @param {{ resolvers?: object, lookup?: Function }} [deps]  for tests
 * @returns {Promise<{ ok: true } | { ok: false, detail: string }>}
 */
export async function checkMoveTarget(targetUrl, env, { resolvers, lookup } = {}) {
  const { origin } = new URL(targetUrl);
  const host = resolvers ? await validateUrl(origin, resolvers) : await validateUrl(origin);
  if (!host.ok) return { ok: false, detail: host.detail };
  const threat = await checkUrl(targetUrl, env, { lookup });
  return threat.safe ? { ok: true } : { ok: false, detail: 'URL flagged by content security screening' };
}

/**
 * Whether WRL holds back a request the page starts while WRL takes its
 * screenshots (backlog #105, phase 0201). A full-page screenshot lays out the
 * whole page at once, and on ad-heavy pages that set off hundreds of new
 * requests the screenshot then waited for: 674 during one screenshot of a
 * merriam-webster.com page, which took 28 seconds. The page's own navigation
 * still goes through, so a reload isn't broken.
 *
 * @param {{ frozen: boolean, isMainFrameNavigation: boolean }} request
 * @returns {boolean}
 */
export function holdsBackRequest({ frozen, isMainFrameNavigation }) {
  return frozen && !isMainFrameNavigation;
}

/**
 * Whether the freeze still holds after a request. A navigation of the page
 * itself lifts it: the new document loads its scripts, styles and fetches
 * after the navigation request, and holding those back left a page that
 * reloaded during the second screenshot without its content. The loop after
 * the consent step then takes the screenshot again on the new document.
 *
 * @param {{ frozen: boolean, isMainFrameNavigation: boolean }} request
 * @returns {boolean}
 */
export function frozenAfterRequest({ frozen, isMainFrameNavigation }) {
  return frozen && !isMainFrameNavigation;
}

/**
 * Reads the page features classifyBotCheck looks at.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @returns {Promise<{ title: string, hasChallengeOptions: boolean, hasChallengeScript: boolean, hasChallengeMarkup: boolean, hasErrorDetails: boolean, hasDataDomeConfig: boolean, hasDataDomeCaptcha: boolean }>}
 * @throws {Error} When the page does not answer within PAGE_CHECK_MAX_MS
 */
export async function readBotCheckSignals(page) {
  return answerWithin(page.evaluate(() => ({
    title: (document.title || '').trim(),
    hasChallengeOptions: typeof window._cf_chl_opt !== 'undefined',
    hasChallengeScript: Boolean(document.querySelector(
      'script[src*="/cdn-cgi/challenge-platform/"], iframe[src*="challenges.cloudflare.com"]',
    )),
    hasChallengeMarkup: Boolean(document.querySelector(
      '#challenge-form, #challenge-running, #challenge-stage, #cf-challenge-running',
    )),
    // "Sorry, you have been blocked", and every other error page of Cloudflare
    hasErrorDetails: Boolean(document.querySelector('#cf-error-details')),
    // DataDome's block page: `var dd={'rt':'c','cid':...}` and a script from
    // ct.captcha-delivery.com that puts the captcha in an iframe.
    hasDataDomeConfig: typeof window.dd === 'object' && window.dd !== null && 'cid' in window.dd,
    hasDataDomeCaptcha: Boolean(document.querySelector(
      'script[src*="captcha-delivery.com"], iframe[src*="captcha-delivery.com"]',
    )),
  })), PAGE_CHECK_MAX_MS, 'The page stopped answering while it was checked');
}

/**
 * Decides whether a rendered page is a Cloudflare or DataDome bot check rather
 * than the page itself. Needs two signals, so a page that merely mentions
 * Cloudflare or is titled "Just a moment..." does not count (GH #317, phase
 * 0121). DataDome was added in phase 0199 (backlog #100): nytimes.com and
 * etsy.com answer WRL's browser with its captcha page.
 *
 * Cloudflare's block page ("Sorry, you have been blocked", phase 0306) counts
 * too, by its title and its error details. Its other error pages have the
 * details but not the title, and are captured like any other error answer.
 *
 * @param {{ title: string, hasChallengeOptions: boolean, hasChallengeScript: boolean, hasChallengeMarkup: boolean, hasErrorDetails?: boolean, hasDataDomeConfig?: boolean, hasDataDomeCaptcha?: boolean }} s
 * @returns {{ detected: boolean, blocked: boolean, vendor: 'cloudflare' | 'datadome', signals: string[] }}
 *   blocked is true for the block page, which no waiting clears
 */
export function classifyBotCheck(s) {
  if (s.hasDataDomeConfig && s.hasDataDomeCaptcha) {
    return { detected: true, blocked: false, vendor: 'datadome', signals: ['datadome-config', 'captcha-delivery'] };
  }
  const signals = [];
  if (/^just a moment\.{3}$/i.test(s.title) || /^attention required! \| cloudflare$/i.test(s.title)) signals.push('title');
  if (s.hasChallengeOptions) signals.push('cf_chl_opt');
  if (s.hasChallengeScript) signals.push('challenge-platform');
  if (s.hasChallengeMarkup) signals.push('challenge-markup');
  if (signals.length < 2 && signals[0] === 'title' && s.hasErrorDetails) {
    return { detected: true, blocked: true, vendor: 'cloudflare', signals: ['title', 'error-details'] };
  }
  return { detected: signals.length >= 2, blocked: false, vendor: 'cloudflare', signals };
}

function botCheckReason({ vendor, blocked, signals }) {
  return `Bot check: ${BOT_CHECK_VENDOR_NAMES[vendor]} ${blocked ? 'block page' : 'challenge'} (${signals.join(', ')})`;
}

// The scroll that loads lazy content: one viewport height per step, a short
// pause for the page's observers, down to MAX_SCROLL_HEIGHT at most and for
// SCROLL_BUDGET_MS at most. SCROLL_ANSWER_TIMEOUT_MS is how long WRL waits for
// the page to say that it is done.
const SCROLL_STEP_PX = 720;
const SCROLL_STEP_PAUSE_MS = 150;
const MAX_SCROLL_HEIGHT = 12000;
const SCROLL_BUDGET_MS = 10000;
const SCROLL_ANSWER_TIMEOUT_MS = 30000;

/**
 * Scrolls the document down step by step. Runs inside the page, through
 * page.evaluate(), so it can use nothing but its argument and the page's
 * globals.
 *
 * It is one call to the browser for the whole scroll. Two calls per step, as
 * it was, each waited behind the page's own traffic: on a page that makes
 * 1,400 ad requests while it is scrolled the step took a minute (backlog #102).
 *
 * @param {{ stepPx: number, pauseMs: number, maxHeight: number, budgetMs: number }} options
 * @returns {Promise<{ initialHeight: number, steps: number, budgetUsedUp: boolean }>}
 *   budgetUsedUp is true when the time ran out before the bottom was reached
 */
export async function scrollStepwise({ stepPx, pauseMs, maxHeight, budgetMs }) {
  const start = Date.now();
  const initialHeight = document.body.scrollHeight;
  // A page that fits the viewport has nothing to scroll
  if (initialHeight <= stepPx) return { initialHeight, steps: 0, budgetUsedUp: false };

  const scrollLimit = Math.min(initialHeight, maxHeight);
  let scrollY = 0;
  let steps = 0;
  while (scrollY < scrollLimit) {
    if (Date.now() - start >= budgetMs) return { initialHeight, steps, budgetUsedUp: true };
    scrollY += stepPx;
    window.scrollTo(0, scrollY);
    steps++;
    await new Promise((r) => setTimeout(r, pauseMs));

    // Infinite scroll protection: if document grew beyond threshold, stop
    if (document.body.scrollHeight - initialHeight > maxHeight) break;
  }
  return { initialHeight, steps, budgetUsedUp: false };
}

/**
 * Scrolls the page in viewport-height increments to trigger lazy-loaded images
 * (loading="lazy" and IntersectionObserver-based). Called after settle + error
 * detection, before the before-screenshot.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @returns {Promise<{ scrollMs: number, steps: number, budgetUsedUp: boolean }>}
 *   scrollMs is the time the whole step took
 * @throws {Error} When the page does not answer one of the step's three calls in time
 */
export async function triggerLazyLoading(page) {
  const start = Date.now();
  const { steps, budgetUsedUp } = await answerWithin(
    page.evaluate(scrollStepwise, {
      stepPx: SCROLL_STEP_PX,
      pauseMs: SCROLL_STEP_PAUSE_MS,
      maxHeight: MAX_SCROLL_HEIGHT,
      budgetMs: SCROLL_BUDGET_MS,
    }),
    SCROLL_ANSWER_TIMEOUT_MS,
    'The page stopped answering while it was scrolled',
  );

  // Skip if page is already short enough to fit in viewport
  if (steps === 0) return { scrollMs: Date.now() - start, steps, budgetUsedUp, imagesFilled: 0 };

  // Force-load lazy images inside the screenshot: loading="lazy" becomes
  // "eager", and images a lazy-load library would fill in get their data-src
  // and data-srcset (backlog #50). Scrolling alone doesn't reliably do it --
  // the browser cancels fetches for elements that leave the viewport too
  // quickly, and lazysizes waits for its own timers. The call gets a limit
  // like the scroll call: on a page that keeps the browser busy one of them
  // stayed unanswered until the browser session was gone (backlog #105).
  const maxTop = screenshotHeightCap(page.viewportSize()?.width ?? 1280);
  const imagesFilled = await answerWithin(page.evaluate(fillLazyImages, { maxTop }), PAGE_CHECK_MAX_MS, 'The page stopped answering while it was scrolled');

  // Settle: wait for the force-loaded image requests to complete
  await waitForSettle(page, 3000);

  // Scroll back to top before screenshots.
  // Allow compositor to re-rasterize off-screen tiles -- at 4x scale the
  // bottom of an 8000px page is ~32k pixels that need repainting after
  // scroll position changes.  Without this pause, page.screenshot()
  // captures stale/blank tiles at the bottom.
  await answerWithin(page.evaluate(() => window.scrollTo(0, 0)), PAGE_CHECK_MAX_MS, 'The page stopped answering while it was scrolled');
  await new Promise((r) => setTimeout(r, 500));

  return { scrollMs: Date.now() - start, steps, budgetUsedUp, imagesFilled };
}

/**
 * Fills in lazy-loaded images inside the screenshot (backlog #50). Runs inside
 * the page, through page.evaluate(), so it can use nothing but its argument
 * and the page's globals.
 *
 * loading="lazy" becomes "eager". An image whose src is missing or a data:
 * placeholder gets its data-src (data-lazy-src, data-original), and an image
 * or a picture's source without a real srcset gets its data-srcset: what
 * lazysizes and similar libraries do once the image scrolls into view.
 * Images below maxTop, or not visible (closed menus), are left alone, so a
 * long page doesn't load hundreds of images the screenshot won't show.
 *
 * @param {{ maxTop: number }} options  maxTop: screenshot height in CSS pixels
 * @returns {number} how many images or sources got a src or srcset
 */
export function fillLazyImages({ maxTop }) {
  const SRC = ['data-src', 'data-lazy-src', 'data-original'];
  const SRCSET = ['data-srcset', 'data-lazy-srcset'];
  const isPlaceholder = (value) => !value || value.startsWith('data:');
  document.querySelectorAll('img[loading="lazy"]').forEach((img) => { img.loading = 'eager'; });
  let filled = 0;
  document.querySelectorAll('img, picture > source').forEach((el) => {
    const shown = el.tagName === 'SOURCE' ? el.parentElement.querySelector('img') : el;
    if (!shown) return;
    // Closed menus (samsung.com's had 172 thumbnails) are laid out but not visible
    if (!shown.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
    const box = shown.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) return;
    if (box.top + window.scrollY >= maxTop) return;
    let changed = false;
    if (el.tagName === 'IMG') {
      const from = SRC.find((name) => el.hasAttribute(name));
      if (from && isPlaceholder(el.getAttribute('src'))) {
        el.setAttribute('src', el.getAttribute(from));
        changed = true;
      }
    }
    const fromSet = SRCSET.find((name) => el.hasAttribute(name));
    if (fromSet && isPlaceholder(el.getAttribute('srcset'))) {
      el.setAttribute('srcset', el.getAttribute(fromSet));
      changed = true;
    }
    if (changed) filled++;
  });
  return filled;
}

/** Sample points per side of the window for inspectPageCover: 10 by 10. */
const COVER_GRID = 10;

/**
 * What still covers the window and what says the page is behind a paywall,
 * read in the page after the screenshot (backlog #51). Changes nothing.
 *
 * overlayCoverage: the share (0 to 1, two decimals) of a 10 by 10 grid of
 * points in the window whose topmost element sits in a `position: fixed`
 * element or in the layer of an open dialog: popups, their backdrops, fixed
 * headers and banners. An element that holds a `main` or `article` element, or
 * shows more than 2,000 characters, is the page itself (an app shell) and
 * doesn't count.
 *
 * paywallSignals, in this order when present:
 *   'isAccessibleForFree' -- schema.org JSON-LD says `isAccessibleForFree: false`
 *   'piano'               -- a visible Piano paywall element (.tp-modal, .tp-backdrop)
 *   'paywall-element'     -- a visible element with "paywall" in its id or class
 *
 * paywallCovers: a visible paywall element is what covers half of the window
 * or more. An offer over the whole page, not a box inside an article.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @returns {Promise<{ overlayCoverage: number, paywallSignals: string[], paywallCovers: boolean }>}
 */
export async function inspectPageCover(page) {
  return page.evaluate((grid) => {
    const visible = (el) => {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return false;
      return typeof el.checkVisibility !== 'function'
        || el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    };
    // An open dialog covers the page with its backdrop, and that need not be
    // fixed: Facebook and Threads fix the page instead and lay the dialog over
    // it. Its layer is the outermost element that says nothing else.
    const layers = new Set();
    for (const dialog of document.querySelectorAll('[aria-modal="true"], dialog[open]')) {
      if (!visible(dialog)) continue;
      const chars = (dialog.innerText || '').length;
      let layer = dialog;
      while (layer.parentElement && layer.parentElement !== document.body && (layer.parentElement.innerText || '').length <= chars + 20) {
        layer = layer.parentElement;
      }
      layers.add(layer);
    }
    const coverOf = (el) => {
      for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
        if (layers.has(e) || getComputedStyle(e).position === 'fixed') return e;
      }
      return null;
    };
    // What shows as text: a popup can have thousands of characters of styles
    const shells = new Map();
    const isShell = (el) => {
      if (!shells.has(el)) shells.set(el, el.querySelector('main, article') !== null || (el.innerText || '').length > 2000);
      return shells.get(el);
    };
    const PAYWALL = '.tp-modal, .tp-backdrop, [id*="paywall" i], [class*="paywall" i]';

    const w = window.innerWidth;
    const h = window.innerHeight;
    let covered = 0;
    let coveredByPaywall = 0;
    for (let i = 0; i < grid; i++) {
      for (let j = 0; j < grid; j++) {
        const el = document.elementFromPoint((i + 0.5) * w / grid, (j + 0.5) * h / grid);
        const cover = el ? coverOf(el) : null;
        if (!cover || isShell(cover)) continue;
        covered++;
        if (cover.matches(PAYWALL) || [...cover.querySelectorAll(PAYWALL)].some(visible)) coveredByPaywall++;
      }
    }

    const notFree = (node) => {
      if (Array.isArray(node)) return node.some(notFree);
      if (!node || typeof node !== 'object') return false;
      const v = node.isAccessibleForFree;
      if (v === false || (typeof v === 'string' && v.toLowerCase() === 'false')) return true;
      return Object.values(node).some((child) => typeof child === 'object' && notFree(child));
    };
    const signals = [];
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        if (notFree(JSON.parse(script.textContent))) { signals.push('isAccessibleForFree'); break; }
      } catch { /* a broken JSON-LD block says nothing */ }
    }
    if ([...document.querySelectorAll('.tp-modal, .tp-backdrop')].some(visible)) signals.push('piano');
    if ([...document.querySelectorAll('[id*="paywall" i], [class*="paywall" i]')].some(visible)) signals.push('paywall-element');

    return {
      overlayCoverage: Math.round(covered * 100 / (grid * grid)) / 100,
      paywallSignals: signals,
      paywallCovers: coveredByPaywall * 2 >= grid * grid,
    };
  }, COVER_GRID);
}

/**
 * Maps an error to a user-facing message and retryable flag.
 * SECURITY: Never expose stack traces or internal error details.
 *
 * @param {Error & { pageBytes?: number }} error  pageBytes: the size of a page over MAX_PAGE_BYTES
 * @returns {{ message: string, retryable: boolean }}
 */
export function categorizeError(error) {
  const reason = failureReason(error);
  if (!error?.pageBytes) return reason;
  return { ...reason, message: `${reason.message.replace(/\.$/, '')}. The files of this page add up to ${Math.round(error.pageBytes / 1024 / 1024)} MB` };
}

function failureReason(error) {
  const msg = error?.message ?? '';

  if (msg.startsWith('Bot check')) {
    const vendor = msg.startsWith('Bot check: DataDome') ? 'DataDome' : 'Cloudflare';
    const kind = msg.includes('block page') ? 'block page' : 'bot check';
    return {
      message: `The site showed a ${vendor} ${kind} instead of the page, so WRL did not capture it. Failed captures are not counted or billed.`,
      retryable: false,
    };
  }
  const refusedMove = msg.match(/^Redirect target refused: (.+)/);
  if (refusedMove) {
    return {
      message: `The URL redirects to an address WRL does not capture: ${refusedMove[1]}`,
      // The browser did reach the page, so a name that can't be looked up is a hiccup
      retryable: refusedMove[1] === 'Could not resolve hostname',
    };
  }
  const refusedFile = msg.match(/^File fetch answered HTTP (\d{3})/);
  if (refusedFile) {
    const status = Number(refusedFile[1]);
    if (status >= 300 && status < 400) {
      return { message: 'The URL redirects to a file, and WRL does not follow redirects when it fetches a file', retryable: false };
    }
    return { message: `The site answered HTTP ${status} when WRL asked for the file`, retryable: status === 429 || status >= 500 };
  }
  if (msg.includes('Download is starting')) {
    return { message: 'The URL starts a file download, which WRL could not fetch', retryable: false };
  }
  // Heavy pages crash the tab, often during the screenshot; a retry can pass
  if (/(target|page) crashed/i.test(msg)) {
    return { message: TAB_CRASHED, retryable: true };
  }
  if (
    msg.includes('Unable to capture screenshot') ||
    msg.startsWith('page.screenshot: Timeout') ||
    msg.includes('stopped answering before the screenshot')
  ) {
    return { message: NO_SCREENSHOT, retryable: true };
  }
  if (msg.startsWith('Site without https')) {
    return { message: 'This site has no working https, and the browser WRL uses refuses such sites', retryable: false };
  }
  if (msg.includes('net::ERR_NAME_NOT_RESOLVED')) {
    return { message: "The site's address could not be found (DNS)", retryable: true };
  }
  if (msg.includes('net::ERR_CONNECTION_REFUSED')) {
    return { message: 'The site refused the connection', retryable: true };
  }
  if (msg.includes('net::ERR_CERT_')) {
    return { message: "The site's TLS certificate is not valid", retryable: false };
  }

  if (msg.includes('not target content')) {
    if (msg.includes('(blank-page)')) {
      return { message: 'The page loaded but showed nothing (blank page)', retryable: false };
    }
    const answeredError = msg.match(/\(blank-page, http (\d{3})\)/);
    if (answeredError) {
      return { message: `The site answered HTTP ${answeredError[1]} and the page showed nothing (blank page)`, retryable: false };
    }
    // The same answer with nothing at all in it: Chromium shows its own page
    const emptyAnswer = msg.match(/\(chromium-error-page, http (\d{3})\)/);
    if (emptyAnswer) {
      const status = Number(emptyAnswer[1]);
      if ([401, 403, 451].includes(status)) {
        return { message: `The site refused WRL's browser (HTTP ${status})`, retryable: false };
      }
      return { message: `The site answered HTTP ${status} with an empty page`, retryable: status === 429 || status >= 500 };
    }
    return { message: 'The browser showed an error page instead of the site', retryable: false };
  }
  if (msg.includes('stopped answering while it was scrolled')) {
    return { message: 'The page stopped answering while WRL scrolled it', retryable: true };
  }
  if (msg.includes('stopped answering while it was checked')) {
    return { message: 'The page stopped answering while WRL checked it', retryable: true };
  }
  if (msg.includes('Content extraction timeout')) {
    return { message: 'The page stopped answering while WRL read it', retryable: true };
  }
  if (msg.includes('did not respond')) {
    return { message: 'The site did not respond, possibly because it blocks automated visits or this region', retryable: false };
  }
  if (msg.includes('Render deadline exceeded')) {
    return { message: `The capture was not done after ${RENDER_DEADLINE_MS / 60000} minutes, so WRL stopped it`, retryable: true };
  }
  if (msg.includes('Deadline exceeded')) {
    return { message: `Page did not finish loading within ${NAV_TIMEOUT_MS / 1000} seconds`, retryable: true };
  }
  // Playwright throws TimeoutError (by name) for navigation and wait timeouts
  if (error?.name === 'TimeoutError' || msg.includes('timeout') || msg.includes('Timeout')) {
    return { message: `Page did not finish loading within ${NAV_TIMEOUT_MS / 1000} seconds`, retryable: true };
  }
  if (msg.includes(FILE_TOO_LARGE)) {
    return { message: `The file is larger than ${MAX_FETCH_MB} MB, more than WRL fetches in one capture`, retryable: false };
  }
  if (msg.includes('HTML exceeded 15 MB')) {
    return { message: 'The page\'s HTML is larger than 15 MB, more than WRL can sign in one capture', retryable: false };
  }
  // The browser or its session ended (keep_alive expiry, CDP breakdown). Before
  // the check for 'Navigation', a word that Playwright also uses here.
  if (/page was closed|browser has been closed|Target closed|Session expired|session has been closed|Protocol error|Connection refused|ECONNREFUSED/.test(msg)) {
    return { message: "WRL's browser stopped before the capture was done", retryable: true };
  }
  if (/net::ERR_(CONNECTION_RESET|CONNECTION_CLOSED|EMPTY_RESPONSE|HTTP2_PROTOCOL_ERROR)/.test(msg)) {
    return { message: 'The site closed the connection before it sent the page', retryable: true };
  }
  if (msg.includes('Could not navigate') || msg.includes('net::ERR') || msg.includes('Navigation')) {
    return { message: "WRL's browser could not open this address", retryable: true };
  }
  // Session pool exhaustion
  if (msg.includes('session pool')) {
    return { message: 'WRL had no browser free for this capture', retryable: true };
  }

  return { message: 'The capture failed, and WRL does not know why', retryable: true };
}
