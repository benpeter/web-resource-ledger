// tva
// ---------------------------------------------------------------------------
// A stand-in for the timestamp authority: DER construction helpers (they mirror
// internal logic in rfc3161.js) and an authority on fetchMock that answers for
// the hash it is asked about. Not under test themselves.
// ---------------------------------------------------------------------------

function writeLength(n) {
  if (n < 0x80) return new Uint8Array([n]);
  if (n <= 0xff) return new Uint8Array([0x81, n]);
  if (n <= 0xffff) return new Uint8Array([0x82, n >> 8, n & 0xff]);
  throw new Error('length too large for test helper');
}

function writeTLV(tag, content) {
  const lenBytes = writeLength(content.length);
  const out = new Uint8Array(1 + lenBytes.length + content.length);
  out[0] = tag;
  out.set(lenBytes, 1);
  out.set(content, 1 + lenBytes.length);
  return out;
}

function concat(...arrays) {
  const total = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const a of arrays) { out.set(a, pos); pos += a.length; }
  return out;
}

// OID_SHA256: 2.16.840.1.101.3.4.2.1
const OID_SHA256_BYTES = new Uint8Array([0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01]);

// OID for a test TSA policy (1.2.3.4) -- minimal valid OID for our purposes
// Encoded: 0x2a = 40*1+2, then 3, 4
const OID_TEST_POLICY = new Uint8Array([0x2a, 0x03, 0x04]);

/**
 * Builds a minimal TSTInfo DER SEQUENCE matching the structure parseTSTInfo expects.
 *
 * TSTInfo SEQUENCE:
 *   [0] INTEGER 1       (version)
 *   [1] OID policy
 *   [2] MessageImprint SEQUENCE
 *         AlgorithmIdentifier SEQUENCE { OID SHA-256, NULL }
 *         OCTET STRING <hashBytes>
 *   [3] INTEGER 1       (serialNumber)
 *   [4] GeneralizedTime "20260316120000Z"
 */
export function buildTSTInfo(hashBytes, genTimeStr = '20260316120000Z') {
  const version = writeTLV(0x02, new Uint8Array([0x01]));
  const policy = writeTLV(0x06, OID_TEST_POLICY);

  const algId = writeTLV(0x30, concat(
    writeTLV(0x06, OID_SHA256_BYTES),
    writeTLV(0x05, new Uint8Array(0)),
  ));
  const msgImprint = writeTLV(0x30, concat(
    algId,
    writeTLV(0x04, hashBytes),
  ));

  const serial = writeTLV(0x02, new Uint8Array([0x01]));
  const genTime = writeTLV(0x18, new TextEncoder().encode(genTimeStr));

  return writeTLV(0x30, concat(version, policy, msgImprint, serial, genTime));
}

/**
 * Builds a minimal ContentInfo > SignedData > EncapContentInfo wrapper around
 * TSTInfo bytes. This is the structure that extractTSTInfo navigates.
 *
 * ContentInfo SEQUENCE
 *   OID id-signedData (1.2.840.113549.1.7.2)
 *   [0] EXPLICIT
 *     SignedData SEQUENCE
 *       INTEGER version
 *       SET digestAlgorithms (empty)
 *       EncapContentInfo SEQUENCE
 *         OID id-ct-TSTInfo (1.2.840.113549.1.9.16.1.4)
 *         [0] EXPLICIT
 *           OCTET STRING <tstInfoDer>
 *       ...
 */
export function buildTimeStampToken(tstInfoDer) {
  // OID 1.2.840.113549.1.7.2 (id-signedData)
  const oidSignedData = writeTLV(0x06, new Uint8Array([
    0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02,
  ]));

  // OID 1.2.840.113549.1.9.16.1.4 (id-ct-TSTInfo)
  const oidTSTInfo = writeTLV(0x06, new Uint8Array([
    0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x09, 0x10, 0x01, 0x04,
  ]));

  const eContent = writeTLV(0xa0, writeTLV(0x04, tstInfoDer));
  const encapContentInfo = writeTLV(0x30, concat(oidTSTInfo, eContent));

  // SignedData: version=3, empty digestAlgorithms SET, encapContentInfo
  const sdVersion = writeTLV(0x02, new Uint8Array([0x03]));
  const digestAlgs = writeTLV(0x31, new Uint8Array(0)); // empty SET
  const signedData = writeTLV(0x30, concat(sdVersion, digestAlgs, encapContentInfo));

  // [0] EXPLICIT wrapping SignedData
  const ctx0 = writeTLV(0xa0, signedData);

  return writeTLV(0x30, concat(oidSignedData, ctx0));
}

/**
 * Builds a complete TimeStampResp DER:
 *   TimeStampResp SEQUENCE
 *     PKIStatusInfo SEQUENCE
 *       status INTEGER 0  (granted)
 *     TimeStampToken (ContentInfo SEQUENCE)
 */
function buildTimeStampResp(tstInfoDer) {
  const status = writeTLV(0x02, new Uint8Array([0x00])); // 0 = granted
  const pkiStatusInfo = writeTLV(0x30, status);
  const token = buildTimeStampToken(tstInfoDer);
  return writeTLV(0x30, concat(pkiStatusInfo, token));
}

/**
 * Builds a complete TSA response for a given bundleHash.
 * Returns raw DER Uint8Array representing a valid TimeStampResp.
 */
export function buildValidTsaResponse(bundleHash, genTimeStr = '20260316120000Z') {
  const hexHash = bundleHash.slice(7); // strip "sha256:"
  const hashBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    hashBytes[i] = parseInt(hexHash.slice(i * 2, i * 2 + 2), 16);
  }
  const tstInfoDer = buildTSTInfo(hashBytes, genTimeStr);
  return buildTimeStampResp(tstInfoDer);
}

/**
 * Lets fetchMock answer timestamp requests for a TSA URL, every time.
 *
 * @param {{ get: Function }} fetchMock  Activated by the test
 * @param {string} tsaUrl
 * @param {string} [genTimeStr]
 */
export function stubTsa(fetchMock, tsaUrl, genTimeStr) {
  const { origin, pathname } = new URL(tsaUrl);
  fetchMock.get(origin).intercept({ path: pathname, method: 'POST' })
    .reply(200, ({ bytes }) => buildValidTsaResponse(requestedHash(bytes), genTimeStr))
    .persist();
}

// The hash follows the NULL of the algorithm: 05 00, then 04 20 and 32 bytes
function requestedHash(der) {
  const at = der.findIndex((b, i) => b === 0x05 && der[i + 1] === 0x00 && der[i + 2] === 0x04 && der[i + 3] === 0x20) + 4;
  return 'sha256:' + [...der.subarray(at, at + 32)].map(b => b.toString(16).padStart(2, '0')).join('');
}
