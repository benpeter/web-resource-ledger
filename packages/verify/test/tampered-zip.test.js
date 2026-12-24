// tva
/**
 * What the tool says about a signed archive: which parts someone can change
 * without breaking the signature, and where a redirect ended.
 */

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, zipSync } from 'fflate';
import { verifyWacz } from '../lib/verify.js';
import { formatHuman } from '../lib/format.js';
import { formatLegal } from '../lib/format-legal.js';
import { buildTestWaczV2, generateKeyPair } from './helpers/build-wacz.js';

const CREATED = '2026-10-23T07:57:00.376Z';
const enc = new TextEncoder();

let keys;
let archive;

before(async () => {
  keys = await generateKeyPair();
  archive = await buildTestWaczV2(keys.privateKey, keys.publicKeyBytes, { created: CREATED });
});

function rezip(change) {
  const files = unzipSync(archive.waczBytes);
  change(files);
  return zipSync(files, { level: 0 });
}

/** What a formatter prints, on one line. */
function printed(format, result) {
  let out = '';
  const originalWrite = process.stdout.write;
  process.stdout.write = (chunk) => { out += chunk; return true; };
  try {
    format(result, { version: '0.7.0', noColor: true });
  } finally {
    process.stdout.write = originalWrite;
  }
  return out.replace(/\s+/g, ' ');
}

/** Renames an entry in the finished ZIP, to a name of the same length. */
function renameEntry(zipBytes, from, to) {
  const text = Buffer.from(zipBytes).toString('latin1').replaceAll(from, to);
  return new Uint8Array(Buffer.from(text, 'latin1'));
}

describe('signing time', () => {
  it('comes from the signed manifest, not from the digest file', async () => {
    const waczBytes = rezip((files) => {
      const digest = JSON.parse(new TextDecoder().decode(files['datapackage-digest.json']));
      digest.signedData.created = '2020-01-01T00:00:00.000Z';
      files['datapackage-digest.json'] = enc.encode(JSON.stringify(digest));
    });
    const result = await verifyWacz(waczBytes, keys.publicKeyBytes);
    assert.strictEqual(result.verified, true);
    assert.strictEqual(result.capture.signedAt, CREATED);
  });
});

describe('final address of a redirect', () => {
  it('is in the output and the legal report', async () => {
    const { waczBytes } = await buildTestWaczV2(keys.privateKey, keys.publicKeyBytes, {
      mainPageUrl: 'https://example.com/old',
      captureQuality: { httpStatus: 200, finalUrl: 'https://example.com/new/' },
    });
    const result = await verifyWacz(waczBytes, keys.publicKeyBytes);
    assert.ok(printed(formatHuman, result).includes('Page https://example.com/old Final https://example.com/new/'));
    assert.ok(printed(formatLegal, result).includes('Captured page: https://example.com/old Final address: https://example.com/new/'));
  });
});

describe('two entries with the same name', () => {
  it('fail every check, because programs disagree on which one counts', async () => {
    const waczBytes = renameEntry(
      rezip((files) => { files['archive/data.warX'] = enc.encode('another page'); }),
      'archive/data.warX', 'archive/data.warc',
    );
    const result = await verifyWacz(waczBytes, keys.publicKeyBytes);
    assert.strictEqual(result.verified, false);
    for (const check of result.checks) {
      assert.strictEqual(check.status, 'fail');
      assert.match(check.detail, /two entries named archive\/data\.warc/);
    }
  });
});

describe('files the manifest of a capture does not list', () => {
  it('are counted and mentioned', async () => {
    const waczBytes = rezip((files) => { files['archive/extra.warc'] = enc.encode('another page'); });
    const result = await verifyWacz(waczBytes, keys.publicKeyBytes);
    assert.strictEqual(result.verified, true);
    assert.strictEqual(result.capture.unlistedFiles, 1);
    const note = '1 other file in this archive is not part of the capture and was not checked';
    assert.ok(printed(formatHuman, result).includes(note));
    assert.ok(printed(formatLegal, result).includes(note));
  });

  it('are not mentioned when there are none', async () => {
    const result = await verifyWacz(archive.waczBytes, keys.publicKeyBytes);
    assert.strictEqual(result.capture.unlistedFiles, 0);
    assert.ok(!printed(formatHuman, result).includes('not checked'));
  });
});
