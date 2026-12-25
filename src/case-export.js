// tva
/*
 * case-export.js -- the download of a case (phase 0303): the original bundles
 * in ZIP files of up to 500 MB, streamed from R2.
 *
 * - The sizes are in D1, so the exact length of a ZIP is known before the first
 *   byte is read. The files are stored, not compressed.
 * - One bundle is read at a time and passed on, so memory stays small.
 * - A bundle that is missing or has another size breaks the download. A ZIP
 *   that leaves something out in silence would be worse than none.
 * - captures.csv has no notes. Spreadsheet programs run text that starts with
 *   '=', so the title of a page gets a ' in front of it then.
 *
 * Tests: test/case-export.test.js
 */

import { Zip, ZipPassThrough } from 'fflate';
import { captureFacts } from './capture-warnings.js';
import { offlineCheckText } from './offline-check.js';

export const MAX_PART_BYTES = 500_000_000;

const encoder = new TextEncoder();
const CSV_HEADER = 'item,capture_id,status,url,captured_at,bundle_hash,wacz_sha256,file,title,final_url,http_status,warnings,captured_from,verify_url';
const ZIP_END = 22;

const readme = (origin) => `The bundles of a case in Web Resource Ledger (WRL)

These are the original bundles WRL signed. Open one at https://replayweb.page.
Check one with:

  npx @w-r-l/verify@latest FILE.wacz --origin ${origin}

captures.csv lists the captures of this part. One without a file failed, was
still running, was withheld after a security check, or has no bundle.

For a signed list of the case, make a report. With it you can check all bundles
at once. Unpack the downloads of the case into one folder and run:

  npx @w-r-l/verify@latest REPORT.zip --origin ${origin} --captures FOLDER

${offlineCheckText('FILE.wacz', origin)}`;

/** What an entry adds to a ZIP: two headers with its name, its bytes, its checksum. */
const entryBytes = (name, size) => 30 + size + 16 + 46 + 2 * encoder.encode(name).length;

const cell = (value) => (/[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
const inert = (words) => (/^[=+\-@]/.test(words) ? `'${words}` : words);

/** The bundle of a finished capture and its name in the ZIP, or null. */
function bundleOf(item) {
  if (item.status !== 'complete' || !item.wacz) return null;
  const host = new URL(item.url).hostname.replace(/[^a-z0-9.-]/g, '').slice(0, 60);
  return {
    name: `captures/${String(item.itemNo).padStart(3, '0')}-${host}-${item.captureId}.wacz`,
    captureId: item.captureId, key: item.wacz.key, size: item.wacz.size, completedAt: item.completedAt,
  };
}

function csvRow(item, origin) {
  const bundle = bundleOf(item);
  const files = bundle ? [item.wacz.bundleHash, item.wacz.key.match(/sha256:[a-f0-9]{64}/)?.[0] ?? '', bundle.name] : ['', '', ''];
  const facts = item.status === 'complete' ? { ...item.render, ...captureFacts(item) } : { warnings: [] };
  return [
    String(item.itemNo), item.captureId, item.status, item.url, item.completedAt ?? '', ...files,
    inert(facts.title ?? ''), facts.finalUrl ?? '', String(facts.httpStatus ?? ''), facts.warnings.map(({ label }) => label).join('; '),
    facts.capturedFrom ?? '', bundle ? `${origin}/v1/verify/${item.captureId}` : '',
  ].map(cell).join(',');
}

const emptyBytes = (origin) => ZIP_END + entryBytes('captures.csv', CSV_HEADER.length + 2) + entryBytes('README.txt', encoder.encode(readme(origin)).length);

/** What an item adds to its part: a line in the list, and its bundle. */
function itemBytes(item, origin) {
  const bundle = bundleOf(item);
  return encoder.encode(csvRow(item, origin)).length + 2 + (bundle ? entryBytes(bundle.name, bundle.size) : 0);
}

/**
 * Splits the captures of a case into ZIP files: a bundle that would take a file
 * past MAX_PART_BYTES starts the next one. Items without a bundle stay with the
 * ones before them. `captures` counts the bundles, `bytes` is the exact size.
 *
 * @param {object[]} items  From listCaseItems, by item number
 * @param {string} origin  Of the API, for the README
 * @returns {{ from: number, to: number, captures: number, bytes: number }[]}  None without a bundle
 */
export function exportParts(items, origin) {
  if (!items.some(bundleOf)) return [];
  const parts = [];
  for (const item of items) {
    const size = itemBytes(item, origin);
    const hasBundle = bundleOf(item) !== null;
    if (!parts.length || (hasBundle && parts.at(-1).bytes + size > MAX_PART_BYTES)) {
      parts.push({ from: item.itemNo, to: item.itemNo, captures: 0, bytes: emptyBytes(origin) });
    }
    const part = parts.at(-1);
    part.to = item.itemNo;
    part.captures += hasBundle ? 1 : 0;
    part.bytes += size;
  }
  return parts;
}

/** All bundles of the case together, without the ZIP around them. */
export function bundleBytes(items) {
  return items.reduce((sum, item) => sum + (bundleOf(item)?.size ?? 0), 0);
}

/** A bundle that R2 does not have as D1 describes it. */
export class BundleError extends Error {
  constructor(captureId, problem) {
    super(`Bundle ${problem}`);
    this.captureId = captureId;
    this.problem = problem;
  }
}

/** The client does not take any more bytes. */
export class ClientGoneError extends Error {}

/**
 * Writes the ZIP of these items, one bundle after the other. Rejects with a
 * ClientGoneError when nobody reads any more, and with a BundleError or R2's
 * own error when a bundle can't be read. The caller ends the stream.
 *
 * @param {WritableStreamDefaultWriter} writer
 * @param {R2Bucket} bucket
 * @param {object[]} items
 * @param {string} origin
 */
export async function writeExport(writer, bucket, items, origin) {
  let ready = [];
  const zip = new Zip((error, chunk) => { if (error) throw error; ready.push(chunk); });
  const flush = async () => {
    for (const chunk of ready) {
      await writer.write(chunk).catch((cause) => { throw new ClientGoneError('The client went away', { cause }); });
    }
    ready = [];
  };
  const add = (name, mtime) => {
    const file = Object.assign(new ZipPassThrough(name), { mtime });
    zip.add(file);
    return file;
  };

  const now = new Date();
  add('captures.csv', now).push(encoder.encode([CSV_HEADER, ...items.map((item) => csvRow(item, origin)), ''].join('\r\n')), true);
  add('README.txt', now).push(encoder.encode(readme(origin)), true);
  await flush();
  for (const bundle of items.map(bundleOf).filter(Boolean)) {
    const stored = await bucket.get(bundle.key);
    if (!stored) throw new BundleError(bundle.captureId, 'missing');
    if (stored.size !== bundle.size) {
      await stored.body.cancel();
      throw new BundleError(bundle.captureId, 'has another size');
    }
    const file = add(bundle.name, new Date(bundle.completedAt));
    for await (const chunk of stored.body) {
      file.push(chunk, false);
      await flush();
    }
    file.push(new Uint8Array(0), true);
    await flush();
  }
  zip.end();
  await flush();
}
