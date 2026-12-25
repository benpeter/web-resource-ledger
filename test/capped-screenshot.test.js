/**
 * Screenshots of pages taller than MAX_PAGE_HEIGHT (phase 0117).
 *
 * The renderer resized the viewport to 1280x8000 and then took a fullPage
 * screenshot, which ignores the viewport height. Every page taller than about
 * 11,000 px failed with "Unable to capture screenshot" after four attempts.
 * takeCappedScreenshot clips the full-page screenshot to the top of the
 * document instead.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { takeCappedScreenshot, MAX_PAGE_HEIGHT, DEVICE_SCALE_FACTOR } from '../src/capture.js';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

// Fake Playwright page. evaluate() runs the real function against a stub
// document, so the measurements themselves are tested.
function fakePage({ bodyHeight, docHeight = bodyHeight, docWidth = 1280, scrollY = 0, viewport = { width: 1280, height: 720 } }) {
  const calls = { screenshot: [], setViewportSize: [] };
  return {
    calls,
    viewportSize: () => viewport,
    setViewportSize: async (size) => { calls.setViewportSize.push(size); },
    evaluate: async (fn) => {
      vi.stubGlobal('document', { body: { scrollHeight: bodyHeight, scrollWidth: 0 }, documentElement: { scrollHeight: docHeight, scrollWidth: docWidth } });
      vi.stubGlobal('scrollY', scrollY);
      try {
        return fn();
      } finally {
        vi.unstubAllGlobals();
      }
    },
    screenshot: async (options) => { calls.screenshot.push(options); return PNG; },
  };
}

describe('takeCappedScreenshot', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('caps at 8000 px', () => {
    expect(MAX_PAGE_HEIGHT).toBe(8000);
  });

  it('takes a plain full-page screenshot of a page within the cap', async () => {
    const page = fakePage({ bodyHeight: 5000 });
    const result = await takeCappedScreenshot(page);
    expect(result).toEqual({ screenshot: PNG, pageHeight: 5000, capped: false, heightCap: MAX_PAGE_HEIGHT });
    expect(page.calls.screenshot).toEqual([{ fullPage: true, type: 'png', timeout: 90000 }]);
    expect(page.calls.setViewportSize).toEqual([]);
  });

  it('clips a taller page to the top of the document and leaves the viewport alone', async () => {
    const page = fakePage({ bodyHeight: 21860 });
    const result = await takeCappedScreenshot(page);
    expect(result.capped).toBe(true);
    expect(result.pageHeight).toBe(21860);
    expect(page.calls.screenshot).toEqual([
      { fullPage: true, type: 'png', timeout: 90000, clip: { x: 0, y: 0, width: 1280, height: MAX_PAGE_HEIGHT } },
    ]);
    expect(page.calls.setViewportSize).toEqual([]);
  });

  // For a screenshot of the page Playwright lets Chromium draw beyond the window, and
  // Cloudflare's browser crashes at that on some pages (phase 0375).
  it('takes the window when it shows all that the screenshot needs', async () => {
    const whole = fakePage({ bodyHeight: 5000, viewport: { width: 1280, height: 5000 } });
    await takeCappedScreenshot(whole);
    expect(whole.calls.screenshot).toEqual([{ type: 'png', timeout: 90000, clip: { x: 0, y: 0, width: 1280, height: 5000 } }]);

    const top = fakePage({ bodyHeight: 21860, viewport: { width: 1280, height: MAX_PAGE_HEIGHT } });
    await takeCappedScreenshot(top);
    expect(top.calls.screenshot).toEqual([{ type: 'png', timeout: 90000, clip: { x: 0, y: 0, width: 1280, height: MAX_PAGE_HEIGHT } }]);
  });

  it('takes the page when it is wider than the window or scrolled down', async () => {
    const wide = fakePage({ bodyHeight: 5000, docWidth: 1500, viewport: { width: 1280, height: 5000 } });
    await takeCappedScreenshot(wide);
    expect(wide.calls.screenshot).toEqual([{ fullPage: true, type: 'png', timeout: 90000 }]);

    const scrolled = fakePage({ bodyHeight: 21860, scrollY: 300, viewport: { width: 1280, height: MAX_PAGE_HEIGHT } });
    await takeCappedScreenshot(scrolled);
    expect(scrolled.calls.screenshot).toEqual([
      { fullPage: true, type: 'png', timeout: 90000, clip: { x: 0, y: 0, width: 1280, height: MAX_PAGE_HEIGHT } },
    ]);
  });

  // A wider viewport gets a lower cap, so the screenshot holds no more pixels
  // than a 1280-wide one (backlog #66).
  it('clips a 1920-wide page at 5333 px', async () => {
    const page = fakePage({ bodyHeight: 9000, viewport: { width: 1920, height: 1080 } });
    const result = await takeCappedScreenshot(page);
    expect(result.capped).toBe(true);
    expect(result.heightCap).toBe(5333);
    expect(page.calls.screenshot[0].clip).toEqual({ x: 0, y: 0, width: 1920, height: 5333 });
  });

  it('measures the taller of body and root element', async () => {
    const page = fakePage({ bodyHeight: 600, docHeight: 15000 });
    const result = await takeCappedScreenshot(page);
    expect(result.capped).toBe(true);
    expect(result.pageHeight).toBe(15000);
  });

  it('falls back to 1280 px wide when the viewport size is unknown', async () => {
    const page = fakePage({ bodyHeight: 9000, viewport: null });
    await takeCappedScreenshot(page);
    expect(page.calls.screenshot[0].clip.width).toBe(1280);
  });

  it('passes the timeout through', async () => {
    const page = fakePage({ bodyHeight: 100 });
    await takeCappedScreenshot(page, 30000);
    expect(page.calls.screenshot[0].timeout).toBe(30000);
  });

  // Cloudflare's browser answers with 32 MiB at most. webrecorder.net, 5300 px
  // of drawn gradients, is more than that at two pixels per CSS pixel (phase 0308).
  it('takes one pixel per CSS pixel when the screenshot is too large for the connection', async () => {
    const page = fakePage({ bodyHeight: 9000 });
    const { screenshot } = page;
    page.screenshot = async (options) => {
      await screenshot(options);
      if (options.scale !== 'css') throw new Error('page.screenshot: Protocol error (Page.captureScreenshot): CDP message exceeds 32 MiB limit');
      return PNG;
    };
    const result = await takeCappedScreenshot(page);
    expect(result).toEqual({ screenshot: PNG, pageHeight: 9000, capped: true, heightCap: MAX_PAGE_HEIGHT, scale: 'css' });
    expect(page.calls.screenshot).toEqual([
      { fullPage: true, type: 'png', timeout: 90000, clip: { x: 0, y: 0, width: 1280, height: MAX_PAGE_HEIGHT } },
      { fullPage: true, type: 'png', timeout: 90000, clip: { x: 0, y: 0, width: 1280, height: MAX_PAGE_HEIGHT }, scale: 'css' },
    ]);
  });

  it('does not try again after another error', async () => {
    const page = fakePage({ bodyHeight: 100 });
    page.screenshot = async (options) => { page.calls.screenshot.push(options); throw new Error('Unable to capture screenshot'); };
    await expect(takeCappedScreenshot(page)).rejects.toThrow('Unable to capture screenshot');
    expect(page.calls.screenshot).toHaveLength(1);
  });

  // On a page that keeps the browser busy the height measurement, one small
  // call before the screenshot, had no limit of its own (backlog #105).
  it('fails when the page does not answer the height measurement within 30 seconds', async () => {
    vi.useFakeTimers();
    const page = { ...fakePage({ bodyHeight: 100 }), evaluate: () => new Promise(() => {}) };

    const result = takeCappedScreenshot(page).then(() => 'answered', (err) => err.message);
    await vi.advanceTimersByTimeAsync(30000);

    expect(await result).toBe('The page stopped answering before the screenshot');
  });

  it('is still waiting for the height after 29 seconds', async () => {
    vi.useFakeTimers();
    const page = { ...fakePage({ bodyHeight: 100 }), evaluate: () => new Promise(() => {}) };
    let settled = false;

    takeCappedScreenshot(page).then(() => { settled = true; }, () => { settled = true; });
    await vi.advanceTimersByTimeAsync(29000);

    expect(settled).toBe(false);
  });
});

describe('screenshot resolution (phase 0118)', () => {
  it('renders at 2x device scale, so the largest screenshot is 2560 by 16000 pixels', () => {
    expect(DEVICE_SCALE_FACTOR).toBe(2);
    expect(1280 * DEVICE_SCALE_FACTOR).toBe(2560);
    expect(MAX_PAGE_HEIGHT * DEVICE_SCALE_FACTOR).toBe(16000);
  });
});
