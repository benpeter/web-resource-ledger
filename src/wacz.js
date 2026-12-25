/*
 * wacz.js -- WACZ assembly orchestrator
 *
 * Assembles a signed WACZ file from capture artifacts:
 *   1. Builds WARC records (warc.js)
 *   2. Builds CDXJ index (cdxj.js)
 *   3. Assembles datapackage.json with SHA-256 hashes
 *   4. Signs and timestamps it, which makes datapackage-digest.json
 *      (sign-datapackage.js)
 *   5. Zips all files without compression (stored-zip.js)
 *
 * Graceful degradation: returns null if signing key is unavailable.
 * TSA timestamps are optional -- capture succeeds without them.
 *
 * Tests: test/wacz.test.js
 */ // tva

import { signDatapackage } from './sign-datapackage.js';
import { buildWarc, sha256 } from './warc.js';
import { buildCdxj } from './cdxj.js';
import { storedZip, byteLength } from './stored-zip.js';
import { log } from './log.js';
import { softwareId } from './build-info.js';

const enc = new TextEncoder();

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Builds a signed WACZ file from capture artifacts, as a list of byte arrays. The
 * artifacts' own bytes are in the list, not copies of them (phase 0309). The further
 * screenshots of a long page are in it as files in storage (phase 0330).
 *
 * @param {string} url Captured URL
 * @param {string} captureDate ISO 8601 capture timestamp
 * @param {{ screenshotBefore: Uint8Array, screenshotAfter: Uint8Array|null, html: string, title?: string|null, text?: string, headers: object|null, captureSettings: object|null, moreScreenshots?: Array<object> }} artifacts
 * @param {{ SIGNING_KEY?: string, TSA_URL?: string, QUALIFIED_TSA_URL?: string, QUALIFIED_TSA_AUTH?: string }} env
 * @param {{ qualifiedTimestamps?: boolean }} [options]
 * @returns {Promise<{ waczParts: import('./stored-zip.js').Part[], waczHash: string, bundleHash: string,
 *                     publicKeyBase64: string, keyId: string,
 *                     timestampStatus: 'present'|'skipped'|'error',
 *                     qualifiedTimestampStatus: 'present'|'skipped'|'error' } | null>}
 */
export async function buildWacz(url, captureDate, artifacts, env, options = {}) {
  // Step 1: Build WARC
  const { warcParts, recordMeta } = await buildWarc(url, captureDate, artifacts);

  // Step 2: Build CDXJ index
  const cdxjString = buildCdxj(recordMeta, 'data.warc');
  const cdxjBytes = enc.encode(cdxjString);

  // Step 3: Build pages.jsonl. With hasText, ReplayWeb.page searches the text (phase 0335)
  const { text } = artifacts;
  const pagesJsonl = [
    JSON.stringify({ format: 'json-pages-1.0', id: 'pages', title: 'All Pages', ...(text ? { hasText: true } : {}) }),
    JSON.stringify({ url, ts: captureDate, title: artifacts.title || url, ...(text ? { text } : {}) }),
  ].join('\n') + '\n';
  const pagesBytes = enc.encode(pagesJsonl);

  // Step 4: Compute SHA-256 hash of each file
  const [warcHash, cdxjHash, pagesHash] = await Promise.all([
    sha256(warcParts),
    sha256(cdxjBytes),
    sha256(pagesBytes),
  ]);

  // Step 5: Assemble datapackage.json
  const datapackage = {
    profile: 'data-package',
    wacz_version: '1.1.1',
    title: `WRL capture of ${url}`,
    software: softwareId(),
    created: captureDate,
    mainPageUrl: url,
    mainPageDate: captureDate,
    ...(artifacts.captureSettings ? { captureSettings: artifacts.captureSettings } : {}),
    ...(artifacts.captureQuality ? { captureQuality: artifacts.captureQuality } : {}),
    resources: [
      { name: 'data.warc', path: 'archive/data.warc', hash: warcHash, bytes: byteLength(warcParts) },
      { name: 'index.cdxj', path: 'indexes/index.cdxj', hash: cdxjHash, bytes: cdxjBytes.byteLength },
      { name: 'pages.jsonl', path: 'pages/pages.jsonl', hash: pagesHash, bytes: pagesBytes.byteLength },
    ],
  };

  // Step 6: Sign and timestamp -- graceful degradation without a signing key
  const signed = await signDatapackage(datapackage, captureDate, env, options);
  if (!signed) return null;
  const {
    bundleHash, publicKeyBase64, keyId, timestampStatus, qualifiedTimestampStatus,
    timestampError, qualifiedTimestampError,
  } = signed;
  if (timestampError) await logTimestampFailure(env, 'capture.tsa_fail', env.TSA_URL, timestampError);
  if (qualifiedTimestampError) await logTimestampFailure(env, 'capture.qtsa_fail', env.QUALIFIED_TSA_URL, qualifiedTimestampError);

  // Step 7: Create the ZIP, without compression for all files
  const waczParts = await storedZip([
    ['datapackage.json', [enc.encode(signed.datapackageText)]],
    ['datapackage-digest.json', [enc.encode(signed.digestText)]],
    ['archive/data.warc', warcParts],
    ['indexes/index.cdxj', [cdxjBytes]],
    ['pages/pages.jsonl', [pagesBytes]],
  ]);

  // Step 8: Compute SHA-256 of the final WACZ bytes for content-addressed R2 key
  const waczHash = await sha256(waczParts);

  return {
    waczParts, waczHash, bundleHash, publicKeyBase64, keyId,
    timestampStatus, qualifiedTimestampStatus,
  };
}

/**
 * SHA-256 of the WACZ file itself ("sha256:<hex>"): the file is stored under it
 * and never written again, so it is the hash of what people download. Null for
 * a record without one.
 *
 * @param {{ key?: string }|null|undefined} wacz  The wacz info of a capture record
 * @returns {string|null}
 */
export function waczFileHash(wacz) {
  return wacz?.key?.match(/sha256:[a-f0-9]{64}/)?.[0] ?? null;
}

function logTimestampFailure(env, event, tsaUrl, err) {
  return log(env, 4, 'capture', {
    event,
    tsaUrl,
    errorName: err?.name,
    errorMessage: String(err?.message ?? '').slice(0, 256),
  });
}
