// tva
// A bundle is a list of byte arrays, so that a file of 25 MB is in memory once
// and not once per step (phase 0309).
import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { unzipSync } from 'fflate';
import { storedZip, byteLength, bytesOf } from '../src/stored-zip.js';
import { sha256 } from '../src/warc.js';
import { buildWacz } from '../src/wacz.js';

const enc = new TextEncoder();
const joined = async (parts) => new Uint8Array(await new Blob(parts).arrayBuffer());

describe('storedZip', () => {
  it('writes files that unzip to the bytes they had, whatever parts they came in', async () => {
    const zip = await joined(await storedZip([
      ['a.txt', [enc.encode('hello '), enc.encode('world')]],
      ['dir/empty.bin', []],
      ['dir/b.bin', [new Uint8Array([0, 255, 1])]],
    ]));
    const files = unzipSync(zip);
    expect(Object.keys(files)).toEqual(['a.txt', 'dir/empty.bin', 'dir/b.bin']);
    expect(new TextDecoder().decode(files['a.txt'])).toBe('hello world');
    expect(files['dir/empty.bin']).toHaveLength(0);
    expect([...files['dir/b.bin']]).toEqual([0, 255, 1]);
  });

  it('has the CRC-32 and the sizes in both headers, which programs check', async () => {
    const zip = await joined(await storedZip([['a', [enc.encode('123456'), enc.encode('789')]]]));
    const view = new DataView(zip.buffer);
    const central = view.getUint32(zip.length - 6, true);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint32(central, true)).toBe(0x02014b50);
    for (const at of [14, central + 16]) {
      expect(view.getUint32(at, true)).toBe(0xcbf43926); // the CRC-32 of "123456789"
      expect(view.getUint32(at + 4, true)).toBe(9);
      expect(view.getUint32(at + 8, true)).toBe(9);
    }
  });
});

// Phase 0330: the further pictures of a long page are in storage while the bundle is made
describe('a part that is read when it is needed', () => {
  const bytes = new Uint8Array(100_000).fill(9);
  const stored = () => {
    const part = { byteLength: bytes.byteLength, reads: 0, read: async () => { part.reads++; return bytes; } };
    return part;
  };

  it('has the size, the CRC-32 and the bytes in the archive', async () => {
    const part = stored();
    const zip = await storedZip([['a', [enc.encode('x'), part]]]);
    expect(zip).toContain(part);
    const files = unzipSync(await joined(await Promise.all(zip.map(bytesOf))));
    expect(files.a).toHaveLength(100_001);
    expect(files.a[100_000]).toBe(9);
  });

  it('is a record of the bundle, not held in memory by it', async () => {
    const part = stored();
    const { waczParts, waczHash, bundleHash } = await buildWacz('https://example.com/', '2026-12-26T10:00:00.000Z', {
      screenshotBefore: enc.encode('png'), screenshotAfter: null, html: '<p>Hello</p>', headers: null, captureSettings: null,
      moreScreenshots: [{ ...part, digest: await sha256(bytes) }],
    }, { SIGNING_KEY: env.SIGNING_KEY });
    expect(bundleHash).toMatch(/^sha256:/);
    expect(waczParts.filter((p) => !(p instanceof Uint8Array))).toHaveLength(1);
    const whole = await joined(await Promise.all(waczParts.map(bytesOf)));
    expect(await sha256(whole)).toBe(waczHash);
    const files = unzipSync(whole);
    const { resources } = JSON.parse(new TextDecoder().decode(files['datapackage.json']));
    expect(await sha256(files['archive/data.warc'])).toBe(resources[0].hash);
    expect(new TextDecoder().decode(files['archive/data.warc'].slice(0, 5000))).toContain('WARC-Target-URI: urn:wrl:screenshot:2:https://example.com/');
  });
});

describe('buildWacz', () => {
  const file = new Uint8Array(3_000_000).fill(7);
  const build = () => buildWacz('https://files.example/a.pdf', '2026-12-25T10:00:00.000Z', {
    resource: { bytes: file, contentType: 'application/pdf' }, headers: null, captureSettings: null,
  }, { SIGNING_KEY: env.SIGNING_KEY });

  it('holds the file itself, not a copy of it', async () => {
    const { waczParts } = await build();
    expect(waczParts.some((part) => part === file)).toBe(true);
    expect(byteLength(waczParts.filter((part) => part !== file))).toBeLessThan(10_000);
  });

  it('names the bundle by the hash of its bytes', async () => {
    const { waczParts, waczHash } = await build();
    const hash = await crypto.subtle.digest('SHA-256', await joined(waczParts));
    expect(waczHash).toBe('sha256:' + [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join(''));
  });
});
