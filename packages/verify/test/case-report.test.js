// tva
/**
 * case-report.test.js -- the signed report of a case: a ZIP with a PDF, WRL's
 * record of the captures and a README.
 *
 * Covers the pipeline (verifyWacz), the output formats and --captures, which
 * checks the bundles the report lists.
 */

import { describe, it, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import { verifyWacz } from '../lib/verify.js';
import { formatHuman, reportCountsText } from '../lib/format.js';
import { parseArgs } from '../lib/cli.js';
import { checkBundles } from '../lib/case-bundles.js';
import { buildTestCaseReport, buildTestRecord, buildTestWaczV2, buildValidToken, generateKeyPair } from './helpers/build-wacz.js';

const CLI_BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'wrl-verify.js');
const enc = new TextEncoder();
const UNDATED = 'No timestamp: the date is stated by WRL only';
const REPORT_UNDATED = "It has no independent timestamp, so the date rests on WRL's statement alone.";
const cap = (n) => `cap_${String(n).padStart(32, '0')}`;

let priv, pub, pubBase64, root, folder;
const bundles = {};

before(async () => {
  ({ privateKey: priv, publicKeyBytes: pub, publicKeyBase64: pubBase64 } = await generateKeyPair());
  root = mkdtempSync(join(tmpdir(), 'wrl-verify-case-'));
  for (const n of [1, 2, 3]) {
    bundles[n] = await buildTestWaczV2(priv, pub, { mainPageUrl: `https://example.com/${n}`, created: `2026-12-24T10:0${n}:00.000Z` });
  }
});
after(() => rmSync(root, { recursive: true, force: true }));
beforeEach(() => { folder = mkdtempSync(join(root, 'bundles-')); });

const item = (n, over = {}) => ({ itemNo: n, captureId: cap(n), url: `https://example.com/${n}`, bundleHash: bundles[n]?.bundleHash ?? null, ...over });
const integrity = (result) => result.checks.find((check) => check.name === 'artifactHashes');
const put = (path, bytes) => { mkdirSync(dirname(join(folder, path)), { recursive: true }); writeFileSync(join(folder, path), bytes); };

function runCli(zipBytes, ...args) {
  const file = join(root, 'wrl-case-report.zip');
  writeFileSync(file, zipBytes);
  const run = spawnSync(process.execPath, [CLI_BIN, file, '--key', pubBase64, ...args], { encoding: 'utf8', timeout: 20_000 });
  return { ...run, flat: run.stdout.replace(/\s+/g, ' ') };
}

describe('verifyWacz -- case report', () => {
  it('returns the case and its captures from the signed record', async () => {
    const { zipBytes, bundleHash } = await buildTestCaseReport(priv, pub, { captures: [item(1), item(2)] });
    const result = await verifyWacz(zipBytes, pub);
    assert.strictEqual(result.verified, true);
    assert.strictEqual(result.capture, undefined);
    assert.strictEqual(result.record, undefined);
    assert.strictEqual(result.report.bundleHash, bundleHash);
    assert.strictEqual(result.report.signedAt, '2026-12-24T14:12:38.000Z');
    assert.strictEqual(result.report.name, 'Northwind Ltd');
    assert.deepStrictEqual(result.report.counts, { captured: 2, notCaptured: 2, withheld: 1, fileRecords: null });
    assert.deepStrictEqual(result.report.captures, [item(1), item(2)]);
  });

  it('fails when the ZIP holds a file WRL did not sign, and names it', async () => {
    const { zipBytes } = await buildTestCaseReport(priv, pub, { extra: { 'extra.pdf': enc.encode('another report') } });
    const result = await verifyWacz(zipBytes, pub);
    assert.strictEqual(result.verified, false);
    assert.strictEqual(integrity(result).detail, 'This ZIP has a file WRL did not sign: extra.pdf');
    assert.strictEqual(result.report.unlistedFiles, 1);
  });

  it('lets a folder entry pass, which holds nothing', async () => {
    const { zipBytes } = await buildTestCaseReport(priv, pub, { extra: { 'captures/': new Uint8Array(0) } });
    assert.strictEqual((await verifyWacz(zipBytes, pub)).verified, true);
  });

  it('takes nothing unexpected from the record', async () => {
    const odd = JSON.stringify({
      case: { name: 'Two\nlines\u001b[2J' }, counts: { captured: 'many', withheld: -1, other: 5 },
      captures: [item(1), null, 'x', item(2, { url: 7, bundleHash: 'nope', captureId: '../../etc', itemNo: 'one' })],
    });
    const { report } = await verifyWacz((await buildTestCaseReport(priv, pub, { record: odd })).zipBytes, pub);
    assert.strictEqual(report.name, 'Two lines [2J');
    assert.deepStrictEqual(report.counts, { captured: null, notCaptured: null, withheld: null, fileRecords: null });
    assert.deepStrictEqual(report.captures, [item(1), { itemNo: null, captureId: null, url: null, bundleHash: null }]);
    for (const record of ['not JSON', 'null', '{"captures":{}}']) {
      const result = await verifyWacz((await buildTestCaseReport(priv, pub, { record })).zipBytes, pub);
      assert.deepStrictEqual([result.report.name, result.report.captures], [null, []]);
    }
  });
});

describe('output for a case report', () => {
  it('names the case and says what was checked', async () => {
    const { zipBytes } = await buildTestCaseReport(priv, pub, { captures: [item(1)] });
    const { status, flat } = runCli(zipBytes);
    assert.strictEqual(status, 0);
    assert.match(flat, /^Unchanged since it was signed, date stated by WRL only wrl-case-report\.zip/);
    assert.ok(flat.includes('Case Northwind Ltd Captures 1 captured, 2 not captured, 1 withheld'));
    assert.ok(flat.includes(`This case report has not been modified since WRL signed it. ${REPORT_UNDATED} The bundles of its captures were not checked: put them into a folder and add --captures <folder>.`));
    assert.ok(!flat.includes('This capture'));
  });

  it('says that a changed report cannot be verified', async () => {
    const { zipBytes } = await buildTestCaseReport(priv, pub, { extra: { 'extra.pdf': enc.encode('x') } });
    const { status, flat } = runCli(zipBytes);
    assert.strictEqual(status, 1);
    assert.ok(flat.includes('File integrity FAIL This ZIP has a file WRL did not sign: extra.pdf'));
    assert.ok(flat.includes("This case report can't be verified. Failed: File integrity."));
  });

  it('has report in place of capture in JSON', async () => {
    const { zipBytes } = await buildTestCaseReport(priv, pub, { captures: [item(1)] });
    const out = JSON.parse(runCli(zipBytes, '--json').stdout);
    assert.deepStrictEqual([out.verified, 'capture' in out, 'record' in out], [true, false, false]);
    assert.strictEqual(out.report.name, 'Northwind Ltd');
    assert.strictEqual(out.report.embeddedPublicKey, pubBase64);
    assert.deepStrictEqual(out.report.captures, [item(1)]);
  });

  it('has its own words in the legal report', async () => {
    const { zipBytes } = await buildTestCaseReport(priv, pub, { captures: [item(1)], token: buildValidToken });
    const { flat } = runCli(zipBytes, '--legal');
    assert.ok(flat.includes('describes how the report was checked. It does not describe how the captures in the case were made.'));
    assert.ok(flat.includes('VERIFICATION REPORT: CASE REPORT'));
    assert.ok(flat.includes('Case: Northwind Ltd'));
    assert.ok(flat.includes(`1 https://example.com/1 ${bundles[1].bundleHash} not checked`));
    assert.ok(!/this capture|captured resource|web archive|at capture time/i.test(flat));
    const json = JSON.parse(runCli(zipBytes, '--legal', '--json').stdout);
    assert.strictEqual(json.report.name, 'Northwind Ltd');
    assert.strictEqual(json.summary.reportedAt, '2026-12-24T14:12:38.000Z');
    assert.ok(!('capture' in json));
  });
});

describe('a capture, next to all this', () => {
  it('prints none of the words for a record or a report', async () => {
    const result = await verifyWacz(bundles[1].waczBytes, pub);
    result.source = 'capture.wacz';
    result.keyResolution = { keyId: 'aabbccdd', source: 'pinned' };
    let out = '';
    const write = process.stdout.write;
    process.stdout.write = (chunk) => { out += chunk; return true; };
    try { formatHuman(result, { noColor: true }); } finally { process.stdout.write = write; }
    assert.strictEqual(out, `Unchanged since it was signed, date stated by WRL only  capture.wacz

  File integrity        pass
  Bundle integrity      pass
  Digital signature     pass
  Time verification     skip  No independent timestamp obtained

  Page      https://example.com/1
  Signed    2026-12-24T10:01:00.000Z
  Key       aabbccdd (user-provided)
  Hash      ${bundles[1].bundleHash.slice(0, 23)}...

Verdict: Nothing was changed since WRL signed this capture. It has no independent timestamp, so the date rests on WRL's statement alone.
`);
  });
});

describe('--captures', () => {
  const report = (captures) => buildTestCaseReport(priv, pub, { captures });

  it('takes a folder', () => {
    assert.strictEqual(parseArgs(['report.zip', '--captures', 'bundles']).captures, 'bundles');
    assert.strictEqual(parseArgs(['report.zip']).captures, null);
    assert.throws(() => parseArgs(['report.zip', '--captures']), /--captures requires a value/);
  });

  it('passes when the folder has every bundle, under any name and in any subfolder', async () => {
    const { zipBytes } = await report([item(1), item(2)]);
    put('captures/001-example.com-x.wacz', bundles[1].waczBytes);
    put('part 2/captures/renamed.wacz', bundles[2].waczBytes);
    put('captures/other.wacz', bundles[3].waczBytes);
    put('captures.csv', enc.encode('item'));
    const { status, stdout, flat } = runCli(zipBytes, '--captures', folder);
    assert.strictEqual(status, 0, stdout);
    assert.ok(flat.includes(`1 pass https://example.com/1 ${UNDATED} 2 pass https://example.com/2 ${UNDATED}`));
    assert.ok(flat.includes(`This case report has not been modified since WRL signed it. ${REPORT_UNDATED} All 2 bundles match the report.`));
  });

  it('fails a changed bundle, and names a missing one', async () => {
    const { zipBytes } = await report([item(1), item(2), item(3)]);
    const changed = Buffer.from(bundles[1].waczBytes);
    changed[changed.indexOf('test warc content v2')] ^= 1;
    put('1.wacz', changed);
    put('3.wacz', bundles[3].waczBytes);
    const { status, flat } = runCli(zipBytes, '--captures', folder);
    assert.strictEqual(status, 1);
    assert.match(flat, /^FAILED wrl-case-report\.zip/);
    assert.ok(flat.includes(`1 FAIL https://example.com/1 One or more artifact hashes do not match 2 missing https://example.com/2 ${cap(2)} 3 pass https://example.com/3`), flat);
    assert.ok(flat.includes(`This case report has not been modified since WRL signed it. ${REPORT_UNDATED} Of its 3 bundles, 1 failed and 1 is missing.`));
  });

  it('fails a bundle that has the ID of the capture and other content', async () => {
    const { zipBytes } = await report([item(1)]);
    put(`001-example.com-${cap(1)}.wacz`, bundles[2].waczBytes);
    const { status, flat } = runCli(zipBytes, '--captures', folder);
    assert.strictEqual(status, 1);
    assert.ok(flat.includes(`1 FAIL https://example.com/1 001-example.com-${cap(1)}.wacz is not the bundle the report lists`), flat);
  });

  it('fails a crafted bundle alone, and prints none of its control characters', async () => {
    const digest = (signatures) => zipSync({ 'datapackage.json': enc.encode('{}'), 'datapackage-digest.json': enc.encode(JSON.stringify({ signedData: { version: '0.2.0', hash: bundles[1].bundleHash, signatures } })) });
    put('1.wacz', digest([null]));
    put(`002-\u001b[2J-${cap(2)}.wacz`, bundles[1].waczBytes.subarray(0, 40));
    put('3.wacz', bundles[3].waczBytes);
    const { status, stdout, flat } = runCli((await report([item(1), item(2), item(3)])).zipBytes, '--captures', folder);
    assert.strictEqual(status, 1);
    assert.ok(!stdout.includes('\u001b'));
    assert.ok(flat.includes('1 FAIL https://example.com/1'), flat);
    assert.ok(flat.includes(`2 FAIL https://example.com/2 002- [2J-${cap(2)}.wacz is not the bundle the report lists`), flat);
    assert.ok(flat.includes('3 pass https://example.com/3'));

    const unknownKey = digest([{ type: 'self', keyId: '\u001b[2Jabc' }]);
    writeFileSync(join(folder, '1.wacz'), unknownKey);
    const original = globalThis.fetch;
    globalThis.fetch = async (url) => new Response(JSON.stringify(url.endsWith('s') ? { keys: [] } : { publicKey: pubBase64 }));
    try {
      const [first] = await checkBundles({ captures: [item(1)] }, folder, { origin: 'https://wrl.example' }, {});
      assert.deepStrictEqual([first.status, first.detail], ['fail', 'Key not found for keyId:  [2Jabc']);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('fails a bundle signed with another key', async () => {
    const other = await generateKeyPair();
    const forged = await buildTestWaczV2(other.privateKey, other.publicKeyBytes, { mainPageUrl: 'https://example.com/1', created: '2026-12-24T10:01:00.000Z' });
    assert.strictEqual(forged.bundleHash, bundles[1].bundleHash);
    put('1.wacz', forged.waczBytes);
    const { status, flat } = runCli((await report([item(1)])).zipBytes, '--captures', folder);
    assert.strictEqual(status, 1);
    assert.ok(flat.includes('1 FAIL https://example.com/1 Ed25519 signature verification failed'));
  });

  it('looks up the key of each bundle, because WRL can have changed its key', async () => {
    const old = await generateKeyPair();
    const oldId = createHash('sha256').update(old.publicKeyBytes).digest('hex').slice(0, 8);
    const early = await buildTestWaczV2(old.privateKey, old.publicKeyBytes, { mainPageUrl: 'https://example.com/early', keyId: oldId });
    put('early.wacz', early.waczBytes);
    put('1.wacz', bundles[1].waczBytes);
    const original = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({ keys: [
      { keyId: oldId, publicKey: old.publicKeyBase64 }, { keyId: 'aaaabbbb', publicKey: pubBase64 },
    ] }));
    try {
      const checked = await checkBundles({ captures: [item(1), item(2, { bundleHash: early.bundleHash })] }, folder, { origin: 'https://wrl.example' }, {});
      assert.deepStrictEqual(checked.map(({ status, detail }) => [status, detail]), [['pass', UNDATED], ['pass', UNDATED]]);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('skips a capture WRL has no bundle of', async () => {
    put('1.wacz', bundles[1].waczBytes);
    const { status, flat } = runCli((await report([item(1), item(4)])).zipBytes, '--captures', folder);
    assert.strictEqual(status, 0);
    assert.ok(flat.includes('4 skip https://example.com/4 WRL has no bundle of this capture'));
    assert.ok(flat.includes('The bundle matches the report.'));
  });

  it('is in the JSON and the legal report', async () => {
    const { zipBytes } = await report([item(1), item(2)]);
    put('1.wacz', bundles[1].waczBytes);
    const json = JSON.parse(runCli(zipBytes, '--captures', folder, '--json').stdout);
    assert.strictEqual(json.verified, false);
    assert.deepStrictEqual(json.report.captures, [
      { ...item(1), status: 'pass', detail: UNDATED }, { ...item(2), status: 'missing', detail: null },
    ]);
    assert.ok(json.checks.every((check) => check.status !== 'fail'));
    const legal = runCli(zipBytes, '--captures', folder, '--legal').flat;
    assert.ok(legal.includes(`2 https://example.com/2 ${bundles[2].bundleHash} missing`));
    assert.ok(legal.includes("--captures '<folder>'"));
  });

  it('needs a case report and a folder', async () => {
    const wrong = runCli(bundles[1].waczBytes, '--captures', folder);
    assert.strictEqual(wrong.status, 2);
    assert.match(wrong.stderr, /--captures needs the report of a case/);
    const none = runCli((await report([item(1)])).zipBytes, '--captures', join(folder, 'nowhere'));
    assert.strictEqual(none.status, 2);
    assert.match(none.stderr, /Cannot read the folder .*nowhere/);
  });
});

describe('a file record', () => {
  it('still passes with a file it does not list', async () => {
    const { zipBytes } = await buildTestRecord(priv, pub, { extra: { 'my-notes.txt': enc.encode('x') } });
    const result = await verifyWacz(zipBytes, pub);
    assert.strictEqual(result.verified, true);
    assert.strictEqual(result.record.unlistedFiles, 1);
  });
});

describe('a case report with files of the case owner', () => {
  it('counts them apart from the captures, as not seen by WRL', () => {
    const counts = { captured: 3, notCaptured: 0, withheld: 0, fileRecords: 2 };
    assert.strictEqual(reportCountsText(counts), '3 captured, 0 not captured, 0 withheld, 2 supplied by the case owner and not seen by WRL');
    assert.strictEqual(reportCountsText({ ...counts, fileRecords: null }), '3 captured, 0 not captured, 0 withheld');
  });
});
