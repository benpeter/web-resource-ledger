// tva
// A bundle is a list of byte arrays, so that a file of 25 MB is in memory once
// and not once per step (phase 0309).
import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { unzipSync } from 'fflate';
import { storedZip, byteLength } from '../src/stored-zip.js';
import { buildWacz } from '../src/wacz.js';

const enc = new TextEncoder();
const joined = async (parts) => new Uint8Array(await new Blob(parts).arrayBuffer());

describe('storedZip', () => {
  it('writes files that unzip to the bytes they had, whatever parts they came in', async () => {
    const zip = await joined(storedZip([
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
    const zip = await joined(storedZip([['a', [enc.encode('123456'), enc.encode('789')]]]));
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
