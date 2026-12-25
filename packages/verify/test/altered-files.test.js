// tva
/**
 * altered-files.test.js -- a real WRL file, changed in different ways.
 *
 * fixtures/example-com-two-timestamps.wacz is a capture of
 * https://example.com/?eidas=true, made on WRL's staging instance on
 * 24 December 2026 (cap_243080edb11d47d9a3a226d9a5d827fb), with a timestamp
 * from DigiCert and a qualified one from Sectigo (Europe). `openssl ts -verify`
 * accepts both and refuses the altered ones.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync, zipSync } from 'fflate';
import { verifyWacz } from '../lib/verify.js';
import { loadTrustedRoots } from '../lib/cms-verify.js';

const path = (name) => fileURLToPath(new URL(name, import.meta.url));
const ORIGINAL = readFileSync(path('fixtures/example-com-two-timestamps.wacz'));
const OTHER_TOKEN = readFileSync(path('fixtures/digicert-tsa-token.der'));
const STAGING_KEY = 'CE8V2+Xh1PUrsMtCO7La52pZ1H2jfcW/XvBTaQoFUFc=';
const options = { trustedRoots: loadTrustedRoots() };

/** The file with other signatures: change(signatures, bundleHash) edits the list. */
function altered(change) {
  const files = unzipSync(ORIGINAL);
  const digest = JSON.parse(Buffer.from(files['datapackage-digest.json']).toString());
  const { signatures, hash } = digest.signedData;
  digest.signedData.signatures = change(Object.fromEntries(signatures.map(s => [s.type, s])), hash);
  files['datapackage-digest.json'] = Buffer.from(JSON.stringify(digest));
  return zipSync(files, { level: 0 });
}

function replaced(token, from, to) {
  const bytes = Buffer.from(token, 'base64');
  const at = bytes.indexOf(from);
  assert.ok(at > 0 && from.length === to.length);
  to.copy(bytes, at);
  return bytes.toString('base64');
}

const retimed = (entry, from, to) => ({ ...entry, token: replaced(entry.token, Buffer.from(from), Buffer.from(to)) });

const FILES = {
  timeChanged: altered(({ self, rfc3161, rfc3161_qualified: q }) => [self, retimed(rfc3161, '20261224', '20260924'), q]),
  qualifiedTimeChanged: altered(({ self, rfc3161, rfc3161_qualified: q }) => [self, rfc3161, retimed(q, '20261224', '20250924')]),
  ordinaryLabelledQualified: altered(({ self, rfc3161 }) => [self, rfc3161, { ...rfc3161, type: 'rfc3161_qualified' }]),
  // A real stamp of March 2026 for something else, with the hash of this file written into it
  stampReused: altered(({ self, rfc3161 }, hash) => [self, {
    ...rfc3161,
    token: replaced(OTHER_TOKEN.toString('base64'), Buffer.from('9c194b19dc9481e1ed6f8c0c74b2594673d287ab3325be9d867add7c33998f38', 'hex'), Buffer.from(hash.slice(7), 'hex')),
  }]),
  noTimestamp: altered(({ self }) => [self]),
  onlyQualified: altered(({ self, rfc3161_qualified: q }) => [self, q]),
};

const verify = (bytes, more = {}) => verifyWacz(bytes, Buffer.from(STAGING_KEY, 'base64'), { ...options, ...more });
const statuses = ({ checks }) => Object.fromEntries(checks.map(c => [c.name, c.status]));

function cli(bytes, ...args) {
  const dir = mkdtempSync(join(tmpdir(), 'wrl-verify-'));
  try {
    writeFileSync(join(dir, 'file.wacz'), bytes);
    const { status, stdout } = spawnSync(process.execPath, [path('../bin/wrl-verify.js'), join(dir, 'file.wacz'), '--key', STAGING_KEY, ...args], { encoding: 'utf8' });
    return { status, stdout, text: stdout.replace(/\s+/g, ' ') };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

describe('the untouched file', () => {
  it('passes every check, and names both authorities from their certificates', async () => {
    const result = await verify(ORIGINAL);
    assert.equal(result.verified, true);
    assert.equal(result.timeConfirmed, true);
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(statuses(result), {
      artifactHashes: 'pass', bundleHash: 'pass', signature: 'pass',
      timestamp: 'pass', qualifiedTimestamp: 'pass', timestampChain: 'pass', qualifiedTimestampChain: 'pass',
    });
    assert.deepEqual(result.capture.timestamp, {
      genTime: '2026-12-24T14:19:57.000Z', tsa: 'http://timestamp.digicert.com',
      authority: 'DigiCert SHA256 RSA4096 Timestamp Responder 2026 1', checked: true,
    });
    assert.deepEqual(result.capture.qualifiedTimestamp, {
      genTime: '2026-12-24T14:19:57.000Z', tsa: 'https://timestamp.sectigo.com/qualified',
      authority: 'Sectigo Qualified Time Stamping Signer #3', checked: true, qualified: true,
    });
  });

  it('the output names the times, the authorities and the presumption', () => {
    const { status, stdout } = cli(ORIGINAL);
    assert.equal(status, 0);
    assert.match(stdout, /^Verified {2}file\.wacz\n/);
    assert.match(stdout, /DigiCert SHA256 RSA4096 Timestamp Responder 2026 1 at 2026-12-24T14:19:57\.000Z/);
    assert.match(stdout, /Sectigo Qualified Time Stamping Signer #3 at 2026-12-24T14:19:57\.000Z \(eIDAS\)/);
    assert.match(cli(ORIGINAL, '--legal').text, /This capture includes a qualified electronic timestamp\. Under Article 41\(2\)/);
  });
});

describe('a changed time', () => {
  it('in the timestamp fails, and the time is not shown', async () => {
    const result = await verify(FILES.timeChanged);
    assert.equal(result.verified, false);
    assert.equal(statuses(result).timestampChain, 'fail');
    assert.equal(result.capture.timestamp, undefined);
    for (const args of [[], ['--json'], ['--legal'], ['--legal', '--json']]) {
      const { status, stdout } = cli(FILES.timeChanged, ...args);
      assert.equal(status, 1);
      assert.doesNotMatch(stdout, /2026-09-24/);
    }
  });

  it('in the qualified timestamp fails, and the legal report grants no presumption', async () => {
    const result = await verify(FILES.qualifiedTimeChanged);
    assert.equal(result.verified, false);
    assert.equal(statuses(result).qualifiedTimestampChain, 'fail');
    assert.equal(statuses(result).timestampChain, 'pass');
    assert.equal(result.capture.qualifiedTimestamp, undefined);
    const { status, text } = cli(FILES.qualifiedTimeChanged, '--legal');
    assert.equal(status, 1);
    assert.doesNotMatch(text, /2025-09-24|includes a qualified electronic timestamp|enjoys a presumption/);
  });
});

describe('a stamp that is not what it says', () => {
  it('an ordinary timestamp with the label of a qualified one fails', async () => {
    const result = await verify(FILES.ordinaryLabelledQualified);
    assert.equal(result.verified, false);
    assert.equal(statuses(result).qualifiedTimestampChain, 'fail');
    assert.match(result.checks.find(c => c.name === 'qualifiedTimestampChain').detail, /qualified/);
    for (const args of [[], ['--legal'], ['--legal', '--json']]) {
      assert.doesNotMatch(cli(FILES.ordinaryLabelledQualified, ...args).text, /\(eIDAS\)|includes a qualified electronic timestamp|enjoys a presumption|eIDAS qualified/);
    }
  });

  it('a stamp made for something else fails, also with the hash of this file in it', async () => {
    const result = await verify(FILES.stampReused);
    assert.equal(result.verified, false);
    assert.equal(statuses(result).timestampChain, 'fail');
  });

  it('is not called qualified when no certificates are given to check it with', async () => {
    const result = await verifyWacz(ORIGINAL, Buffer.from(STAGING_KEY, 'base64'));
    assert.equal(result.verified, true);
    assert.equal(result.timeConfirmed, false);
    assert.equal(statuses(result).qualifiedTimestampChain, 'skip');
    assert.equal(result.capture.qualifiedTimestamp.qualified, false);
    assert.equal(result.capture.qualifiedTimestamp.checked, false);
    assert.equal(result.capture.timestamp.checked, false);
  });
});

describe('a file without a timestamp', () => {
  it('passes, and says that nobody but WRL states the date', async () => {
    const result = await verify(FILES.noTimestamp);
    assert.equal(result.verified, true);
    assert.equal(result.timeConfirmed, false);
    const { status, stdout, text } = cli(FILES.noTimestamp);
    assert.equal(status, 0);
    assert.match(stdout.split('\n')[0], /^Unchanged since it was signed, date stated by WRL only {2}file\.wacz$/);
    assert.match(text, /Verdict: Nothing was changed since WRL signed this capture\. It has no independent timestamp, so the date rests on WRL's statement alone\./);
    assert.equal(JSON.parse(cli(FILES.noTimestamp, '--json').stdout).timeConfirmed, false);
  });

  it('the summary of the legal report says so too', () => {
    const { text } = cli(FILES.noTimestamp, '--legal');
    assert.match(text.split('2. SUBJECT')[0], /It has no independent timestamp, so the date rests on WRL's statement alone\./);
    const json = JSON.parse(cli(FILES.noTimestamp, '--legal', '--json').stdout);
    assert.match(json.summary.statement, /the date rests on WRL's statement alone/);
    assert.equal(json.summary.timeConfirmed, false);
  });

  it('fails with --require-timestamp', () => {
    const { status, stdout } = cli(FILES.noTimestamp, '--require-timestamp');
    assert.equal(status, 1);
    assert.match(stdout, /^FAILED/);
    assert.equal(JSON.parse(cli(FILES.noTimestamp, '--require-timestamp', '--json').stdout).verified, false);
    assert.equal(cli(ORIGINAL, '--require-timestamp').status, 0);
  });

  it('one of the two timestamps is enough', async () => {
    const result = await verify(FILES.onlyQualified, { requireTimestamp: true });
    assert.equal(result.verified, true);
    assert.equal(result.timeConfirmed, true);
    assert.match(cli(FILES.onlyQualified).stdout, /^Verified/);
  });
});
