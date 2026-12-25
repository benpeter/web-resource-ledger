/**
 * cms-verify.js -- the signature and the certificates of an RFC 3161 timestamp.
 *
 * verifyCmsChain() checks, for a token (RFC 5652, RFC 3161, RFC 5816):
 *   1. it is signed data with a TSTInfo and one signature
 *   2. the signature is over the signed attributes, and those name the type and
 *      the hash of the content: the content is what the authority signed
 *   3. the signed attributes name the certificate of the signer, and it is for
 *      timestamps and nothing else
 *   4. each certificate up to a trusted one was signed by the next, which is an
 *      authority, and all were valid at the time of the stamp
 *
 * That the hash in the TSTInfo is the one of the bundle is checked separately,
 * by rfc3161.js/verifyTimestamp().
 *
 * Uses PKIjs for CMS structure parsing only. All cryptographic operations
 * use node:crypto -- PKIjs SignedData.verify() has known issues with
 * RFC 3161 TSTInfo content types (requires detached data, signature
 * verification unreliable).
 *
 * NOTE: CRL/OCSP revocation checking is intentionally omitted -- this module
 * is designed for offline use where network access is unavailable. Operators
 * requiring revocation checking should supplement with online tools.
 */ // tva

import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { X509Certificate, createHash, createVerify } from 'node:crypto';
import { extractContent, parseTSTInfo } from './rfc3161.js';

// ---------------------------------------------------------------------------
// PKIjs crypto engine -- needed for schema parsing only
// ---------------------------------------------------------------------------

const _engine = new pkijs.CryptoEngine({ name: 'NodeJS', crypto: globalThis.crypto });
pkijs.setEngine('NodeJS', _engine);

// ---------------------------------------------------------------------------
// OIDs
// ---------------------------------------------------------------------------

const OID_SIGNED_DATA = '1.2.840.113549.1.7.2';
const OID_TST_INFO = '1.2.840.113549.1.9.16.1.4';
const OID_CONTENT_TYPE = '1.2.840.113549.1.9.3';
const OID_MESSAGE_DIGEST = '1.2.840.113549.1.9.4';
const OID_SIGNING_CERTIFICATE = '1.2.840.113549.1.9.16.2.12';
const OID_SIGNING_CERTIFICATE_V2 = '1.2.840.113549.1.9.16.2.47';
const OID_BASIC_CONSTRAINTS = '2.5.29.19';
const OID_EXT_KEY_USAGE = '2.5.29.37';
const OID_ID_KP_TIMESTAMPING = '1.3.6.1.5.5.7.3.8';
const OID_QC_STATEMENTS = '1.3.6.1.5.5.7.1.3';
// ETSI EN 319 422, 9.1 and annex B: "issued as a qualified electronic time-stamp"
const OID_QUALIFIED_TIMESTAMP = '0.4.0.19422.1.1';

// SHA-1 is left out on purpose: two contents with the same SHA-1 hash can be made
const HASHES = {
  '2.16.840.1.101.3.4.2.1': 'sha256',
  '2.16.840.1.101.3.4.2.2': 'sha384',
  '2.16.840.1.101.3.4.2.3': 'sha512',
};

// Signature algorithm -> key type, and the hash when the algorithm fixes it
const SIGNATURES = {
  '1.2.840.113549.1.1.1':  { key: 'rsa' },
  '1.2.840.113549.1.1.11': { key: 'rsa', hash: 'sha256' },
  '1.2.840.113549.1.1.12': { key: 'rsa', hash: 'sha384' },
  '1.2.840.113549.1.1.13': { key: 'rsa', hash: 'sha512' },
  '1.2.840.10045.4.3.2':   { key: 'ec', hash: 'sha256' },
  '1.2.840.10045.4.3.3':   { key: 'ec', hash: 'sha384' },
  '1.2.840.10045.4.3.4':   { key: 'ec', hash: 'sha512' },
};

const MAX_CHAIN = 10;

// ---------------------------------------------------------------------------
// Trusted certificates
// ---------------------------------------------------------------------------

const __dirname = dirname(fileURLToPath(import.meta.url));
const CERTS_DIR = join(__dirname, '..', 'certs', 'trusted-roots');
const QUALIFIED_DIR = join(__dirname, '..', 'certs', 'qualified-services');

function readPems(dir) {
  return readdirSync(dir).filter(f => f.endsWith('.pem')).map(f => readFileSync(join(dir, f), 'utf8'));
}

/**
 * Loads PEM files from the bundled trusted-roots directory.
 * Optionally merges additional PEM paths provided by the caller.
 *
 * @param {string[]} [extraPaths=[]]  Absolute paths to additional PEM files
 * @returns {string[]}  Array of PEM strings
 */
export function loadTrustedRoots(extraPaths = []) {
  return [...readPems(CERTS_DIR), ...extraPaths.map(p => readFileSync(p, 'utf8'))];
}

/**
 * The bundled certificates of qualified timestamp services, as an EU Trusted
 * List names them (service type TSA/QTST, status granted).
 *
 * @returns {string[]}  Array of PEM strings
 */
export function loadQualifiedRoots() {
  return readPems(QUALIFIED_DIR);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** What is wrong with a token, as a text for the user. */
class TokenError extends Error {}

/**
 * A certificate for both libraries: node:crypto checks signatures, PKIjs reads
 * names and extensions.
 *
 * @param {X509Certificate} x509
 */
function readCertificate(x509) {
  return { x509, asn1: pkijs.Certificate.fromBER(new Uint8Array(x509.raw).buffer) };
}

function extensionOf(cert, oid) {
  return cert.asn1.extensions?.find(e => e.extnID === oid);
}

/**
 * Extracts CN and issuer info from an X509Certificate.
 * @param {X509Certificate} x509
 * @returns {{ commonName: string, issuer: string, validFrom: string, validTo: string }}
 */
function extractSignerInfo(x509) {
  // Extract CN from subject
  const cnMatch = x509.subject.match(/CN=([^\n]+)/);
  const commonName = cnMatch ? cnMatch[1] : '';

  return {
    commonName,
    issuer: x509.issuer.replace(/\n/g, ', '),
    validFrom: new Date(x509.validFrom).toISOString(),
    validTo: new Date(x509.validTo).toISOString(),
  };
}

/**
 * The value of a signed attribute. It has to be there once, with one value
 * (RFC 5652, 11.1 and 11.2).
 */
function signedAttribute(signerInfo, oid, name) {
  const found = signerInfo.signedAttrs.attributes.filter(a => a.type === oid);
  if (found.length !== 1 || found[0].values.length !== 1) {
    throw new TokenError(`The timestamp needs one signed ${name} attribute`);
  }
  return found[0].values[0];
}

/**
 * Checks that the signed attributes name this certificate, by its hash (RFC 3161,
 * 2.4.1: ESSCertID with SHA-1; RFC 5816: ESSCertIDv2). Without it, somebody could
 * put another certificate with the same key into the token.
 */
function checkSigningCertificate(signerInfo, signer) {
  let named = 0;
  for (const oid of [OID_SIGNING_CERTIFICATE, OID_SIGNING_CERTIFICATE_V2]) {
    if (!signerInfo.signedAttrs.attributes.some(a => a.type === oid)) continue;
    // SigningCertificate(V2) { certs SEQUENCE OF ESSCertID(v2), ... }: the first is the signer
    const certId = signedAttribute(signerInfo, oid, 'signingCertificate').valueBlock.value[0].valueBlock.value[0].valueBlock.value;
    // ESSCertIDv2 has the hash algorithm in front, unless it is SHA-256
    const hashOid = certId[0] instanceof asn1js.Sequence ? certId[0].valueBlock.value[0].valueBlock.toString() : null;
    const hash = hashOid ? HASHES[hashOid] : oid === OID_SIGNING_CERTIFICATE ? 'sha1' : 'sha256';
    if (!hash) throw new TokenError(`The hash algorithm ${hashOid} is not supported`);
    const certHash = Buffer.from(certId[hashOid ? 1 : 0].valueBlock.valueHexView);
    if (!certHash.equals(createHash(hash).update(signer.x509.raw).digest())) {
      throw new TokenError('The timestamp was signed with another certificate than the one it names');
    }
    named++;
  }
  if (named === 0) throw new TokenError('The timestamp does not name the certificate it was signed with');
}

/** The certificate is for timestamps only, and says so in a critical extension (RFC 3161, 2.3). */
function isForTimestamps(cert) {
  const eku = extensionOf(cert, OID_EXT_KEY_USAGE);
  const purposes = eku?.parsedValue?.keyPurposes ?? [];
  return eku?.critical === true && purposes.length === 1 && purposes[0] === OID_ID_KP_TIMESTAMPING;
}

/**
 * Whether issuer signed cert. checkIssued() alone only compares names and key
 * identifiers, which anyone can write into a certificate.
 *
 * @param {number} below  Authorities between the issuer and the signer of the token
 */
function issued(issuer, cert, below) {
  if (!issuer.x509.ca || !cert.x509.checkIssued(issuer.x509) || !cert.x509.verify(issuer.x509.publicKey)) return false;
  const limit = extensionOf(issuer, OID_BASIC_CONSTRAINTS)?.parsedValue?.pathLenConstraint;
  return limit === undefined || below <= limit;
}

/**
 * Builds a certificate chain from the signer to a trusted authority.
 *
 * A trusted authority can also be in the token as a certificate that another
 * root signed (DigiCert does this). Trusted ones are looked at first, so the
 * chain ends at the one that is trusted.
 *
 * @param {object} signer
 * @param {object[]} trusted   Authorities the chain may end at
 * @param {object[]} others    More certificates, from the token
 * @param {(cert: object) => boolean} usable
 * @returns {boolean}
 */
function reachesTrusted(signer, trusted, others, usable) {
  let current = signer;
  for (let below = 0; below < MAX_CHAIN; below++) {
    if (!usable(current)) return false;
    const isIssuer = (c) => usable(c) && issued(c, current, below);
    if (trusted.some(isIssuer)) return true;
    current = others.find(isIssuer);
    if (!current) return false;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Verifies the CMS/PKCS#7 signature and certificate chain of an RFC 3161
 * timestamp token.
 *
 * @param {string} tokenBase64       Base64-encoded DER timestamp token
 * @param {string[]} trustedRootPems Array of PEM-encoded trusted certificates. The chain has to
 *   end at one that is an authority (CA). Others only help to build the chain: tokens of
 *   March 2026 come without the certificate of their signer.
 * @returns {Promise<{
 *   valid: boolean,
 *   detail: string|null,
 *   signerInfo: { commonName: string, issuer: string, validFrom: string, validTo: string } | null,
 *   claimsQualified?: boolean   The authority issued it as a qualified timestamp (eIDAS). Only
 *                               as good as the authority: check it with loadQualifiedRoots()
 * }>}
 */
export async function verifyCmsChain(tokenBase64, trustedRootPems) {
  if (!trustedRootPems || trustedRootPems.length === 0) {
    return { valid: false, detail: 'No trusted root certificates provided', signerInfo: null };
  }
  try {
    const { signer, claimsQualified } = checkToken(Buffer.from(tokenBase64, 'base64'), trustedRootPems);
    return { valid: true, detail: null, signerInfo: extractSignerInfo(signer.x509), claimsQualified };
  } catch (err) {
    // Anything else is a token the parsers can't read
    const detail = err instanceof TokenError ? err.message : `The timestamp can't be read: ${err.message}`;
    return { valid: false, detail, signerInfo: null };
  }
}

/** @throws {TokenError} */
function checkToken(der, trustedRootPems) {
  // -------------------------------------------------------------------------
  // Step 1: signed data with a TSTInfo and one signature
  // -------------------------------------------------------------------------
  const contentInfo = pkijs.ContentInfo.fromBER(new Uint8Array(der).buffer);
  if (contentInfo.contentType !== OID_SIGNED_DATA) throw new TokenError('The timestamp is not signed data');
  const signedData = new pkijs.SignedData({ schema: contentInfo.content });
  if (signedData.encapContentInfo.eContentType !== OID_TST_INFO) throw new TokenError('The signed content is not a timestamp');
  if (signedData.signerInfos.length !== 1) throw new TokenError('A timestamp needs exactly one signature');
  const [signerInfo] = signedData.signerInfos;

  // The same bytes that verifyTimestamp() reads the hash and the time from
  const content = extractContent(der, 0);

  // -------------------------------------------------------------------------
  // Find the signer certificate, by issuer and serial number
  // -------------------------------------------------------------------------
  const given = trustedRootPems.map(pem => readCertificate(new X509Certificate(pem)));
  const embedded = (signedData.certificates ?? []).filter(c => c instanceof pkijs.Certificate)
    .map(c => readCertificate(new X509Certificate(Buffer.from(c.toSchema().toBER()))));
  const { sid } = signerInfo;
  if (!(sid instanceof pkijs.IssuerAndSerialNumber)) throw new TokenError('The timestamp does not name its signer by issuer and serial number');
  const signer = [...embedded, ...given].find(({ asn1 }) =>
    asn1.serialNumber.isEqual(sid.serialNumber) && asn1.issuer.isEqual(sid.issuer));
  if (!signer) throw new TokenError('Signer certificate not found in token or trusted store');

  // -------------------------------------------------------------------------
  // Step 2: the signature is over the signed attributes (RFC 5652, 5.4), and
  // those have the hash of the content (5.6). Both, or the content is anyone's.
  // -------------------------------------------------------------------------
  if (!signerInfo.signedAttrs) throw new TokenError('The timestamp has no signed attributes');
  const digestOid = signerInfo.digestAlgorithm.algorithmId;
  const hash = HASHES[digestOid];
  if (!hash) throw new TokenError(`The hash algorithm ${digestOid} is not supported`);
  const signatureOid = signerInfo.signatureAlgorithm.algorithmId;
  const algorithm = SIGNATURES[signatureOid];
  if (!algorithm || algorithm.key !== signer.x509.publicKey.asymmetricKeyType) {
    throw new TokenError(`The signature algorithm ${signatureOid} is not supported`);
  }
  // encodedValue: the bytes in the token, with the tag of a SET as they were signed
  const signatureValid = createVerify(algorithm.hash ?? hash)
    .update(Buffer.from(signerInfo.signedAttrs.encodedValue))
    .verify(signer.x509.publicKey, Buffer.from(signerInfo.signature.valueBlock.valueHexView));
  if (!signatureValid) throw new TokenError('CMS signature verification failed');

  if (signedAttribute(signerInfo, OID_CONTENT_TYPE, 'contentType').valueBlock.toString() !== OID_TST_INFO) {
    throw new TokenError('The signed contentType attribute does not name a timestamp');
  }
  const signedHash = signedAttribute(signerInfo, OID_MESSAGE_DIGEST, 'messageDigest').valueBlock.valueHexView;
  if (!createHash(hash).update(content).digest().equals(Buffer.from(signedHash))) {
    throw new TokenError('The timestamp was changed after the authority signed it');
  }

  // -------------------------------------------------------------------------
  // Step 3: the certificate of the signer
  // -------------------------------------------------------------------------
  checkSigningCertificate(signerInfo, signer);
  if (!isForTimestamps(signer)) {
    throw new TokenError('Signer certificate is not for timestamps only (id-kp-timeStamping EKU)');
  }

  // -------------------------------------------------------------------------
  // Step 4: the chain, at the time of the stamp
  // -------------------------------------------------------------------------
  const at = new Date(parseTSTInfo(content).genTime);
  const trusted = given.filter(({ x509 }) => x509.ca);
  const others = [...given, ...embedded];
  const validThen = ({ x509 }) => at >= new Date(x509.validFrom) && at <= new Date(x509.validTo);
  if (!reachesTrusted(signer, trusted, others, validThen)) {
    throw new TokenError(reachesTrusted(signer, trusted, others, () => true)
      ? 'A certificate of the authority was not valid at the time of the timestamp'
      : 'Certificate chain does not terminate at a trusted root');
  }

  const extensions = pkijs.TSTInfo.fromBER(new Uint8Array(content).buffer).extensions ?? [];
  const statements = extensions.find(e => e.extnID === OID_QC_STATEMENTS)?.parsedValue?.values ?? [];
  return { signer, claimsQualified: statements.some(s => s.id === OID_QUALIFIED_TIMESTAMP) };
}
