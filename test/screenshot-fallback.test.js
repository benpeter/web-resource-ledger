// tva
/**
 * What WRL does when the browser can't take a screenshot of the whole page
 * (phase 0308): one of the visible window, with a short limit, before the
 * attempt is given up. asahi.com and ynet.co.il failed four times each, after
 * minutes, though the browser could still draw what was in the window.
 */
import { describe, it, expect } from 'vitest';
import { takePageScreenshot, findScrollBox, categorizeError } from '../src/capture.js';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
const NOT_POSSIBLE = 'page.screenshot: Protocol error (Page.captureScreenshot): Unable to capture screenshot';

/** A page 5000 px high; `fail` says which kinds of screenshot fail, and how. `box` is what the page scrolls in, for the height of the window. */
function fakePage(fail = {}, { pageHeight = () => 5000, box = () => null } = {}) {
  const calls = [];
  let size = { width: 1280, height: 720 };
  return {
    calls,
    on: () => {},
    off: () => {},
    viewportSize: () => size,
    setViewportSize: async (next) => { size = next; calls.push(`window ${next.height}`); },
    evaluate: async (question) => {
      if (question === findScrollBox) return box(size.height);
      return question.name === 'pageExtent' ? { scrolled: 0, pageWidth: 1280 } : pageHeight(size.height);
    },
    // Nothing is fixed to the window
    evaluateHandle: async () => ({ evaluate: async () => 0 }),
    screenshot: async (options) => {
      const kind = options.fullPage || size.height > 720 ? 'page' : 'window';
      calls.push(`screenshot of the ${kind}, ${options.timeout} ms`);
      if (fail[kind]) throw new Error(fail[kind]);
      return PNG;
    },
  };
}

describe('takePageScreenshot', () => {
  it('takes the whole page in a window as high as the page, and says how high it was', async () => {
    const page = fakePage();
    const shot = await takePageScreenshot(page);

    expect(shot).toEqual({ screenshot: PNG, pageHeight: 5000, capped: false, heightCap: 8000, windowHeight: 5000, fallback: null });
    expect(page.calls).toEqual(['window 5000', 'screenshot of the page, 90000 ms']);
  });

  it('takes the visible window when the whole page is not possible', async () => {
    const page = fakePage({ page: NOT_POSSIBLE });
    const shot = await takePageScreenshot(page);

    expect(shot).toEqual({ screenshot: PNG, pageHeight: 5000, capped: true, heightCap: 720, windowHeight: 720, fallback: 'window' });
    expect(page.calls).toEqual(['window 5000', 'screenshot of the page, 90000 ms', 'window 720', 'screenshot of the window, 10000 ms']);
  });

  it('fails with the first reason when the window is not possible either', async () => {
    const page = fakePage({ page: NOT_POSSIBLE, window: 'page.screenshot: Timeout 10000ms exceeded.' });

    const error = await takePageScreenshot(page).catch((err) => err);
    expect(error.message).toBe(NOT_POSSIBLE);
    expect(categorizeError(error)).toEqual({ message: 'The browser could not take a screenshot of this page', retryable: true });
  });

  it('leaves a page that is on its way to another document to the caller', async () => {
    const page = fakePage({ page: 'page.evaluate: Execution context was destroyed, most likely because of a navigation' });

    await expect(takePageScreenshot(page)).rejects.toThrow('context was destroyed');
    expect(page.calls).not.toContain('screenshot of the window, 10000 ms');
  });

  it('takes the whole page at one pixel per CSS pixel when asked to', async () => {
    const page = fakePage();
    const { screenshot } = page;
    const scales = [];
    page.screenshot = (options) => { scales.push(options.scale); return screenshot(options); };
    await takePageScreenshot(page);
    await takePageScreenshot(page, { scale: 'css' });

    expect(scales).toEqual([undefined, 'css']);
  });

  it('makes the window and the screenshot only as high as a piece when asked to (phase 0375)', async () => {
    const page = fakePage();
    const { screenshot } = page;
    let clip;
    page.screenshot = (options) => { clip = options.clip; return screenshot(options); };
    const shot = await takePageScreenshot(page, { pieceHeight: 4000 });

    expect(shot).toEqual({ screenshot: PNG, pageHeight: 5000, capped: true, heightCap: 4000, windowHeight: 4000, fallback: null });
    expect(clip).toEqual({ x: 0, y: 0, width: 1280, height: 4000 });
    expect(page.calls).toEqual(['window 4000', 'screenshot of the page, 90000 ms']);
  });

  it('calls ready between the change of the window and the screenshot', async () => {
    const page = fakePage();
    await takePageScreenshot(page, { ready: () => page.calls.push('ready') });

    expect(page.calls).toEqual(['window 5000', 'ready', 'screenshot of the page, 90000 ms']);
  });
});

// Phase 0373: the page is as high as the window and scrolls inside a box
describe('takePageScreenshot of a page that scrolls inside a box', () => {
  const asHighAsTheWindow = (height) => height;

  it('makes the window higher by what the box hides', async () => {
    const page = fakePage({}, { pageHeight: asHighAsTheWindow, box: (height) => ({ shown: height - 108, height: 2575, empty: 0 }) });
    const shot = await takePageScreenshot(page);

    expect(shot).toEqual({ screenshot: PNG, pageHeight: 2683, capped: false, heightCap: 8000, windowHeight: 2683, fallback: null });
    expect(page.calls).toEqual(['window 2683', 'screenshot of the page, 90000 ms']);
  });

  it('makes it higher once more when the box did not get all of that height', async () => {
    // A tenth of the window goes to what is above the box
    const page = fakePage({}, { pageHeight: asHighAsTheWindow, box: (height) => ({ shown: Math.min(Math.round(height * 0.9), 1500), height: 1500, empty: 0 }) });
    const shot = await takePageScreenshot(page);

    expect(shot.scrollBox).toBeUndefined();
    expect(page.calls).toEqual(['window 1572', 'window 1657', 'screenshot of the page, 90000 ms']);
  });

  it('waits for a box that follows the window a moment later (docs.stripe.com)', async () => {
    let looks = 0;
    const page = fakePage({}, { pageHeight: asHighAsTheWindow, box: (height) => ({ shown: height > 720 && looks++ < 2 ? 612 : height - 108, height: 2575, empty: 0 }) });
    const shot = await takePageScreenshot(page);

    expect(shot.scrollBox).toBeUndefined();
    expect(page.calls).toEqual(['window 2683', 'screenshot of the page, 90000 ms']);
  });

  it('does not count more empty space below the end of the page (notion.site)', async () => {
    const page = fakePage({}, { pageHeight: asHighAsTheWindow, box: (height) => ({ shown: height - 44, height: 4000 + height * 0.3, empty: height * 0.3 }) });
    const shot = await takePageScreenshot(page);

    expect(shot.scrollBox).toBeUndefined();
    expect(page.calls).toEqual(['window 4260', 'screenshot of the page, 90000 ms']);
  });

  it('goes back to the usual window when the box does not get higher, and says how much of it shows', async () => {
    const page = fakePage({}, { pageHeight: asHighAsTheWindow, box: () => ({ shown: 612, height: 2575, empty: 0 }) });
    const shot = await takePageScreenshot(page);

    expect(shot).toEqual({ screenshot: PNG, pageHeight: 720, capped: false, heightCap: 8000, windowHeight: 720, fallback: null, scrollBox: { shown: 612, height: 2575 } });
    expect(page.calls).toEqual(['window 2683', 'window 720', 'screenshot of the window, 90000 ms']);
  });

  it('does not keep a higher window for a small box that stays as it is', async () => {
    const page = fakePage({}, { pageHeight: asHighAsTheWindow, box: () => ({ shown: 300, height: 370, empty: 0 }) });
    const shot = await takePageScreenshot(page);

    expect(shot.scrollBox).toBeUndefined();
    expect(page.calls).toEqual(['window 790', 'window 720', 'screenshot of the window, 90000 ms']);
  });

  it('names a box on a page that scrolls itself only when it hides a tenth of the height of the page', async () => {
    const small = fakePage({}, { box: () => ({ shown: 600, height: 1099, empty: 0 }) });
    expect((await takePageScreenshot(small)).scrollBox).toBeUndefined();
    const large = fakePage({}, { box: () => ({ shown: 600, height: 1100, empty: 0 }) });
    expect((await takePageScreenshot(large)).scrollBox).toEqual({ shown: 600, height: 1100 });
    expect(large.calls).toEqual(['window 5000', 'screenshot of the page, 90000 ms']);
  });
});
