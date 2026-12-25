// tva
import { citation } from './citation.js';
import { DESIGN_SYSTEM_CSS } from './design-system.js';
import { FAVICON_SVG } from './favicon.js';
import { CAPTURED_TEXT_CSS, CAPTURED_TEXT_JS } from './captured-text.js';
import { PAGE_LOAD_ROWS_JS } from './page-load.js';

export function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

const CARD_IMAGE = 'https://webresourceledger.com/assets/og-image.png';
const CARD_URL_MAX = 80;

/**
 * Open Graph and Twitter tags, so a verification link pasted into a chat or a
 * post shows what it verifies. The image is the Web Resource Ledger card, not
 * the capture's screenshot: that is someone else's page.
 *
 * @param {string} safeId
 * @param {string} safeOrigin
 * @param {{ url: string, completedAt: string, verified: boolean }} card
 */
function previewCardTags(safeId, safeOrigin, card) {
  const u = new URL(card.url);
  let shown = u.host + (u.pathname === '/' ? '' : u.pathname) + u.search;
  if (shown.length > CARD_URL_MAX) shown = shown.slice(0, CARD_URL_MAX - 1) + '…';
  const when = `${String(card.completedAt).slice(0, 10)} ${String(card.completedAt).slice(11, 16)} UTC`;
  const title = escapeHtml(card.verified ? `Verified capture of ${shown}` : `Capture of ${shown} did not pass verification`);
  const description = escapeHtml(card.verified
    ? `Captured ${when} and signed by Web Resource Ledger. Open the link to see the checks and the screenshot.`
    : 'Web Resource Ledger could not verify this capture. Open the link to see which checks failed.');
  return `<meta name="description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Web Resource Ledger">
<meta property="og:url" content="${safeOrigin}/v1/verify/${safeId}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${CARD_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Web Resource Ledger: Web evidence you can prove.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${CARD_IMAGE}">
`;
}

const DOCS = 'https://docs.webresourceledger.com';
const ICON_VERIFIED = '<svg class="status-icon verified" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M2.25 12c0-5.385 4.365-9.75 9.75-9.75s9.75 4.365 9.75 9.75-4.365 9.75-9.75 9.75S2.25 17.385 2.25 12zm13.36-1.814a.75.75 0 10-1.22-.872l-3.236 4.53L9.53 12.22a.75.75 0 00-1.06 1.06l2.25 2.25a.75.75 0 001.14-.094l3.75-5.25z" clip-rule="evenodd"/></svg>';
const ICON_FAILED = '<svg class="status-icon unverified" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25zm-1.72 6.97a.75.75 0 10-1.06 1.06L10.94 12l-1.72 1.72a.75.75 0 101.06 1.06L12 13.06l1.72 1.72a.75.75 0 101.06-1.06L13.06 12l1.72-1.72a.75.75 0 10-1.06-1.06L12 10.94l-1.72-1.72z" clip-rule="evenodd"/></svg>';

/** "23 October 2026, 07:57 UTC" */
function utcText(iso) {
  const day = new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return `${day}, ${new Date(iso).toISOString().slice(11, 16)} UTC`;
}

/**
 * The first lines of the page (phase 0344): what the check shows, what the
 * record can't show, and what to keep. Made here, so they are there without a
 * script. They have to be true for a page that answered 404, too.
 *
 * @param {string} safeId
 * @param {{ verified: boolean, since: string, timeConfirmed: boolean, httpStatus?: number }} card
 */
function statusSection(safeId, { verified, since, timeConfirmed, httpStatus }) {
  const operator = '<p>Web Resource Ledger (WRL) is run by Gerhard Benjamin Peter, Marburg, Germany.</p>';
  const banner = `<div class="status-banner ${verified ? 'verified' : 'unverified'}">${verified ? ICON_VERIFIED : ICON_FAILED}<p class="status-heading">`;
  if (!verified) {
    return `${banner}Verification Failed</p></div>
      <section class="about" aria-label="What this means">
        <p>This record did not pass every check below, so don't rely on it.</p>
        ${operator}
      </section>`;
  }
  return `${banner}Verified: unchanged since ${escapeHtml(utcText(since))}</p></div>
      <section class="about" aria-label="What this shows">
        ${Number.isInteger(httpStatus) && httpStatus >= 400
    ? `<p><strong>The site answered with an error (HTTP ${httpStatus}).</strong> The record shows that answer, which can be an error page or a block page instead of the page itself.</p>`
    : ''}<p>WRL opened the address below, recorded what it received, and signed the record. Nothing in it has changed since.${timeConfirmed ? '' : " The time is from WRL's own clock. No independent authority confirmed it."}</p>
        <p>It doesn't show who runs the site, whether the page is true, or that other visitors saw the same. The person who ordered the record chose the address and the time. <a href="${DOCS}/what-a-record-cant-show/">What a record can't show, and how to back it up</a></p>
        <p><strong>Save the file.</strong> Records can be deleted, and then this page is gone. <a href="/v1/captures/${safeId}/artifacts/wacz">Download the file (WACZ)</a>. You can <a href="${DOCS}/verification/#check-without-wrl">check it yourself, without WRL</a>.</p>
        ${operator}
      </section>`;
}

/**
 * This page checks the copy WRL stores. Somebody who got a file from another
 * person can compare it here: the browser works out its hash. Without a script
 * the hash and the commands are enough.
 *
 * @param {string} fileHash  "sha256:<hex>" of the WACZ file
 */
function fileCheckSection(fileHash) {
  return `<details class="file-check">
      <summary>Check the file you were given</summary>
      <p>This page checks the copy that WRL stores. If somebody gave you a WACZ file, compare it with that copy. This doesn't work for a screenshot or a PDF.</p>
      <div id="file-check" data-sha256="${escapeHtml(fileHash.slice('sha256:'.length))}" hidden>
        <label for="file-check-input">The WACZ file you were given</label>
        <input type="file" id="file-check-input">
        <p>Your browser works out the hash of the file. Nothing is uploaded.</p>
        <p id="file-check-says" role="status"></p>
      </div>
      <p>The SHA-256 of the file WRL made:</p>
      <p><code>${escapeHtml(fileHash.slice('sha256:'.length))}</code></p>
      <p>To work out the SHA-256 of your file yourself, on a Mac or Linux:</p>
      <p><code>shasum -a 256 capture.wacz</code></p>
      <p>On Windows:</p>
      <p><code>certutil -hashfile capture.wacz SHA256</code></p>
    </details>`;
}

/**
 * The record as a citation (phase 0370): the text to copy, and files for programs
 * that keep sources. Made here, so it is there without a script.
 *
 * @param {string} captureId
 * @param {string} origin
 * @param {{ url: string, title?: string, completedAt: string, fileHash: string }} card
 */
function citeSection(captureId, origin, { url, title, completedAt, fileHash }) {
  const { text, bibtex, ris } = citation({ id: captureId, title, url, completedAt, fileHash, link: `${origin}/v1/verify/${captureId}` });
  const file = (label, type, name, data) => `<a class="btn btn--ghost" href="data:${type};charset=utf-8,${encodeURIComponent(data)}" download="${name}">${label}</a>`;
  return `<details class="cite">
      <summary>Cite</summary>
      <p id="cite-text">${escapeHtml(text)}</p>
      <button type="button" class="btn btn--ghost" id="cite-copy" hidden>Copy</button>
      ${file('Download BibTeX', 'application/x-bibtex', `${captureId}.bib`, bibtex)}
      ${file('Download RIS', 'application/x-research-info-systems', `${captureId}.ris`, ris)}
    </details>`;
}

/**
 * Whether a quote is in the captured page (phase 0336), made here and not by the
 * script, so it is on the page without one.
 *
 * @param {{ text: string, found: boolean|null, before?: string, match?: string, after?: string }} quote
 * @param {boolean} verified
 */
function quoteSection(quote, verified) {
  const { text, found, before, match, after } = quote;
  const says = found === null ? 'This capture is a file, so there is no page text to compare.'
    : found ? 'This text is in the captured page.' : 'This text was not found in the captured page.';
  return `<section class="quote" aria-labelledby="quote-heading">
      <h2 id="quote-heading">Quote</h2>
      <p class="quote-says quote-says--${{ true: 'found', false: 'missing' }[found] ?? 'none'}">${says}</p>
      ${found
    ? `<blockquote dir="auto">${escapeHtml(before)}<mark>${escapeHtml(match)}</mark>${escapeHtml(after)}</blockquote>`
    : `<p class="quote-note">The text in this link:</p>
      <blockquote dir="auto">${escapeHtml(text)}</blockquote>`}
      ${found === null ? '' : `<p class="quote-note">WRL compared it with the text of the page, without regard to white space, line breaks and quotation marks.${found ? '' : ' Words in pictures are not part of that text.'}</p>`}
      ${verified ? '' : '<p class="quote-note">This capture did not pass the checks below, so don\'t rely on its text.</p>'}
      ${found ? '<button type="button" class="btn btn--ghost" id="quote-copy" hidden>Copy link with quote</button>' : ''}
    </section>`;
}

/**
 * @param {string} captureId
 * @param {string} origin
 * @param {string} cacheControl
 * @param {{ url: string, title?: string, completedAt: string, verified: boolean, since: string, timeConfirmed: boolean, httpStatus?: number, fileHash?: string|null, keyId?: string }} [card]
 *   what the preview card and the first lines say; `since` is the time that `timeConfirmed` says an authority confirmed
 * @param {object} [quote] whether a quote is in the page, see quoteSection
 */
export function htmlVerifyResponse(captureId, origin, cacheControl, card, quote) {
  const safeId = escapeHtml(captureId);
  const safeOrigin = escapeHtml(origin);
  const keyId = /^[0-9a-f]{8}$/.test(card?.keyId) ? card.keyId : null;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Verification: ${safeId} - Web Resource Ledger</title>
${card ? previewCardTags(safeId, safeOrigin, card) : ''}<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}">
<style>
${DESIGN_SYSTEM_CSS}
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

body {
  font-family: var(--font-sans);
  font-size: var(--text-md);
  line-height: var(--leading-normal);
  color: var(--color-text);
  background: var(--color-bg);
  padding: var(--space-6) var(--space-4);
}

.page-wrap {
  max-width: 640px;
  margin: 0 auto;
}

header {
  margin-bottom: var(--space-8);
}

.wordmark {
  font-size: var(--text-md);
  font-weight: var(--weight-medium);
  color: var(--color-primary);
  letter-spacing: 0.01em;
}

main { background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-lg); overflow: hidden; }

/* Loading state */
.loading-state {
  padding: var(--space-12) var(--space-8);
  text-align: center;
}

.spinner {
  width: 32px;
  height: 32px;
  border: 3px solid var(--color-border);
  border-top-color: var(--color-text-muted);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
  margin: 0 auto var(--space-4);
}

@keyframes spin { to { transform: rotate(360deg); } }

@media (prefers-reduced-motion: reduce) {
  .spinner {
    animation: none;
    border: none;
    width: auto;
    height: auto;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .spinner::before { content: "Loading..."; }
}

.loading-text { color: var(--color-text-muted); font-size: var(--text-sm); }

/* Result sections */
.result-content { display: none; }
.result-content.visible { display: block; }

/* Status banner */
.status-banner {
  padding: var(--space-6) var(--space-8);
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.status-banner.verified { background: var(--color-success-bg); }
.status-banner.unverified { background: var(--color-error-bg); }

.status-icon { flex-shrink: 0; width: 28px; height: 28px; }
.status-icon.verified { color: var(--color-success); }
.status-icon.unverified { color: var(--color-error); }

.status-heading {
  font-size: var(--text-xl);
  font-weight: var(--weight-bold);
  line-height: var(--leading-tight);
}

.status-banner.verified .status-heading { color: var(--color-success-text); }
.status-banner.unverified .status-heading { color: var(--color-error-text); }

/* Sections */
section { padding: var(--space-6) var(--space-8); border-top: 1px solid var(--color-border-subtle); }

h2 {
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--color-text-muted);
  margin-bottom: var(--space-3);
}

/* Capture metadata */
.meta-url {
  font-size: var(--text-base);
  word-break: break-all;
  margin-bottom: var(--space-2);
}

.meta-url a { color: var(--color-text); }
.meta-url a:focus-visible { outline: 2px solid var(--color-text); outline-offset: 2px; border-radius: var(--radius-sm); }

.meta-time { font-size: var(--text-base); color: var(--color-text-muted); }

/* Checks */
.checks-list { list-style: none; }

.check-row {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-3) 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.check-row:last-child { border-bottom: none; }

.check-icon { flex-shrink: 0; width: 20px; height: 20px; margin-top: 2px; }
.check-icon.pass { color: var(--color-success); }
.check-icon.fail { color: var(--color-error); }
.check-icon.skip { color: var(--color-text-muted); }

.check-body { flex: 1; min-width: 0; }

.check-label { font-weight: var(--weight-medium); font-size: var(--text-sm); }
.check-desc { font-size: var(--text-sm); color: var(--color-text-muted); margin-top: var(--space-1); }
.check-detail { font-size: var(--text-sm); color: var(--color-text-muted); margin-top: var(--space-1); font-style: italic; }

/* Screenshot */
.screenshot-img {
  display: block;
  max-width: 100%;
  height: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

.screenshot-error { font-size: var(--text-base); color: var(--color-text-muted); font-style: italic; }

.screenshot-caption {
  font-size: var(--text-base);
  color: var(--color-text-muted);
  margin-top: var(--space-2);
}

.screenshot-section details {
  margin-top: var(--space-4);
}

/* Crypto details */
details { padding: var(--space-6) var(--space-8); border-top: 1px solid var(--color-border-subtle); }

summary {
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  color: var(--color-primary);
  cursor: pointer;
  user-select: none;
  padding: var(--space-1) 0;
}

summary:focus-visible { outline: 2px solid var(--color-text); outline-offset: 2px; border-radius: var(--radius-sm); }

.crypto-grid { margin-top: var(--space-4); }

.crypto-row { margin-bottom: var(--space-3); }
.crypto-label { font-size: var(--text-xs); font-weight: var(--weight-medium); color: var(--color-text-muted); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: var(--space-1); }
.crypto-value {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  word-break: break-all;
  color: var(--color-text);
}
.crypto-value--text { font-family: inherit; word-break: normal; overflow-wrap: anywhere; }

/* Verify independently */
.cli-block {
  position: relative;
  margin-top: var(--space-4);
  background: var(--color-surface-muted);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-3) var(--space-8) var(--space-3) var(--space-3);
}

.cli-block code {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  color: var(--color-text);
  word-break: break-all;
  white-space: pre-wrap;
}

.cli-desc {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  margin-top: var(--space-3);
  line-height: var(--leading-normal);
}

.cli-copy-btn {
  position: absolute;
  top: var(--space-2);
  right: var(--space-2);
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
}

.cli-copy-btn:hover { background: rgba(0,0,0,0.06); }
.cli-copy-btn:focus-visible { outline: 2px solid var(--color-text); outline-offset: 2px; border-radius: var(--radius-sm); }
.cli-copy-btn.copied { color: var(--color-success); }

/* Quote (phase 0336) */
.quote { border-top: none; border-bottom: 1px solid var(--color-border-subtle); }
.quote-says { font-size: var(--text-lg); font-weight: var(--weight-bold); }
.quote-says--found { color: var(--color-success-text); }
.quote-says--missing { color: var(--color-error-text); }
.quote blockquote { margin: var(--space-3) 0; padding-left: var(--space-4); border-left: 3px solid var(--color-border); overflow-wrap: anywhere; }
.quote mark { background: var(--color-success-bg); color: inherit; font-weight: var(--weight-medium); }
.quote-note { font-size: var(--text-sm); color: var(--color-text-muted); margin-top: var(--space-2); }
.quote .btn, .quote-form .btn, .cite .btn { margin-top: var(--space-3); }
.quote .btn[hidden], .cite .btn[hidden] { display: none; }
noscript { overflow-wrap: anywhere; }
#cite-text { margin-top: var(--space-3); font-size: var(--text-base); overflow-wrap: anywhere; }
.quote-form label { display: block; margin: var(--space-3) 0 var(--space-1); font-size: var(--text-sm); }
.quote-form textarea { width: 100%; min-height: 5rem; padding: var(--space-2); font: inherit; color: var(--color-text); background: var(--color-surface); border: 1px solid var(--color-border-strong, var(--color-text-muted)); border-radius: var(--radius-md); }
.quote-form textarea:focus-visible, .quote-form .btn:focus-visible, .quote .btn:focus-visible, .cite .btn:focus-visible { outline: 2px solid var(--color-text); outline-offset: 2px; }
${CAPTURED_TEXT_CSS}
/* What the check shows, and a file somebody was given (phase 0344) */
.about p + p, .file-check p, .file-check label { margin-top: var(--space-3); }
.about a, .file-check a { color: var(--color-text); }
.about a:focus-visible, .file-check input:focus-visible { outline: 2px solid var(--color-text); outline-offset: 2px; border-radius: var(--radius-sm); }
.file-check p, .file-check label { font-size: var(--text-base); }
.file-check label { display: block; font-weight: var(--weight-medium); }
.file-check input { display: block; max-width: 100%; margin-top: var(--space-2); font: inherit; }
.file-check code { font-family: var(--font-mono); font-size: var(--text-sm); overflow-wrap: anywhere; }
#file-check-says:empty { display: none; }
#file-check-says { font-weight: var(--weight-bold); overflow-wrap: anywhere; }
#file-check-says.same { color: var(--color-success-text); }
#file-check-says.other { color: var(--color-error-text); }

/* Error state */
.error-state { padding: var(--space-6) var(--space-8); }
.error-msg { font-size: var(--text-base); color: var(--color-error-text); margin-bottom: var(--space-3); }
.error-link { font-size: var(--text-base); }
.error-link a { color: var(--color-text); }
.error-link a:focus-visible { outline: 2px solid var(--color-text); outline-offset: 2px; border-radius: var(--radius-sm); }
.crypto-value a:focus-visible { outline: 2px solid var(--color-text); outline-offset: 2px; border-radius: var(--radius-sm); }

/* Footer */
footer {
  margin-top: var(--space-6);
  text-align: center;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

footer a { color: var(--color-text); text-decoration: none; }
footer a:hover { text-decoration: underline; }
footer a:focus-visible { outline: 2px solid var(--color-text); outline-offset: 2px; border-radius: var(--radius-sm); }

@media (max-width: 640px) {
  body { padding: var(--space-4) var(--space-3); }
  .status-banner, section, details { padding-left: var(--space-5); padding-right: var(--space-5); }
}
</style>
</head>
<body>
<div class="page-wrap">
  <header>
    <span class="wordmark">Web Resource Ledger</span>
  </header>

  <main>
    <h1 class="sr-only">Capture Verification</h1>
    ${quote ? quoteSection(quote, card.verified) : ''}
    ${card ? `<div id="status">${statusSection(safeId, card)}</div>` : ''}
    <div id="loading" class="loading-state" role="status" aria-label="Loading verification result">
      <div class="spinner" aria-hidden="true"></div>
      <p class="loading-text">Loading verification result&hellip;</p>
    </div>

    <div id="result" class="result-content" aria-live="polite"></div>

    <section id="captured-text" aria-labelledby="captured-text-heading" hidden>
      <h2 id="captured-text-heading">Text of this page</h2>
    </section>

    <details class="quote-form">
      <summary>Check a quote</summary>
      <form method="get" action="/v1/verify/${safeId}">
        <label for="quote-field">Text you want to cite, up to 1,000 characters</label>
        <textarea id="quote-field" name="quote" maxlength="1000" required>${quote ? escapeHtml(quote.text) : ''}</textarea>
        <button type="submit" class="btn btn--ghost">Check</button>
      </form>
    </details>
    ${card?.verified && card.fileHash ? `${citeSection(captureId, origin, card)}
    ${fileCheckSection(card.fileHash)}` : ''}

    <noscript>
      <style>#loading { display: none; }</style>
      <section>
        <p>This page requires JavaScript to display the full verification result.
        You can access the raw verification data at the link below.</p>
        <p style="margin-top:0.75rem">
          ${card ? `Address: ${escapeHtml(card.url)}<br>
          ` : ''}Capture ID: <code>${safeId}</code><br>
          <a href="${safeOrigin}/v1/verify/${safeId}">
            ${safeOrigin}/v1/verify/${safeId}
          </a>
        </p>
      </section>
    </noscript>
  </main>

  <footer>Web Resource Ledger · <a href="https://webresourceledger.com/terms" target="_blank" rel="noopener">Terms</a> · <a href="https://webresourceledger.com/content-policy#abuse-reporting" target="_blank" rel="noopener">Report Abuse</a></footer>
</div>

<script>
(function () {
  'use strict';

  var captureId = ${JSON.stringify(captureId)};
  var origin    = ${JSON.stringify(origin)};
  var keyId     = ${JSON.stringify(keyId)};
  var STATUS_FAILED = ${JSON.stringify(statusSection(safeId, { verified: false }))};

  // SVG icons (inline, aria-hidden)
  var SVG_CHECK = '<svg class="check-icon pass" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd"/></svg>';
  var SVG_X     = '<svg class="check-icon fail" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clip-rule="evenodd"/></svg>';
  var SVG_DASH  = '<svg class="check-icon skip" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M3 10a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1z" clip-rule="evenodd"/></svg>';
  var SVG_CLIPBOARD = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 010 1.5h-1.5a.25.25 0 00-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 00.25-.25v-1.5a.75.75 0 011.5 0v1.5A1.75 1.75 0 019.25 16h-7.5A1.75 1.75 0 010 14.25z"/><path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0114.25 11h-7.5A1.75 1.75 0 015 9.25zm1.75-.25a.25.25 0 00-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 00.25-.25v-7.5a.25.25 0 00-.25-.25z"/></svg>';
  var SVG_CHECK_SM = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M13.78 4.22a.75.75 0 010 1.06l-7.25 7.25a.75.75 0 01-1.06 0L2.22 9.28a.75.75 0 011.06-1.06L6 10.94l6.72-6.72a.75.75 0 011.06 0z" clip-rule="evenodd"/></svg>';

  var CHECK_LABELS = {
    artifactHashes:     'File integrity',
    bundleHash:         'Bundle integrity',
    signature:          'Digital signature',
    timeVerification:   'Time verification',
    consentHandling:    'Cookie consent handled',
    renderQuality:      'Page load',
    pageStatus:         'Site answer',
    paywall:            'Paywall',
    loginWall:          'Login',
  };

  var CHECK_DESCS = {
    artifactHashes:     'Confirms individual captured files have not been modified.',
    bundleHash:         'Confirms the manifest, the list of the captured files with their hashes, has not been altered.',
    signature:          'Confirms the bundle was signed by the capture service.',
    timeVerification:   'Verification of the time of capture by an independent authority.',
    consentHandling:    'The capture dismissed a cookie consent banner to reveal the page content.',
    renderQuality:      'The page did not finish loading in time. It was captured once its HTML had loaded, so images or content that load later may be missing.',
  };

  // How WRL declined a consent wall autoconsent has no rule for (backlog #104, #47)
  function wallButtonText(consent) {
    if (!consent || consent.library !== 'wrl-consent-wall' || !consent.button) return null;
    if (consent.route === 'settings') {
      return 'Declined in the settings of the banner, with every choice unticked ("' + consent.button + '")';
    }
    return 'Declined with "' + consent.button + '"';
  }

  // Canonical source: packages/verify/lib/format.js -- keep in sync
  function mergeTimestampChecks(checks, signing) {
    var ts  = null;
    var qts = null;
    for (var i = 0; i < checks.length; i++) {
      if (checks[i].name === 'timestamp') ts = checks[i];
      if (checks[i].name === 'qualifiedTimestamp') qts = checks[i];
    }
    if (!ts && !qts) return checks;

    var mergedStatus = 'skip';
    var mergedDetail;
    if ((ts && ts.status === 'fail') || (qts && qts.status === 'fail')) {
      mergedStatus = 'fail';
      mergedDetail = (ts && ts.status === 'fail') ? ts.detail : qts.detail;
    } else if ((ts && ts.status === 'pass') || (qts && qts.status === 'pass')) {
      mergedStatus = 'pass';
    }

    var mergedDesc;
    if (mergedStatus === 'fail') {
      mergedDesc = 'Timestamp verification failed.';
    } else if (qts && qts.status === 'pass' && ts && ts.status === 'pass') {
      mergedDesc = 'Two independent authorities recorded the time of capture. One is on the EU Trusted List, and its timestamp is a qualified electronic one (eIDAS Article 41).';
    } else if (qts && qts.status === 'pass') {
      mergedDesc = 'Qualified electronic timestamp from an EU Trusted List TSA (eIDAS Article 41).';
    } else if (!qts && ts && ts.status === 'pass') {
      mergedDesc = 'An independent timestamp authority recorded the time of capture (RFC 3161).';
    } else {
      mergedDesc = 'No independent timestamp was obtained. Time is based on the capture service clock.';
    }

    // Who and when, set below as text (phase 0341)
    var lines = [];
    if (signing.timestamp) lines.push('time-standard');
    if (signing.qualifiedTimestamp) lines.push('time-qualified');
    var merged = { name: 'timeVerification', status: mergedStatus, desc: mergedDesc, lines: lines };
    if (mergedDetail !== undefined) merged.detail = mergedDetail;

    var removed = { timestamp: true, qualifiedTimestamp: true };
    var result = [];
    var inserted = false;
    for (var j = 0; j < checks.length; j++) {
      if (removed[checks[j].name]) {
        if (!inserted) { result.push(merged); inserted = true; }
      } else {
        result.push(checks[j]);
      }
    }
    return result;
  }

  ${PAGE_LOAD_ROWS_JS}
  ${CAPTURED_TEXT_JS}
  function safeUrl(raw) {
    try {
      var u = new URL(raw);
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
    } catch (_) { /* URL constructor throws on invalid input -- intentional: return null */ }
    return null;
  }

  function fmtDate(iso) {
    if (!iso) return '';
    try {
      return new Intl.DateTimeFormat(undefined, {
        year: 'numeric', month: 'long', day: 'numeric',
        hour: '2-digit', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short',
      }).format(new Date(iso));
    } catch (_) {
      return iso;
    }
  }

  // What the server checked. All other rows say something about the captured page.
  var REAL_CHECKS = ['artifactHashes', 'bundleHash', 'signature', 'timeVerification'];

  function renderChecks(checks) {
    if (!Array.isArray(checks)) return '';
    return checks.map(function (c) {
      var icon = c.status === 'pass' ? SVG_CHECK : (c.status === 'fail' ? SVG_X : SVG_DASH);
      var label = CHECK_LABELS[c.name] || c.name;
      var desc  = c.desc || CHECK_DESCS[c.name] || '';
      var word  = c.status === 'skip' && REAL_CHECKS.indexOf(c.name) < 0 ? 'note' : c.status;
      var srText = '<span class="sr-only">' + word + ':</span>';
      return '<li class="check-row">' + icon + srText +
        '<div class="check-body">' +
          '<div class="check-label" data-check-label="' + c.name + '">' + label + '</div>' +
          '<div class="check-desc">' + desc + '</div>' +
          (c.lines || []).map(function (id) { return '<div class="check-desc" id="' + id + '"></div>'; }).join('') +
          (c.detail ? '<div class="check-detail" data-check-detail="' + c.name + '"></div>' : '') +
        '</div></li>';
    }).join('');
  }

  function buildResult(verifyData, retrievalData) {
    var verified = verifyData.verified;
    var capture  = verifyData.capture || {};
    var signing  = verifyData.signing || {};
    var checks   = (verifyData.checks || []).slice();

    var capturedUrl = capture.url || (retrievalData ? (retrievalData.url || null) : null);
    var screenshotUrl = retrievalData
      ? (retrievalData.artifacts && retrievalData.artifacts.screenshot ? retrievalData.artifacts.screenshot : null)
      : null;
    var screenshotBeforeUrl = retrievalData
      ? (retrievalData.artifacts && retrievalData.artifacts.screenshotBefore
         ? retrievalData.artifacts.screenshotBefore : null)
      : null;
    // A screenshot stops at a fixed height; say so when the page was taller
    var render = retrievalData && retrievalData.render;
    var clipNote = render && render.screenshotClipped
      ? 'Shows the top ' + Number(render.screenshotHeight).toLocaleString('en-US') + ' px of ' +
        (render.pageHeight ? 'a ' + Number(render.pageHeight).toLocaleString('en-US') + ' px page' : 'the page') +
        '. The HTML in the bundle has the whole page.'
      : null;
    // Where the screenshot shows nothing though the page has text (phase 0329), whole numbers only
    var blankParts = (render && Array.isArray(render.screenshotBlank) ? render.screenshotBlank : [])
      .filter(function(b) { return b && Number.isInteger(b.from) && Number.isInteger(b.to); })
      .map(function(b) { return 'from ' + b.from.toLocaleString('en-US') + ' to ' + b.to.toLocaleString('en-US') + ' px'; });
    var blankNote = blankParts.length > 0
      ? 'The screenshot is blank ' + blankParts.join(' and ') + ', although the page has text there. The HTML has that text.'
      : null;
    // How much of a box that scrolls shows (phase 0373, scrollBoxText in viewport.js)
    var box = render && render.scrollBox;
    var boxNote = box && Number.isInteger(box.shown) && Number.isInteger(box.height)
      ? 'The page has a box that scrolls, and the screenshot shows ' + box.shown.toLocaleString('en-US') + ' of the ' +
        box.height.toLocaleString('en-US') + ' px in it. The HTML has the rest if the page had loaded it.'
      : null;
    // Half the usual resolution (phase 0375, screenshotScaleText in viewport.js)
    var scaleNote = render && render.screenshotScale === 1
      ? 'The screenshot has one pixel per CSS pixel instead of two. WRL takes it like that when the larger one is too much for its browser, and when it tries a page again.'
      : null;
    // WRL holds back new requests while it takes the screenshot (backlog #105)
    var heldBack = render ? Number(render.requestsHeldBack) : 0;
    var heldNote = heldBack > 0
      ? 'WRL held back ' + heldBack.toLocaleString('en-US') + (heldBack === 1 ? ' request' : ' requests') +
        ' the page started while the screenshot was taken, mostly ads. An ad slot that would only have filled then is empty here.'
      : null;
    // Popups and other fixed elements over the page (backlog #51), and what WRL
    // pressed (phase 0331, popupText in viewport.js)
    var popup = render && render.popup;
    var popupText = !popup ? 'WRL did not close them.'
      : !popup.closed ? 'WRL then pressed Escape, which did not close them.'
      : popup.screenshotHeight ? 'WRL then pressed Escape, and another screenshot shows the page without them.'
      : 'WRL then pressed Escape, which closed them, but has no screenshot of that.';
    var overlayCoverage = render ? Number(render.overlayCoverage) : 0;
    var overlayNote = overlayCoverage >= 0.3
      ? 'Elements fixed to the window, such as a popup, covered ' + Math.round(overlayCoverage * 100) +
        '% of it when the screenshot was taken. ' + popupText
      : null;
    var PAYWALL_SIGNAL_TEXT = {
      isAccessibleForFree: 'schema.org isAccessibleForFree false',
      piano: 'a Piano paywall',
      'paywall-element': 'an element named paywall',
    };
    var paywallSignals = render && Array.isArray(render.paywallSignals)
      ? render.paywallSignals.filter(function(s) { return Object.prototype.hasOwnProperty.call(PAYWALL_SIGNAL_TEXT, s); })
      : [];

    var captureSettings = verifyData.captureSettings;
    var consentResult = captureSettings && captureSettings.consent
      ? captureSettings.consent.result
      : null;

    // The page stopped answering before the last screenshot, so the one from
    // before the banner was answered stands in for it (phase 0308)
    var keptEarlier = !!(render && render.screenshotFallback === 'earlier');

    // Append consent check if CMP was found
    if (consentResult === 'success' && keptEarlier) {
      checks = checks.concat([{
        name: 'consentHandling',
        status: 'skip',
        desc: 'The capture declined the cookie consent banner. The screenshot and the HTML are from before that.',
        detail: wallButtonText(captureSettings.consent),
      }]);
    } else if (consentResult === 'success') {
      checks = checks.concat([{
        name: 'consentHandling',
        status: 'pass',
        detail: wallButtonText(captureSettings.consent)
          || (captureSettings.consent.cmpDetected ? 'Detected: ' + captureSettings.consent.cmpDetected : null),
      }]);
    } else if (consentResult === 'accepted') {
      // The wall offered no way to decline (backlog #104, #47)
      checks = checks.concat([{
        name: 'consentHandling',
        status: 'skip',
        desc: 'The cookie consent banner offered no way to decline, so the capture accepted it. ' + (keptEarlier
          ? 'The screenshot and the HTML are from before that.'
          : 'The page shows what a visitor who accepts cookies sees.'),
        detail: captureSettings.consent.button ? 'Clicked: "' + captureSettings.consent.button + '"' : null,
      }]);
    } else if (consentResult === 'paywall') {
      // Declined, and the site shows an offer in place of the page (phase 0307)
      checks = checks.concat([{
        name: 'consentHandling',
        status: 'skip',
        desc: 'The capture declined cookies, and the site then covered the page with an offer to subscribe.',
        detail: wallButtonText(captureSettings.consent),
      }]);
    } else if (consentResult === 'failed') {
      checks = checks.concat([{
        name: 'consentHandling',
        status: 'skip',
        detail: 'A consent banner was detected but could not be dismissed.',
      }]);
    }

    // A partial render is signed like a full one; say so next to the checks
    if (capture.renderQuality === 'partial') {
      var bannerAnswered = consentResult === 'success' || consentResult === 'accepted';
      checks = checks.concat([keptEarlier
        ? { name: 'renderQuality', status: 'skip', desc: (bannerAnswered ? 'The page stopped answering after the cookie banner was gone' : 'The page changed and then stopped answering') + ', so the screenshot and the HTML are from the moment before.' }
        : render && render.screenshotFallback === 'window'
        ? { name: 'renderQuality', status: 'skip', desc: 'The browser could not take a screenshot of the whole page, so this one shows only the part that was in the window.' }
        : blankNote && !render.timedOut && !render.subresourceLimitReached && !render.sizeLimitReached
        ? { name: 'renderQuality', status: 'skip', desc: 'Part of the screenshot is blank. The HTML has the whole page.' }
        : render && render.subresourceLimitReached && !render.timedOut
        ? { name: 'renderQuality', status: 'skip', desc: 'The page made more requests than WRL allows for one capture. WRL blocked the rest, so images or content that load later may be missing.' }
        : render && render.sizeLimitReached && !render.timedOut
          ? { name: 'renderQuality', status: 'skip', desc: 'The page loaded more data than WRL allows for one capture. WRL blocked the rest, so images or content that load later may be missing.' }
          : { name: 'renderQuality', status: 'skip' }]);
    }

    // Signs that the page is behind a paywall (backlog #51)
    if (paywallSignals.length > 0) {
      checks = checks.concat([{ name: 'paywall', status: 'skip', desc: 'The page showed signs of a paywall: ' +
        paywallSignals.map(function(s) { return PAYWALL_SIGNAL_TEXT[s]; }).join(', ') +
        '. The capture shows what a visitor without a subscription saw.' }]);
    }

    // The page asks the visitor to log in (phase 0307)
    var LOGIN_WALL_TEXT = {
      dialog: 'A login dialog was open over the page. WRL does not sign in and did not close it, so the capture shows what a visitor without an account sees first.',
      form: 'The page is a login form. WRL does not sign in, so the capture shows what a visitor without an account sees.',
    };
    if (render && Object.prototype.hasOwnProperty.call(LOGIN_WALL_TEXT, render.loginWall)) {
      checks = checks.concat([{ name: 'loginWall', status: 'skip', desc: LOGIN_WALL_TEXT[render.loginWall] }]);
    }

    // The capture shows what the site answered, and that was an error status
    if (render && render.httpStatus >= 400) {
      checks = checks.concat([{ name: 'pageStatus', status: 'skip', desc: 'The site answered with HTTP ' + Number(render.httpStatus) + '. The capture shows that answer, which can be an error page or a block page instead of the page itself.' }]);
    }

    var completedAt = fmtDate(capture.completedAt);

    var html = '';

    // Capture metadata
    if (capturedUrl || completedAt) {
      html += '<section aria-label="Capture metadata"><h2>Capture</h2>';
      if (capturedUrl) {
        html += '<div class="meta-url" id="meta-url-wrap"></div>';
      }
      if (completedAt) {
        html += '<p class="meta-time" id="meta-time"></p>';
      }
      html += '</section>';
    }

    // Merge timestamp checks for display
    checks = mergeTimestampChecks(checks, signing);

    // Verification checks
    html += '<section aria-label="Verification checks"><h2>Checks</h2>' +
      '<ul class="checks-list">' + renderChecks(checks) + '</ul>' +
      '</section>';

    // Screenshot
    if (screenshotUrl) {
      html += '<section aria-label="Screenshot" class="screenshot-section"><h2>Screenshot</h2>' +
        '<div id="screenshot-wrap"></div>' +
        '<p class="screenshot-caption" id="screenshot-caption"></p>' +
        (clipNote ? '<p class="screenshot-caption" id="screenshot-clip-note">' + clipNote + '</p>' : '') +
        (blankNote ? '<p class="screenshot-caption" id="screenshot-blank-note">' + blankNote + '</p>' : '') +
        (boxNote ? '<p class="screenshot-caption" id="screenshot-box-note">' + boxNote + '</p>' : '') +
        (scaleNote ? '<p class="screenshot-caption" id="screenshot-scale-note">' + scaleNote + '</p>' : '') +
        (heldNote ? '<p class="screenshot-caption" id="screenshot-held-note">' + heldNote + '</p>' : '') +
        (overlayNote ? '<p class="screenshot-caption" id="screenshot-overlay-note">' + overlayNote + '</p>' : '') +
        '<div id="screenshot-more-wrap"></div>' +
        '<div id="screenshot-before-wrap"></div>' +
        '</section>';
    }

    // A fetch capture (backlog #58): a file instead of a screenshot. The link
    // and the content type are set below with setAttribute and textContent.
    var resourceUrl = retrievalData && retrievalData.artifacts && retrievalData.artifacts.resource
      ? retrievalData.artifacts.resource : null;
    if (!screenshotUrl && resourceUrl) {
      html += '<section aria-label="Fetched file" class="screenshot-section"><h2>Fetched file</h2>' +
        '<p id="resource-note">This URL answered with a file, not a web page, so WRL recorded and signed the bytes of the file instead of a screenshot.</p>' +
        '<p><a id="resource-link" rel="noopener noreferrer">Download the file</a> <span id="resource-type"></span></p>' +
        '</section>';
    }

    // Capture details (only when captureSettings present). Where the browser
    // went out to the web (backlog #108) goes in as text only after both values
    // check out as a data center code and a country code.
    // Older captures of a page have headers from a request apart from the page
    // load (headersFetchedSeparately in page-response.js, phase 0342).
    var separateHeaders = Boolean(retrievalData && retrievalData.artifacts && retrievalData.artifacts.headers) &&
      !(captureSettings && (captureSettings.method === 'fetch' || captureSettings.headersSource === 'browser'));
    var pageLoadTexts = pageLoad_rows(captureSettings);
    if (captureSettings || separateHeaders) {
      var loc = captureSettings && captureSettings.browserLocation;
      var locText = loc && /^[A-Z]{3}$/.test(loc.colo) && /^[A-Z]{2}$/.test(loc.country)
        ? loc.colo + ', ' + loc.country + ' (Cloudflare data center)'
        : null;
      // The viewport the page was rendered at (backlog #66), whole numbers only
      var vp = captureSettings && captureSettings.viewport;
      var vpText = vp && Number.isInteger(vp.width) && Number.isInteger(vp.height)
        ? vp.width + ' x ' + vp.height + ' CSS pixels'
        : null;
      // Where a redirect ended; the address is set below as text (phase 0291)
      var hasFinalAddress = Boolean(render && safeUrl(render.finalUrl));
      html += '<details id="capture-details-disclosure"><summary>Capture details</summary>' +
        '<div class="crypto-grid" id="capture-details-grid">' +
          (hasFinalAddress ? '<div class="crypto-row"><div class="crypto-label">Final address</div><div class="crypto-value" id="final-address-value"></div></div>' : '') +
          (locText ? '<div class="crypto-row"><div class="crypto-label">Captured from</div><div class="crypto-value">' + locText + '</div></div>' : '') +
          (vpText ? '<div class="crypto-row"><div class="crypto-label">Viewport</div><div class="crypto-value">' + vpText + '</div></div>' : '') +
          // The redirects and the browser (phase 0343); the texts are set below
          pageLoadTexts.map(function (row, i) {
            return '<div class="crypto-row"><div class="crypto-label">' + row[0] + '</div><div class="crypto-value crypto-value--text" id="page-load-' + i + '"></div></div>';
          }).join('') +
          (separateHeaders ? '<div class="crypto-row"><div class="crypto-label">Response headers</div><div class="crypto-value crypto-value--text">In this older capture they are from a separate request and can differ from what the browser received.</div></div>' : '') +
        '</div>' +
        '</details>';
    }

    // Cryptographic details. The signed hash is that of the manifest; the file
    // people download has a hash of its own (phase 0326)
    var fileHash = retrievalData && retrievalData.wacz && retrievalData.wacz.sha256;
    if (signing && signing.bundleHash) {
      html += '<details><summary>Cryptographic details</summary>' +
        '<div class="crypto-grid">' +
          '<div class="crypto-row">' +
            '<div class="crypto-label" id="bundle-hash-label">Manifest hash</div>' +
            '<div class="crypto-value" id="bundle-hash-value" aria-labelledby="bundle-hash-label"></div>' +
          '</div>' +
          (fileHash ? (
            '<div class="crypto-row">' +
              '<div class="crypto-label" id="file-hash-label">SHA-256 of the WACZ file</div>' +
              '<div class="crypto-value" id="file-hash-value" aria-labelledby="file-hash-label"></div>' +
            '</div>'
          ) : '') +
          '<div class="crypto-row">' +
            '<div class="crypto-label">Signed at</div>' +
            '<div class="crypto-value" id="signed-at-value"></div>' +
          '</div>' +
          '<div class="crypto-row">' +
            '<div class="crypto-label">Public key</div>' +
            '<div class="crypto-value" id="public-key-url"></div>' +
          '</div>' +
          (signing && signing.timestamp ? (
            '<div class="crypto-row">' +
              '<div class="crypto-label">Timestamp authority</div>' +
              '<div class="crypto-value" id="tsa-name-value"></div>' +
            '</div>' +
            '<div class="crypto-row">' +
              '<div class="crypto-label">Timestamp issued</div>' +
              '<div class="crypto-value" id="tsa-time-value"></div>' +
            '</div>'
          ) : '') +
          (signing && signing.qualifiedTimestamp ? (
            '<div class="crypto-row">' +
              '<div class="crypto-label">Qualified timestamp authority (eIDAS)</div>' +
              '<div class="crypto-value" id="qtsa-name-value"></div>' +
            '</div>' +
            '<div class="crypto-row">' +
              '<div class="crypto-label">Qualified timestamp issued</div>' +
              '<div class="crypto-value" id="qtsa-time-value"></div>' +
            '</div>'
          ) : '') +
        '</div>' +
        '</details>';
    }

    // Verify independently (shown for both verified and failed, not error state)
    html += '<details><summary>Verify independently</summary>' +
      '<p class="cli-desc">Run the verification yourself, including full timestamp certificate chain validation. Requires Node.js 20+.</p>' +
      '<div class="cli-block">' +
        '<code id="cli-command"></code>' +
        '<button type="button" class="cli-copy-btn" id="cli-copy-btn" aria-label="Copy command to clipboard">' +
          SVG_CLIPBOARD +
        '</button>' +
        '<span class="sr-only" id="cli-copy-status" aria-live="polite" role="status"></span>' +
      '</div>' +
      '</details>';

    return { html: html, checks: checks };
  }

  function populate(verifyData, retrievalData) {
    var el = document.getElementById('result');
    var built = buildResult(verifyData, retrievalData);
    el.innerHTML = built.html;
    var allChecks = built.checks;

    // The page and its data are cached apart. When the data says the check
    // failed, that counts.
    var statusEl = document.getElementById('status');
    if (!verifyData.verified) {
      if (statusEl) statusEl.innerHTML = STATUS_FAILED;
      ['.file-check', '.cite'].forEach(function (selector) {
        var el = document.querySelector(selector);
        if (el) el.remove();
      });
    }

    // Set h1
    var h1 = document.querySelector('h1');
    if (h1) {
      var label = verifyData.verified ? 'Verified' : 'Verification Failed';
      h1.textContent = 'Capture Verification: ' + label;
    }

    var capture  = verifyData.capture || {};
    var signing  = verifyData.signing || {};

    var captureSettings = verifyData.captureSettings;
    var consentResult = captureSettings && captureSettings.consent
      ? captureSettings.consent.result
      : null;
    // A screenshot from before the banner was answered shows none of its effect (phase 0308)
    var render = retrievalData && retrievalData.render;
    var shownConsent = render && render.screenshotFallback === 'earlier' ? null : consentResult;

    // Populate capture metadata using textContent (no innerHTML for user data)
    var capturedUrl = capture.url || (retrievalData ? (retrievalData.url || null) : null);
    var screenshotUrl = retrievalData
      ? (retrievalData.artifacts && retrievalData.artifacts.screenshot ? retrievalData.artifacts.screenshot : null)
      : null;
    var screenshotBeforeUrl = retrievalData
      ? (retrievalData.artifacts && retrievalData.artifacts.screenshotBefore
         ? retrievalData.artifacts.screenshotBefore : null)
      : null;

    if (capturedUrl) {
      var urlWrap = document.getElementById('meta-url-wrap');
      if (urlWrap) {
        var safeHref = safeUrl(capturedUrl);
        if (safeHref) {
          var a = document.createElement('a');
          a.href = safeHref;
          a.textContent = capturedUrl;
          urlWrap.appendChild(a);
        } else {
          urlWrap.textContent = capturedUrl;
        }
      }
    }

    var finalAddressEl = document.getElementById('final-address-value');
    if (finalAddressEl) finalAddressEl.textContent = safeUrl(retrievalData.render.finalUrl);

    pageLoad_rows(verifyData.captureSettings).forEach(function (row, i) {
      var pageLoadEl = document.getElementById('page-load-' + i);
      if (pageLoadEl) pageLoadEl.textContent = row[1];
    });

    var metaTime = document.getElementById('meta-time');
    if (metaTime && capture.completedAt) {
      metaTime.textContent = 'Captured on ' + fmtDate(capture.completedAt);
    }

    // Populate check details (use augmented checks array including consent check)
    allChecks.forEach(function (c) {
      if (c.detail) {
        var detailEl = document.querySelector('[data-check-detail="' + c.name + '"]');
        if (detailEl) detailEl.textContent = c.detail;
      }
    });

    // Fetched file (backlog #58)
    var resourceLink = document.getElementById('resource-link');
    if (resourceLink && retrievalData && retrievalData.artifacts) {
      var safeResource = safeUrl(retrievalData.artifacts.resource);
      if (safeResource) resourceLink.setAttribute('href', safeResource);
      var resourceType = document.getElementById('resource-type');
      var fetched = retrievalData.render;
      if (resourceType && fetched && typeof fetched.contentType === 'string') {
        resourceType.textContent = '(' + fetched.contentType +
          (Number.isInteger(fetched.bytes) ? ', ' + fetched.bytes + ' bytes' : '') + ')';
      }
    }

    // Screenshot
    if (screenshotUrl) {
      var imgWrap = document.getElementById('screenshot-wrap');
      if (imgWrap) {
        var safeImgSrc = safeUrl(screenshotUrl);
        if (safeImgSrc) {
          var img = document.createElement('img');
          img.className = 'screenshot-img';
          var altDate = capture.completedAt ? fmtDate(capture.completedAt) : 'unknown date';
          var altUrl  = capturedUrl || 'unknown URL';
          img.alt = 'Screenshot of ' + capturedText_name(render && render.title, altUrl) + ' captured on ' + altDate;
          if (shownConsent === 'success' || shownConsent === 'paywall') {
            img.alt += ', after cookie consent dismissal';
          } else if (shownConsent === 'accepted') {
            img.alt += ', after accepting cookie consent';
          }
          img.alt += CAPTURED_TEXT_POINTER;
          img.setAttribute('src', safeImgSrc);
          img.onerror = function () {
            var p = document.createElement('p');
            p.className = 'screenshot-error';
            p.textContent = 'Screenshot not available';
            imgWrap.replaceChild(p, img);
          };
          imgWrap.appendChild(img);
        } else {
          var errP = document.createElement('p');
          errP.className = 'screenshot-error';
          errP.textContent = 'Screenshot not available';
          imgWrap.appendChild(errP);
        }
      }

      // Screenshot caption (only when consent was dismissed)
      if (shownConsent === 'success') {
        var captionEl = document.getElementById('screenshot-caption');
        if (captionEl) captionEl.textContent = 'Page after cookie consent dismissal';
      } else if (shownConsent === 'accepted') {
        var acceptedCaptionEl = document.getElementById('screenshot-caption');
        if (acceptedCaptionEl) acceptedCaptionEl.textContent = 'Page after accepting cookie consent, since the banner offered no way to decline';
      } else if (shownConsent === 'paywall') {
        var paywallCaptionEl = document.getElementById('screenshot-caption');
        if (paywallCaptionEl) paywallCaptionEl.textContent = 'What the site showed after cookies were declined';
      }

      // The page without its popup (phase 0331), and the rest of a long page (phase 0330)
      var moreWrap = document.getElementById('screenshot-more-wrap');
      var shots = (retrievalData && retrievalData.artifacts) || {};
      if (moreWrap) {
        (shots.screenshotUncovered ? [{ url: shots.screenshotUncovered }] : []).concat(shots.moreScreenshots || []).forEach(function (shot) {
          var safeMoreSrc = safeUrl(shot.url);
          if (!safeMoreSrc) return;
          var part = shot.to === undefined ? 'After WRL pressed Escape'
            : Number(shot.from).toLocaleString('en-US') + ' to ' + Number(shot.to).toLocaleString('en-US') + ' px';
          var moreCaption = document.createElement('p');
          moreCaption.className = 'screenshot-caption';
          moreCaption.textContent = part;
          var moreImg = document.createElement('img');
          moreImg.className = 'screenshot-img';
          moreImg.loading = 'lazy';
          moreImg.alt = 'Screenshot of ' + (capturedUrl || 'unknown URL') + ', ' + part;
          moreImg.setAttribute('src', safeMoreSrc);
          moreWrap.appendChild(moreCaption);
          moreWrap.appendChild(moreImg);
        });
      }

      // Before screenshot (inside a <details> disclosure)
      if (screenshotBeforeUrl) {
        var beforeWrap = document.getElementById('screenshot-before-wrap');
        if (beforeWrap) {
          var safeBeforeSrc = safeUrl(screenshotBeforeUrl);
          if (safeBeforeSrc) {
            var detailsEl = document.createElement('details');
            var summaryEl = document.createElement('summary');
            summaryEl.textContent = 'Show screenshot before consent dismissal';
            var beforeImg = document.createElement('img');
            beforeImg.className = 'screenshot-img';
            var beforeAltDate = capture.completedAt ? fmtDate(capture.completedAt) : 'unknown date';
            var beforeAltUrl  = capturedUrl || 'unknown URL';
            beforeImg.alt = 'Screenshot of ' + beforeAltUrl + ' captured on ' + beforeAltDate + ', showing original cookie consent banner';
            beforeImg.setAttribute('src', safeBeforeSrc);
            detailsEl.appendChild(summaryEl);
            detailsEl.appendChild(beforeImg);
            beforeWrap.appendChild(detailsEl);
          }
        }
      }
    }

    // Capture details disclosure
    if (captureSettings) {
      var captureGrid = document.getElementById('capture-details-grid');
      if (captureGrid && captureSettings.consent) {
        var consent = captureSettings.consent;
        var consentRow = document.createElement('div');
        consentRow.className = 'crypto-row';

        var consentLabelEl = document.createElement('div');
        consentLabelEl.className = 'crypto-label';
        consentLabelEl.textContent = 'Cookie consent';

        var consentValueEl = document.createElement('div');
        consentValueEl.className = 'crypto-value';

        var consentText;
        if (consent.result === 'success') {
          consentText = 'Dismissed';
          if (wallButtonText(consent)) {
            consentText = wallButtonText(consent);
          } else if (consent.cmpDetected) {
            consentText += ' (' + consent.cmpDetected + ')';
          }
        } else if (consent.result === 'accepted') {
          consentText = 'Accepted, no way to decline was offered'
            + (consent.button ? ' ("' + consent.button + '")' : '');
        } else if (consent.result === 'paywall') {
          consentText = 'Declined, an offer to subscribe followed'
            + (consent.button ? ' ("' + consent.button + '")' : '');
        } else if (consent.result === 'notDetected') {
          consentText = 'Not detected';
        } else if (consent.result === 'failed') {
          consentText = 'Attempted, failed';
        } else {
          consentText = consent.result || '';
        }
        consentValueEl.textContent = consentText;

        consentRow.appendChild(consentLabelEl);
        consentRow.appendChild(consentValueEl);
        captureGrid.appendChild(consentRow);
      }
    }

    // Crypto details
    var hashEl = document.getElementById('bundle-hash-value');
    if (hashEl && signing.bundleHash) {
      hashEl.textContent = signing.bundleHash;
    }

    var fileHashEl = document.getElementById('file-hash-value');
    if (fileHashEl) fileHashEl.textContent = retrievalData.wacz.sha256;

    var signedAtEl = document.getElementById('signed-at-value');
    if (signedAtEl && signing.signedAt) {
      signedAtEl.textContent = fmtDate(signing.signedAt);
    }

    var keyUrlEl = document.getElementById('public-key-url');
    if (keyUrlEl) {
      var keyLink = document.createElement('a');
      keyLink.href = origin + '/.well-known/signing-key';
      keyLink.textContent = origin + '/.well-known/signing-key';
      keyUrlEl.appendChild(keyLink);
      if (keyId) keyUrlEl.appendChild(document.createTextNode(' (key ID ' + keyId + ')'));
    }

    showTimestamp(signing.timestamp, 'Timestamp', 'time-standard', 'tsa');
    showTimestamp(signing.qualifiedTimestamp, 'Qualified timestamp', 'time-qualified', 'qtsa');

    // Verify independently -- populate command and wire copy button
    var cliCommand = 'npx @w-r-l/verify ' + origin + '/v1/captures/' + captureId;
    var cliCommandEl = document.getElementById('cli-command');
    if (cliCommandEl) cliCommandEl.textContent = cliCommand;

    var copyBtn = document.getElementById('cli-copy-btn');
    if (copyBtn) {
      var copyResetTimer = null;
      var statusResetTimer = null;
      copyBtn.addEventListener('click', function () {
        var statusEl = document.getElementById('cli-copy-status');
        if (copyResetTimer) { clearTimeout(copyResetTimer); copyResetTimer = null; }
        if (statusResetTimer) { clearTimeout(statusResetTimer); statusResetTimer = null; }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(cliCommand).then(function () {
            copyBtn.innerHTML = SVG_CHECK_SM;
            copyBtn.classList.add('copied');
            if (statusEl) statusEl.textContent = 'Command copied to clipboard';
            copyResetTimer = setTimeout(function () {
              copyBtn.innerHTML = SVG_CLIPBOARD;
              copyBtn.classList.remove('copied');
              copyResetTimer = null;
            }, 2000);
            statusResetTimer = setTimeout(function () {
              if (statusEl) statusEl.textContent = '';
              statusResetTimer = null;
            }, 3000);
          }).catch(function () {
            selectFallback(cliCommandEl, statusEl);
          });
        } else {
          selectFallback(cliCommandEl, statusEl);
        }
      });
    }
  }

  // One line in the check of the time, and two rows in the cryptographic details
  function showTimestamp(stamp, label, lineId, rowId) {
    if (!stamp) return;
    var time = fmtDate(stamp.genTime);
    var href = safeUrl(stamp.tsa);
    var texts = {};
    texts[lineId] = label + ': ' + (href ? new URL(href).hostname : stamp.tsa) + ', ' + time;
    texts[rowId + '-name-value'] = stamp.tsa;
    texts[rowId + '-time-value'] = time;
    Object.keys(texts).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.textContent = texts[id];
    });
  }

  function selectFallback(codeEl, statusEl) {
    if (codeEl) {
      var range = document.createRange();
      range.selectNodeContents(codeEl);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    if (statusEl) statusEl.textContent = 'Could not copy. Select and copy manually.';
  }

  function showError() {
    var el = document.getElementById('result');
    var apiLink = origin + '/v1/verify/' + captureId;
    el.innerHTML = '<div class="error-state">' +
      '<p class="error-msg">Could not load verification data. Try refreshing, or use the JSON API link below.</p>' +
      '<p class="error-link" id="error-link-wrap"></p>' +
      '</div>';

    var linkWrap = document.getElementById('error-link-wrap');
    if (linkWrap) {
      var a = document.createElement('a');
      a.textContent = apiLink;
      // apiLink is constructed from validated origin + captureId, safe to use
      a.href = apiLink;
      linkWrap.appendChild(a);
    }

    el.classList.add('visible');
    document.getElementById('loading').style.display = 'none';
  }

  // Compare a file somebody was given with the one WRL made (phase 0344). The
  // browser reads it whole to hash it, so a very large one could crash the tab.
  var FILE_CHECK_MAX = 300 * 1024 * 1024;
  var fileCheck = document.getElementById('file-check');
  if (fileCheck && window.crypto && window.crypto.subtle) {
    fileCheck.hidden = false;
    document.getElementById('file-check-input').addEventListener('change', function (event) {
      var file = event.target.files[0];
      var says = document.getElementById('file-check-says');
      function say(text, className) {
        // A newer file was chosen while this one was read
        if (event.target.files[0] !== file) return;
        says.textContent = text;
        says.className = className;
      }
      if (!file) return say('', '');
      if (file.size > FILE_CHECK_MAX) return say('This file has more than 300 MB, too much to check here. Use the command below.', '');
      say('Checking\u2026', '');
      file.arrayBuffer().then(function (bytes) {
        return window.crypto.subtle.digest('SHA-256', bytes);
      }).then(function (digest) {
        var hex = Array.from(new Uint8Array(digest), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
        if (hex === fileCheck.dataset.sha256) say('This is the file WRL made for this record. Not one byte is different.', 'same');
        else say('This is not the file WRL made for this record. It was changed, or it belongs to another record. Its SHA-256 is ' + hex + '.', 'other');
      }).catch(function () {
        say('Your browser could not read this file. Use the command below.', '');
      });
    });
  }

  // A capture that is held back, or a file, has no text here (phase 0348)
  function showCapturedText(record) {
    if (!record || !record.artifacts || !record.artifacts.text) return;
    capturedText_show(document.getElementById('captured-text'), record.render && record.render.title, fetch(record.artifacts.text));
  }

  // A button that needs a script. It says what came of it.
  function showCopyButton(id, textToCopy, done, failed) {
    var button = document.getElementById(id);
    if (!button || !navigator.clipboard) return;
    button.hidden = false;
    button.addEventListener('click', function () {
      navigator.clipboard.writeText(textToCopy()).then(function () {
        button.textContent = done;
      }, function () {
        button.textContent = failed;
      });
    });
  }
  // The address of this page has the quote in it
  showCopyButton('quote-copy', function () { return location.href; }, 'Link copied', 'Could not copy. Copy the address of this page.');
  showCopyButton('cite-copy', function () { return document.getElementById('cite-text').textContent; }, 'Copied', 'Could not copy. Select the text above.');

  var verifyUrl    = origin + '/v1/verify/'   + captureId;
  var retrievalUrl = origin + '/v1/captures/' + captureId;

  Promise.all([
    fetch(verifyUrl,    { headers: { 'Accept': 'application/json' } }).then(function (r) { return r.json(); }),
    fetch(retrievalUrl, { headers: { 'Accept': 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
  ]).then(function (results) {
    var verifyData    = results[0];
    var retrievalData = results[1];

    populate(verifyData, retrievalData);
    showCapturedText(retrievalData);

    document.getElementById('result').classList.add('visible');
    document.getElementById('loading').style.display = 'none';
  }).catch(function () {
    showError();
  });
}());
</script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': cacheControl,
      'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'", /* img-src data: for SVG favicon data URI */
      'X-Frame-Options': 'DENY',
      'Vary': 'Accept',
    },
  });
}
