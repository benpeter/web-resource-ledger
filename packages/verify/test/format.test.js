/**
 * format.test.js -- Output formatting tests
 *
 * Tests formatHuman(), formatJson(), and formatJsonError() from lib/format.js.
 *
 * Because these functions write to process.stdout, we capture stdout using
 * a pipe-and-restore approach.
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { formatHuman, formatJson, formatJsonError } from '../lib/format.js';

// ---------------------------------------------------------------------------
// Stdout capture helper
// ---------------------------------------------------------------------------

let stdoutOutput = '';
let originalWrite;

function captureStdout() {
  stdoutOutput = '';
  originalWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk) => {
    stdoutOutput += typeof chunk === 'string' ? chunk : chunk.toString();
    return true;
  };
}

function restoreStdout() {
  if (originalWrite) {
    process.stdout.write = originalWrite;
    originalWrite = null;
  }
}

// ---------------------------------------------------------------------------
// Test data factories
// ---------------------------------------------------------------------------

function makePassResult(source = 'test.wacz') {
  return {
    verified: true,
    checks: [
      { name: 'artifactHashes', status: 'pass' },
      { name: 'bundleHash', status: 'pass' },
      { name: 'signature', status: 'pass' },
    ],
    capture: {
      bundleHash: 'sha256:' + 'a'.repeat(64),
      signature: 'dGVzdA==',
      publicKey: 'dGVzdHB1YmxpY2tleQ==',
      signedAt: '2026-03-16T12:00:00.000Z',
    },
    keyResolution: {
      keyId: 'aabbccdd',
      source: 'pinned',
      origin: null,
      endpoint: null,
    },
    source,
  };
}

function makeStampedResult() {
  const result = makePassResult();
  result.checks.push({ name: 'timestamp', status: 'pass' }, { name: 'timestampChain', status: 'pass' });
  return result;
}

function makeFailResult(source = 'test.wacz') {
  return {
    verified: false,
    checks: [
      { name: 'artifactHashes', status: 'fail', detail: 'One or more artifact hashes do not match' },
      { name: 'bundleHash', status: 'pass' },
      { name: 'signature', status: 'pass' },
    ],
    capture: {
      bundleHash: 'sha256:' + 'b'.repeat(64),
      signature: 'dGVzdA==',
      publicKey: 'dGVzdHB1YmxpY2tleQ==',
      signedAt: '2026-03-16T12:00:00.000Z',
    },
    keyResolution: {
      keyId: 'aabbccdd',
      source: 'pinned',
      origin: null,
      endpoint: null,
    },
    source,
  };
}

function makeSkipResult(source = 'test.wacz') {
  return {
    verified: true,
    checks: [
      { name: 'artifactHashes', status: 'pass' },
      { name: 'bundleHash', status: 'pass' },
      { name: 'signature', status: 'pass' },
      { name: 'timestamp', status: 'skip', detail: 'No independent timestamp was obtained for this capture' },
    ],
    capture: {
      bundleHash: 'sha256:' + 'c'.repeat(64),
      signature: 'dGVzdA==',
      publicKey: 'dGVzdHB1YmxpY2tleQ==',
      signedAt: '2026-03-16T12:00:00.000Z',
    },
    keyResolution: {
      keyId: 'aabbccdd',
      source: 'pinned',
      origin: null,
      endpoint: null,
    },
    source,
  };
}

// ---------------------------------------------------------------------------
// formatHuman tests
// ---------------------------------------------------------------------------

describe('formatHuman -- verdict header', () => {
  beforeEach(captureStdout);
  afterEach(restoreStdout);

  it('starts with "Verified" on success', () => {
    formatHuman(makeStampedResult(), { noColor: true });
    assert.match(stdoutOutput, /^Verified {2}test\.wacz/);
  });

  it('says who states the date when there is no timestamp', () => {
    for (const result of [makePassResult(), makeSkipResult()]) {
      stdoutOutput = '';
      formatHuman(result, { noColor: true });
      assert.match(stdoutOutput, /^Unchanged since it was signed, date stated by WRL only {2}test\.wacz/);
    }
  });

  it('starts with "FAILED" on failure', () => {
    formatHuman(makeFailResult(), { noColor: true });
    assert.match(stdoutOutput, /^FAILED/);
  });

  it('includes the source filename in header', () => {
    formatHuman(makePassResult('my-capture.wacz'), { noColor: true });
    assert.match(stdoutOutput, /my-capture\.wacz/);
  });
});

describe('formatHuman -- check table', () => {
  beforeEach(captureStdout);
  afterEach(restoreStdout);

  it('shows "pass" (lowercase) for passing checks', () => {
    formatHuman(makePassResult(), { noColor: true });
    assert.match(stdoutOutput, /pass/);
  });

  it('shows "FAIL" (uppercase) for failing checks', () => {
    formatHuman(makeFailResult(), { noColor: true });
    assert.match(stdoutOutput, /FAIL/);
  });

  it('shows "skip" (lowercase) for skipped checks', () => {
    formatHuman(makeSkipResult(), { noColor: true });
    assert.match(stdoutOutput, /skip/);
  });

  it('shows check labels from the mapping table', () => {
    formatHuman(makePassResult(), { noColor: true });
    assert.match(stdoutOutput, /File integrity/);
    assert.match(stdoutOutput, /Bundle integrity/);
    assert.match(stdoutOutput, /Digital signature/);
  });

  it('shows detail inline for failed checks', () => {
    formatHuman(makeFailResult(), { noColor: true });
    assert.match(stdoutOutput, /One or more artifact hashes do not match/);
  });

  it('shows skip detail inline', () => {
    formatHuman(makeSkipResult(), { noColor: true });
    assert.match(stdoutOutput, /No independent timestamp/);
  });
});

describe('formatHuman -- verdict line', () => {
  beforeEach(captureStdout);
  afterEach(restoreStdout);

  it('all pass: "All N cryptographic checks passed"', () => {
    formatHuman(makeStampedResult(), { noColor: true });
    assert.match(stdoutOutput, /All 5 cryptographic checks passed/);
  });

  it('no timestamp: says what the date rests on', () => {
    formatHuman(makeSkipResult(), { noColor: true });
    assert.match(stdoutOutput, /Verdict: Nothing was changed since WRL signed this capture\. It has no independent timestamp, so the date rests on WRL's statement alone\./);
  });

  it('failure: shows N of M checks failed and lists failed check labels', () => {
    formatHuman(makeFailResult(), { noColor: true });
    assert.match(stdoutOutput, /1 of 3 applicable check/);
    assert.match(stdoutOutput, /File integrity/);
    assert.match(stdoutOutput, /cannot be verified/i);
  });
});

// ---------------------------------------------------------------------------
// formatHuman -- timestamp merging
// ---------------------------------------------------------------------------

describe('formatHuman -- timestamp merging', () => {
  beforeEach(captureStdout);
  afterEach(restoreStdout);

  function makeBase(extraChecks = []) {
    return {
      verified: true,
      checks: [
        { name: 'artifactHashes', status: 'pass' },
        { name: 'bundleHash',     status: 'pass' },
        { name: 'signature',      status: 'pass' },
        ...extraChecks,
      ],
      capture: {
        bundleHash: 'sha256:' + 'd'.repeat(64),
        signature:  'dGVzdA==',
        publicKey:  'dGVzdHB1YmxpY2tleQ==',
        signedAt:   '2026-03-16T12:00:00.000Z',
      },
      keyResolution: { keyId: 'aabbccdd', source: 'pinned', origin: null, endpoint: null },
      source: 'test.wacz',
    };
  }

  it('qualified only: shows single Time verification row with pass', () => {
    const result = makeBase([
      { name: 'qualifiedTimestamp', status: 'pass', detail: 'TSA: example.com' },
      { name: 'timestamp',          status: 'skip', detail: 'No independent timestamp was obtained' },
    ]);
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /Time verification/);
    assert.match(stdoutOutput, /pass/);
    assert.doesNotMatch(stdoutOutput, /Timestamp imprint/);
    assert.doesNotMatch(stdoutOutput, /Qualified timestamp/);
    assert.match(stdoutOutput, /All 4 cryptographic checks passed/);
  });

  it('standard only: shows Time verification with pass and correct verdict', () => {
    const result = makeBase([
      { name: 'timestamp', status: 'pass', detail: 'TSA: example.com' },
    ]);
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /Time verification/);
    assert.match(stdoutOutput, /pass/);
    assert.match(stdoutOutput, /All 4 cryptographic checks passed/);
  });

  it('both present: single Time verification row and verdict counts 4 not 5', () => {
    const result = makeBase([
      { name: 'timestamp',          status: 'pass', detail: 'TSA: ts.example.com' },
      { name: 'qualifiedTimestamp', status: 'pass', detail: 'QTSA: qtsa.example.com' },
    ]);
    formatHuman(result, { noColor: true });
    const matches = [...stdoutOutput.matchAll(/Time verification/g)];
    assert.strictEqual(matches.length, 1, 'Expected exactly one Time verification row');
    assert.match(stdoutOutput, /All 4 cryptographic checks passed/);
  });

  it('neither present: shows Time verification with skip', () => {
    const result = makeBase([
      { name: 'timestamp', status: 'skip', detail: 'No independent timestamp was obtained for this capture' },
    ]);
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /Time verification/);
    assert.match(stdoutOutput, /skip/);
    assert.doesNotMatch(stdoutOutput, /Timestamp imprint/);
  });

  it('failure propagation: shows Time verification with FAIL and propagated detail', () => {
    const result = makeBase([
      { name: 'timestamp', status: 'fail', detail: 'Timestamp mismatch detected' },
    ]);
    result.verified = false;
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /Time verification/);
    assert.match(stdoutOutput, /FAIL/);
    assert.match(stdoutOutput, /Timestamp mismatch detected/);
  });

  it('JSON output unchanged: emits separate timestamp and qualifiedTimestamp with original labels', () => {
    const result = makeBase([
      { name: 'timestamp',          status: 'pass', detail: null },
      { name: 'qualifiedTimestamp', status: 'pass', detail: null },
    ]);
    formatJson(result);
    const parsed = JSON.parse(stdoutOutput);
    const byName = Object.fromEntries(parsed.checks.map(c => [c.name, c]));
    assert.ok(byName.timestamp, 'timestamp check should be present in JSON');
    assert.ok(byName.qualifiedTimestamp, 'qualifiedTimestamp check should be present in JSON');
    assert.strictEqual(byName.timestamp.label, 'Timestamp imprint');
    assert.strictEqual(byName.qualifiedTimestamp.label, 'Qualified timestamp');
  });
});

// ---------------------------------------------------------------------------
// formatJson tests
// ---------------------------------------------------------------------------

describe('formatHuman -- captured page', () => {
  beforeEach(captureStdout);
  afterEach(restoreStdout);

  it('shows the captured page above the signing time', () => {
    const result = makePassResult();
    result.capture.url = 'https://example.com/terms';
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /  Page      https:\/\/example\.com\/terms\n  Signed    /);
  });

  it('leaves the line out when the archive names no page', () => {
    formatHuman(makePassResult(), { noColor: true });
    assert.doesNotMatch(stdoutOutput, /  Page  /);
  });
});

describe('formatHuman -- browser location', () => {
  beforeEach(captureStdout);
  afterEach(restoreStdout);

  it('says where the page was loaded from, below the page', () => {
    const result = makePassResult();
    result.capture.url = 'https://example.com/terms';
    result.capture.browserLocation = { colo: 'LAX', country: 'US' };
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /  Page      https:\/\/example\.com\/terms\n  From      LAX, US \(Cloudflare data center\)\n/);
  });

  it('leaves the line out when the archive records none', () => {
    formatHuman(makePassResult(), { noColor: true });
    assert.doesNotMatch(stdoutOutput, /  From  /);
  });
});

describe('formatHuman -- capture quality', () => {
  beforeEach(captureStdout);
  afterEach(restoreStdout);

  it('says when the page had not finished loading', () => {
    const result = makePassResult();
    result.capture.quality = { renderQuality: 'partial', timedOut: true };
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /  Note      Partial capture: the page had not finished loading, so content that loads late may be missing\n/);
  });

  it('says when the page made more requests than the capture service allows', () => {
    const result = makePassResult();
    result.capture.quality = { renderQuality: 'partial', timedOut: false, subresourceLimitReached: true };
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /  Note      Partial capture: the page made more requests than the capture service allows, so content that loads late may be missing\n/);
  });

  it('says when the page loaded more data than the capture service allows', () => {
    const result = makePassResult();
    result.capture.quality = { renderQuality: 'partial', timedOut: false, sizeLimitReached: true };
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /  Note      Partial capture: the page loaded more data than the capture service allows, so content that loads late may be missing\n/);
  });

  it('says when the browser could only take the visible window', () => {
    const result = makePassResult();
    result.capture.quality = { renderQuality: 'partial', timedOut: true, screenshotFallback: 'window' };
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /  Note      Partial capture: the browser could not take a screenshot of the whole page, so it shows only the part that was in the window\n/);
  });

  it('says when the screenshot and the HTML are from an earlier moment', () => {
    const result = makePassResult();
    result.capture.quality = { renderQuality: 'partial', timedOut: false, sizeLimitReached: true, screenshotFallback: 'earlier' };
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /  Note      Partial capture: the page stopped answering before the last screenshot, so the screenshot and the HTML are from the moment before the cookie banner was answered or the page changed\n/);
  });

  it('says where the screenshot is blank, and that the page had loaded', () => {
    const result = makePassResult();
    result.capture.quality = { renderQuality: 'partial', timedOut: false, screenshotBlank: [{ from: 752, to: 6361 }, { from: 7000, to: 7400 }] };
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /  Note      Partial capture: the screenshot is blank from 752 to 6361 px and from 7000 to 7400 px, although the page has text there; the HTML has that text\n/);
    assert.doesNotMatch(stdoutOutput, /had not finished loading/);
  });

  it('says both when the page had not finished loading either', () => {
    const result = makePassResult();
    result.capture.quality = { renderQuality: 'partial', timedOut: true, screenshotBlank: [{ from: 752, to: 6361 }] };
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /  Note      Partial capture: the page had not finished loading, so content that loads late may be missing\n/);
    assert.match(stdoutOutput, /  Note      The screenshot is blank from 752 to 6361 px, although the page has text there; the HTML has that text\n/);
  });

  it('says how many requests were held back while the screenshots were taken', () => {
    const result = makePassResult();
    result.capture.quality = { renderQuality: 'full', requestsHeldBack: 236 };
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /  Note      The capture service held back 236 requests the page started while it took the screenshots, mostly ads; an ad slot that would only have filled then is empty in the screenshot\n/);
  });

  it('says when the screenshot shows only the top of the page', () => {
    const result = makePassResult();
    result.capture.quality = { renderQuality: 'full', screenshotClipped: true, pageHeight: 21860, screenshotHeight: 8000 };
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /  Note      The screenshot shows the top 8000 px of a 21860 px page; the HTML has the whole page\n/);
  });

  it('says when the site answered with an error status', () => {
    const result = makePassResult();
    result.capture.quality = { renderQuality: 'full', httpStatus: 403 };
    formatHuman(result, { noColor: true });
    assert.match(stdoutOutput, /  Note      The site answered with HTTP 403; the capture shows that answer, which can be an error page or a block page\n/);
  });

  it('adds no note for a full capture of a page that answered 200', () => {
    const result = makePassResult();
    result.capture.quality = { renderQuality: 'full', timedOut: false, screenshotClipped: false, httpStatus: 200, requestsHeldBack: 0 };
    formatHuman(result, { noColor: true });
    assert.doesNotMatch(stdoutOutput, /  Note  /);
  });
});

describe('formatJson -- structure', () => {
  beforeEach(captureStdout);
  afterEach(restoreStdout);

  it('outputs valid JSON to stdout', () => {
    formatJson(makePassResult());
    assert.doesNotThrow(() => JSON.parse(stdoutOutput));
  });

  it('JSON has verified, checks, capture, keyResolution, source, verifiedAt fields', () => {
    formatJson(makePassResult());
    const parsed = JSON.parse(stdoutOutput);
    assert.ok('verified' in parsed);
    assert.ok('checks' in parsed);
    assert.ok('capture' in parsed);
    assert.ok('keyResolution' in parsed);
    assert.ok('source' in parsed);
    assert.ok('verifiedAt' in parsed);
  });

  it('verified is true for passing result', () => {
    formatJson(makePassResult());
    const parsed = JSON.parse(stdoutOutput);
    assert.strictEqual(parsed.verified, true);
  });

  it('verified is false for failing result', () => {
    formatJson(makeFailResult());
    const parsed = JSON.parse(stdoutOutput);
    assert.strictEqual(parsed.verified, false);
  });

  it('checks array has name, label, status, detail fields', () => {
    formatJson(makeFailResult());
    const parsed = JSON.parse(stdoutOutput);
    const failCheck = parsed.checks.find(c => c.status === 'fail');
    assert.ok(failCheck);
    assert.ok('name' in failCheck);
    assert.ok('label' in failCheck);
    assert.ok('status' in failCheck);
    assert.ok('detail' in failCheck);
  });

  it('detail is null (not undefined) for passing checks', () => {
    formatJson(makePassResult());
    const parsed = JSON.parse(stdoutOutput);
    for (const check of parsed.checks) {
      // JSON.parse of undefined fields is absent; null must be explicit
      assert.strictEqual(check.detail, null);
    }
  });

  it('check labels match expected mapping', () => {
    formatJson(makePassResult());
    const parsed = JSON.parse(stdoutOutput);
    const byName = Object.fromEntries(parsed.checks.map(c => [c.name, c]));
    assert.strictEqual(byName.artifactHashes.label, 'File integrity');
    assert.strictEqual(byName.bundleHash.label, 'Bundle integrity');
    assert.strictEqual(byName.signature.label, 'Digital signature');
  });

  it('capture renames publicKey to embeddedPublicKey', () => {
    formatJson(makePassResult());
    const parsed = JSON.parse(stdoutOutput);
    assert.ok('embeddedPublicKey' in parsed.capture, 'embeddedPublicKey should be present');
    assert.ok(!('publicKey' in parsed.capture), 'publicKey should not be present');
  });

  it('verifiedAt is a valid ISO 8601 datetime string', () => {
    formatJson(makePassResult());
    const parsed = JSON.parse(stdoutOutput);
    assert.doesNotThrow(() => new Date(parsed.verifiedAt));
    assert.match(parsed.verifiedAt, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });
});

// ---------------------------------------------------------------------------
// formatJsonError tests
// ---------------------------------------------------------------------------

describe('formatJsonError -- structure', () => {
  beforeEach(captureStdout);
  afterEach(restoreStdout);

  it('outputs valid JSON with verified: null', () => {
    formatJsonError('Something went wrong', 'test.wacz');
    const parsed = JSON.parse(stdoutOutput);
    assert.strictEqual(parsed.verified, null);
  });

  it('includes error message', () => {
    formatJsonError('File not found', 'test.wacz');
    const parsed = JSON.parse(stdoutOutput);
    assert.strictEqual(parsed.error, 'File not found');
  });

  it('checks is empty array', () => {
    formatJsonError('Error', 'test.wacz');
    const parsed = JSON.parse(stdoutOutput);
    assert.deepStrictEqual(parsed.checks, []);
  });

  it('capture is null', () => {
    formatJsonError('Error', 'test.wacz');
    const parsed = JSON.parse(stdoutOutput);
    assert.strictEqual(parsed.capture, null);
  });

  it('source is preserved', () => {
    formatJsonError('Error', 'my-file.wacz');
    const parsed = JSON.parse(stdoutOutput);
    assert.strictEqual(parsed.source, 'my-file.wacz');
  });

  it('keyResolution is null', () => {
    formatJsonError('Error', 'test.wacz');
    const parsed = JSON.parse(stdoutOutput);
    assert.strictEqual(parsed.keyResolution, null);
  });
});
