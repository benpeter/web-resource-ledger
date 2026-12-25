// tva
/**
 * timestamp-time.test.js -- the time of a timestamp next to the time WRL signed.
 * The authority signs seconds after WRL. DigiCert leaves the milliseconds out,
 * so a real stamp can read up to a second before the signed time.
 */

import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { verifyWacz } from '../lib/verify.js';
import { buildTestRecord, generateKeyPair } from './helpers/build-wacz.js';
import { makeAuthority, makeToken, toPem } from './helpers/build-tsa.js';

let keys, authority, roots;

before(async () => {
  keys = await generateKeyPair();
  authority = await makeAuthority();
  roots = [toPem(authority.root.cert)];
});

/** A record signed at 2026-12-24T13:51:54.353Z, with stamps of the given times. */
async function stamped(genTime, qualified) {
  const { bundleHash } = await buildTestRecord(keys.privateKey, keys.publicKeyBytes, { token: null });
  const certs = [authority.signer.cert, authority.ca.cert];
  const token = genTime && await makeToken(authority.signer, bundleHash, { certs, genTime });
  const qualifiedToken = qualified && await makeToken(authority.signer, bundleHash, { certs, claimsQualified: true, ...qualified });
  const { zipBytes } = await buildTestRecord(keys.privateKey, keys.publicKeyBytes, {
    token: token ? () => token : null,
    qualifiedToken: qualifiedToken ? () => qualifiedToken : null,
  });
  return verifyWacz(zipBytes, keys.publicKeyBytes, { trustedRoots: roots, qualifiedRoots: roots });
}
const find = (result, name) => result.checks.find(c => c.name === name);

describe('the time of the timestamp', () => {
  for (const [name, genTime] of [
    ['the same second', '20261224135154Z'],
    ['a small clock difference', '20261224135100Z'],
    ['ten minutes later, as for the list of a crawl', '20261224140200Z'],
  ]) {
    it(`${name}: passes without a warning`, async () => {
      const result = await stamped(genTime);
      assert.equal(result.verified, true);
      assert.deepEqual(result.warnings, []);
    });
  }

  it('before the signed time: fails, with both times', async () => {
    const result = await stamped('20261224134900Z');
    assert.equal(result.verified, false);
    const { status, detail } = find(result, 'timestamp');
    assert.equal(status, 'fail');
    assert.match(detail, /2026-12-24T13:49:00\.000Z.*2026-12-24T13:51:54\.353Z/);
  });

  it('far later: passes with a warning that has both times', async () => {
    const result = await stamped('20261227080000Z');
    assert.equal(result.verified, true);
    assert.equal(result.timeConfirmed, true);
    assert.deepEqual(result.warnings.map(w => w.code), ['late_timestamp']);
    assert.match(result.warnings[0].detail, /2026-12-27T08:00:00\.000Z.*2026-12-24T13:51:54\.353Z/);
  });

  it('counts for the qualified timestamp too', async () => {
    const before = await stamped('20261224135154Z', { genTime: '20261224134900Z' });
    assert.equal(find(before, 'qualifiedTimestamp').status, 'fail');
    const late = await stamped('20261224135154Z', { genTime: '20261227080000Z' });
    assert.equal(late.verified, true);
    assert.equal(late.warnings.length, 1);
  });
});

describe('qualified', () => {
  it('needs the authority to say so in the token', async () => {
    assert.equal((await stamped('20261224135154Z', { genTime: '20261224135154Z' })).record.qualifiedTimestamp.qualified, true);
    const silent = await stamped('20261224135154Z', { genTime: '20261224135154Z', claimsQualified: false });
    assert.equal(silent.verified, false);
    assert.match(find(silent, 'qualifiedTimestampChain').detail, /qualified/);
  });
});
