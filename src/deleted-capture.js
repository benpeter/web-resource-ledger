// tva
/*
 * deleted-capture.js -- what a link to a capture answers after its owner deleted
 * it (phase 0355): HTTP 410 with the ID, the times and the hashes. So nobody takes
 * it for a capture that never was, and a signed file somebody saved can still be
 * compared with the hashes. The address of the page is gone.
 *
 * Tests: test/delete-capture.test.js
 */

import { problemResponse } from './responses.js';
import { htmlResponse, page, utc } from './shared-case.js';
import { escapeHtml } from './verify-page.js';

/**
 * @param {{ id: string, completedAt: string|null, deletedAt: string, bundleHash: string|null, waczSha256: string|null }} kept
 * @param {{ html?: boolean }} [options]  html: the page for people
 * @returns {Response}
 */
export function deletedCaptureResponse(kept, { html = false } = {}) {
  if (html) return htmlResponse(deletedPage(kept), 410);
  return problemResponse(410, `The owner of this capture deleted it on ${kept.deletedAt.slice(0, 10)}.`, { 'Access-Control-Allow-Origin': '*' }, kept);
}

function deletedPage({ id, completedAt, deletedAt, bundleHash, waczSha256 }) {
  const facts = [
    ['Capture ID', id],
    ...(completedAt ? [['Captured', utc(completedAt)]] : []),
    ...(waczSha256 ? [['SHA-256 of the signed file (WACZ)', waczSha256]] : []),
    ...(bundleHash ? [['Manifest hash', bundleHash]] : []),
  ];
  return page('Deleted capture - Web Resource Ledger', '', `<h1>This capture was deleted</h1>
<p>Its owner deleted it on ${utc(deletedAt)}. The screenshot, the text and the signed file are gone from WRL.</p>
${facts.map(([label, value]) => `<p class="address"><strong>${label}</strong><br>${escapeHtml(value)}</p>`).join('\n')}
${waczSha256 ? '<p>Did you save the signed file before? You can still check it, and its SHA-256 has to be the one above.</p>' : ''}`);
}
