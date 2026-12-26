/*
 * verify.js -- WACZ verification module
 *
 * Pure function: takes WACZ bytes and a server public key, returns a
 * structured verification result with up to five checks:
 *   1. artifactHashes      -- SHA-256 of each resource matches datapackage.json
 *   2. bundleHash          -- sha256(canonicalize(datapackage)) matches signedData.hash
 *   3. signature           -- Ed25519 signature over bundleHash bytes verifies
 *   4. timestamp           -- RFC 3161 messageImprint matches bundleHash (v0.2.0 only)
 *   5. qualifiedTimestamp  -- qualified RFC 3161 messageImprint matches bundleHash
 *                            (v0.2.0 only, omitted when not present in WACZ)
 *
 * Supports two digest formats:
 *   v0.1.0 (legacy): flat signedData with signature/publicKey at top level;
 *                    produces 3 checks (no timestamp check).
 *   v0.2.0 (new):    signedData.signatures array with type: "self",
 *                    optional type: "rfc3161", and optional
 *                    type: "rfc3161_qualified" entries; produces 4-5 checks.
 *
 * SECURITY:
 *   - publicKeyBytes comes from the server (getSigningKeys(env)) -- never from
 *     the WACZ itself. Embedded publicKey is returned for informational purposes
 *     only, and is NEVER used for the verification decision.
 *   - Failed check details never include expected/actual hash values.
 *   - All checks always run -- no short-circuiting.
 *   - A present-but-invalid timestamp (standard or qualified) fails verification.
 *     An absent standard timestamp (TSA unreachable) is tolerated as status: 'skip'.
 *     An absent qualified timestamp is silently omitted (no check entry).
 *
 * Tests: test/verify.test.js
 */ // tva

import { unzipInPlace } from './stored-zip.js';
import { canonicalize } from './canonical-json.js';
import { sha256 } from './warc.js';
import { verifySignature, getSigningKeys } from './signing.js';
import { verifyTimestamp } from './rfc3161.js';
import { getCapture, getArchivedSigningKey } from './db.js';

const enc = new TextEncoder();

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Verifies a WACZ file against the server's Ed25519 public key.
 *
 * @param {Uint8Array} waczBytes       Raw WACZ ZIP file bytes
 * @param {Uint8Array} publicKeyBytes  Server's 32-byte Ed25519 public key
 * @returns {Promise<{
 *   verified: boolean,
 *   checks: Array<{ name: string, status: 'pass'|'fail'|'skip', detail?: string }>,
 *   software?: string|null,
 *   capture?: {
 *     bundleHash: string,
 *     signature: string,
 *     publicKey: string,
 *     signedAt: string,
 *     timestamp?: { genTime: string, tsa: string },
 *     qualifiedTimestamp?: { genTime: string, tsa: string }
 *   }
 * }>}
 */
export async function verifyWacz(waczBytes, publicKeyBytes) {
  // Step 1: Parse ZIP -- throws on malformed input, never returns null
  let files;
  try {
    files = unzipInPlace(waczBytes);
  } catch {
    return {
      verified: false,
      checks: [
        { name: 'artifactHashes', status: 'fail', detail: 'WACZ bundle is not a valid ZIP archive' },
        { name: 'bundleHash',     status: 'fail', detail: 'WACZ bundle is not a valid ZIP archive' },
        { name: 'signature',      status: 'fail', detail: 'WACZ bundle is not a valid ZIP archive' },
      ],
    };
  }

  // Step 2: Extract required manifest files
  const dpRaw      = files['datapackage.json'];
  const digestRaw  = files['datapackage-digest.json'];

  if (!dpRaw) {
    return {
      verified: false,
      checks: [
        { name: 'artifactHashes', status: 'fail', detail: 'datapackage.json missing from WACZ' },
        { name: 'bundleHash',     status: 'fail', detail: 'datapackage.json missing from WACZ' },
        { name: 'signature',      status: 'fail', detail: 'datapackage.json missing from WACZ' },
      ],
    };
  }

  if (!digestRaw) {
    return {
      verified: false,
      checks: [
        { name: 'artifactHashes', status: 'skip' },
        { name: 'bundleHash',     status: 'fail', detail: 'datapackage-digest.json missing from WACZ' },
        { name: 'signature',      status: 'fail', detail: 'datapackage-digest.json missing from WACZ' },
      ],
    };
  }

  let datapackage, digest;
  try {
    datapackage = JSON.parse(new TextDecoder().decode(dpRaw));
    digest      = JSON.parse(new TextDecoder().decode(digestRaw));
  } catch {
    return {
      verified: false,
      checks: [
        { name: 'artifactHashes', status: 'fail', detail: 'Manifest JSON is malformed' },
        { name: 'bundleHash',     status: 'fail', detail: 'Manifest JSON is malformed' },
        { name: 'signature',      status: 'fail', detail: 'Manifest JSON is malformed' },
      ],
    };
  }

  const signedData = digest?.signedData;
  const version    = signedData?.version ?? '0.1.0';

  // Run all checks independently -- no early exit
  const checks = [];

  // ---------------------------------------------------------------------------
  // Check 1: artifactHashes
  // ---------------------------------------------------------------------------
  let artifactPass = true;
  const resources = datapackage?.resources;
  if (!Array.isArray(resources) || resources.length === 0) {
    checks.push({ name: 'artifactHashes', status: 'fail', detail: 'No resources listed in datapackage.json' });
    artifactPass = false;
  } else {
    for (const resource of resources) {
      const fileBytes = files[resource.path];
      if (!fileBytes) {
        checks.push({ name: 'artifactHashes', status: 'fail', detail: 'One or more artifact hashes do not match' });
        artifactPass = false;
        break;
      }
      const computed = await sha256(fileBytes);
      if (computed !== resource.hash) {
        checks.push({ name: 'artifactHashes', status: 'fail', detail: 'One or more artifact hashes do not match' });
        artifactPass = false;
        break;
      }
    }
    if (artifactPass) {
      checks.push({ name: 'artifactHashes', status: 'pass' });
    }
  }

  // ---------------------------------------------------------------------------
  // Check 2: bundleHash
  // ---------------------------------------------------------------------------
  let bundleHashPass = false;
  if (!signedData?.hash) {
    checks.push({ name: 'bundleHash', status: 'fail', detail: 'signedData.hash missing from datapackage-digest.json' });
  } else {
    const recomputed = await sha256(enc.encode(canonicalize(datapackage)));
    if (recomputed === signedData.hash) {
      checks.push({ name: 'bundleHash', status: 'pass' });
      bundleHashPass = true;
    } else {
      checks.push({ name: 'bundleHash', status: 'fail', detail: 'Recomputed hash does not match stored bundleHash' });
    }
  }

  // ---------------------------------------------------------------------------
  // Check 3: signature
  // ---------------------------------------------------------------------------

  // Normalize: for v0.2.0 find the self-signature entry; for v0.1.0 signature
  // and publicKey sit directly on signedData.
  const selfSig = version === '0.2.0'
    ? (signedData?.signatures ?? []).find(s => s.type === 'self')
    : signedData;

  const sigValue = selfSig?.signature ?? null;

  if (!sigValue) {
    checks.push({ name: 'signature', status: 'fail', detail: 'signedData.signature missing from datapackage-digest.json' });
  } else {
    // Signed payload: UTF-8 bytes of the bundleHash string ("sha256:{hex}")
    const hashString = signedData?.hash ?? '';
    const valid = await verifySignature(publicKeyBytes, enc.encode(hashString), sigValue);
    if (valid) {
      checks.push({ name: 'signature', status: 'pass' });
    } else {
      checks.push({ name: 'signature', status: 'fail', detail: 'Ed25519 signature verification failed' });
    }
  }

  // ---------------------------------------------------------------------------
  // Check 4: timestamp (v0.2.0 only)
  // ---------------------------------------------------------------------------
  let timestampData = null;
  if (version === '0.2.0') {
    const sigs    = signedData?.signatures ?? [];
    const tsEntry = sigs.find(s => s.type === 'rfc3161');

    if (!tsEntry) {
      checks.push({ name: 'timestamp', status: 'skip', detail: 'No independent timestamp was obtained for this capture' });
    } else {
      try {
        const result = verifyTimestamp(tsEntry.token, signedData.hash);
        if (result.valid) {
          checks.push({ name: 'timestamp', status: 'pass' });
          timestampData = { genTime: result.genTime, tsa: tsEntry.tsa };
        } else {
          checks.push({ name: 'timestamp', status: 'fail', detail: 'Independent timestamp verification failed' });
        }
      } catch {
        checks.push({ name: 'timestamp', status: 'fail', detail: 'Independent timestamp verification failed' });
      }
    }
  }
  // For v0.1.0: no timestamp check at all (3 checks, not 4)

  // ---------------------------------------------------------------------------
  // Check 5: qualifiedTimestamp (v0.2.0 only, when present)
  // ---------------------------------------------------------------------------
  let qualifiedTimestampData = null;
  if (version === '0.2.0') {
    const sigs = signedData?.signatures ?? [];
    const qtsEntry = sigs.find(s => s.type === 'rfc3161_qualified');

    if (!qtsEntry) {
      // Absent = not requested. Do NOT push a skip check -- simply omit.
    } else {
      try {
        const result = verifyTimestamp(qtsEntry.token, signedData.hash);
        if (result.valid) {
          checks.push({ name: 'qualifiedTimestamp', status: 'pass' });
          qualifiedTimestampData = { genTime: result.genTime, tsa: qtsEntry.tsa };
        } else {
          checks.push({ name: 'qualifiedTimestamp', status: 'fail', detail: 'Qualified timestamp structurally invalid' });
        }
      } catch {
        checks.push({ name: 'qualifiedTimestamp', status: 'fail', detail: 'Qualified timestamp structurally invalid' });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Assemble result
  // ---------------------------------------------------------------------------

  // skip is tolerated: absent timestamps (TSA unreachable) do not fail verification.
  // A present-but-invalid timestamp DOES fail (status: 'fail').
  // Existing skip scenarios (digestRaw missing) always co-occur with other failures.
  const verified = checks.every(c => c.status === 'pass' || c.status === 'skip');

  const result = { verified, checks };

  // Attach capture metadata when the digest doc is coherent enough to extract
  if (signedData) {
    // Which version of WRL made the bundle. Not in capture, which the API returns as it is
    result.software = signedData.software ?? null;
    result.capture = {
      bundleHash:  signedData.hash    ?? null,
      signature:   selfSig?.signature ?? null,
      publicKey:   selfSig?.publicKey ?? null,   // informational only -- NOT used for verification
      signedAt:    signedData.created ?? null,
    };
    if (timestampData) {
      result.capture.timestamp = timestampData;
    }
    if (qualifiedTimestampData) {
      result.capture.qualifiedTimestamp = qualifiedTimestampData;
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Shared verification orchestration
// ---------------------------------------------------------------------------

/**
 * The public key a stored bundle is checked with.
 *
 * SECURITY: keyId comes from WRL's own record of the bundle (server-controlled),
 * NEVER from its signedData. The embedded keyId is for offline/third-party
 * verifiers only and must not influence server-side key selection.
 * Priority: archived key of keyId → current key (legacy captures without a keyId)
 *
 * @param {{ DB: D1Database, SIGNING_KEY: string }} deps
 * @param {string|null|undefined} keyId
 * @returns {Promise<Uint8Array|null>}
 */
export async function publicKeyFor({ DB, SIGNING_KEY }, keyId) {
  const archived = keyId ? await getArchivedSigningKey(DB, keyId) : null;
  if (archived) return Uint8Array.from(atob(archived.publicKey), c => c.charCodeAt(0));
  const keys = await getSigningKeys({ SIGNING_KEY });
  return keys?.publicKeyBytes ?? null;
}

/**
 * Core verification orchestration: KV lookup → key resolution → R2 fetch → WACZ verify.
 * Shared between REST handler and MCP tool handler.
 *
 * @param {{ DB: D1Database, BUCKET: R2Bucket, SIGNING_KEY: string }} deps
 * @param {string} captureId
 * @returns {Promise<
 *   { ok: true, record: object, result: object, publicKeyBytes: Uint8Array } |
 *   { ok: false, reason: 'not_found' | 'key_unavailable' | 'r2_missing' | 'too_large', detail?: string }
 * >}
 */
export async function performVerification(deps, captureId) {
  const { DB, BUCKET, SIGNING_KEY } = deps;

  // Step 1: DB lookup (fast-fail before expensive R2 fetch)
  const record = await getCapture(DB, captureId);
  if (!record || record.status !== 'complete' || !record.wacz) {
    return { ok: false, reason: 'not_found' };
  }

  // Step 2: Resolve public key for verification
  const publicKeyBytes = await publicKeyFor(deps, record.wacz.keyId);
  if (!publicKeyBytes) {
    return { ok: false, reason: 'key_unavailable', detail: SIGNING_KEY ? 'key_invalid' : 'key_absent' };
  }

  // Step 3: R2 fetch
  const obj = await BUCKET.get(record.wacz.key);
  if (obj === null) {
    return { ok: false, reason: 'r2_missing', record };
  }

  // Step 4: Size guard -- MUST happen before arrayBuffer() to gate memory allocation
  const MAX_WACZ_BYTES = 104857600; // 100 MB
  if (obj.size > MAX_WACZ_BYTES) {
    return { ok: false, reason: 'too_large' };
  }

  // Step 5: Verify
  const waczBytes = new Uint8Array(await obj.arrayBuffer());
  const result = await verifyWacz(waczBytes, publicKeyBytes);

  return { ok: true, record, result, publicKeyBytes };
}
