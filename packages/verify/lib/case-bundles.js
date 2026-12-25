// tva
/**
 * case-bundles.js -- --captures <folder>: checks the bundles a case report
 * lists against the .wacz files of a folder, such as the unpacked downloads of
 * the case.
 */

import { readdirSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { resolveKey } from './key-resolver.js';
import { hasNoTimestamp } from './format.js';
import { extractSignedData, printable, verifyWacz } from './verify.js';

/**
 * Gives each capture of the report a status and a detail:
 *
 *   pass     a file has the bundle hash of the report, and all its checks pass. The
 *            detail says when no timestamp confirms its date
 *   fail     such a file fails a check, or a file named after the capture is
 *            another bundle
 *   missing  the folder has no such file
 *   skip     WRL has no bundle of this capture, so there is nothing to look for
 *
 * File names don't matter otherwise. The files are read one after the other,
 * because a case can have hundreds of them.
 *
 * @param {object} report  result.report of verifyWacz
 * @param {string} folder
 * @param {object} keyOptions  The key source, as for resolveKey. Each bundle names its
 *   own key: WRL may have changed its key since the capture.
 * @param {{ trustedRoots?: string[], requireTimestamp?: boolean }} options  As for verifyWacz
 * @returns {Promise<object[]>}  report.captures with status and detail
 */
export async function checkBundles(report, folder, keyOptions, options) {
  const captures = report.captures.map(capture => (capture.bundleHash
    ? { ...capture, status: 'missing', detail: null }
    : { ...capture, status: 'skip', detail: 'WRL has no bundle of this capture' }));

  const keys = new Map();
  for (const path of waczFiles(folder)) {
    const bytes = await readFile(path);
    const signedData = extractSignedData(bytes);
    const listed = captures.filter(c => c.bundleHash && c.bundleHash === signedData?.hash);
    if (listed.length === 0) {
      const named = captures.find(c => c.status === 'missing' && c.captureId && basename(path).includes(c.captureId));
      if (named) Object.assign(named, { status: 'fail', detail: `${printable(basename(path))} is not the bundle the report lists` });
      continue;
    }
    const outcome = await checkBundle(bytes, signedData, keys, keyOptions, options);
    for (const capture of listed) {
      if (capture.status !== 'pass') Object.assign(capture, outcome);
    }
  }
  return captures;
}

function waczFiles(folder) {
  let paths;
  try {
    paths = readdirSync(folder, { recursive: true });
  } catch (err) {
    throw new Error(`Cannot read the folder ${folder}: ${err.message}`);
  }
  return paths.filter(path => path.toLowerCase().endsWith('.wacz')).sort()
    .map(path => join(folder, path)).filter(path => statSync(path, { throwIfNoEntry: false })?.isFile());
}

/** Status and detail of a bundle: the first check it fails, or a missing timestamp. */
async function checkBundle(bytes, signedData, keys, keyOptions, options) {
  try {
    const self = signedData.signatures?.find(s => s.type === 'self') ?? signedData;
    const signer = `${self.keyId} ${self.publicKey}`;
    if (!keys.has(signer)) keys.set(signer, await resolveKey({ ...keyOptions, signedData }));
    const { publicKeyBytes, compromisedSince } = keys.get(signer);
    const { verified, checks } = await verifyWacz(bytes, publicKeyBytes, { ...options, compromisedSince });
    if (!verified) return { status: 'fail', detail: checks.find(check => check.status === 'fail').detail };
    return { status: 'pass', detail: hasNoTimestamp(checks) ? 'No timestamp: the date is stated by WRL only' : null };
  } catch (err) {
    // No key for it, or a digest WRL never writes. The other bundles are still checked.
    return { status: 'fail', detail: printable(err.message.split('\n')[0]) };
  }
}
