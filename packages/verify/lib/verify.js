/*
 * verify.js -- WACZ verification module (Node.js CLI edition)
 *
 * Vendored from src/verify.js with the following adaptations:
 *   - sha256 import redirected to ./sha256.js (Node.js native, synchronous)
 *   - sha256 calls made synchronous (no await)
 *   - verifyWacz signature extended with options: { trustedRoots, verifyCmsChain }
 *   - 5th check (timestampChain) added for CMS certificate chain validation
 *   - Zip bomb pre-check: rejects total decompressed size > 100 MB, unless the
 *     ZIP itself is that large (stored files, as in a file record)
 *   - File records (datapackage.wrlRecord): WRL's signature over the hashes of
 *     the user's own files; result.record instead of result.capture
 *   - Case reports (also datapackage.wrlRecord): result.report instead
 *   - A file the signed manifest does not list fails the check, except in a
 *     file record, where it is counted
 *
 * Origin: https://github.com/benpeter/web-resource-ledger/blob/main/src/verify.js
 *
 * SECURITY:
 *   - publicKeyBytes must come from a trusted source -- never from the WACZ itself.
 *   - Embedded publicKey is returned for informational purposes only.
 *   - Failed check details never include expected/actual hash values.
 *   - All checks always run -- no short-circuiting.
 *   - A present-but-invalid timestamp fails verification. An absent timestamp
 *     (TSA unreachable at capture time) is tolerated as status: 'skip'.
 */ // tva

import { unzipSync } from 'fflate';
import { canonicalize } from './canonical-json.js';
import { sha256 } from './sha256.js';
import { verifySignature } from './signing.js';
import { verifyTimestamp } from './rfc3161.js';
import { verifyCmsChain } from './cms-verify.js';

const enc = new TextEncoder();

const MAX_DECOMPRESSED = 100 * 1024 * 1024; // 100 MB

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

const WAIT_MILESTONES = ['domcontentloaded', 'load', 'networkidle'];
const QUALITY_FLAGS    = ['timedOut', 'subresourceLimitReached', 'sizeLimitReached', 'screenshotClipped'];
const QUALITY_NUMBERS  = ['pageHeight', 'screenshotHeight', 'httpStatus', 'requestsHeldBack'];
const SCREENSHOT_FALLBACKS = ['window', 'earlier'];

/**
 * Reads captureSettings.browserLocation of datapackage.json: the Cloudflare
 * data center and country the capture service's browser went out to the web
 * from. Kept only as a three-letter data center code and a two-letter country
 * code, so nothing else from the archive reaches the output.
 *
 * @param {*} settings  datapackage.captureSettings
 * @returns {{ colo: string, country: string }|null}
 */
function readBrowserLocation(settings) {
  const loc = settings && typeof settings === 'object' ? settings.browserLocation : null;
  if (!loc || typeof loc !== 'object') return null;
  if (typeof loc.colo !== 'string' || !/^[A-Z]{3}$/.test(loc.colo)) return null;
  if (typeof loc.country !== 'string' || !/^[A-Z]{2}$/.test(loc.country)) return null;
  return { colo: loc.colo, country: loc.country };
}

/**
 * Reads the captureQuality record of datapackage.json: how far the page got,
 * how much of it the screenshot shows, what status the site answered with.
 * Keeps only the fields this tool knows, each with the type it expects, so
 * nothing else from the archive reaches the output.
 *
 * @param {*} raw  datapackage.captureQuality
 * @returns {object|null}  null when the archive records none
 */
function readCaptureQuality(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const quality = {};
  if (raw.renderQuality === 'full' || raw.renderQuality === 'partial') quality.renderQuality = raw.renderQuality;
  if (WAIT_MILESTONES.includes(raw.waitUntilReached)) quality.waitUntilReached = raw.waitUntilReached;
  for (const name of QUALITY_FLAGS) {
    if (typeof raw[name] === 'boolean') quality[name] = raw[name];
  }
  for (const name of QUALITY_NUMBERS) {
    if (Number.isInteger(raw[name])) quality[name] = raw[name];
  }
  if (SCREENSHOT_FALLBACKS.includes(raw.screenshotFallback)) quality.screenshotFallback = raw.screenshotFallback;
  return Object.keys(quality).length > 0 ? quality : null;
}

/**
 * Reads captureQuality.finalUrl: the address of the page the capture shows,
 * recorded when a redirect or a script led away from the captured URL.
 *
 * @param {*} raw  datapackage.captureQuality
 * @returns {string|null}  null when the archive records none or it is no web address
 */
function readFinalUrl(raw) {
  return readWebAddress(raw?.finalUrl);
}

function readWebAddress(value) {
  if (typeof value !== 'string' || value.length > 2048 || !URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
}

/**
 * Reads a file record from datapackage.json: WRL's signature over the hashes
 * of files that stayed with the user, such as a chat export or a web page they
 * saved. Keeps only the
 * fields this tool knows, without control characters.
 *
 * @param {*} datapackage
 * @param {Record<string, Uint8Array>} files  The unpacked ZIP
 * @returns {object|null}  null when the archive is not a file record
 */
function readFileRecord(datapackage, files) {
  const raw = datapackage?.wrlRecord;
  if (raw === null || typeof raw !== 'object' || raw.kind !== 'file-hashes') return null;
  const resources = Array.isArray(datapackage.resources) ? datapackage.resources : [];
  return {
    id: /^rec_[0-9a-f]{32}$/.test(raw.id) ? raw.id : null,
    tool: /^[a-z_]{1,32}$/.test(raw.tool) ? raw.tool : null,
    toolStatedBy: raw.toolStatedBy === 'account holder' ? raw.toolStatedBy : null,
    // A web page the account holder saved: its address and when they saw it, in their words
    pageUrl: readWebAddress(raw.page?.url),
    seenAt: isoTime(raw.page?.seenAt),
    statement: printable(raw.statement),
    files: resources.map(r => ({
      path: printable(r?.path),
      hash: printable(r?.hash),
      bytes: Number.isInteger(r?.bytes) ? r.bytes : null,
      supplied: Object.hasOwn(files, r?.path),
    })),
  };
}

function isoTime(value) {
  const time = typeof value === 'string' ? new Date(value) : NaN;
  return Number.isNaN(Number(time)) ? null : time.toISOString();
}

/** Text from an archive, without the control characters a terminal would act on. */
export function printable(value, max = 500) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, max) : null;
}

/**
 * Reads a case report: which captures are in the case, from the record.json
 * that WRL signed with it. Keeps only the fields this tool knows, without
 * control characters.
 *
 * @param {*} datapackage
 * @param {Record<string, Uint8Array>} files  The unpacked ZIP
 * @returns {object|null}  null when the archive is not a case report
 */
function readCaseReport(datapackage, files) {
  if (datapackage?.wrlRecord?.kind !== 'case-report') return null;
  let raw = null;
  try {
    raw = JSON.parse(new TextDecoder().decode(files['record.json']));
  } catch (err) {
    // WRL signs valid JSON. Anything else fails the checks, and there is nothing to show.
    if (!(err instanceof SyntaxError)) throw err;
  }
  const count = (value) => (Number.isInteger(value) && value >= 0 ? value : null);
  const captures = Array.isArray(raw?.captures) ? raw.captures : [];
  return {
    name: printable(raw?.case?.name),
    counts: {
      captured:    count(raw?.counts?.captured),
      notCaptured: count(raw?.counts?.notCaptured),
      withheld:    count(raw?.counts?.withheld),
      fileRecords: count(raw?.counts?.fileRecords), // null in reports from before 2026-12-25
    },
    captures: captures.filter(c => c !== null && typeof c === 'object').map(c => ({
      itemNo:     count(c.itemNo),
      captureId:  /^cap_[0-9a-f]{32}$/.test(c.captureId) ? c.captureId : null,
      url:        printable(c.url, 2048),
      bundleHash: /^sha256:[0-9a-f]{64}$/.test(c.bundleHash) ? c.bundleHash : null,
    })),
  };
}

/**
 * Entries of the ZIP that the signed manifest does not list. A folder entry
 * holds nothing.
 *
 * @returns {string[]}
 */
function findUnlisted(resources, files) {
  const listed = new Set(['datapackage.json', 'datapackage-digest.json']);
  if (Array.isArray(resources)) for (const r of resources) listed.add(r?.path);
  return Object.keys(files).filter(path => !listed.has(path) && !path.endsWith('/'));
}

function unlistedText(unlisted) {
  const names = unlisted.slice(0, 5).map(path => printable(path)).join(', ');
  const more  = unlisted.length > 5 ? ` and ${unlisted.length - 5} more` : '';
  return `This ZIP has ${unlisted.length === 1 ? 'a file' : 'files'} WRL did not sign: ${names}${more}`;
}

/**
 * Extracts the signedData object from WACZ bytes by reading
 * datapackage-digest.json from the ZIP.
 *
 * @param {Uint8Array} waczBytes
 * @returns {object|null}  signedData or null on failure
 */
export function extractSignedData(waczBytes) {
  try {
    const files = unzipSync(waczBytes, { filter: f => f.name === 'datapackage-digest.json' });
    const digestRaw = files['datapackage-digest.json'];
    if (!digestRaw) return null;
    const digest = JSON.parse(new TextDecoder().decode(digestRaw));
    return digest?.signedData ?? null;
  } catch {
    return null;
  }
}

/**
 * The result for a ZIP whose contents can't be checked.
 */
function unreadable(detail) {
  return {
    verified: false,
    checks: ['artifactHashes', 'bundleHash', 'signature'].map(name => ({ name, status: 'fail', detail })),
  };
}

/**
 * File integrity of a file record. A missing file has its own text, because a
 * record can be passed on without the files it lists.
 *
 * @returns {{ name: string, status: 'pass'|'fail'|'skip', detail?: string }}
 */
function checkRecordFiles(resources, record, files, withoutFiles) {
  const name = 'artifactHashes';
  if (record.files.length === 0) return { name, status: 'fail', detail: 'No files listed in datapackage.json' };
  if (resources.some((r, i) => record.files[i].supplied && sha256(files[r.path]) !== r.hash)) {
    return { name, status: 'fail', detail: 'One or more files do not match their recorded hashes' };
  }
  const missing = record.files.filter(f => !f.supplied).length;
  if (missing === 0) return { name, status: 'pass' };
  if (withoutFiles) return { name, status: 'skip', detail: `Files not supplied: ${missing}` };
  return { name, status: 'fail', detail: `Files missing from the ZIP: ${missing} (--without-files checks the signature and the timestamp only)` };
}

/**
 * Verifies a WACZ file, a file record or a case report against a trusted
 * Ed25519 public key.
 *
 * @param {Uint8Array} waczBytes       Raw WACZ ZIP file bytes
 * @param {Uint8Array} publicKeyBytes  Trusted 32-byte Ed25519 public key
 * @param {{ trustedRoots?: string[], verifyCmsChain?: boolean, withoutFiles?: boolean }} [options]
 *   trustedRoots   Array of PEM-encoded trusted root certificates for CMS chain check.
 *   verifyCmsChain Boolean flag; if false, timestampChain check is skipped even when
 *                  trustedRoots are provided. Defaults to true when trustedRoots present.
 *   withoutFiles   A file record may lack files it lists: they are skipped instead of
 *                  failing the check. Does nothing for a web archive.
 * @returns {Promise<{
 *   verified: boolean,
 *   checks: Array<{ name: string, status: 'pass'|'fail'|'skip', detail?: string }>,
 *   capture?: {
 *     bundleHash: string,
 *     signature: string,
 *     publicKey: string,
 *     signedAt: string,
 *     timestamp?: { genTime: string, tsa: string }
 *   },
 *   record?: object  In place of capture for a file record: the same signature
 *                    fields, and id, tool, statement, files, unlistedFiles
 *   report?: object  In place of capture for a case report: the same signature
 *                    fields, and name, counts, captures, unlistedFiles
 * }>}
 */
export async function verifyWacz(waczBytes, publicKeyBytes, options = {}) {
  const { trustedRoots, verifyCmsChain: doCmsChain = true, withoutFiles = false } = options;

  // Step 1: Parse ZIP -- fflate throws on malformed input, never returns null
  let files;
  const names = new Set();
  let repeated = null;
  try {
    files = unzipSync(waczBytes, {
      filter: ({ name }) => {
        if (names.has(name)) repeated = name;
        names.add(name);
        return true;
      },
    });
  } catch {
    return unreadable('WACZ bundle is not a valid ZIP archive');
  }
  // unzipSync keeps the last of two entries with one name. Another program may
  // open the first, so the hash check would say nothing about what people see.
  if (repeated !== null) {
    return unreadable(`The ZIP has two entries named ${printable(repeated)}`);
  }

  // Zip bomb pre-check: reject if total decompressed size exceeds limit. Files
  // stored without compression can't unpack to more than the ZIP they are in.
  const totalSize = Object.values(files).reduce((sum, f) => sum + f.byteLength, 0);
  if (totalSize > MAX_DECOMPRESSED && totalSize > waczBytes.byteLength) {
    const mb = Math.round(totalSize / (1024 * 1024));
    const detail = `Decompressed WACZ exceeds ${MAX_DECOMPRESSED / (1024 * 1024)} MB limit (got ~${mb} MB)`;
    return unreadable(detail);
  }

  // Step 2: Extract required manifest files
  const dpRaw     = files['datapackage.json'];
  const digestRaw = files['datapackage-digest.json'];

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
  const record = readFileRecord(datapackage, files);
  const report = readCaseReport(datapackage, files);
  const unlisted = findUnlisted(resources, files);
  if (record) {
    checks.push(checkRecordFiles(resources, record, files, withoutFiles));
  } else if (!Array.isArray(resources) || resources.length === 0) {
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
      const computed = sha256(fileBytes);
      if (computed !== resource.hash) {
        checks.push({ name: 'artifactHashes', status: 'fail', detail: 'One or more artifact hashes do not match' });
        artifactPass = false;
        break;
      }
    }
    if (artifactPass) {
      checks.push(unlisted.length === 0
        ? { name: 'artifactHashes', status: 'pass' }
        : { name: 'artifactHashes', status: 'fail', detail: unlistedText(unlisted) });
    }
  }

  // ---------------------------------------------------------------------------
  // Check 2: bundleHash
  // ---------------------------------------------------------------------------
  let bundleHashPass = false;
  if (!signedData?.hash) {
    checks.push({ name: 'bundleHash', status: 'fail', detail: 'signedData.hash missing from datapackage-digest.json' });
  } else {
    const recomputed = sha256(enc.encode(canonicalize(datapackage)));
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
  let tsToken = null;
  if (version === '0.2.0') {
    const sigs    = signedData?.signatures ?? [];
    const tsEntry = sigs.find(s => s.type === 'rfc3161');

    if (!tsEntry) {
      checks.push({ name: 'timestamp', status: 'skip', detail: `No independent timestamp was obtained for this ${record ? 'record' : report ? 'report' : 'capture'}` });
    } else {
      tsToken = tsEntry.token ?? null;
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
  // Check 6: timestampChain (CLI only -- CMS certificate chain validation)
  // ---------------------------------------------------------------------------
  if (version === '0.2.0' && tsToken && trustedRoots && trustedRoots.length > 0 && doCmsChain) {
    try {
      const cmsResult = await verifyCmsChain(tsToken, trustedRoots, timestampData?.genTime);
      if (cmsResult.valid) {
        checks.push({ name: 'timestampChain', status: 'pass' });
      } else {
        checks.push({
          name: 'timestampChain',
          status: 'fail',
          detail: cmsResult.detail ?? 'CMS certificate chain verification failed',
        });
      }
    } catch (err) {
      checks.push({
        name: 'timestampChain',
        status: 'fail',
        detail: 'CMS certificate chain verification failed',
      });
    }
  } else if (version === '0.2.0' && tsToken && (!trustedRoots || trustedRoots.length === 0)) {
    checks.push({ name: 'timestampChain', status: 'skip', detail: 'No trusted roots provided; certificate chain not checked' });
  }

  // ---------------------------------------------------------------------------
  // Assemble result
  // ---------------------------------------------------------------------------

  // skip is tolerated: absent timestamps (TSA unreachable) and skipped chain checks
  // do not fail verification. A present-but-invalid result DOES fail.
  const verified = checks.every(c => c.status === 'pass' || c.status === 'skip');

  const result = { verified, checks };

  // Attach the metadata when the digest doc is coherent enough to extract
  if (signedData) {
    const signed = {
      bundleHash: signedData.hash    ?? null,
      signature:  selfSig?.signature ?? null,
      publicKey:  selfSig?.publicKey ?? null,   // informational only -- NOT used for verification
      // From datapackage.json: the signature does not cover signedData.created
      signedAt:   printable(datapackage?.created) ?? signedData.created ?? null,
      unlistedFiles: unlisted.length,
    };
    const subject = record || report ? { ...signed, ...(record ?? report) } : {
      ...signed,
      // The captured page, from datapackage.json: covered by the bundle hash
      url:        typeof datapackage.mainPageUrl === 'string' ? datapackage.mainPageUrl : null,
      finalUrl:   readFinalUrl(datapackage.captureQuality),
      capturedAt: typeof datapackage.mainPageDate === 'string' ? datapackage.mainPageDate : null,
      // How the page loaded, as the capture service recorded it: also in datapackage.json
      quality:    readCaptureQuality(datapackage.captureQuality),
      // Where the browser loaded the page from, as the capture service recorded it
      browserLocation: readBrowserLocation(datapackage.captureSettings),
    };
    if (timestampData) {
      subject.timestamp = timestampData;
    }
    if (qualifiedTimestampData) {
      subject.qualifiedTimestamp = qualifiedTimestampData;
    }
    result[record ? 'record' : report ? 'report' : 'capture'] = subject;
  }

  return result;
}
