// tva
// Tests for PDF certificate generation and the GET /v1/captures/{id}/certificate endpoint.
//
// Test strategy:
//   - Byte string matching: pdf-lib compresses content streams with FlateDecode (zlib).
//     pdfText() decompresses each stream using fflate's unzlibSync and decodes the
//     resulting PDF content operators. Text in content streams appears as uppercase hex
//     strings, e.g. <4665646572616C> for "Federal". pdfHexContains() converts a plain
//     string to its uppercase hex representation and checks for it in the decompressed
//     stream content.
//   - Signature verification: verifySignature() from src/signing.js verifies the
//     Ed25519 signature returned in the X-Signature-Ed25519 header.
//   - Determinism: same inputs produce byte-identical output; guaranteed by
//     PDFDocument.create({ updateMetadata: false }) and fixed creation dates.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { unzlibSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { createCapture, completeCapture, failCapture, getCapture } from '../src/db.js';
import { generateCertificate } from '../src/certificate.js';
import { getSigningKeys, verifySignature } from '../src/signing.js';
import { htmlVerifyResponse } from '../src/verify-page.js';
import { performVerification } from '../src/verify.js';
import { buildWacz } from '../src/wacz.js';
import { fetchMock } from './fetch-mock.js';
import { stubTsa } from './tsa-stub.js';
import {
  cleanDb,
  seedApiKey,
  seedCapture,
  TEST_TENANT_KEY,
  TEST_TENANT_KEY_B,
} from './fixtures.js';

// ---------------------------------------------------------------------------
// Fixture IDs
// ---------------------------------------------------------------------------

const TENANT_A_ID = 'tenant-cert-a';
const TENANT_B_ID = 'tenant-cert-b';

const CAP_COMPLETE = 'cap_' + 'c'.repeat(32);
const CAP_PENDING  = 'cap_' + '0'.repeat(31) + '1';
const CAP_FAILED   = 'cap_' + 'f'.repeat(32);
const CAP_NO_WACZ  = 'cap_' + '0'.repeat(31) + '2';
const CAP_QUAR     = 'cap_' + '0'.repeat(31) + '3';
const CAP_B        = 'cap_' + 'b'.repeat(32);

const BUNDLE_HASH = 'sha256:' + 'a'.repeat(64);
const KEY_ID      = 'abcd1234';

const WACZ_WITH_TS = {
  key: `captures/${CAP_COMPLETE}/bundle.wacz`,
  bundleHash: BUNDLE_HASH,
  size: 99000,
  keyId: KEY_ID,
  timestampStatus: 'present',
  qualifiedTimestampStatus: null,
};

const ARTIFACTS = {
  screenshot: `captures/${CAP_COMPLETE}/screenshot.png`,
  html: `captures/${CAP_COMPLETE}/rendered.html`,
  headers: `captures/${CAP_COMPLETE}/headers.json`,
};

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(async () => {
  await cleanDb(env.DB);

  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: TENANT_A_ID, scopes: ['capture', 'read'] });
  await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: TENANT_B_ID, scopes: ['capture', 'read'] });

  // Complete capture with WACZ (main fixture)
  await createCapture(env.DB, CAP_COMPLETE, 'https://example.com/cert-test', '1.2.3.4', TENANT_A_ID);
  await completeCapture(env.DB, CAP_COMPLETE, ARTIFACTS, WACZ_WITH_TS);

  // Pending capture (no completedAt, status=pending)
  await createCapture(env.DB, CAP_PENDING, 'https://example.com/pending', '1.2.3.4', TENANT_A_ID);

  // Failed capture
  await createCapture(env.DB, CAP_FAILED, 'https://example.com/failed', '1.2.3.4', TENANT_A_ID);
  await failCapture(env.DB, CAP_FAILED, 'browser timeout', false);

  // Complete capture WITHOUT wacz (artifacts only)
  await createCapture(env.DB, CAP_NO_WACZ, 'https://example.com/no-wacz', '1.2.3.4', TENANT_A_ID);
  await completeCapture(env.DB, CAP_NO_WACZ, {
    screenshot: `captures/${CAP_NO_WACZ}/screenshot.png`,
    html: `captures/${CAP_NO_WACZ}/rendered.html`,
  });

  // Quarantined capture: seed as complete first, then update directly
  await seedCapture(env.DB, CAP_QUAR, {
    tenantId: TENANT_A_ID,
    url: 'https://example.com/quarantined',
    status: 'complete',
    completedAt: new Date().toISOString(),
    wacz: WACZ_WITH_TS,
    artifacts: ARTIFACTS,
  });
  await env.DB.prepare(
    "UPDATE captures SET quarantined = 1, quarantine_reason = 'malware', quarantined_at = ? WHERE id = ?",
  ).bind(new Date().toISOString(), CAP_QUAR).run();

  // Tenant B complete capture with WACZ
  await createCapture(env.DB, CAP_B, 'https://example.com/b', '1.2.3.5', TENANT_B_ID);
  await completeCapture(env.DB, CAP_B, {
    screenshot: `captures/${CAP_B}/screenshot.png`,
    html: `captures/${CAP_B}/rendered.html`,
    headers: `captures/${CAP_B}/headers.json`,
  }, {
    key: `captures/${CAP_B}/bundle.wacz`,
    bundleHash: 'sha256:' + 'b'.repeat(64),
    size: 55000,
    keyId: KEY_ID,
    timestampStatus: 'present',
    qualifiedTimestampStatus: null,
  });
});

// ---------------------------------------------------------------------------
// Helper: build a minimal mock capture record for unit tests
// ---------------------------------------------------------------------------

function mockCapture(overrides = {}) {
  const base = {
    captureId: CAP_COMPLETE,
    url: 'https://example.com/cert-test',
    tenantId: TENANT_A_ID,
    status: 'complete',
    createdAt: '2026-01-15T10:00:00.000Z',
    completedAt: '2026-01-15T10:05:00.000Z',
    renderQuality: 'full',
    wacz: {
      key: `captures/${CAP_COMPLETE}/bundle.wacz`,
      bundleHash: BUNDLE_HASH,
      size: 99000,
      keyId: KEY_ID,
      timestampStatus: 'present',
      qualifiedTimestampStatus: null,
    },
  };
  if (overrides.wacz !== undefined) {
    base.wacz = overrides.wacz;
    delete overrides.wacz;
  }
  return { ...base, ...overrides };
}

// ---------------------------------------------------------------------------
// Helpers: extract and search PDF text content.
//
// pdf-lib saves content streams with FlateDecode (zlib) compression even when
// useObjectStreams: false. Text appears in the decompressed streams as uppercase
// hex strings inside angle brackets, e.g. <46656465...> Tj.
//
// pdfAllText(pdfBytes) -- decompresses all FlateDecode streams and returns the
//   concatenation as a latin1 string. The hex strings like <68747470...> can
//   then be searched via pdfContains().
//
// pdfContains(pdfText, str) -- converts str to its uppercase hex representation
//   and checks whether it appears in the decompressed stream text.
// ---------------------------------------------------------------------------

/**
 * Scan pdfBytes for FlateDecode stream blocks, decompress each with unzlibSync,
 * and return the concatenated decompressed stream text.
 *
 * PDF stream layout: ...>> \n stream \n <zlib-data> \n endstream ...
 * Working directly with the Uint8Array avoids latin1 encode/decode round-trips
 * that can corrupt high bytes in the workers runtime.
 */
function pdfAllText(pdfBytes) {
  // Use TextEncoder to get byte sequences for the markers
  const enc = new TextEncoder();
  const STREAM_MARK  = enc.encode('stream\n');
  const ENDSTREAM_MARK = enc.encode('\nendstream');

  function findBytes(haystack, needle, from) {
    outer: for (let i = from; i <= haystack.length - needle.length; i++) {
      for (let j = 0; j < needle.length; j++) {
        if (haystack[i + j] !== needle[j]) continue outer;
      }
      return i;
    }
    return -1;
  }

  let decompressed = '';
  let pos = 0;
  while (true) {
    const streamPos = findBytes(pdfBytes, STREAM_MARK, pos);
    if (streamPos === -1) break;
    const dataStart = streamPos + STREAM_MARK.length;
    const endPos = findBytes(pdfBytes, ENDSTREAM_MARK, dataStart);
    if (endPos === -1) break;
    try {
      const streamData = pdfBytes.slice(dataStart, endPos);
      const inflated = unzlibSync(streamData);
      decompressed += new TextDecoder('latin1').decode(inflated);
    } catch (_) {
      // Not all streams are FlateDecode; skip on error
    }
    pos = endPos + ENDSTREAM_MARK.length;
  }
  return decompressed;
}

/**
 * Returns true if the decompressed PDF stream content contains `str`.
 * Text in pdf-lib content streams is encoded as uppercase hex strings, so
 * "hello" appears as <68656C6C6F>. This helper converts str to that format
 * and checks for it in the decompressed stream text.
 */
function pdfContains(streamText, str) {
  const hexStr = Array.from(new TextEncoder().encode(str))
    .map(b => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return streamText.toUpperCase().includes(hexStr);
}

/** Convenience: generate, decompress, return checker */
async function pdfStreams(capture, signingKeys, form) {
  const { pdfBytes } = await generateCertificate(capture, signingKeys, 'https://worker.test', { form });
  return pdfAllText(pdfBytes);
}

/** The lines of text with their font, size and place, as pdf-lib writes them. */
function pdfLines(streamText) {
  return [...streamText.matchAll(/\/([A-Za-z-]+)-\d+ ([\d.]+) Tf[\s\S]*?1 0 0 1 ([\d.]+) ([\d.]+) Tm\s*<([0-9A-Fa-f]*)> Tj/g)].map((m) => ({
    font: m[1], size: Number(m[2]), x: Number(m[3]), y: Number(m[4]),
    text: new TextDecoder('windows-1252').decode(Uint8Array.from(m[5].match(/../g) ?? [], (h) => parseInt(h, 16))),
  }));
}

/** The words of the document in one line, so a test doesn't depend on where a line ends. */
async function pdfWords(capture, form) {
  const streams = await pdfStreams(capture, await getSigningKeys(env), form);
  return pdfLines(streams).map((line) => line.text).join(' ').replace(/\s+/g, ' ');
}

// ---------------------------------------------------------------------------
// describe('certificate generation -- determinism')
// ---------------------------------------------------------------------------

describe('certificate generation -- determinism', () => {
  it('same inputs produce byte-identical PDF output', async () => {
    const signingKeys = await getSigningKeys(env);
    const capture = mockCapture();

    const { pdfBytes: first  } = await generateCertificate(capture, signingKeys, 'https://worker.test');
    const { pdfBytes: second } = await generateCertificate(capture, signingKeys, 'https://worker.test');

    expect(first.length).toBe(second.length);
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
  });

  it('different captureId produces different PDF', async () => {
    const signingKeys = await getSigningKeys(env);
    const capA = mockCapture({ captureId: CAP_COMPLETE });
    const capB = mockCapture({ captureId: 'cap_' + 'e'.repeat(32) });

    const { pdfBytes: bytesA } = await generateCertificate(capA, signingKeys, 'https://worker.test');
    const { pdfBytes: bytesB } = await generateCertificate(capB, signingKeys, 'https://worker.test');

    expect(Buffer.from(bytesA).equals(Buffer.from(bytesB))).toBe(false);
  });

  it('different URL produces different PDF', async () => {
    const signingKeys = await getSigningKeys(env);
    const capA = mockCapture({ url: 'https://example.com/page-a' });
    const capB = mockCapture({ url: 'https://example.com/page-b' });

    const { pdfBytes: bytesA } = await generateCertificate(capA, signingKeys, 'https://worker.test');
    const { pdfBytes: bytesB } = await generateCertificate(capB, signingKeys, 'https://worker.test');

    expect(Buffer.from(bytesA).equals(Buffer.from(bytesB))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// describe('certificate generation -- content verification')
// ---------------------------------------------------------------------------

describe('certificate generation -- content verification', () => {
  let signingKeys;
  let capture;
  let streams;

  beforeEach(async () => {
    signingKeys = await getSigningKeys(env);
    capture = mockCapture();
    streams = await pdfStreams(capture, signingKeys);
  });

  it('PDF starts with %PDF- header', async () => {
    const { pdfBytes } = await generateCertificate(capture, signingKeys, 'https://worker.test');
    const header = new TextDecoder().decode(pdfBytes.slice(0, 5));
    expect(header).toBe('%PDF-');
  });

  it('PDF contains captured URL', () => {
    expect(pdfContains(streams, 'https://example.com/cert-test')).toBe(true);
  });

  it('PDF contains capture ID', () => {
    expect(pdfContains(streams, CAP_COMPLETE)).toBe(true);
  });

  it('PDF contains the manifest hash in full, on one line', () => {
    expect(pdfContains(streams, BUNDLE_HASH)).toBe(true);
  });

  it('PDF names Rule 902(13)', () => {
    expect(pdfContains(streams, '902(13)')).toBe(true);
  });

  it('PDF contains operator name (Gerhard Benjamin Peter)', () => {
    expect(pdfContains(streams, 'Gerhard Benjamin Peter')).toBe(true);
  });

  it('PDF contains key fingerprint (keyId)', () => {
    expect(pdfContains(streams, KEY_ID)).toBe(true);
  });

  it('PDF contains verification URL', () => {
    expect(pdfContains(streams, `https://worker.test/v1/verify/${CAP_COMPLETE}`)).toBe(true);
  });
});

describe('certificate generation -- where the capture was made from', () => {
  it('names the Cloudflare data center and country under Capture Identification', async () => {
    const signingKeys = await getSigningKeys(env);
    const streams = await pdfStreams(mockCapture({
      captureSettings: { version: 1, browserLocation: { colo: 'LAX', country: 'US' } },
    }), signingKeys);
    expect(pdfContains(streams, 'Captured from:')).toBe(true);
    expect(pdfContains(streams, 'LAX, US (Cloudflare data center)')).toBe(true);
  });

  it('leaves the line out for a capture without it', async () => {
    const signingKeys = await getSigningKeys(env);
    const streams = await pdfStreams(mockCapture(), signingKeys);
    expect(pdfContains(streams, 'Captured from:')).toBe(false);
  });
});

describe('certificate generation -- final address (phase 0291)', () => {
  it('names the address a redirect ended at under Capture Identification', async () => {
    const signingKeys = await getSigningKeys(env);
    const streams = await pdfStreams(mockCapture({ render: { httpStatus: 200, finalUrl: 'https://example.org/moved/' } }), signingKeys);
    expect(pdfContains(streams, 'Final address:')).toBe(true);
    expect(pdfContains(streams, 'https://example.org/moved/')).toBe(true);
  });

  it('leaves the line out when the page stayed at the requested URL', async () => {
    const signingKeys = await getSigningKeys(env);
    const streams = await pdfStreams(mockCapture({ render: { httpStatus: 200 } }), signingKeys);
    expect(pdfContains(streams, 'Final address:')).toBe(false);
  });
});

describe('certificate generation -- where the response headers come from (phase 0342)', () => {
  const artifacts = { headers: 'captures/x/headers.json' };

  it('says for an older capture that WRL fetched them in a separate request', async () => {
    const streams = await pdfStreams(mockCapture({ artifacts, captureSettings: { version: 1 } }), await getSigningKeys(env));
    expect(pdfContains(streams, 'separate request')).toBe(true);
  });

  it('says that the browser received them with the page', async () => {
    const streams = await pdfStreams(mockCapture({ artifacts, captureSettings: { version: 1, headersSource: 'browser' } }), await getSigningKeys(env));
    expect(pdfContains(streams, 'separate request')).toBe(false);
    expect(pdfContains(streams, 'not recorded')).toBe(false);
  });

  it('says that they were not recorded for a capture without them', async () => {
    const words = await pdfWords(mockCapture({ artifacts: { html: 'captures/x/rendered.html' }, captureSettings: { version: 1 } }));
    expect(words).toContain('WRL also records the HTML of the page as the browser had it. The HTTP response headers were not recorded for this capture.');
    expect(words).not.toContain('headers the browser received');
  });
});

describe('certificate generation -- further screenshots (phase 0330)', () => {
  const moreScreenshots = [{ from: 8000, to: 16000 }, { from: 16000, to: 18200 }];

  it('says how a long page was recorded', async () => {
    const streams = await pdfStreams(mockCapture({ render: { httpStatus: 200, screenshotClipped: false, pageHeight: 18200, screenshotHeight: 18200, moreScreenshots } }), await getSigningKeys(env));
    expect(pdfContains(streams, 'scrolled down and took 2')).toBe(true);
  });

  it('says nothing about them for a page that fits into one', async () => {
    const streams = await pdfStreams(mockCapture({ render: { httpStatus: 200 } }), await getSigningKeys(env));
    expect(pdfContains(streams, 'scrolled down')).toBe(false);
  });
});

describe('certificate generation -- a popup over the page (phase 0331)', () => {
  const words = (popup) => pdfWords(mockCapture({ render: { httpStatus: 200, overlayCoverage: 1, popup } }));
  const PRESSED = 'After the first screenshot and the HTML were recorded, WRL pressed the Escape key once.';

  it('says that WRL pressed Escape, and what came of it', async () => {
    expect(await words({ pressed: 'Escape', closed: true, screenshotHeight: 8000 })).toContain(`${PRESSED} It closed, and WRL took another screenshot of the top of the page.`);
    expect(await words({ pressed: 'Escape', closed: false })).toContain(`${PRESSED} It did not close.`);
  });

  it('says nothing about it when WRL pressed nothing', async () => {
    expect(await words(undefined)).not.toContain('Escape');
  });
});

describe('certificate generation -- fetch capture (backlog #58)', () => {
  it('describes fetching the file instead of rendering it in a browser', async () => {
    const signingKeys = await getSigningKeys(env);
    const streams = await pdfStreams(mockCapture({ captureSettings: { version: 1, method: 'fetch' } }), signingKeys);
    expect(pdfContains(streams, 'answered with a file')).toBe(true);
    expect(pdfContains(streams, 'WRL scrolls the page')).toBe(false);
  });

  it('says the browser received the file when it loaded it', async () => {
    const signingKeys = await getSigningKeys(env);
    const streams = await pdfStreams(mockCapture({ captureSettings: { version: 1, method: 'fetch', fetchedBy: 'browser' } }), signingKeys);
    expect(pdfContains(streams, 'The browser received the file')).toBe(true);
  });
});

describe('certificate generation -- blank part of the screenshot (phase 0329)', () => {
  it('says where nothing is drawn', async () => {
    const signingKeys = await getSigningKeys(env);
    const streams = await pdfStreams(mockCapture({ renderQuality: 'partial', render: { screenshotBlank: [{ from: 752, to: 6361 }] } }), signingKeys);
    expect(pdfContains(streams, 'The screenshot is blank from 752 to 6,361 px')).toBe(true);
    // Partial for that reason only
    expect(pdfContains(streams, 'did not finish loading')).toBe(false);
  });
});

describe('certificate generation -- page that scrolls inside a box (phase 0373)', () => {
  it('says how much of the box shows, and does not call it the whole height of the page', async () => {
    const words = await pdfWords(mockCapture({ render: { pageHeight: 720, screenshotHeight: 720, screenshotClipped: false, scrollBox: { shown: 612, height: 2575 } } }));
    expect(words).toContain('The page has a box that scrolls, and the screenshot shows 612 of the 2,575 px in it. The HTML has the rest if the page had loaded it.');
    expect(words).not.toContain('whole height of the page');
  });
});

describe('certificate generation -- another screenshot in place of the last one (phase 0308)', () => {
  it('says that the screenshot and the HTML are from an earlier moment', async () => {
    const words = await pdfWords(mockCapture({ renderQuality: 'partial', render: { screenshotFallback: 'earlier' } }));
    expect(words).toContain('The page stopped answering before the last screenshot');
    expect(words).toContain('from the moment before the cookie banner was answered');
  });

  it('says that the screenshot shows only the window', async () => {
    const words = await pdfWords(mockCapture({ renderQuality: 'partial', render: { screenshotFallback: 'window' } }));
    expect(words).toContain('could not take a screenshot of the whole page');
  });

  it('says nothing otherwise', async () => {
    const words = await pdfWords(mockCapture({ render: { httpStatus: 200 } }));
    expect(words).not.toContain('from the moment before');
    expect(words).not.toContain('could not take a screenshot');
  });
});

describe('certificate generation -- who signs (phase 0326)', () => {
  it('is for the person who ordered the capture, unless another form is asked for', async () => {
    const words = await pdfWords(mockCapture());
    expect(words).toContain('DECLARATION OF THE PERSON WHO ORDERED THE CAPTURE');
    expect(words).toContain('On 2026-01-15 10:00:00 UTC I entered this address in Web Resource Ledger (WRL)');
    expect(words).toContain('fairly shows what I saw');
    expect(words).toBe(await pdfWords(mockCapture(), 'requester'));
  });

  it('marks the description of the process as written by WRL', async () => {
    for (const form of ['requester', 'qualified-person']) {
      const words = await pdfWords(mockCapture(), form);
      expect(words).toContain('ATTACHMENT A: DESCRIPTION BY WEB RESOURCE LEDGER');
      expect(words).toContain('WRL wrote this attachment. The person who signs did not.');
    }
  });

  it('has a form for another qualified person', async () => {
    const words = await pdfWords(mockCapture(), 'qualified-person');
    expect(words).toContain('CERTIFICATION BY A QUALIFIED PERSON');
    expect(words).toContain('produces an accurate result');
    expect(words).not.toContain('I entered this address');
  });

  it('makes nobody an officer of Web Resource Ledger', async () => {
    for (const form of ['requester', 'qualified-person']) {
      const words = await pdfWords(mockCapture(), form);
      expect(words).not.toMatch(/I am [^.]*of Web Resource Ledger/);
    }
  });

  it('has the wording of 28 U.S.C. 1746 for signers inside and outside the United States', async () => {
    for (const form of ['requester', 'qualified-person']) {
      const words = await pdfWords(mockCapture(), form);
      expect(words).toContain('I declare under penalty of perjury that the foregoing is true and correct. Executed on');
      expect(words).toContain('I declare under penalty of perjury under the laws of the United States of America that the foregoing is true and correct. Executed on');
    }
  });

  it('says that a lawyer should read it first and that WRL gives no legal advice', async () => {
    for (const form of ['requester', 'qualified-person']) {
      const words = await pdfWords(mockCapture(), form);
      expect(words).toContain('Have a lawyer read it');
      expect(words).toContain('WRL gives no legal advice');
    }
  });

  it('says how the capture was ordered when nobody entered the address', async () => {
    const schedule = await pdfWords(mockCapture({ scheduleId: 'sch_' + '1'.repeat(32), crawlId: 'crl_' + '1'.repeat(32) }));
    expect(schedule).toContain('I set up a schedule in Web Resource Ledger (WRL)');
    const crawl = await pdfWords(mockCapture({ crawlId: 'crl_' + '1'.repeat(32) }));
    expect(crawl).toContain('I started a crawl of a website in Web Resource Ledger (WRL)');
    const site = await pdfWords(mockCapture({ source: 'check' }));
    expect(site).toContain('I set up Web Resource Ledger (WRL) to capture pages of a website by itself');
    for (const words of [schedule, crawl, site]) expect(words).not.toContain('I entered this address');
  });

  it('reads the crawl and the site setting of a capture from its row', async () => {
    await env.DB.prepare("UPDATE captures SET source = 'publish' WHERE id = ?").bind(CAP_COMPLETE).run();
    expect(await getCapture(env.DB, CAP_COMPLETE)).toMatchObject({ source: 'publish', crawlId: null });
  });
});

describe('certificate generation -- what the capture shows (phase 0326)', () => {
  const words = (render, more = {}) => pdfWords(mockCapture({ render, ...more }));

  it('says how much of the page the screenshot shows', async () => {
    expect(await words({ screenshotClipped: true, screenshotHeight: 8000, pageHeight: 20694 }))
      .toContain('The screenshot shows the top 8,000 px of a 20,694 px page. The HTML in the file has the whole page.');
    expect(await words({ screenshotClipped: false, screenshotHeight: 3210, pageHeight: 3210 }))
      .toContain('The screenshot shows the whole height of the page, 3,210 px.');
    const old = await words(null);
    expect(old).toContain('WRL did not record how much of the page the screenshot shows.');
  });

  it('says full-page nowhere', async () => {
    for (const form of ['requester', 'qualified-person']) {
      expect(await pdfWords(mockCapture({ render: { screenshotClipped: true, screenshotHeight: 8000, pageHeight: 20694 } }), form)).not.toMatch(/full[- ]page/i);
    }
  });

  it('says that WRL answered a cookie banner, and how', async () => {
    const consent = (value) => words({ httpStatus: 200 }, { captureSettings: { version: 1, consent: value } });
    expect(await consent({ result: 'success', cmpDetected: 'Onetrust' })).toContain('WRL declined a cookie banner (Onetrust). The screenshot shows the page after that.');
    expect(await consent({ result: 'success', library: 'wrl-consent-wall', route: 'decline', button: 'Reject all' })).toContain('WRL declined a cookie banner with the button "Reject all".');
    expect(await consent({ result: 'accepted', library: 'wrl-consent-wall', route: 'accept', button: 'Accept' })).toContain('The cookie banner offered no way to decline, so WRL accepted it with the button "Accept".');
    expect(await consent({ result: 'failed' })).toContain('WRL found a cookie banner and could not close it.');
    expect(await consent({ result: 'paywall' })).toContain('the site then covered the page with an offer to subscribe');
    expect(await consent({ result: 'notDetected' })).not.toContain('cookie banner (');
  });

  it('leaves out the text of a button the font has no letters for', async () => {
    const text = await words({ httpStatus: 200 }, { captureSettings: { version: 1, consent: { result: 'success', library: 'wrl-consent-wall', route: 'decline', button: 'Отклонить' } } });
    expect(text).toContain('WRL declined a cookie banner. The screenshot shows the page after that.');
  });

  it('says that something covered the page, that it asked for a login and that the site answered with an error', async () => {
    expect(await words({ overlayCoverage: 1 })).toContain('covered 100% of it when the screenshot was taken. WRL did not close them.');
    expect(await words({ overlayCoverage: 1, popup: { pressed: 'Escape', closed: true, screenshotHeight: 8000 } }))
      .toContain('covered 100% of it when the screenshot was taken. WRL then pressed Escape, and another screenshot shows the page without them.');
    expect(await words({ overlayCoverage: 1, popup: { pressed: 'Escape', closed: true } }))
      .toContain('WRL then pressed Escape, which closed them, but has no screenshot of that.');
    expect(await words({ overlayCoverage: 1, popup: { pressed: 'Escape', closed: false } })).toContain('WRL then pressed Escape, which did not close them.');
    expect(await words({ overlayCoverage: 0.1 })).not.toContain('covered 10%');
    expect(await words({ loginWall: 'dialog' })).toContain('A login dialog was open over the page.');
    expect(await words({ loginWall: 'form' })).toContain('The page is a login form.');
    expect(await words({ httpStatus: 403 })).toContain('The site answered with HTTP 403.');
    expect(await words({ httpStatus: 200 })).not.toContain('The site answered with HTTP 200');
  });

  it('says that the screenshot has one pixel per CSS pixel, and that the pieces are shorter (phase 0375)', async () => {
    const note = 'The screenshot has one pixel per CSS pixel instead of two. WRL takes it like that when the larger one is too much for its browser, and when it tries a page again.';
    expect(await words({ screenshotScale: 1 })).toContain(note);
    expect(await words({})).not.toContain('one pixel per CSS pixel');
    const pieces = await words({ screenshotScale: 1, moreScreenshots: [{ from: 4000, to: 8000 }, { from: 8000, to: 9000 }] });
    expect(pieces).toContain('from the top of the page down to a fixed limit, which was 4,000 CSS pixels for this capture. This page is longer, so WRL scrolled down and took 2 further screenshots.');
  });

  it('says why a capture is partial, and what WRL held back', async () => {
    expect(await words({ timedOut: true }, { renderQuality: 'partial' })).toContain('The page did not finish loading in time.');
    expect(await words({ subresourceLimitReached: true }, { renderQuality: 'partial' })).toContain('more requests than WRL allows');
    expect(await words({ sizeLimitReached: true }, { renderQuality: 'partial' })).toContain('more data than WRL allows');
    expect(await words({ requestsHeldBack: 3 })).toContain('WRL held back 3 requests');
    expect(await words({ paywallSignals: ['piano'] })).toContain('signs of a paywall: a Piano paywall');
  });

  it('uses the sentences of the verification page', async () => {
    const page = await htmlVerifyResponse(CAP_COMPLETE, 'https://worker.test', 'no-store').text();
    for (const sentence of [
      'A login dialog was open over the page. WRL does not sign in and did not close it, so the capture shows what a visitor without an account sees first.',
      'The page is a login form. WRL does not sign in, so the capture shows what a visitor without an account sees.',
      'The capture shows that answer, which can be an error page or a block page instead of the page itself.',
    ]) {
      expect(page).toContain(sentence);
      const text = await words({ loginWall: sentence.startsWith('A login') ? 'dialog' : 'form', httpStatus: 403 });
      expect(text).toContain(sentence);
    }
  });
});

describe('certificate generation -- the two hashes (phase 0326)', () => {
  const FILE_HASH = 'sha256:' + 'd'.repeat(64);

  it('names the manifest hash for what it is and adds the SHA-256 of the file', async () => {
    const words = await pdfWords(mockCapture({ wacz: { ...WACZ_WITH_TS, key: `captures/${FILE_HASH}.wacz` } }));
    expect(words).not.toMatch(/hash of the complete/i);
    expect(words).toContain(`SHA-256 of the WACZ file: ${FILE_HASH}`);
    expect(words).toContain(`Manifest hash (SHA-256): ${BUNDLE_HASH}`);
    expect(words).toContain('99,000 bytes');
  });

  it('leaves the file hash out when the record has none', async () => {
    expect(await pdfWords(mockCapture())).not.toContain('SHA-256 of the WACZ file:');
  });

  it('GET /v1/captures/{id} has the SHA-256 of the file as wacz.sha256', async () => {
    await env.DB.prepare('UPDATE captures SET wacz = ? WHERE id = ?').bind(JSON.stringify({ ...WACZ_WITH_TS, key: `captures/${FILE_HASH}.wacz` }), CAP_COMPLETE).run();
    const body = await (await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}`)).json();
    expect(body.wacz.sha256).toBe(FILE_HASH);
    expect(body.wacz.bundleHash).toBe(BUNDLE_HASH);
  });
});

describe('certificate generation -- layout (phase 0326)', () => {
  // What letter (612 x 792 pt) and A4 (595 x 842 pt) have in common, less a
  // quarter of an inch that many printers leave white
  const LEFT = 18, RIGHT = 595 - 18, BOTTOM = 18, TOP = 792 - 18;

  it('keeps every line on the paper, letter or A4, with the longest addresses', async () => {
    const long = 'https://www.example.com/shop/products/' + 'a-very-long-name-'.repeat(20) + '?utm=' + '%D0%A1'.repeat(60);
    const capture = mockCapture({
      url: long,
      render: { finalUrl: long + '/final', screenshotClipped: true, screenshotHeight: 8000, pageHeight: 20694, httpStatus: 403, overlayCoverage: 1 },
      wacz: { ...WACZ_WITH_TS, key: `captures/${'sha256:' + 'd'.repeat(64)}.wacz` },
    });
    const doc = await PDFDocument.create();
    const fonts = {
      Helvetica: await doc.embedFont(StandardFonts.Helvetica),
      'Helvetica-Bold': await doc.embedFont(StandardFonts.HelveticaBold),
      'Helvetica-Oblique': await doc.embedFont(StandardFonts.HelveticaOblique),
      Courier: await doc.embedFont(StandardFonts.Courier),
    };
    for (const form of ['requester', 'qualified-person']) {
      const { pdfBytes } = await generateCertificate(capture, await getSigningKeys(env), 'https://verify-staging.webresourceledger.com', { form });
      const lines = pdfLines(pdfAllText(pdfBytes));
      expect(lines.length).toBeGreaterThan(80);
      for (const line of lines) {
        const end = line.x + fonts[line.font].widthOfTextAtSize(line.text, line.size);
        expect(line.x, line.text).toBeGreaterThanOrEqual(LEFT);
        expect(end, line.text).toBeLessThanOrEqual(RIGHT);
        expect(line.y, line.text).toBeGreaterThanOrEqual(BOTTOM);
        expect(line.y + line.size, line.text).toBeLessThanOrEqual(TOP);
      }
      const all = lines.map((line) => line.text).join('');
      expect(all).toContain(long);
      expect(all).toContain(`https://verify-staging.webresourceledger.com/v1/verify/${CAP_COMPLETE}`);
    }
  });

  it('links the verification address', async () => {
    const { pdfBytes } = await generateCertificate(mockCapture(), await getSigningKeys(env), 'https://worker.test');
    expect(new TextDecoder('latin1').decode(pdfBytes)).toContain(`/URI (https://worker.test/v1/verify/${CAP_COMPLETE})`);
  });
});

describe('certificate generation -- viewport (backlog #66)', () => {
  it('names the viewport under Capture Identification', async () => {
    const signingKeys = await getSigningKeys(env);
    const streams = await pdfStreams(mockCapture({
      captureSettings: { version: 1, viewport: { width: 390, height: 844 } },
    }), signingKeys);
    expect(pdfContains(streams, 'Window:')).toBe(true);
    expect(pdfContains(streams, '390 x 844 CSS pixels')).toBe(true);
  });

  it('leaves the line out for a capture without it', async () => {
    const signingKeys = await getSigningKeys(env);
    const streams = await pdfStreams(mockCapture(), signingKeys);
    expect(pdfContains(streams, 'Window:')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// describe('certificate generation -- timestamp variations')
// ---------------------------------------------------------------------------

describe('certificate generation -- timestamp variations', () => {
  let signingKeys;

  beforeEach(async () => {
    signingKeys = await getSigningKeys(env);
  });

  it('RFC 3161 timestamp present: PDF includes TSA details', async () => {
    const capture = mockCapture({ wacz: { ...WACZ_WITH_TS, timestampStatus: 'present' } });
    const streams = await pdfStreams(capture, signingKeys);
    expect(pdfContains(streams, 'RFC 3161')).toBe(true);
    expect(pdfContains(streams, 'timestamp authority')).toBe(true);
  });

  it('RFC 3161 timestamp error: PDF includes "could not be obtained" text', async () => {
    const capture = mockCapture({ wacz: { ...WACZ_WITH_TS, timestampStatus: 'error' } });
    const streams = await pdfStreams(capture, signingKeys);
    expect(pdfContains(streams, 'could not be obtained')).toBe(true);
  });

  it('RFC 3161 timestamp skipped: PDF includes "No independent timestamp" text', async () => {
    const capture = mockCapture({ wacz: { ...WACZ_WITH_TS, timestampStatus: 'skipped' } });
    const streams = await pdfStreams(capture, signingKeys);
    expect(pdfContains(streams, 'No independent timestamp')).toBe(true);
  });

  it('eIDAS qualified present: PDF includes eIDAS reference', async () => {
    const capture = mockCapture({
      wacz: { ...WACZ_WITH_TS, qualifiedTimestampStatus: 'present' },
    });
    const streams = await pdfStreams(capture, signingKeys);
    expect(pdfContains(streams, 'eIDAS')).toBe(true);
  });

  // A person who signs has to see what the timestamps say, not only that there are some (phase 0326)
  it('names the time and the authority of each timestamp', async () => {
    const capture = mockCapture({ wacz: { ...WACZ_WITH_TS, qualifiedTimestampStatus: 'present' } });
    const { pdfBytes } = await generateCertificate(capture, signingKeys, 'https://worker.test', {
      timestamps: {
        timestamp: { genTime: '2026-01-15T10:05:03.000Z', tsa: 'http://timestamp.digicert.com' },
        qualifiedTimestamp: { genTime: '2026-01-15T10:05:04.000Z', tsa: 'https://timestamp.sectigo.com/qualified' },
      },
    });
    const words = pdfLines(pdfAllText(pdfBytes)).map((line) => line.text).join(' ').replace(/\s+/g, ' ');
    expect(words).toContain('the timestamp authority at http://timestamp.digicert.com signed the manifest hash on 2026-01-15 10:05:03 UTC');
    expect(words).toContain('the qualified trust service provider at https://timestamp.sectigo.com/qualified signed the manifest hash on 2026-01-15 10:05:04 UTC');
  });

  it('says where the time is when it could not be read', async () => {
    expect(await pdfWords(mockCapture())).toContain('Its time is in the WACZ file and on the verification page.');
  });

  it('says what the person who orders a capture can choose, and that a capture can be deleted', async () => {
    const words = await pdfWords(mockCapture());
    expect(words).toContain('chooses the address, the moment and, if they want, the size of the window');
    expect(words).toContain('Captures can be deleted, so keep a copy of the file.');
    expect(words).not.toMatch(/hardware|immutabl/i);
  });

  it('no qualified timestamp: PDF does not contain eIDAS section text', async () => {
    const capture = mockCapture({
      wacz: { ...WACZ_WITH_TS, qualifiedTimestampStatus: null },
    });
    const streams = await pdfStreams(capture, signingKeys);
    expect(pdfContains(streams, 'eIDAS')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// describe('certificate generation -- signature')
// ---------------------------------------------------------------------------

describe('certificate generation -- signature', () => {
  it('certificate bytes are signed with Ed25519 key', async () => {
    const signingKeys = await getSigningKeys(env);
    const capture = mockCapture();
    const { pdfBytes, signature } = await generateCertificate(capture, signingKeys, 'https://worker.test');

    expect(typeof signature).toBe('string');
    expect(signature.length).toBeGreaterThan(0);
    // Base64-decode to verify it is a 64-byte Ed25519 signature
    const sigBytes = Uint8Array.from(atob(signature), c => c.charCodeAt(0));
    expect(sigBytes.length).toBe(64);
  });

  it('signature verifies against PDF bytes', async () => {
    const signingKeys = await getSigningKeys(env);
    const capture = mockCapture();
    const { pdfBytes, signature } = await generateCertificate(capture, signingKeys, 'https://worker.test');

    const valid = await verifySignature(signingKeys.publicKeyBytes, pdfBytes, signature);
    expect(valid).toBe(true);
  });

  it('tampered PDF bytes fail verification', async () => {
    const signingKeys = await getSigningKeys(env);
    const capture = mockCapture();
    const { pdfBytes, signature } = await generateCertificate(capture, signingKeys, 'https://worker.test');

    // Flip a byte near the middle of the PDF
    const tampered = new Uint8Array(pdfBytes);
    tampered[Math.floor(tampered.length / 2)] ^= 0xff;

    const valid = await verifySignature(signingKeys.publicKeyBytes, tampered, signature);
    expect(valid).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// describe('GET /v1/captures/{id}/certificate -- happy path')
// ---------------------------------------------------------------------------

describe('GET /v1/captures/{id}/certificate -- happy path', () => {
  afterEach(() => fetchMock.deactivate());

  it('reads the time of the timestamp from the bundle', async () => {
    fetchMock.activate();
    stubTsa(fetchMock, env.TSA_URL);
    const made = await buildWacz('https://example.com/', '2026-01-15T10:05:00.000Z', {
      screenshotBefore: new Uint8Array([1]), screenshotAfter: null, html: '<p>Hello</p>', headers: null, captureSettings: null,
    }, { ...env, QUALIFIED_TSA_URL: undefined });
    const key = `captures/${made.waczHash}.wacz`;
    const id = 'cap_0326032603260326032603260326abcd';
    await env.BUCKET.put(key, await new Blob(made.waczParts).arrayBuffer());
    await seedCapture(env.DB, id, {
      tenantId: TENANT_A_ID, status: 'complete',
      wacz: { key, bundleHash: made.bundleHash, size: 1, keyId: made.keyId, timestampStatus: made.timestampStatus },
    });
    const { result } = await performVerification(env, id);
    const time = result.capture.timestamp.genTime.replace('T', ' ').slice(0, 19);

    const res = await SELF.fetch(`https://worker.test/v1/captures/${id}/certificate`);
    const words = pdfLines(pdfAllText(new Uint8Array(await res.arrayBuffer()))).map((line) => line.text).join(' ').replace(/\s+/g, ' ');
    expect(words).toContain(`the timestamp authority at ${env.TSA_URL} signed the manifest hash on ${time} UTC`);
  });

  it('returns 200 for complete capture with WACZ', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate`);
    expect(res.status).toBe(200);
  });

  it('Content-Type is application/pdf', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate`);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
  });

  it('Content-Disposition is attachment with correct filename', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate`);
    const cd = res.headers.get('Content-Disposition');
    expect(cd).toContain('attachment');
    expect(cd).toContain(`certificate-${CAP_COMPLETE}.pdf`);
    const other = await SELF.fetch(`https://example.com/v1/captures/${CAP_COMPLETE}/certificate?form=qualified-person`);
    expect(other.headers.get('Content-Disposition')).toContain(`certificate-${CAP_COMPLETE}-qualified-person.pdf`);
  });

  it('response body starts with %PDF-', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate`);
    const buf = await res.arrayBuffer();
    const header = new TextDecoder().decode(new Uint8Array(buf).slice(0, 5));
    expect(header).toBe('%PDF-');
  });

  it('X-Signature-Ed25519 header is present', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate`);
    expect(res.headers.get('X-Signature-Ed25519')).toBeTruthy();
  });

  it('X-Signature-Key-Id header matches keyId from signing keys', async () => {
    const signingKeys = await getSigningKeys(env);
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate`);
    expect(res.headers.get('X-Signature-Key-Id')).toBe(signingKeys.keyId);
  });

  it('Access-Control-Expose-Headers includes signature headers', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate`);
    const exposed = res.headers.get('Access-Control-Expose-Headers') ?? '';
    expect(exposed).toContain('X-Signature-Ed25519');
    expect(exposed).toContain('X-Signature-Key-Id');
  });

  it('signature in header verifies against response body bytes', async () => {
    const signingKeys = await getSigningKeys(env);
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate`);
    const signature = res.headers.get('X-Signature-Ed25519');
    const buf = await res.arrayBuffer();
    const pdfBytes = new Uint8Array(buf);

    const valid = await verifySignature(signingKeys.publicKeyBytes, pdfBytes, signature);
    expect(valid).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// describe('GET /v1/captures/{id}/certificate -- error cases')
// ---------------------------------------------------------------------------

describe('GET /v1/captures/{id}/certificate -- the two forms (phase 0326)', () => {
  const get = (query) => SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate${query}`);

  it('takes form=requester and form=qualified-person, and the first is the default', async () => {
    const [plain, requester, qualified] = await Promise.all(['', '?form=requester', '?form=qualified-person'].map(async (query) => {
      const res = await get(query);
      expect(res.status).toBe(200);
      return Buffer.from(await res.arrayBuffer());
    }));
    expect(plain.equals(requester)).toBe(true);
    expect(plain.equals(qualified)).toBe(false);
  });

  it('refuses another form with 400', async () => {
    const res = await get('?form=notary');
    expect(res.status).toBe(400);
    expect((await res.json()).detail).toBe("Query parameter 'form' must be 'requester' or 'qualified-person'.");
  });
});

describe('GET /v1/captures/{id}/certificate -- error cases', () => {
  it('pending capture returns 404', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_PENDING}/certificate`);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body).toHaveProperty('detail');
  });

  it('failed capture returns 404', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_FAILED}/certificate`);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body).toHaveProperty('detail');
  });

  it('quarantined capture returns 451 with quarantineReason', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_QUAR}/certificate`);
    expect(res.status).toBe(451);
    const body = await res.json();
    expect(body).toHaveProperty('quarantineReason');
    expect(body.quarantineReason).toBe('malware');
  });

  it('complete capture without WACZ returns 404', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_NO_WACZ}/certificate`);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body).toHaveProperty('detail');
  });

  it('non-existent capture returns 404', async () => {
    const unknownId = 'cap_' + '9'.repeat(32);
    const res = await SELF.fetch(`https://worker.test/v1/captures/${unknownId}/certificate`);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body).toHaveProperty('detail');
  });

  it('cross-tenant 404 is identical to non-existent capture 404 (no enumeration)', async () => {
    const unknownId = 'cap_' + '9'.repeat(32);

    // Tenant B tries to access tenant A's capture
    const crossTenantRes = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY_B}` },
    });
    // Tenant A asks for a capture that doesn't exist
    const notFoundRes = await SELF.fetch(`https://worker.test/v1/captures/${unknownId}/certificate`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` },
    });

    expect(crossTenantRes.status).toBe(404);
    expect(notFoundRes.status).toBe(404);

    const crossBody = await crossTenantRes.json();
    const notFoundBody = await notFoundRes.json();
    expect(crossBody.detail).toBe(notFoundBody.detail);
  });
});

// ---------------------------------------------------------------------------
// describe('GET /v1/captures/{id}/certificate -- tenant isolation')
// ---------------------------------------------------------------------------

describe('GET /v1/captures/{id}/certificate -- tenant isolation', () => {
  it('unauthenticated access returns 200 (public endpoint)', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate`);
    expect(res.status).toBe(200);
  });

  it('authenticated owner returns 200', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY}` },
    });
    expect(res.status).toBe(200);
  });

  it('authenticated cross-tenant returns 404', async () => {
    // Tenant B tries to access tenant A's capture
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate`, {
      headers: { Authorization: `Bearer ${TEST_TENANT_KEY_B}` },
    });
    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// describe('GET /v1/captures/{id}/certificate -- caching')
// ---------------------------------------------------------------------------

describe('GET /v1/captures/{id}/certificate -- caching', () => {
  it('is cached for an hour, because the text of the form can change', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}/certificate`);
    expect(res.status).toBe(200);
    const cc = res.headers.get('Cache-Control');
    expect(cc).toBe('public, max-age=3600');
  });

  it('Cache-Control is no-store for 404 errors', async () => {
    const unknownId = 'cap_' + '9'.repeat(32);
    const res = await SELF.fetch(`https://worker.test/v1/captures/${unknownId}/certificate`);
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('Cache-Control is no-store for 451 quarantine response', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_QUAR}/certificate`);
    expect(res.status).toBe(451);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
});

// ---------------------------------------------------------------------------
// describe('certificateUrl in GET /v1/captures/{id}')
// ---------------------------------------------------------------------------

describe('certificateUrl in GET /v1/captures/{id}', () => {
  it('certificateUrl present when WACZ exists', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_COMPLETE}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.certificateUrl).toBeDefined();
    expect(body.certificateUrl).toContain(CAP_COMPLETE);
    expect(body.certificateUrl).toContain('/certificate');
  });

  it('certificateUrl absent when no WACZ (complete capture without wacz)', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/captures/${CAP_NO_WACZ}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.certificateUrl).toBeUndefined();
  });
});
