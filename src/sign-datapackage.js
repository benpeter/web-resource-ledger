// tva
/**
 * sign-datapackage.js -- signs a datapackage.json and puts together its
 * datapackage-digest.json (signedData v0.2.0). Used by captures (wacz.js) and
 * file records (records.js).
 *
 * signedData.signatures holds type "self" (Ed25519), then "rfc3161" (TSA) and
 * "rfc3161_qualified" (eIDAS TSA) when those answered.
 *
 * It logs nothing: a failed timestamp comes back as an error, and the caller
 * logs it under its own event name.
 *
 * Tests: test/wacz.test.js, test/records.test.js
 */

import { getSigningKeys, signBytes } from './signing.js';
import { canonicalize } from './canonical-json.js';
import { requestTimestamp } from './rfc3161.js';
import { sha256 } from './warc.js';
import { softwareId } from './build-info.js';

const enc = new TextEncoder();

/**
 * @param {object} datapackage
 * @param {string} created ISO 8601 time, repeated in signedData
 * @param {{ SIGNING_KEY?: string, TSA_URL?: string, QUALIFIED_TSA_URL?: string, QUALIFIED_TSA_AUTH?: string }} env
 * @param {{ qualifiedTimestamps?: boolean, requireTimestamp?: boolean }} [options]
 *   requireTimestamp: without the standard timestamp there is no result but
 *   timestampError, and the qualified authority, which costs money, isn't asked
 * @returns {Promise<{ datapackageText: string, digestText: string, bundleHash: string,
 *                     publicKeyBase64: string, keyId: string,
 *                     timestampStatus: 'present'|'skipped'|'error',
 *                     qualifiedTimestampStatus: 'present'|'skipped'|'error',
 *                     timestampError: Error|null,
 *                     qualifiedTimestampError: Error|null } | null>} null without a signing key
 */
export async function signDatapackage(datapackage, created, env, options = {}) {
  const keys = await getSigningKeys(env);
  if (!keys) return null;
  const { privateKey, publicKeyBytes, keyId } = keys;

  // datapackage.json in the ZIP is pretty-printed for readability, but bundleHash
  // is computed over the canonical (sorted, no-whitespace) form. Verifiers must
  // re-canonicalize to validate the signature.
  const datapackageText = JSON.stringify(datapackage, null, 2);
  const bundleHash = await sha256(enc.encode(canonicalize(datapackage)));

  // Signed payload: UTF-8 bytes of the bundleHash string "sha256:{hex}"
  const signature = await signBytes(privateKey, enc.encode(bundleHash));
  const publicKeyBase64 = btoa(String.fromCharCode(...publicKeyBytes));

  // publicKey is embedded for convenience only. Verifiers MUST pin against an
  // operator-published key, not trust the embedded key blindly.
  const signatures = [{ type: 'self', signature, publicKey: publicKeyBase64, keyId }];

  let timestampStatus = 'skipped';
  let timestampError = null;
  if (env.TSA_URL) {
    try {
      const { token, tsa } = await requestTimestamp(env.TSA_URL, bundleHash);
      signatures.push({ type: 'rfc3161', token, tsa });
      timestampStatus = 'present';
    } catch (err) {
      if (options.requireTimestamp) return { timestampError: err };
      timestampStatus = 'error';
      timestampError = err;
    }
  }

  let qualifiedTimestampStatus = 'skipped';
  let qualifiedTimestampError = null;
  if (options.qualifiedTimestamps && env.QUALIFIED_TSA_URL) {
    try {
      const { token, tsa } = await requestTimestamp(
        env.QUALIFIED_TSA_URL,
        bundleHash,
        5000,
        env.QUALIFIED_TSA_AUTH ? { auth: env.QUALIFIED_TSA_AUTH } : {},
      );
      signatures.push({ type: 'rfc3161_qualified', token, tsa });
      qualifiedTimestampStatus = 'present';
    } catch (err) {
      qualifiedTimestampStatus = 'error';
      qualifiedTimestampError = err;
    }
  }

  const digestText = JSON.stringify({
    path: 'datapackage.json',
    hash: await sha256(enc.encode(datapackageText)),
    signedData: {
      hash: bundleHash,
      created,
      software: softwareId(),
      version: '0.2.0',
      signatures,
    },
  }, null, 2);

  return {
    datapackageText, digestText, bundleHash, publicKeyBase64, keyId,
    timestampStatus, qualifiedTimestampStatus, timestampError, qualifiedTimestampError,
  };
}
