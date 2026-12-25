// tva
/**
 * stored-zip.js -- a ZIP of files without compression, as a list of byte arrays
 *
 * The bytes of the files are in the list as they came in, so a bundle with a
 * 25 MB file takes no second 25 MB of Worker memory (phase 0309). fflate's
 * zipSync puts the archive together in one new array, and its streaming Zip
 * writes the sizes behind a file, which some programs don't read for files
 * without compression.
 *
 * A part can also be a file in storage, read when it is its turn: an object with
 * byteLength and read(). The further screenshots of a long page are (phase 0330).
 *
 * For archives under 4 GB, with ASCII names.
 *
 * Tests: test/stored-zip.test.js
 */

import { crc32 } from 'node:zlib';

const enc = new TextEncoder();

/** @typedef {Uint8Array | { byteLength: number, read: () => Promise<Uint8Array> }} Part */

/**
 * @param {Part[]} parts
 * @returns {number}
 */
export function byteLength(parts) {
  return parts.reduce((sum, part) => sum + part.byteLength, 0);
}

/**
 * @param {Part} part
 * @returns {Uint8Array | Promise<Uint8Array>}
 */
export function bytesOf(part) {
  return part instanceof Uint8Array ? part : part.read();
}

/**
 * @param {Array<[string, Part[]]>} files  name and parts of each file, in the order of the archive
 * @returns {Promise<Part[]>}
 */
export async function storedZip(files) {
  const now = new Date();
  const time = (now.getUTCHours() << 11) | (now.getUTCMinutes() << 5) | (now.getUTCSeconds() >> 1);
  const date = ((now.getUTCFullYear() - 1980) << 9) | ((now.getUTCMonth() + 1) << 5) | now.getUTCDate();

  const zip = [];
  const directory = [];
  let offset = 0;
  for (const [name, parts] of files) {
    const nameBytes = enc.encode(name);
    const size = byteLength(parts);
    let crc = 0;
    for (const part of parts) crc = crc32(await bytesOf(part), crc);
    // The part that a file's own header and its directory entry share:
    // version 2.0, no flags, no compression, time, date, CRC-32, both sizes,
    // length of the name, no extra field
    const shared = [[2, 20], [2, 0], [2, 0], [2, time], [2, date], [4, crc], [4, size], [4, size], [2, nameBytes.length], [2, 0]];
    const header = fields([4, 0x04034b50], ...shared);
    zip.push(header, nameBytes, ...parts);
    // No comment, disk 0, no attributes
    directory.push(fields([4, 0x02014b50], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), nameBytes);
    offset += header.length + nameBytes.length + size;
  }
  return [
    ...zip,
    ...directory,
    fields([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, byteLength(directory)], [4, offset], [2, 0]),
  ];
}

/** Little-endian numbers of two or four bytes. */
function fields(...values) {
  const bytes = new Uint8Array(values.reduce((sum, [size]) => sum + size, 0));
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const [size, value] of values) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return bytes;
}
