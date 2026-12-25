// tva
/**
 * Empty stretches in a screenshot (phase 0329): rows of one colour, found in the PNG
 * row by row, whichever way the browser packed them.
 */
import { describe, it, expect } from 'vitest';
import { deflateSync } from 'node:zlib';
import { blankStretches } from '../src/blank-stretches.js';

const WHITE = [255, 255, 255];
const SAND = [236, 233, 226];

/** A PNG of `rows`, each a list of pixels, packed with one PNG filter (0 to 4) or a filter per row. */
function png(rows, filter, channels = 3) {
  const width = rows[0].length;
  const raw = rows.map((row) => Buffer.from(row.flatMap((p) => (channels === 4 ? [...p, 255] : p))));
  const lines = raw.map((row, y) => {
    const f = typeof filter === 'function' ? filter(y) : filter;
    const above = raw[y - 1] ?? Buffer.alloc(row.length);
    const line = Buffer.alloc(row.length + 1);
    line[0] = f;
    for (let i = 0; i < row.length; i++) {
      const left = row[i - channels] ?? 0;
      const up = above[i];
      const corner = i >= channels ? above[i - channels] : 0;
      const p = left + up - corner;
      const paeth = [left, up, corner].reduce((best, v) => (Math.abs(p - v) < Math.abs(p - best) ? v : best));
      line[i + 1] = row[i] - [0, left, up, (left + up) >> 1, paeth][f];
    }
    return line;
  });
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length);
    out.write(type, 4, 'latin1');
    data.copy(out, 8);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(rows.length, 4);
  header.set([8, channels === 4 ? 6 : 2, 0, 0, 0], 8);
  const packed = deflateSync(Buffer.concat(lines));
  return new Uint8Array(Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', packed.subarray(0, 20)),
    chunk('IDAT', packed.subarray(20)),
    chunk('IEND', Buffer.alloc(0)),
  ]));
}

const plain = (color, count) => Array.from({ length: count }, () => Array(16).fill(color));
const photo = (count) => Array.from({ length: count }, (_, y) => Array.from({ length: 16 }, (__, x) => [(x * 37 + y * 11) % 256, (x * y) % 256, (x * 5) % 256]));
// Content, 60 empty rows, content, 30 empty rows of another colour, the end
const page = [...photo(10), ...plain(SAND, 60), ...photo(5), ...plain(WHITE, 30)];

describe('blankStretches', () => {
  it.each([0, 1, 2, 3, 4])('finds them in rows packed with filter %i', async (filter) => {
    expect(await blankStretches(png(page, filter), 30)).toEqual([{ from: 10, to: 70 }, { from: 75, to: 105 }]);
  });

  it('finds them in rows packed with mixed filters, and with transparency', async () => {
    expect(await blankStretches(png(page, (y) => y % 5, 4), 30)).toEqual([{ from: 10, to: 70 }, { from: 75, to: 105 }]);
  });

  it('leaves out short ones', async () => {
    expect(await blankStretches(png(page, 2), 31)).toEqual([{ from: 10, to: 70 }]);
  });

  it('ends one where the colour changes', async () => {
    expect(await blankStretches(png([...plain(SAND, 20), ...plain(WHITE, 40)], 2), 30)).toEqual([{ from: 20, to: 60 }]);
  });

  it('counts no row that differs in a single pixel', async () => {
    const rows = plain(WHITE, 60);
    for (const row of rows) row[15] = [254, 255, 255];
    expect(await blankStretches(png(rows, 2), 30)).toEqual([]);
  });

  it('says nothing about bytes that are no PNG', async () => {
    expect(await blankStretches(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 30)).toEqual([]);
  });
});
