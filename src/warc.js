/*
 * warc.js -- WARC/1.1 record construction
 *
 * Builds WARC records manually from capture artifacts (screenshot, HTML, headers).
 * Records are uncompressed (STORE mode) -- no gzip wrapping.
 *
 * Record order:
 *   1. warcinfo     (software metadata)
 *   2. resource     (rendered HTML, or the fetched file of a fetch capture)
 *   3. metadata     (HTTP headers, if present)
 *   4. resource     (screenshot-before PNG; none for a fetch capture)
 *   5. resource     (screenshot-after PNG, if consent dismissed)
 *   6. resource     (each further screenshot of a long page, phase 0330)
 *
 * Tests: test/warc.test.js
 */ // tva

import { createHash } from 'node:crypto';
import { toTimestamp14 } from './cdxj.js';
import { byteLength, bytesOf } from './stored-zip.js';
import { softwareId } from './build-info.js';

const enc = new TextEncoder();

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Builds a WARC from capture artifacts, as a list of byte arrays. The artifacts'
 * own bytes are in the list, not copies of them (phase 0309).
 *
 * @param {string} url Captured URL
 * @param {Date|string} captureDate ISO 8601 date string or Date object
 * @param {{ screenshotBefore: Uint8Array, screenshotAfter: Uint8Array|null, html: string, headers: object|null, captureSettings: object|null, moreScreenshots?: Array<import('./stored-zip.js').Part & { name: string, digest: string }> }} artifacts
 * @returns {Promise<{ warcParts: import('./stored-zip.js').Part[], recordMeta: Array }>}
 */
export async function buildWarc(url, captureDate, artifacts) {
  const isoDate = typeof captureDate === 'string' ? captureDate : captureDate.toISOString();
  const ts14 = toTimestamp14(isoDate);
  const { screenshotBefore, screenshotAfter, html, resource, headers, moreScreenshots = [] } = artifacts;

  // A fetch capture (backlog #58) signs the file it fetched, with its own type,
  // where a browser capture signs the rendered HTML
  const htmlBytes = resource ? resource.bytes : enc.encode(html);
  const mainContentType = resource ? resource.contentType : 'text/html; charset=utf-8';
  const mainMime = resource ? resource.contentType.split(';')[0].trim() : 'text/html';
  const headersBytes = headers ? enc.encode(JSON.stringify(headers)) : null;

  const warcinfoId = `<urn:uuid:${crypto.randomUUID()}>`;
  const htmlRecordId = `<urn:uuid:${crypto.randomUUID()}>`;
  const headersRecordId = headersBytes ? `<urn:uuid:${crypto.randomUUID()}>` : null;
  const screenshotBeforeRecordId = screenshotBefore ? `<urn:uuid:${crypto.randomUUID()}>` : null;
  const screenshotAfterRecordId = screenshotAfter ? `<urn:uuid:${crypto.randomUUID()}>` : null;

  const warcinfoBody = enc.encode(`software: ${softwareId()}\r\nformat: WARC/1.1\r\n`);

  const warcParts = [];
  const recordMeta = [];
  let offset = 0;

  // 1. warcinfo record (no target URI, not indexed in CDXJ)
  const warcinfoRecord = buildRecord({
    type: 'warcinfo',
    recordId: warcinfoId,
    date: isoDate,
    contentType: 'application/warc-fields',
    body: warcinfoBody,
  });
  warcParts.push(...warcinfoRecord);
  offset += byteLength(warcinfoRecord);

  // 2. resource record: rendered HTML
  const htmlDigest = await sha256(htmlBytes);
  const htmlRecord = buildRecord({
    type: 'resource',
    recordId: htmlRecordId,
    targetUri: url,
    date: isoDate,
    contentType: mainContentType,
    body: htmlBytes,
  });
  const htmlOffset = offset;
  warcParts.push(...htmlRecord);
  offset += byteLength(htmlRecord);
  recordMeta.push({
    url,
    offset: htmlOffset,
    length: byteLength(htmlRecord),
    mime: mainMime,
    digest: htmlDigest,
    type: 'resource',
    // The page's own status, once the headers are those of the page load (phase 0342)
    status: headers?.source === 'browser' ? String(headers.status) : '200',
    ts14,
  });

  // 3. metadata record: HTTP headers (optional)
  if (headersBytes && headersRecordId) {
    const headersDigest = await sha256(headersBytes);
    const headersRecord = buildRecord({
      type: 'metadata',
      recordId: headersRecordId,
      targetUri: url,
      date: isoDate,
      contentType: 'application/json',
      body: headersBytes,
      refersTo: htmlRecordId,
    });
    const headersOffset = offset;
    warcParts.push(...headersRecord);
    offset += byteLength(headersRecord);
    recordMeta.push({
      url,
      offset: headersOffset,
      length: byteLength(headersRecord),
      mime: 'application/json',
      digest: headersDigest,
      type: 'metadata',
      status: '-',
      ts14,
    });
  }

  // 4. resource record: screenshot-before PNG
  if (screenshotBefore && screenshotBeforeRecordId) {
    const screenshotBeforeDigest = await sha256(screenshotBefore);
    const screenshotBeforeUri = `urn:wrl:screenshot:before:${url}`;
    const screenshotBeforeRecord = buildRecord({
      type: 'resource',
      recordId: screenshotBeforeRecordId,
      targetUri: screenshotBeforeUri,
      date: isoDate,
      contentType: 'image/png',
      body: screenshotBefore,
    });
    const screenshotBeforeOffset = offset;
    warcParts.push(...screenshotBeforeRecord);
    offset += byteLength(screenshotBeforeRecord);
    recordMeta.push({
      url: screenshotBeforeUri,
      offset: screenshotBeforeOffset,
      length: byteLength(screenshotBeforeRecord),
      mime: 'image/png',
      digest: screenshotBeforeDigest,
      type: 'resource',
      status: '200',
      ts14,
    });
  }

  // 5. resource record: screenshot-after PNG (only when consent was dismissed)
  if (screenshotAfter && screenshotAfterRecordId) {
    const screenshotAfterDigest = await sha256(screenshotAfter);
    const screenshotAfterUri = `urn:wrl:screenshot:after:${url}`;
    const screenshotAfterRecord = buildRecord({
      type: 'resource',
      recordId: screenshotAfterRecordId,
      targetUri: screenshotAfterUri,
      date: isoDate,
      contentType: 'image/png',
      body: screenshotAfter,
    });
    const screenshotAfterOffset = offset;
    warcParts.push(...screenshotAfterRecord);
    offset += byteLength(screenshotAfterRecord);
    recordMeta.push({
      url: screenshotAfterUri,
      offset: screenshotAfterOffset,
      length: byteLength(screenshotAfterRecord),
      mime: 'image/png',
      digest: screenshotAfterDigest,
      type: 'resource',
      status: '200',
      ts14,
    });
  }

  // 6. resource records: the further screenshots, from the second on, and the one
  // without a popup
  for (const screenshot of moreScreenshots) {
    const uri = `urn:wrl:screenshot:${screenshot.name}:${url}`;
    const record = buildRecord({
      type: 'resource',
      recordId: `<urn:uuid:${crypto.randomUUID()}>`,
      targetUri: uri,
      date: isoDate,
      contentType: 'image/png',
      body: screenshot,
    });
    warcParts.push(...record);
    recordMeta.push({
      url: uri,
      offset,
      length: byteLength(record),
      mime: 'image/png',
      digest: screenshot.digest,
      type: 'resource',
      status: '200',
      ts14,
    });
    offset += byteLength(record);
  }

  return { warcParts, recordMeta };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Builds a single WARC/1.1 record: its header, its body and its end.
 *
 * @param {{ type: string, recordId: string, targetUri?: string, date: string,
 *           contentType: string, body: import('./stored-zip.js').Part, refersTo?: string }} opts
 * @returns {import('./stored-zip.js').Part[]}
 */
function buildRecord({ type, recordId, targetUri, date, contentType, body, refersTo }) {
  const headerLines = [
    'WARC/1.1',
    `WARC-Type: ${type}`,
    `WARC-Record-ID: ${recordId}`,
  ];
  if (targetUri) headerLines.push(`WARC-Target-URI: ${targetUri}`);
  headerLines.push(`WARC-Date: ${date}`);
  if (refersTo) headerLines.push(`WARC-Refers-To: ${refersTo}`);
  headerLines.push(`Content-Type: ${contentType}`);
  headerLines.push(`Content-Length: ${body.byteLength}`);

  return [enc.encode(headerLines.join('\r\n') + '\r\n\r\n'), body, enc.encode('\r\n\r\n')];
}

/**
 * Computes the SHA-256 digest of bytes, in one array or in a list of them,
 * formatted as `sha256:{hex}`.
 *
 * @param {Uint8Array|import('./stored-zip.js').Part[]} data
 * @returns {Promise<string>}
 */
export async function sha256(data) {
  const hash = createHash('sha256');
  for (const part of Array.isArray(data) ? data : [data]) hash.update(await bytesOf(part));
  return `sha256:${hash.digest('hex')}`;
}

