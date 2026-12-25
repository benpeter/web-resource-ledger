// tva
/**
 * compromised-key.test.js -- a signing key that others may have. WRL's list of
 * keys says since when (compromisedSince). From then on a signature with it can
 * be anyone's, and only a checked timestamp shows that a file is older.
 */

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBundles } from '../lib/case-bundles.js';
import { verifyWacz } from '../lib/verify.js';
import { buildTestRecord, buildTestWaczV2, generateKeyPair } from './helpers/build-wacz.js';
import { makeAuthority, makeToken, toPem } from './helpers/build-tsa.js';

const path = (name) => fileURLToPath(new URL(name, import.meta.url));
// Two timestamps of 2026-12-24T14:19:57Z
const FILE = path('fixtures/example-com-two-timestamps.wacz');
const STAGING_KEY = { keyId: 'a87d9dcf', algorithm: 'Ed25519', publicKey: 'CE8V2+Xh1PUrsMtCO7La52pZ1H2jfcW/XvBTaQoFUFc=' };

let keys, authority, roots;

before(async () => {
  keys = await generateKeyPair();
  authority = await makeAuthority();
  roots = [toPem(authority.root.cert)];
});

const stamp = (bundleHash, genTime, more = {}) => makeToken(authority.signer, bundleHash, { certs: [authority.signer.cert, authority.ca.cert], genTime, ...more });

/** A record signed at 2026-12-24T13:51:54.353Z. */
async function checked({ genTime, qualifiedTime, compromisedSince, trustedRoots = roots }) {
  const { bundleHash } = await buildTestRecord(keys.privateKey, keys.publicKeyBytes, { token: null });
  const token = genTime && await stamp(bundleHash, genTime);
  const qualifiedToken = qualifiedTime && await stamp(bundleHash, qualifiedTime, { claimsQualified: true });
  const { zipBytes } = await buildTestRecord(keys.privateKey, keys.publicKeyBytes, {
    token: token ? () => token : null,
    qualifiedToken: qualifiedToken ? () => qualifiedToken : null,
  });
  return verifyWacz(zipBytes, keys.publicKeyBytes, { trustedRoots, qualifiedRoots: roots, compromisedSince });
}
const signingKey = (result) => result.checks.find(c => c.name === 'signingKey');

describe('a compromised signing key', () => {
  it('adds no check when the key is fine', async () => {
    for (const compromisedSince of [undefined, null]) {
      const result = await checked({ genTime: '20261224135156Z', compromisedSince });
      assert.equal(result.verified, true);
      assert.equal(signingKey(result), undefined);
    }
  });

  it('a file with a timestamp from before passes', async () => {
    const result = await checked({ genTime: '20261224135156Z', compromisedSince: '2026-12-25T00:00:00.000Z' });
    assert.equal(result.verified, true);
    assert.equal(signingKey(result).status, 'pass');
  });

  it('a file with a timestamp from then or after fails, and the detail names the time', async () => {
    for (const compromisedSince of ['2026-12-24T13:51:56.000Z', '2026-12-24T00:00:00.000Z']) {
      const result = await checked({ genTime: '20261224135156Z', compromisedSince });
      assert.equal(result.verified, false);
      assert.equal(signingKey(result).status, 'fail');
      assert.ok(signingKey(result).detail.includes(compromisedSince));
    }
  });

  it('a file without a timestamp fails: the time in it is what its signer wrote', async () => {
    const result = await checked({ compromisedSince: '2027-01-01T00:00:00.000Z' });
    assert.equal(result.verified, false);
    assert.equal(signingKey(result).status, 'fail');
  });

  it('a timestamp nobody checked does not count', async () => {
    const result = await checked({ genTime: '20261224135156Z', compromisedSince: '2026-12-25T00:00:00.000Z', trustedRoots: undefined });
    assert.equal(signingKey(result).status, 'fail');
  });

  it('one of two timestamps from before is enough', async () => {
    const result = await checked({ genTime: '20261224135156Z', qualifiedTime: '20261226080000Z', compromisedSince: '2026-12-25T00:00:00.000Z' });
    assert.equal(signingKey(result).status, 'pass');
    assert.equal(result.verified, true);
  });

  it('a time that is none fails rather than passes', async () => {
    const result = await checked({ genTime: '20261224135156Z', compromisedSince: 'last week' });
    assert.equal(result.verified, false);
    assert.equal(signingKey(result).status, 'fail');
  });
});

describe('a compromised signing key in the list of the origin', () => {
  let server, origin, folder, list;

  before(async () => {
    folder = mkdtempSync(join(tmpdir(), 'wrl-verify-key-'));
    server = createServer((request, response) => response.end(JSON.stringify({ keys: list })));
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    origin = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => {
    server.close();
    rmSync(folder, { recursive: true, force: true });
  });

  const run = (...args) => new Promise((done) => {
    execFile(process.execPath, [path('../bin/wrl-verify.js'), FILE, '--origin', origin, ...args], (err, stdout) => done({ status: err?.code ?? 0, stdout }));
  });

  it('the command fails a file that is not from before, and says why', async () => {
    list = [{ ...STAGING_KEY, compromisedSince: '2026-12-20T00:00:00.000Z' }];
    const { status, stdout } = await run();
    assert.equal(status, 1);
    assert.match(stdout, /^FAILED/);
    assert.match(stdout, /Signing key +FAIL .*2026-12-20T00:00:00\.000Z/);
  });

  it('and passes one from before', async () => {
    list = [{ ...STAGING_KEY, compromisedSince: '2026-12-25T00:00:00.000Z' }];
    const { status, stdout } = await run('--json');
    assert.equal(status, 0);
    const out = JSON.parse(stdout);
    assert.equal(out.keyResolution.compromisedSince, '2026-12-25T00:00:00.000Z');
    assert.deepEqual(out.checks.filter(c => c.name === 'signingKey'), [{ name: 'signingKey', label: 'Signing key', status: 'pass', detail: null }]);
  });

  it('the legal report explains it, in both formats', async () => {
    list = [{ ...STAGING_KEY, compromisedSince: '2026-12-20T00:00:00.000Z' }];
    const text = (await run('--legal')).stdout.replace(/\s+/g, ' ');
    assert.match(text, /Signing key.{0,20}FAIL/);
    assert.ok(text.includes('must not be trusted from a certain time on'));
    const json = JSON.parse((await run('--legal', '--json')).stdout);
    assert.equal(json.keyResolution.compromisedSince, '2026-12-20T00:00:00.000Z');
    assert.ok(json.checks.find(c => c.name === 'signingKey').explanation);
  });

  it('counts for the bundles of a case report too', async () => {
    const { waczBytes, bundleHash, keyId, publicKeyBase64: publicKey } = await buildTestWaczV2(keys.privateKey, keys.publicKeyBytes);
    writeFileSync(join(folder, 'one.wacz'), waczBytes);
    const report = { captures: [{ itemNo: 1, captureId: `cap_${'1'.repeat(32)}`, url: 'https://example.com/', bundleHash }] };
    list = [{ keyId, publicKey, compromisedSince: '2026-12-20T00:00:00.000Z' }];
    const [capture] = await checkBundles(report, folder, { origin }, { trustedRoots: roots });
    assert.equal(capture.status, 'fail');
    assert.match(capture.detail, /2026-12-20T00:00:00\.000Z/);
  });
});
