// tva
/**
 * build-tsa.js -- a timestamp authority for tests: a root, an intermediate and a
 * signer certificate, and tokens signed with them. Each part can be made wrong
 * on purpose, to test that verifyCmsChain() refuses it.
 */

import { createHash, X509Certificate } from 'node:crypto';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';

pkijs.setEngine('tests', new pkijs.CryptoEngine({ name: 'tests', crypto: globalThis.crypto }));

const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
const OID = {
  signedData: '1.2.840.113549.1.7.2',
  data: '1.2.840.113549.1.7.1',
  tstInfo: '1.2.840.113549.1.9.16.1.4',
  contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4',
  signingCertificate: '1.2.840.113549.1.9.16.2.12',
  signingCertificateV2: '1.2.840.113549.1.9.16.2.47',
  timeStamping: '1.3.6.1.5.5.7.3.8',
  sha256: '2.16.840.1.101.3.4.2.1',
  rsa: '1.2.840.113549.1.1.1',
};
const octets = (buffer) => new asn1js.OctetString({ valueHex: new Uint8Array(buffer).buffer });
const seq = (...value) => new asn1js.Sequence({ value });
const oid = (value) => new asn1js.ObjectIdentifier({ value });
const der = (cert) => Buffer.from(cert.toSchema().toBER());
const hash = (name, bytes) => createHash(name).update(bytes).digest();

export const newKeys = () => crypto.subtle.generateKey(RSA, true, ['sign', 'verify']);

export function toPem(cert) {
  return new X509Certificate(der(cert)).toString();
}

export function fromPem(pem) {
  return pkijs.Certificate.fromBER(new Uint8Array(new X509Certificate(pem).raw).buffer);
}

let serial = 1000;

/**
 * @param {{ name?: string, subject?: object, issuer?: pkijs.Certificate, issuerKeys?: CryptoKeyPair,
 *   keys?: CryptoKeyPair, ca?: boolean, pathLen?: number, eku?: string[], ekuCritical?: boolean,
 *   from?: string, to?: string }} options  Without an issuer the certificate is self-signed
 * @returns {Promise<{ cert: pkijs.Certificate, keys: CryptoKeyPair }>}
 */
export async function makeCertificate(options = {}) {
  const { name = 'Test', issuer = null, ca = false, pathLen, eku, ekuCritical = true } = options;
  const keys = options.keys ?? await newKeys();
  const cert = new pkijs.Certificate({ version: 2 });
  cert.serialNumber = new asn1js.Integer({ value: serial++ });
  if (options.subject) {
    cert.subject = options.subject;
  } else {
    cert.subject.typesAndValues.push(new pkijs.AttributeTypeAndValue({ type: '2.5.4.3', value: new asn1js.Utf8String({ value: name }) }));
  }
  cert.issuer = issuer?.subject ?? cert.subject;
  cert.notBefore.value = new Date(options.from ?? '2020-01-01T00:00:00Z');
  cert.notAfter.value = new Date(options.to ?? '2040-01-01T00:00:00Z');
  await cert.subjectPublicKeyInfo.importKey(keys.publicKey);
  cert.extensions = [];
  const extend = (extnID, critical, value) => cert.extensions.push(new pkijs.Extension({ extnID, critical, extnValue: value.toSchema().toBER(), parsedValue: value }));
  extend('2.5.29.19', true, new pkijs.BasicConstraints({ cA: ca, ...(pathLen !== undefined ? { pathLenConstraint: pathLen } : {}) }));
  if (eku) extend('2.5.29.37', ekuCritical, new pkijs.ExtKeyUsage({ keyPurposes: eku }));
  await cert.sign((options.issuerKeys ?? keys).privateKey, 'SHA-256');
  return { cert, keys };
}

/** A root, an intermediate and a signer, as a real authority has them. */
export async function makeAuthority() {
  const root = await makeCertificate({ name: 'Test Root', ca: true });
  const ca = await makeCertificate({ name: 'Test Time Stamping CA', ca: true, pathLen: 0, issuer: root.cert, issuerKeys: root.keys });
  const signer = await makeCertificate({ name: 'Test Signer', eku: [OID.timeStamping], issuer: ca.cert, issuerKeys: ca.keys });
  return { root, ca, signer };
}

/** TSTInfo over a bundle hash. claimsQualified adds the statement of ETSI EN 319 422, 9.1. */
export function tstInfo(bundleHash, { genTime = '20260601120000Z', claimsQualified = false } = {}) {
  const parts = [
    new asn1js.Integer({ value: 1 }),
    oid('1.2.3.4'),
    seq(seq(oid(OID.sha256), new asn1js.Null()), octets(Buffer.from(bundleHash.slice(7), 'hex'))),
    new asn1js.Integer({ value: 7 }),
    new asn1js.Primitive({ idBlock: { tagClass: 1, tagNumber: 24 }, valueHex: new Uint8Array(Buffer.from(genTime)).buffer }),
  ];
  if (claimsQualified) {
    const statements = seq(seq(oid('0.4.0.19422.1.1'))).toBER();
    parts.push(new asn1js.Constructed({ idBlock: { tagClass: 3, tagNumber: 1 }, value: [seq(oid('1.3.6.1.5.5.7.1.3'), octets(statements))] }));
  }
  return Buffer.from(seq(...parts).toBER());
}

/**
 * A signed timestamp token.
 *
 * @param {{ cert: pkijs.Certificate, keys: CryptoKeyPair }} signer
 * @param {string} bundleHash
 * @param {{ genTime?: string, claimsQualified?: boolean, certs?: pkijs.Certificate[],
 *   shownContent?: Buffer,   put into the token in place of the content that was signed
 *   digestOid?: string,      named as the digest algorithm (the hash stays SHA-256)
 *   contentType?: string,    of the content and in the signed attribute
 *   attributeType?: string,  only in the signed attribute
 *   leaveOut?: string[],     signed attributes: contentType, messageDigest, signingCertificate
 *   identified?: pkijs.Certificate,  the certificate the ESSCertID names
 *   essVersion?: 1|2, signedAttributes?: boolean, signers?: number }} options
 * @returns {Promise<string>}  base64
 */
export async function makeToken(signer, bundleHash, options = {}) {
  const {
    certs = [], digestOid = OID.sha256, contentType = OID.tstInfo, leaveOut = [], identified = signer.cert,
    essVersion = 2, signedAttributes = true, signers = 1,
  } = options;
  const content = tstInfo(bundleHash, options);
  const attribute = (type, value) => new pkijs.Attribute({ type, values: [value] });
  const certId = octets(hash(essVersion === 1 ? 'sha1' : 'sha256', der(identified)));
  const attributes = [
    ['contentType', attribute(OID.contentType, oid(options.attributeType ?? contentType))],
    ['messageDigest', attribute(OID.messageDigest, octets(hash('sha256', content)))],
    ['signingCertificate', attribute(essVersion === 1 ? OID.signingCertificate : OID.signingCertificateV2, seq(seq(seq(certId))))],
  ].filter(([name]) => !leaveOut.includes(name)).map(([, value]) => value);
  const signedAttrs = new pkijs.SignedAndUnsignedAttributes({ type: 0, attributes });
  const toSign = Buffer.from(signedAttrs.toSchema().toBER());
  toSign[0] = 0x31;

  const signerInfo = new pkijs.SignerInfo({
    version: 1,
    sid: new pkijs.IssuerAndSerialNumber({ issuer: signer.cert.issuer, serialNumber: signer.cert.serialNumber }),
    digestAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: digestOid, algorithmParams: new asn1js.Null() }),
    signatureAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: OID.rsa, algorithmParams: new asn1js.Null() }),
    signature: octets(await crypto.subtle.sign(RSA, signer.keys.privateKey, signedAttributes ? toSign : content)),
    ...(signedAttributes ? { signedAttrs } : {}),
  });
  const encapContentInfo = new pkijs.EncapsulatedContentInfo({ eContentType: contentType });
  // Set afterwards: the constructor would split it, which DER does not allow
  encapContentInfo.eContent = octets(options.shownContent ?? content);
  const signedData = new pkijs.SignedData({
    version: 3,
    digestAlgorithms: [signerInfo.digestAlgorithm],
    encapContentInfo,
    signerInfos: Array(signers).fill(signerInfo),
    certificates: certs,
  });
  return Buffer.from(new pkijs.ContentInfo({ contentType: OID.signedData, content: signedData.toSchema(true) }).toSchema().toBER()).toString('base64');
}
