// tva
/**
 * timestamp-signature.test.js -- what verifyCmsChain() has to refuse, with an
 * authority made here (helpers/build-tsa.js). `openssl ts -verify` refuses the
 * same tokens, and accepts the first four.
 */

import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { verifyCmsChain, loadTrustedRoots } from '../lib/cms-verify.js';
import { fromPem, makeAuthority, makeCertificate, makeToken, newKeys, toPem, tstInfo } from './helpers/build-tsa.js';

const HASH = `sha256:${'ab'.repeat(32)}`;
const TIME_STAMPING = '1.3.6.1.5.5.7.3.8';

let authority, roots, certs;

before(async () => {
  authority = await makeAuthority();
  roots = [toPem(authority.root.cert)];
  certs = [authority.signer.cert, authority.ca.cert];
});

const check = async (options = {}, signer = authority.signer) =>
  verifyCmsChain(await makeToken(signer, HASH, { certs, ...options }), roots);

async function refuses(result, detail) {
  const { valid, detail: actual, signerInfo } = await result;
  assert.equal(valid, false);
  assert.match(actual, detail);
  assert.equal(signerInfo, null);
}

describe('a token that is in order', () => {
  it('passes and names the signer', async () => {
    const result = await check();
    assert.equal(result.detail, null);
    assert.equal(result.valid, true);
    assert.equal(result.signerInfo.commonName, 'Test Signer');
    assert.equal(result.claimsQualified, false);
  });

  it('passes with the certificate named by SHA-1 (RFC 3161 before RFC 5816)', async () => {
    assert.equal((await check({ essVersion: 1 })).valid, true);
  });

  it('says when the authority issued it as a qualified timestamp', async () => {
    assert.equal((await check({ claimsQualified: true })).claimsQualified, true);
  });

  it('passes when a trusted root also comes signed by another root', async () => {
    const other = await makeCertificate({ name: 'Other Root', ca: true });
    const cross = await makeCertificate({ subject: authority.root.cert.subject, keys: authority.root.keys, ca: true, issuer: other.cert, issuerKeys: other.keys });
    assert.equal((await check({ certs: [...certs, cross.cert] })).valid, true);
  });
});

describe('the signature belongs to the content (RFC 5652, 5.4, 5.6 and 11)', () => {
  it('refuses another time', async () => {
    await refuses(check({ shownContent: tstInfo(HASH, { genTime: '20260301120000Z' }) }), /changed after .* signed/);
  });

  it('refuses another hash', async () => {
    await refuses(check({ shownContent: tstInfo(`sha256:${'cd'.repeat(32)}`) }), /changed after .* signed/);
  });

  it('refuses a claim to be qualified that was added later', async () => {
    await refuses(check({ shownContent: tstInfo(HASH, { claimsQualified: true }) }), /changed after .* signed/);
  });

  it('refuses a missing messageDigest', async () => {
    await refuses(check({ leaveOut: ['messageDigest'] }), /messageDigest/);
  });

  it('refuses a missing contentType', async () => {
    await refuses(check({ leaveOut: ['contentType'] }), /contentType/);
  });

  it('refuses a contentType attribute that names other content', async () => {
    await refuses(check({ attributeType: '1.2.840.113549.1.7.1' }), /contentType/);
  });

  it('refuses signed data that is not a timestamp', async () => {
    await refuses(check({ contentType: '1.2.840.113549.1.7.1' }), /not a timestamp/);
  });

  it('refuses a token without signed attributes', async () => {
    await refuses(check({ signedAttributes: false }), /no signed attributes/);
  });

  it('refuses a second signature', async () => {
    await refuses(check({ signers: 2 }), /one signature/);
  });

  for (const [name, oid] of [['an unknown', '1.2.3.4.5'], ['the outdated SHA-1', '1.3.14.3.2.26']]) {
    it(`refuses ${name} digest algorithm`, async () => {
      await refuses(check({ digestOid: oid }), /algorithm.*not supported/);
    });
  }

  it('refuses a time that is no date', async () => {
    await refuses(check({ genTime: '20261399999999Z' }), /time/i);
  });
});

describe('the certificate of the signer (RFC 3161, 2.3 and 2.4.1)', () => {
  it('refuses a token that names another certificate', async () => {
    await refuses(check({ identified: authority.ca.cert }), /another certificate/);
    await refuses(check({ identified: authority.ca.cert, essVersion: 1 }), /another certificate/);
  });

  it('refuses a token that names no certificate', async () => {
    await refuses(check({ leaveOut: ['signingCertificate'] }), /certificate/);
  });

  for (const [name, options] of [
    ['is not for timestamps', { eku: ['1.3.6.1.5.5.7.3.3'] }],
    ['is also for something else', { eku: [TIME_STAMPING, '1.3.6.1.5.5.7.3.3'] }],
    ['does not mark its purpose as critical', { eku: [TIME_STAMPING], ekuCritical: false }],
  ]) {
    it(`refuses a certificate that ${name}`, async () => {
      const signer = await makeCertificate({ name: 'Other Signer', issuer: authority.ca.cert, issuerKeys: authority.ca.keys, ...options });
      await refuses(check({ certs: [signer.cert, authority.ca.cert] }, signer), /timeStamping/);
    });
  }
});

describe('the chain of certificates', () => {
  const signerUnder = (issuer, options = {}) =>
    makeCertificate({ name: 'Forged Signer', eku: [TIME_STAMPING], issuer: issuer.cert, issuerKeys: issuer.keys, ...options });

  // Names and key identifiers are not proof: anyone can write them
  it('refuses a certificate that only names a DigiCert authority as its issuer', async () => {
    const digicert = loadTrustedRoots();
    const real = fromPem(digicert.find(pem => fromPem(pem).subject.typesAndValues.some(v => v.value.valueBlock.value.includes('2025 CA1'))));
    const forged = await signerUnder({ cert: real, keys: await newKeys() });
    const token = await makeToken(forged, HASH, { certs: [forged.cert] });
    await refuses(verifyCmsChain(token, digicert), /trusted root/);
  });

  it('refuses a self-signed certificate with the name of a trusted root', async () => {
    const fake = await makeCertificate({ name: 'Test Root', ca: true });
    const signer = await signerUnder(fake);
    await refuses(check({ certs: [signer.cert, fake.cert] }, signer), /trusted root/);
  });

  it('refuses a certificate issued by one that is no authority', async () => {
    const person = await makeCertificate({ name: 'Person', issuer: authority.ca.cert, issuerKeys: authority.ca.keys });
    const signer = await signerUnder(person);
    await refuses(check({ certs: [signer.cert, person.cert, authority.ca.cert] }, signer), /trusted root/);
  });

  it('refuses an authority below one that may have none below it', async () => {
    const below = await makeCertificate({ name: 'Below', ca: true, issuer: authority.ca.cert, issuerKeys: authority.ca.keys });
    const signer = await signerUnder(below);
    await refuses(check({ certs: [signer.cert, below.cert, authority.ca.cert] }, signer), /trusted root/);
  });

  it('refuses a certificate that was not valid at the time of the stamp', async () => {
    const early = await signerUnder(authority.ca, { to: '2026-05-31T00:00:00Z' });
    const late = await signerUnder(authority.ca, { from: '2026-06-02T00:00:00Z' });
    await refuses(check({ certs: [early.cert, authority.ca.cert] }, early), /not valid at/);
    await refuses(check({ certs: [late.cert, authority.ca.cert] }, late), /not valid at/);
  });

  it('refuses an issuer that was not valid at the time of the stamp', async () => {
    const expired = await makeCertificate({ name: 'Expired CA', ca: true, issuer: authority.root.cert, issuerKeys: authority.root.keys, to: '2026-05-31T00:00:00Z' });
    const signer = await signerUnder(expired);
    await refuses(check({ certs: [signer.cert, expired.cert] }, signer), /not valid at/);
  });

  it('a certificate that is no authority is not a root, also when it is in the list', async () => {
    const lone = await makeCertificate({ name: 'Lone Signer', eku: [TIME_STAMPING] });
    await refuses(verifyCmsChain(await makeToken(lone, HASH, { certs: [lone.cert] }), [toPem(lone.cert)]), /trusted root/);
  });
});
