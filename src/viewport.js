// tva
/**
 * viewport.js -- the browser viewport a caller may ask for (backlog #66).
 *
 * Captures render at 1280x720 unless POST /v1/captures names another size.
 * The screenshot height cap scales with the width (screenshotHeightCap in
 * capture.js), so a wider viewport doesn't make the screenshot larger.
 */

export const DEFAULT_VIEWPORT = Object.freeze({ width: 1280, height: 720 });
export const VIEWPORT_MIN = 320;
export const VIEWPORT_MAX_WIDTH = 1920;
export const VIEWPORT_MAX_HEIGHT = 1440;

const LIMITS_TEXT = `Field 'viewport' must be { "width", "height" } in whole CSS pixels, width ${VIEWPORT_MIN}-${VIEWPORT_MAX_WIDTH} and height ${VIEWPORT_MIN}-${VIEWPORT_MAX_HEIGHT}`;

/**
 * Validates the optional viewport field of a capture request.
 *
 * @param {unknown} value  body.viewport as sent
 * @returns {{ ok: true, viewport: { width: number, height: number } } | { ok: false, detail: string }}
 */
export function parseViewport(value) {
  if (value === undefined) return { ok: true, viewport: { ...DEFAULT_VIEWPORT } };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, detail: LIMITS_TEXT };
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes('width') || !keys.includes('height')) return { ok: false, detail: LIMITS_TEXT };
  const { width, height } = value;
  if (!Number.isInteger(width) || width < VIEWPORT_MIN || width > VIEWPORT_MAX_WIDTH) return { ok: false, detail: LIMITS_TEXT };
  if (!Number.isInteger(height) || height < VIEWPORT_MIN || height > VIEWPORT_MAX_HEIGHT) return { ok: false, detail: LIMITS_TEXT };
  return { ok: true, viewport: { width, height } };
}

/**
 * The viewport as a line of text ("390 x 844 CSS pixels"), or null for
 * anything that isn't two whole numbers: a capture made before backlog #66
 * records none.
 *
 * @param {unknown} viewport  captureSettings.viewport
 * @returns {string|null}
 */
export function viewportText(viewport) {
  if (!viewport || !Number.isInteger(viewport.width) || !Number.isInteger(viewport.height)) return null;
  return `${viewport.width} x ${viewport.height} CSS pixels`;
}

/**
 * Why the screenshot is not the last one of the whole page (phase 0308), or
 * null when it is.
 *
 * @param {{ screenshotFallback?: string }|null|undefined} render
 * @returns {string|null}
 */
export function screenshotFallbackText(render) {
  if (render?.screenshotFallback === 'window') {
    return 'The browser could not take a screenshot of the whole page; this one shows only the part that was in the window.';
  }
  if (render?.screenshotFallback === 'earlier') {
    return 'The page stopped answering before the last screenshot; the screenshot and the HTML are from the moment before the cookie banner was answered or the page changed.';
  }
  return null;
}

/**
 * The further screenshots of a page that is longer than one (phase 0330), from the top
 * of the page down: the artifact name and storage key of each, and the part of the page
 * it shows in CSS pixels. Each begins where the one before ends.
 *
 * @param {{ artifacts?: object|null, render?: { moreScreenshots?: Array<{ from: number, to: number }> }|null }} record
 * @returns {Array<{ name: string, key: string, from: number, to: number }>}
 */
export function moreScreenshots({ artifacts, render }) {
  return (render?.moreScreenshots ?? []).map(({ from, to }, i) => (
    { name: `screenshot-${i + 2}`, key: artifacts?.[`screenshot${i + 2}`], from, to }
  ));
}

/**
 * What WRL did about a popup over the page (phase 0331): the sentence after
 * "Elements fixed to the window, such as a popup, covered 58% of it."
 *
 * @param {{ popup?: { pressed: string, closed: boolean, screenshotHeight?: number } }} render
 * @returns {string}
 */
export function popupText({ popup }) {
  if (!popup) return 'WRL did not close them.';
  if (!popup.closed) return 'WRL then pressed Escape, which did not close them.';
  return popup.screenshotHeight
    ? 'WRL then pressed Escape, and another screenshot shows the page without them.'
    : 'WRL then pressed Escape, which closed them, but has no screenshot of that.';
}

/**
 * That the screenshot has half the usual resolution (phase 0375), or null.
 *
 * @param {{ screenshotScale?: number }|null|undefined} render
 * @returns {string|null}
 */
export function screenshotScaleText(render) {
  if (render?.screenshotScale !== 1) return null;
  return 'The screenshot has one pixel per CSS pixel instead of two. WRL takes it like that when the larger one is too much for its browser, and when it tries a page again.';
}

/**
 * Where the screenshot shows nothing though the page has text (phase 0329), or null.
 *
 * @param {{ screenshotBlank?: Array<{ from: number, to: number }> }|null|undefined} render
 * @returns {string|null}
 */
export function screenshotBlankText(render) {
  if (!Array.isArray(render?.screenshotBlank)) return null;
  const parts = render.screenshotBlank
    .filter(({ from, to }) => Number.isInteger(from) && Number.isInteger(to))
    .map(({ from, to }) => `from ${from.toLocaleString('en-US')} to ${to.toLocaleString('en-US')} px`);
  if (parts.length === 0) return null;
  return `The screenshot is blank ${parts.join(' and ')}, although the page has text there. The HTML has that text.`;
}

/**
 * How much of a box that scrolls the screenshot shows (phase 0373), or null.
 *
 * @param {{ scrollBox?: { shown: number, height: number } }|null|undefined} render
 * @returns {string|null}
 */
export function scrollBoxText(render) {
  const { shown, height } = render?.scrollBox ?? {};
  if (!Number.isInteger(shown) || !Number.isInteger(height)) return null;
  return `The page has a box that scrolls, and the screenshot shows ${shown.toLocaleString('en-US')} of the ${
    height.toLocaleString('en-US')} px in it. The HTML has the rest if the page had loaded it.`;
}
