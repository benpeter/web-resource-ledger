// tva
/*
 * shared-case.js -- the public page of a case (phase 0302), behind a link its
 * owner turned on.
 *
 * - The token in the address is the only key. It is stored as it is, because
 *   the owner must be able to copy the link again, and never logged.
 * - The page shows the case as it is now and is never cached, so a link that is
 *   turned off is closed at once.
 * - Nothing on it tells who the owner is. The description and the notes are on
 *   it only when the owner shows them, and else not even as empty fields.
 * - A file record is on it with what the owner stated and its hashes, marked as
 *   supplied by the owner. Its private note is not, nor is the file.
 * - It has no script. Captured URLs are text, so the page sends nobody to an
 *   address someone else typed.
 *
 * Tests: test/shared-case.test.js
 */

import { randomBytes } from 'node:crypto';
import { wantsHtml } from './cache.js';
import { captureFacts } from './capture-warnings.js';
import { SHARED_FILE_STYLE, caseFile, sharedCaseFile, sharedFileHtml } from './case-files.js';
import { findSharedCase, getCase, listCaseItems, listCaseRecordRows } from './db.js';
import { DESIGN_SYSTEM_CSS } from './design-system.js';
import { FAVICON_SVG } from './favicon.js';
import { readableUrl } from './readable-url.js';
import { jsonResponse, problemResponse } from './responses.js';
import { quoteInNote, quoteUrl } from './quote.js';
import { escapeHtml } from './verify-page.js';

const TOKEN_RE = /^wrlc_[A-Za-z0-9_-]{43}$/;
const HEADERS = { 'Cache-Control': 'private, no-store', Vary: 'Accept' };
const CARD_IMAGE = 'https://webresourceledger.com/assets/og-image.png';

/** A new token: 'wrlc_' and 43 base64url characters (32 random bytes). */
export function newShareToken() {
  return 'wrlc_' + randomBytes(32).toString('base64url');
}

export function shareUrl(verifyOrigin, token) {
  return `${verifyOrigin}/v1/shared-cases/${token}`;
}

/**
 * The answer to GET /v1/shared-cases/{token}: the page for people, JSON for
 * programs, and one 404 for every address that opens nothing.
 *
 * @param {Request} request
 * @param {object} env
 * @param {string} token  As it stands in the address
 * @returns {Promise<Response>}
 */
export async function sharedCaseResponse(request, env, token) {
  const html = wantsHtml(request);
  const found = TOKEN_RE.test(token) ? await findSharedCase(env.DB, token) : null;
  const [record, items, files] = found
    ? await Promise.all([
      getCase(env.DB, found.tenantId, found.caseId), listCaseItems(env.DB, found.tenantId, found.caseId), listCaseRecordRows(env.DB, found.tenantId, found.caseId),
    ])
    : [];
  // Read again: the owner may have turned the link off meanwhile
  if (record?.share?.token !== token) {
    return html ? deadLinkResponse('The owner may have turned it off, or the address is incomplete.')
      : problemResponse(404, 'Shared case not found', HEADERS);
  }
  const shared = sharedCase(record, items, files.map(caseFile), new URL(request.url).origin);
  return html ? htmlResponse(sharedCasePage(shared)) : jsonResponse(shared, 200, HEADERS);
}

/** What a shared case shows: everything the page and the JSON are made of. */
function sharedCase(record, items, files, origin) {
  const { notes } = record.share;
  const complete = items.filter((item) => item.status === 'complete');
  const withheld = items.filter((item) => item.status === 'quarantined');
  const note = (item) => (notes ? { note: item.note } : {});
  const quoteOf = (item) => (notes && item.wacz && !item.artifacts?.resource ? quoteInNote(item.note) : null);
  return {
    name: record.name,
    ...(notes ? { description: record.description } : {}),
    counts: { captures: complete.length, withheld: withheld.length, notListed: items.length - complete.length - withheld.length, fileRecords: files.length },
    captures: complete.map((item) => ({
      itemNo: item.itemNo,
      id: item.captureId,
      url: item.url,
      completedAt: item.completedAt,
      timestamps: { standard: item.wacz?.timestampStatus === 'present', qualified: item.wacz?.qualifiedTimestampStatus === 'present' },
      ...captureFacts(item),
      ...(item.wacz ? {
        bundleHash: item.wacz.bundleHash,
        verifyUrl: `${origin}/v1/verify/${item.captureId}`,
        waczUrl: `${origin}/v1/captures/${item.captureId}/artifacts/wacz`,
        waczBytes: item.wacz.size,
      } : {}),
      ...note(item),
      ...(quoteOf(item) ? { quoteUrl: quoteUrl(origin, item.captureId, quoteOf(item)) } : {}),
    })),
    withheld: withheld.map((item) => ({ itemNo: item.itemNo, url: item.url, ...note(item) })),
    fileRecords: files.map((item) => sharedCaseFile(item, notes)),
  };
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const STYLE = `
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: var(--font-sans); font-size: var(--text-base); line-height: var(--leading-normal); color: var(--color-text); background: var(--color-bg); padding: var(--space-6) var(--space-4); }
.page-wrap { max-width: 640px; margin: 0 auto; }
header { margin-bottom: var(--space-6); font-size: var(--text-md); font-weight: var(--weight-medium); color: var(--color-primary); }
h1 { font-size: var(--text-2xl); line-height: var(--leading-tight); overflow-wrap: anywhere; margin-bottom: var(--space-2); }
p { margin-bottom: var(--space-3); }
a { color: var(--color-accent-hover); }
a:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px; border-radius: var(--radius-sm); }
.items { list-style: none; margin: var(--space-6) 0; }
.items li { background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-lg); padding: var(--space-4); margin-bottom: var(--space-3); }
.items h2 { font-size: var(--text-base); overflow-wrap: anywhere; margin-bottom: var(--space-1); }
.items p { margin-bottom: var(--space-1); }
.address { overflow-wrap: anywhere; }
.warning { color: var(--color-warning-text); background: var(--color-warning-bg); padding: var(--space-1) var(--space-2); border-radius: var(--radius-sm); }
.no { color: var(--color-text-muted); margin-right: var(--space-2); }
.links a { display: inline-block; padding: var(--space-1) 0; margin-right: var(--space-4); }
.owner { background: var(--color-surface-muted); border-left: 3px solid var(--color-text-muted); padding: var(--space-3) var(--space-4); margin-top: var(--space-3); }
.owner p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
footer { margin-top: var(--space-8); text-align: center; font-size: var(--text-sm); color: var(--color-text-muted); }
footer a { color: var(--color-text); }
@media (max-width: 640px) { body { padding: var(--space-4) var(--space-3); } }
${SHARED_FILE_STYLE}`;

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** 23 Dec 2026, 09:01 UTC */
export function utc(iso) {
  const [, day, month, year, time] = new Date(iso).toUTCString().split(' ');
  return `${Number(day)} ${month} ${year}, ${time.slice(0, 5)} UTC`;
}

function ownerBox(what, words) {
  return `<div class="owner"><strong>Case owner: ${what}</strong><p dir="auto">${escapeHtml(words)}</p></div>`;
}

function itemHtml(item, body) {
  const address = `<bdi dir="ltr">${escapeHtml(readableUrl(item.url))}</bdi>`;
  return `<li><h2><span class="no">${item.itemNo}</span> ${item.title ? `<bdi>${escapeHtml(item.title)}</bdi></h2><p class="address">${address}</p>` : `${address}</h2>`}${body}${item.note ? ownerBox('note', item.note) : ''}</li>`;
}

function captureHtml(capture) {
  const { itemNo, completedAt, timestamps, capturedFrom, warnings, verifyUrl, waczUrl, waczBytes, quoteUrl: quoted } = capture;
  // Links read out of their place in the page need to say which capture they are of
  const link = (url, text) => `<a href="${escapeHtml(url)}">${text}<span class="sr-only">, item ${itemNo}</span></a>`;
  const stamp = timestamps.qualified ? ' · Qualified timestamp (eIDAS)' : timestamps.standard ? '' : ' · No independent timestamp';
  return itemHtml(capture, `<p>Captured ${utc(completedAt)}${stamp}</p>
${capturedFrom ? `<p>Captured from ${escapeHtml(capturedFrom)}</p>` : ''}
${warnings.map((warning) => `<p class="warning"><strong>${escapeHtml(warning.label)}.</strong> ${escapeHtml(warning.text)}</p>`).join('\n')}
${waczUrl
    ? `<p class="links">${link(verifyUrl, 'Check this capture')} ${link(waczUrl, `Download bundle (WACZ, ${Math.max(0.1, waczBytes / 1e6).toFixed(1)} MB)`)}${quoted ? ` ${link(quoted, 'Check the quote in the note')}` : ''}</p>`
    : '<p>WRL could not make a signed bundle of this capture.</p>'}`);
}

function sharedCasePage({ name, description, counts, captures, withheld, fileRecords }) {
  const items = [
    ...captures.map((capture) => [capture.itemNo, captureHtml(capture)]),
    ...withheld.map((item) => [item.itemNo, itemHtml(item, '<p>Withheld. A security check flagged this page, so its files are closed.</p>')]),
    ...fileRecords.map((item) => [item.itemNo, sharedFileHtml(item, { ownerBox, utc })]),
  ].sort(([a], [b]) => a - b).map(([, html]) => html);
  const flagged = captures.filter((capture) => capture.warnings.length > 0).length;
  // The card and the title don't name the case: chat tools keep a card after
  // the link is turned off, and browsers keep the title
  const title = `Shared case with ${plural(counts.captures, 'capture')}`;
  const about = 'Web pages captured, signed and timestamped by Web Resource Ledger. Open the link to see the list.';
  return page(`${title} - Web Resource Ledger`, `<meta property="og:type" content="website">
<meta property="og:site_name" content="Web Resource Ledger">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${about}">
<meta property="og:image" content="${CARD_IMAGE}">
<meta name="twitter:card" content="summary_large_image">
`, `<h1 dir="auto">${escapeHtml(name)}</h1>
${items.length > 0 ? `<p>${plural(counts.captures, 'capture')}${flagged > 0 ? `, ${flagged} with a warning` : ''}${counts.fileRecords > 0 ? `${flagged > 0 ? ',' : ''} and ${plural(counts.fileRecords, 'item')} supplied by the owner of the case` : ''}. This page shows the case as it is now.</p>
<p>Web Resource Ledger (WRL) captured, signed and timestamped each page below, unless it says otherwise. The owner of the case chose the pages and the name. WRL has not checked the owner's words.</p>` : ''}
${description ? ownerBox('description', description) : ''}
${items.length > 0 ? `<ul class="items">${items.join('\n')}</ul>` : '<p>This case has no captures to show.</p>'}
${counts.notListed > 0 ? `<p>${plural(counts.notListed, 'capture')} did not finish and ${counts.notListed === 1 ? 'is' : 'are'} not listed.</p>` : ''}`);
}

function deadLinkResponse(why) {
  return htmlResponse(page('Link does not work - Web Resource Ledger', '', `<h1>This link does not work</h1>
<p>${why} Ask the person who sent it to you.</p>`), 404);
}

/** The page for a verification link in a browser that opens nothing. */
export function noRecordResponse() {
  return deadLinkResponse('WRL has no finished record at this address. The address may be incomplete, the capture may still be running, or it may have been deleted.');
}

export function page(title, meta, main) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
${meta}<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}">
<style>
${DESIGN_SYSTEM_CSS}
${STYLE}
</style>
</head>
<body>
<div class="page-wrap">
<header>Web Resource Ledger</header>
<main>
${main}
</main>
<footer>Web Resource Ledger · <a href="https://webresourceledger.com/terms">Terms</a> · <a href="https://webresourceledger.com/content-policy#abuse-reporting">Report Abuse</a></footer>
</div>
</body>
</html>`;
}

export function htmlResponse(html, status = 200) {
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': CSP, ...HEADERS } });
}
