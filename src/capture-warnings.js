// tva
/*
 * capture-warnings.js -- what is wrong with a capture that is complete, in
 * plain words (phase 0322). A capture is complete when WRL recorded and signed
 * what the site sent, which can be a block page, a login form or a page behind
 * a popup.
 *
 * The one place that turns the stored render data into labels: the API, the
 * dashboard, the shared page, the report, captures.csv and the MCP tools all
 * show what this returns.
 */

import { browserLocationText } from './browser-location.js';
import { screenshotBlankText, scrollBoxText } from './viewport.js';

/**
 * The warnings of a capture, the ones that matter most first.
 *
 * @param {{ renderQuality?: string | null, render?: object | null }} capture  A capture record
 * @returns {{ code: string, label: string, text: string }[]}  A few words for a badge, and a sentence. Empty when all is well.
 */
export function captureWarnings({ renderQuality, render }) {
  const warnings = [];
  const warn = (code, label, text) => warnings.push({ code, label, text });

  if (render?.httpStatus >= 400) {
    warn('http_error', `HTTP ${render.httpStatus}`, `The site answered with HTTP ${render.httpStatus}, so the capture can show an error page or a block page.`);
  }
  if (render?.loginWall === 'dialog') {
    warn('login', 'Login asked for', 'A login dialog was open over the page. WRL does not sign in.');
  } else if (render?.loginWall === 'form') {
    warn('login', 'Login asked for', 'The page is a login form. WRL does not sign in.');
  }
  // The same limit as on the verification page. A login dialog has its warning already.
  if (render?.overlayCoverage >= 0.3 && render.loginWall !== 'dialog') {
    warn('covered', render.overlayCoverage >= 0.9 ? 'Page covered' : 'Page partly covered',
      `A popup or another fixed element covered ${Math.round(render.overlayCoverage * 100)}% of the window in the screenshot.${
        render.popup?.screenshotHeight ? ' WRL then pressed Escape, and another screenshot shows the page without it.' : ''}`);
  }
  const blank = screenshotBlankText(render);
  if (blank) warn('blank_part', 'Blank part', blank);
  if (render?.screenshotClipped) {
    warn('top_only', 'Top of the page only', `The screenshot shows the top ${px(render.screenshotHeight)} of ${
      render.pageHeight ? `a ${px(render.pageHeight)} page` : 'the page'}. The HTML has the whole page.`);
  }
  const box = scrollBoxText(render);
  if (box) warn('inner_scroll', 'Part not shown', box);
  if (renderQuality === 'partial' && !partialBecauseBlank(render)) warn('partial', 'Partial', partialText(render ?? {}));
  return warnings;
}

/** Why a capture is partial, besides a blank part of the screenshot. */
export const PARTIAL_REASONS = ['screenshotFallback', 'timedOut', 'subresourceLimitReached', 'sizeLimitReached'];

/** A blank part of the screenshot is the only reason why the capture is partial, and has its own sentence. wholeTextSql has this too. */
export function partialBecauseBlank(render) {
  return screenshotBlankText(render) !== null && !PARTIAL_REASONS.some((reason) => render[reason]);
}

const px = (height) => `${Number(height).toLocaleString('en-US')} px`;

function partialText({ screenshotFallback, timedOut, subresourceLimitReached, sizeLimitReached }) {
  if (screenshotFallback === 'earlier') return 'The page stopped answering, so the screenshot and the HTML are from the moment before that.';
  if (screenshotFallback === 'window') return 'The browser could not take a screenshot of the whole page, so it shows only the part that was in the window.';
  const why = timedOut ? 'The page did not finish loading in time'
    : subresourceLimitReached ? 'The page made more requests than WRL allows'
    : sizeLimitReached ? 'The page loaded more data than WRL allows'
    : 'The page did not finish loading in time';
  return `${why}, so content that loads late can be missing.`;
}

/**
 * What a list says about a capture besides its address and time: the title of
 * the page and the place, when they are on record, and the warnings.
 *
 * @param {object} capture  A complete capture record
 * @returns {{ title?: string, capturedFrom?: string, warnings: object[] }}
 */
export function captureFacts(capture) {
  const place = browserLocationText(capture.captureSettings?.browserLocation);
  return {
    ...(capture.render?.title ? { title: capture.render.title } : {}),
    ...(place ? { capturedFrom: place } : {}),
    warnings: captureWarnings(capture),
  };
}
