// tva
/*
 * capture-notes.js -- what someone has to know about a capture before relying
 * on it, as sentences (phase 0326): how much of the page the screenshot shows,
 * what WRL did with a cookie banner, what covered the page, an error answer.
 * The PDF forms (src/certificate.js) print them. The verification page says the same with
 * its own script (src/verify-page.js, buildResult).
 *
 * Tests: test/certificate.test.js
 */

import { partialBecauseBlank } from './capture-warnings.js';
import { popupText, screenshotBlankText, screenshotFallbackText, screenshotScaleText, scrollBoxText } from './viewport.js';

const PAYWALL_SIGNALS = {
  isAccessibleForFree: 'schema.org isAccessibleForFree false',
  piano: 'a Piano paywall',
  'paywall-element': 'an element named paywall',
};

const px = (n) => `${Number(n).toLocaleString('en-US')} px`;

/**
 * @param {{ render?: object|null, renderQuality?: string|null, captureSettings?: object|null }} capture
 * @returns {string[]}
 */
export function captureNotes(capture) {
  const render = capture.render ?? {};
  if (capture.captureSettings?.method === 'fetch') {
    return [
      `The address answered with a file, not a web page${render.contentType ? ` (${render.contentType})` : ''}. WRL recorded the bytes of the file. There is no screenshot.`,
      ...statusNote(render),
    ];
  }
  return [
    screenshotNote(render),
    screenshotFallbackText(render),
    screenshotBlankText(render),
    scrollBoxText(render),
    screenshotScaleText(render),
    capture.renderQuality === 'partial' && !render.screenshotFallback && !partialBecauseBlank(render) ? partialNote(render) : null,
    consentNote(capture.captureSettings?.consent, render.screenshotFallback === 'earlier'),
    render.overlayCoverage >= 0.3
      ? `Elements fixed to the window, such as a popup, covered ${Math.round(render.overlayCoverage * 100)}% of it when the screenshot was taken. ${popupText(render)}`
      : null,
    render.loginWall === 'dialog'
      ? 'A login dialog was open over the page. WRL does not sign in and did not close it, so the capture shows what a visitor without an account sees first.'
      : null,
    render.loginWall === 'form'
      ? 'The page is a login form. WRL does not sign in, so the capture shows what a visitor without an account sees.'
      : null,
    ...statusNote(render),
    paywallNote(render),
    render.requestsHeldBack > 0
      ? `WRL held back ${Number(render.requestsHeldBack).toLocaleString('en-US')} ${render.requestsHeldBack === 1 ? 'request' : 'requests'} the page started while the screenshot was taken, mostly ads. An ad slot that would only have filled then is empty in the screenshot.`
      : null,
  ].filter(Boolean);
}

function screenshotNote(render) {
  if (render.screenshotClipped) {
    return `The screenshot shows the top ${px(render.screenshotHeight)} of ${render.pageHeight ? `a ${px(render.pageHeight)} page` : 'the page'}. The file also has the HTML of the whole page, with its text.`;
  }
  if (render.screenshotFallback === 'window' || scrollBoxText(render)) return null;
  if (render.screenshotClipped === false && render.pageHeight) {
    return `The screenshot shows the whole height of the page, ${px(render.pageHeight)}.`;
  }
  return 'WRL did not record how much of the page the screenshot shows.';
}

function partialNote(render) {
  if (render.subresourceLimitReached && !render.timedOut) {
    return 'The page made more requests than WRL allows for one capture. WRL blocked the rest, so images or content that load later may be missing.';
  }
  if (render.sizeLimitReached && !render.timedOut) {
    return 'The page loaded more data than WRL allows for one capture. WRL blocked the rest, so images or content that load later may be missing.';
  }
  return 'The page did not finish loading in time. It was captured once its HTML had loaded, so images or content that load later may be missing.';
}

function consentNote(consent, keptEarlier) {
  // The text of a button is the site's, in any language, and the font of the
  // PDF has Latin letters only. The signed file has the text in any case.
  const button = /^[\x20-\x7E\xA0-\xFF]+$/.test(consent?.button ?? '') ? ` with the button "${consent.button}"` : '';
  const how = button || (consent?.cmpDetected ? ` (${consent.cmpDetected})` : '');
  const shown = keptEarlier ? 'The screenshot and the HTML are from before that.' : 'The screenshot shows the page after that.';
  switch (consent?.result) {
    case 'success': return `WRL declined a cookie banner${how}. ${shown}`;
    case 'accepted': return `The cookie banner offered no way to decline, so WRL accepted it${button}. ${shown}`;
    case 'paywall': return `WRL declined cookies${button}, and the site then covered the page with an offer to subscribe.`;
    case 'failed': return 'WRL found a cookie banner and could not close it.';
    default: return null;
  }
}

function statusNote(render) {
  return render.httpStatus >= 400
    ? [`The site answered with HTTP ${render.httpStatus}. The capture shows that answer, which can be an error page or a block page instead of the page itself.`]
    : [];
}

function paywallNote(render) {
  const signals = (Array.isArray(render.paywallSignals) ? render.paywallSignals : []).filter((s) => Object.hasOwn(PAYWALL_SIGNALS, s));
  if (signals.length === 0) return null;
  return `The page showed signs of a paywall: ${signals.map((s) => PAYWALL_SIGNALS[s]).join(', ')}. The capture shows what a visitor without a subscription saw.`;
}
