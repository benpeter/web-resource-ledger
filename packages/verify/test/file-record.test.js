// tva
/**
 * file-record.test.js -- file records: a ZIP with WRL's signature over the
 * hashes of the user's own files, such as a chat export.
 *
 * Covers the pipeline (verifyWacz), the three output formats and the
 * --without-files option on the command line.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync, zipSync } from 'fflate';
import { verifyWacz } from '../lib/verify.js';
import { parseArgs } from '../lib/cli.js';
import { formatHuman } from '../lib/format.js';
import {
  buildTestRecord,
  buildTestWaczV2,
  buildMismatchedToken,
  buildValidToken,
  generateKeyPair,
} from './helpers/build-wacz.js';
import { makeAuthority, makeToken, toPem } from './helpers/build-tsa.js';

const CLI_BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'wrl-verify.js');
const MB = 1024 * 1024;
const enc = new TextEncoder();
const THREE_FILES = [
  { content: enc.encode('first'), extension: 'zip' },
  { content: enc.encode('second'), extension: 'txt' },
  { content: enc.encode('third') },
];

let priv, pub, pubBase64, dir;

before(async () => {
  ({ privateKey: priv, publicKeyBytes: pub, publicKeyBase64: pubBase64 } = await generateKeyPair());
  dir = mkdtempSync(join(tmpdir(), 'wrl-verify-record-'));
});

after(() => rmSync(dir, { recursive: true, force: true }));

function checkOf(result, name) {
  return result.checks.find(c => c.name === name);
}

// Runs the CLI on a ZIP. The certificate chain can't pass with a synthetic
// timestamp, so its line is the one that fails in these outputs.
function runCli(zipBytes, ...args) {
  const file = join(dir, 'wrl-record.zip');
  writeFileSync(file, zipBytes);
  return spawnSync(process.execPath, [CLI_BIN, file, '--key', pubBase64, ...args], { encoding: 'utf8', timeout: 20_000 });
}

describe('verifyWacz -- file record', () => {
  it('passes with the files in the ZIP', async () => {
    const { zipBytes, bundleHash } = await buildTestRecord(priv, pub);
    const result = await verifyWacz(zipBytes, pub);

    assert.strictEqual(result.verified, true);
    for (const name of ['artifactHashes', 'bundleHash', 'signature', 'timestamp']) {
      assert.strictEqual(checkOf(result, name).status, 'pass', name);
    }
    assert.strictEqual(result.capture, undefined);
    assert.strictEqual(result.record.bundleHash, bundleHash);
  });

  it('returns what the record says, from the signed manifest', async () => {
    const { zipBytes, datapackage } = await buildTestRecord(priv, pub, { files: THREE_FILES });
    const { record } = await verifyWacz(zipBytes, pub);

    assert.strictEqual(record.id, datapackage.wrlRecord.id);
    assert.strictEqual(record.tool, 'slack');
    assert.strictEqual(record.toolStatedBy, 'account holder');
    assert.strictEqual(record.statement, datapackage.wrlRecord.statement);
    assert.strictEqual(record.signedAt, '2026-12-24T13:51:54.353Z');
    assert.strictEqual(record.timestamp.genTime, '2026-12-24T13:51:55.000Z');
    assert.deepStrictEqual(record.files, datapackage.resources.map(r => ({
      path: r.path, hash: r.hash, bytes: r.bytes, supplied: true,
    })));
    assert.strictEqual(record.unlistedFiles, 0);
  });

  it('fails when one byte of a file changed', async () => {
    const content = enc.encode('chat export, bytes');
    const { paths } = await buildTestRecord(priv, pub, { files: [{ content, extension: 'zip' }] });
    const changed = content.slice();
    changed[3] ^= 1;
    const { zipBytes } = await buildTestRecord(priv, pub, {
      files: [{ content, extension: 'zip' }], omit: paths, extra: { [paths[0]]: changed },
    });
    const result = await verifyWacz(zipBytes, pub, { withoutFiles: true });

    assert.strictEqual(result.verified, false);
    assert.deepStrictEqual(checkOf(result, 'artifactHashes'), {
      name: 'artifactHashes', status: 'fail', detail: 'One or more files do not match their recorded hashes',
    });
    assert.strictEqual(checkOf(result, 'signature').status, 'pass');
  });

  it('fails when a file is missing', async () => {
    const { zipBytes } = await buildTestRecord(priv, pub, { omit: ['original/file-1.zip'] });
    const result = await verifyWacz(zipBytes, pub);

    assert.strictEqual(result.verified, false);
    assert.strictEqual(checkOf(result, 'artifactHashes').status, 'fail');
    assert.match(checkOf(result, 'artifactHashes').detail, /^Files missing from the ZIP: 1\b/);
  });

  it('skips the file check with withoutFiles', async () => {
    const { zipBytes } = await buildTestRecord(priv, pub, { omit: ['original/file-1.zip'] });
    const result = await verifyWacz(zipBytes, pub, { withoutFiles: true });

    assert.strictEqual(result.verified, true);
    assert.deepStrictEqual(checkOf(result, 'artifactHashes'), {
      name: 'artifactHashes', status: 'skip', detail: 'Files not supplied: 1',
    });
    assert.strictEqual(result.record.files[0].supplied, false);
  });

  it('checks the files that are there with withoutFiles', async () => {
    const some = await buildTestRecord(priv, pub, { files: THREE_FILES, omit: ['original/file-2.txt'] });
    const result = await verifyWacz(some.zipBytes, pub, { withoutFiles: true });
    assert.deepStrictEqual(result.record.files.map(f => f.supplied), [true, false, true]);
    assert.strictEqual(checkOf(result, 'artifactHashes').detail, 'Files not supplied: 1');

    const all = await buildTestRecord(priv, pub, { files: THREE_FILES });
    assert.strictEqual(checkOf(await verifyWacz(all.zipBytes, pub, { withoutFiles: true }), 'artifactHashes').status, 'pass');
  });

  it('withoutFiles does not excuse a missing file of a web archive', async () => {
    const { dpBytes, digestBytes, cdxjBytes, pagesBytes } = await buildTestWaczV2(priv, pub);
    const zipBytes = zipSync({
      'datapackage.json': dpBytes, 'datapackage-digest.json': digestBytes,
      'indexes/index.cdxj': cdxjBytes, 'pages/pages.jsonl': pagesBytes,
    });
    const result = await verifyWacz(zipBytes, pub, { withoutFiles: true });
    assert.strictEqual(result.verified, false);
    assert.strictEqual(checkOf(result, 'artifactHashes').status, 'fail');
  });

  it('fails when the timestamp belongs to something else', async () => {
    const { zipBytes } = await buildTestRecord(priv, pub, { token: buildMismatchedToken });
    const result = await verifyWacz(zipBytes, pub);
    assert.strictEqual(result.verified, false);
    assert.strictEqual(checkOf(result, 'timestamp').status, 'fail');
  });

  it('takes the signing time from the signed manifest, not from the digest file', async () => {
    const { zipBytes } = await buildTestRecord(priv, pub);
    const files = unzipSync(zipBytes);
    const digest = JSON.parse(new TextDecoder().decode(files['datapackage-digest.json']));
    digest.signedData.created = '2020-01-01T00:00:00.000Z';
    files['datapackage-digest.json'] = enc.encode(JSON.stringify(digest));
    const result = await verifyWacz(zipSync(files, { level: 0 }), pub);
    assert.strictEqual(result.record.signedAt, '2026-12-24T13:51:54.353Z');
  });

  it('counts files in the ZIP that the record does not list', async () => {
    const { zipBytes } = await buildTestRecord(priv, pub, {
      extra: { 'original/': new Uint8Array(0), 'original/file-2.zip': enc.encode('added later') },
    });
    const result = await verifyWacz(zipBytes, pub);
    assert.strictEqual(result.verified, true);
    assert.strictEqual(result.record.unlistedFiles, 1);
  });

  it('keeps control characters of a manifest out of the result', async () => {
    const { zipBytes } = await buildTestRecord(priv, pub, {
      wrlRecord: { tool: 'sl\u001b[31mack', statement: 'Fine.\u001b[2J\nVerdict: ok', id: 'rec_x' },
    });
    const { record } = await verifyWacz(zipBytes, pub);
    assert.strictEqual(record.tool, null);
    assert.strictEqual(record.id, null);
    assert.doesNotMatch(record.statement, /[\u0000-\u001f\u007f-\u009f]/);
  });
});

describe('verifyWacz -- size limit', () => {
  it('passes a stored ZIP over 100 MB, and fails it with one changed byte', async () => {
    const content = new Uint8Array(101 * MB).fill(7);
    const files = [{ content, extension: 'zip' }];
    const { zipBytes } = await buildTestRecord(priv, pub, { files });
    assert.strictEqual((await verifyWacz(zipBytes, pub)).verified, true);

    zipBytes[60 * MB] ^= 1;
    const result = await verifyWacz(zipBytes, pub);
    assert.strictEqual(result.verified, false);
    assert.strictEqual(checkOf(result, 'artifactHashes').status, 'fail');
    assert.strictEqual(checkOf(result, 'signature').status, 'pass');
  });

  it('refuses a small compressed ZIP that unpacks to over 100 MB', async () => {
    const bomb = zipSync({ 'original/file-1.zip': new Uint8Array(101 * MB) });
    assert.ok(bomb.byteLength < MB);
    const result = await verifyWacz(bomb, pub);
    assert.strictEqual(result.verified, false);
    assert.match(checkOf(result, 'artifactHashes').detail, /exceeds 100 MB limit/);
  });
});

describe('CLI -- file record, standard output', () => {
  it('names the app, the files and the times', async () => {
    const { root, ca, signer } = await makeAuthority();
    const { bundleHash } = await buildTestRecord(priv, pub, { files: THREE_FILES });
    const token = await makeToken(signer, bundleHash, { certs: [signer.cert, ca.cert], genTime: '20261224135155Z' });
    const { zipBytes } = await buildTestRecord(priv, pub, { files: THREE_FILES, token: () => token });
    writeFileSync(join(dir, 'root.pem'), toPem(root.cert));
    const { stdout, status } = runCli(zipBytes, '--trust-root', join(dir, 'root.pem'));
    assert.strictEqual(status, 0);
    assert.match(stdout, /^ {2}App {7}Slack \(stated by the account holder\)$/m);
    assert.match(stdout, /^ {2}File {6}original\/file-1\.zip \(5 bytes\)$/m);
    assert.match(stdout, /^ {2}File {6}original\/file-3 \(5 bytes\)$/m);
    assert.match(stdout, /^ {2}Signed {4}2026-12-24T13:51:54\.353Z$/m);
    assert.match(stdout, /^ {2}TSA {7}Test Signer at 2026-12-24T13:51:55\.000Z$/m);
    assert.doesNotMatch(stdout, /capture/i);
  });

  it('marks a file that is missing', async () => {
    const { zipBytes } = await buildTestRecord(priv, pub, { omit: ['original/file-1.zip'] });
    const { stdout, status } = runCli(zipBytes);
    assert.strictEqual(status, 1);
    assert.match(stdout, /File integrity +FAIL +Files missing from the ZIP: 1/);
    assert.match(stdout, /--without-files/);
    assert.match(stdout, /^ {2}File {6}original\/file-1\.zip \(18 bytes, not supplied\)$/m);
  });

  it('says so when the ZIP has a file the record does not list', async () => {
    const { zipBytes } = await buildTestRecord(priv, pub, { extra: { 'original/file-2.zip': enc.encode('added later') } });
    assert.match(runCli(zipBytes).stdout, /^ {2}Note {6}1 other file in this ZIP is not part of the record and was not checked$/m);
  });
});

// The certificate chain can't pass with a synthetic timestamp, so the first
// line of a good record is tested on the formatter.
describe('first lines of a file record', () => {
  const PAGE = {
    tool: 'webpage',
    page: { url: 'https://x.com/NASA', seenAt: '2026-12-25T09:30:00.000Z', statedBy: 'account holder' },
    statement: 'The account holder states that they saved this page in their own browser. WRL did not open the page.',
  };
  async function lines(options, verifyOptions) {
    const { zipBytes } = await buildTestRecord(priv, pub, options);
    const result = { ...await verifyWacz(zipBytes, pub, verifyOptions), source: 'record.zip' };
    let out = '';
    const write = process.stdout.write;
    process.stdout.write = (text) => { out += text; return true; };
    try { formatHuman(result, { noColor: true }); } finally { process.stdout.write = write; }
    return out;
  }

  it('say since when the files are unchanged, and then what WRL signed', async () => {
    const out = await lines({ wrlRecord: PAGE });
    assert.ok(out.startsWith('Unchanged since 2026-12-24  record.zip\n\n  The account holder states'), out);
    assert.ok(out.split('File integrity')[0].replace(/\s+/g, ' ').endsWith(`record.zip ${PAGE.statement} `), out);
    assert.ok(out.split('File integrity')[0].split('\n').every((line) => line.length <= 80), out);
    assert.doesNotMatch(out, /Verified/);
    assert.doesNotMatch(out, /capture/i);
  });

  it('name the page and the time as the words of the account holder', async () => {
    const out = await lines({ wrlRecord: PAGE });
    assert.match(out, /^ {2}Kind {6}Web page \(stated by the account holder\)$/m);
    assert.match(out, /^ {2}Page {6}https:\/\/x\.com\/NASA \(stated by the account holder\)$/m);
    assert.match(out, /^ {2}Seen {6}2026-12-25T09:30:00\.000Z \(stated by the account holder\)$/m);
  });

  it('do not say unchanged of files that were not checked', async () => {
    const out = await lines({ files: THREE_FILES, omit: ['original/file-2.txt'] }, { withoutFiles: true });
    assert.match(out, /^Signed on 2026-12-24, not all files checked {2}record\.zip\n/);
    const none = await lines({ omit: ['original/file-1.zip'] }, { withoutFiles: true });
    assert.match(none, /^Signed on 2026-12-24, files not checked {2}record\.zip\n/);
  });

  it('are FAILED, without the statement, when the signature does not fit', async () => {
    const { zipBytes } = await buildTestRecord(priv, pub, { wrlRecord: PAGE });
    const files = unzipSync(zipBytes);
    files['datapackage.json'] = enc.encode(new TextDecoder().decode(files['datapackage.json']).replace('their own browser', 'the browser of WRL'));
    const { stdout } = runCli(zipSync(files, { level: 0 }));
    assert.match(stdout, /^FAILED/);
    assert.doesNotMatch(stdout, /the browser of WRL/);
  });

  it('take only a web address and a time from the record', async () => {
    const { zipBytes } = await buildTestRecord(priv, pub, { wrlRecord: { ...PAGE, page: { url: 'javascript:alert(1)', seenAt: 'soon' } } });
    const { record } = await verifyWacz(zipBytes, pub);
    assert.strictEqual(record.pageUrl, null);
    assert.strictEqual(record.seenAt, null);
  });
});

describe('CLI -- file record, legal report', () => {
  it('describes a file record and what it does not show', async () => {
    const { zipBytes, datapackage, bundleHash } = await buildTestRecord(priv, pub, { files: THREE_FILES, qualifiedToken: buildValidToken });
    const { stdout } = runCli(zipBytes, '--legal');
    const text = stdout.replace(/\s+/g, ' ');

    assert.match(stdout, /^VERIFICATION REPORT: FILE RECORD$/m);
    assert.match(stdout, /^App: {7}Slack \(stated by the account holder\)$/m);
    assert.ok(text.includes(datapackage.wrlRecord.statement), 'the signed statement');
    for (const resource of datapackage.resources) {
      assert.ok(stdout.includes(resource.path), resource.path);
      assert.ok(stdout.includes(resource.hash), resource.hash);
    }
    assert.ok(stdout.includes(bundleHash));
    assert.match(text, /does not show who wrote/);
    assert.match(text, /describes how the record was checked\. It does not describe how the files were made\./);
    assert.doesNotMatch(stdout, /capture|web archive|WACZ/i);
  });

  it('starts with the statement, and has the page in the summary', async () => {
    const statement = 'The account holder states that they saved this page in their own browser. WRL did not open the page.';
    const { zipBytes } = await buildTestRecord(priv, pub, {
      wrlRecord: { tool: 'webpage', page: { url: 'https://x.com/NASA', seenAt: '2026-12-25T09:30:00.000Z' }, statement },
    });
    const { stdout } = runCli(zipBytes, '--legal');
    const text = stdout.replace(/\s+/g, ' ');
    assert.ok(text.indexOf(statement) > 0 && text.indexOf(statement) < text.indexOf('Result:'), 'the statement comes before the result');
    assert.strictEqual(text.split(statement).length, 2);
    assert.match(stdout, /^Page: {6}https:\/\/x\.com\/NASA \(stated by the account holder\)$/m);
    assert.match(stdout, /^Seen: {6}2026-12-25T09:30:00\.000Z \(stated by the account holder\)$/m);
    assert.doesNotMatch(stdout, /capture|web archive|WACZ/i);
    const { record } = JSON.parse(runCli(zipBytes, '--legal', '--json').stdout);
    assert.strictEqual(record.pageUrl, 'https://x.com/NASA');
    assert.strictEqual(record.seenAt, '2026-12-25T09:30:00.000Z');
  });

  it('--json has a record instead of a capture', async () => {
    const { zipBytes, datapackage } = await buildTestRecord(priv, pub);
    const report = JSON.parse(runCli(zipBytes, '--legal', '--json').stdout);
    assert.strictEqual(report.capture, undefined);
    assert.strictEqual(report.record.id, datapackage.wrlRecord.id);
    assert.strictEqual(report.record.embeddedPublicKey, pubBase64);
    assert.strictEqual(report.summary.recordedAt, '2026-12-24T13:51:54.353Z');
    assert.strictEqual(report.timestamps.record.time, '2026-12-24T13:51:54.353Z');
    assert.doesNotMatch(JSON.stringify(report), /capture/i);
  });

  it('says that files were not checked, and repeats the option in the command', async () => {
    const { zipBytes } = await buildTestRecord(priv, pub, { omit: ['original/file-1.zip'] });
    const { stdout } = runCli(zipBytes, '--legal', '--without-files');
    assert.match(stdout, /Status: NOT CHECKED/);
    assert.match(stdout, /npx @w-r-l\/verify@.* --without-files --legal/);
  });
});

describe('CLI -- file record, JSON output', () => {
  it('has a record instead of a capture', async () => {
    const { zipBytes, datapackage } = await buildTestRecord(priv, pub);
    const out = JSON.parse(runCli(zipBytes, '--json').stdout);
    assert.strictEqual('capture' in out, false);
    assert.strictEqual(out.record.tool, 'slack');
    assert.strictEqual(out.record.statement, datapackage.wrlRecord.statement);
    assert.strictEqual(out.record.embeddedPublicKey, pubBase64);
    assert.strictEqual(out.record.publicKey, undefined);
  });
});

describe('--without-files', () => {
  it('is off unless given', () => {
    assert.strictEqual(parseArgs(['r.zip']).withoutFiles, false);
    assert.strictEqual(parseArgs(['r.zip', '--without-files']).withoutFiles, true);
  });

  it('is in the help text', () => {
    const { stdout } = spawnSync(process.execPath, [CLI_BIN, '--help'], { encoding: 'utf8', timeout: 5000 });
    assert.match(stdout, /--without-files/);
  });

  it('skips the file check on the command line', async () => {
    const { zipBytes } = await buildTestRecord(priv, pub, { omit: ['original/file-1.zip'] });
    assert.match(runCli(zipBytes, '--without-files').stdout, /File integrity +skip +Files not supplied: 1/);
  });
});
