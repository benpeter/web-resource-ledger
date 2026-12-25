// tva
/*
 * case-export.js -- the download of a case (phase 0303) and of a whole account
 * (phase 0356, account-export.js): the original bundles in ZIP files of up to
 * 500 MB, streamed from R2.
 *
 * - The sizes are in D1, so the exact length of a ZIP is known before the first
 *   byte is read. The files are stored, not compressed.
 * - One bundle is read at a time and passed on, so memory stays small.
 * - A bundle that is missing or has another size breaks the download. A ZIP
 *   that leaves something out in silence would be worse than none.
 * - captures.csv has no notes. Spreadsheet programs run text that starts with
 *   '=', so the title of a page gets a ' in front of it then.
 * - The account's own files (case-files.js) have a CSV of their own, and only
 *   WRL's signature on their hashes is in the ZIP: WRL never had the files.
 *
 * Tests: test/case-export.test.js, test/account-export.test.js
 */

import { Zip, ZipPassThrough } from 'fflate';
import { FILES_CSV, downloadFilesReadme, filesCsv, filesCsvRows, signatureEntry } from './case-files.js';
import { signatureZip } from './records.js';
import { captureFacts } from './capture-warnings.js';
import { offlineCheckText } from './offline-check.js';

export const MAX_PART_BYTES = 500_000_000;

const encoder = new TextEncoder();
const CSV_HEADER = 'item,capture_id,status,url,captured_at,bundle_hash,wacz_sha256,file,title,final_url,http_status,warnings,captured_from,verify_url';
const ZIP_END = 22;

const bundlesReadme = (origin) => `These are the original bundles WRL signed. Open one at https://replayweb.page.
Check one with:

  npx @w-r-l/verify@latest FILE.wacz --origin ${origin}

captures.csv lists the captures of this part. One without a file failed, was
still running, was withheld after a security check, or has no bundle.
`;

const caseReadme = (origin) => `The bundles of a case in Web Resource Ledger (WRL)

${bundlesReadme(origin)}
For a signed list of the case, make a report. With it you can check all bundles
at once. Unpack the downloads of the case into one folder and run:

  npx @w-r-l/verify@latest REPORT.zip --origin ${origin} --captures FOLDER

${offlineCheckText('FILE.wacz', origin)}`;

/** README.txt of a part of an account. */
export const accountReadme = (origin) => `The signed files of an account in Web Resource Ledger (WRL)

${bundlesReadme(origin)}
${offlineCheckText('FILE.wacz', origin)}`;

/** What an entry adds to a ZIP: two headers with its name, its bytes, its checksum. */
const entryBytes = (name, size) => 30 + size + 16 + 46 + 2 * encoder.encode(name).length;

export const cell = (value) => (/[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
export const inert = (words) => (/^[=+\-@]/.test(words) ? `'${words}` : words);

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

const emptyBytes = (origin, readme) => ZIP_END + entryBytes('captures.csv', CSV_HEADER.length + 2) + entryBytes('README.txt', encoder.encode(readme(origin)).length);

/** What the first own file of a part adds: the list of them without a line, and a part of the README. */
const filesBytes = (origin) => entryBytes(FILES_CSV, filesCsv([], cell).length) + encoder.encode(downloadFilesReadme(origin)).length;

/** What an own file adds to its part: its lines in the list, and the ZIP of its signature files. */
function fileItemBytes(item) {
  const { name, size } = signatureEntry(item);
  return filesCsvRows(item, cell).reduce((sum, line) => sum + encoder.encode(line).length + 2, 0) + entryBytes(name, size);
}

const isFile = (item) => item.recordId !== undefined;

/** What an item adds to its part: a line in the list, and its bundle. */
function itemBytes(item, origin) {
  const bundle = bundleOf(item);
  return encoder.encode(csvRow(item, origin)).length + 2 + (bundle ? entryBytes(bundle.name, bundle.size) : 0);
}

/**
 * Puts one more item into the last ZIP file of a download, or into a new one: a
 * bundle that would take a file past MAX_PART_BYTES starts the next. Items without
 * a bundle stay with the ones before them. `captures` counts the bundles,
 * `fileRecords` the own files, `bytes` is the exact size.
 *
 * @param {object[]} parts  Changed in place
 * @param {object} item
 * @param {string} origin  Of the API, for the README
 * @param {(origin: string) => string} readme
 * @param {number} [maxItems]  Item numbers a file has at most
 * @returns {object}  The part with the item
 */
export function addToParts(parts, item, origin, readme, maxItems = Infinity) {
  const size = isFile(item) ? fileItemBytes(item) : itemBytes(item, origin);
  const hasBundle = !isFile(item) && bundleOf(item) !== null;
  const last = parts.at(-1);
  if (!last || (hasBundle && last.bytes + size > MAX_PART_BYTES) || (!isFile(item) && item.itemNo - last.from >= maxItems)) {
    parts.push({ from: item.itemNo, to: item.itemNo, captures: 0, fileRecords: 0, bytes: emptyBytes(origin, readme) });
  }
  const part = parts.at(-1);
  part.to = item.itemNo;
  part.captures += hasBundle ? 1 : 0;
  if (isFile(item)) {
    if (part.fileRecords === 0) part.bytes += filesBytes(origin);
    part.fileRecords += 1;
  }
  part.bytes += size;
  return part;
}

/**
 * Splits the items of a download into ZIP files, see addToParts.
 *
 * @param {object[]} items  From listCaseItems and listCaseFiles, by item number
 * @param {string} origin  Of the API, for the README
 * @param {(origin: string) => string} [readme]
 * @returns {{ from: number, to: number, captures: number, fileRecords: number, bytes: number }[]}
 *   None without a bundle and an own file
 */
export function exportParts(items, origin, readme = caseReadme) {
  if (!items.some((item) => isFile(item) || bundleOf(item))) return [];
  const parts = [];
  for (const item of items) addToParts(parts, item, origin, readme);
  return parts;
}

/** All bundles and signature files of the case together, without the ZIP around them. */
export function bundleBytes(items) {
  return items.reduce((sum, item) => sum + (isFile(item) ? item.signatureBytes : bundleOf(item)?.size ?? 0), 0);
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
 * @param {(recordId: string) => Promise<object|null>} readRecord  The row of an own file
 * @param {(origin: string) => string} [readme]
 */
export async function writeExport(writer, bucket, items, origin, readRecord, readme = caseReadme) {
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
  const files = items.filter(isFile);
  const captures = items.filter((item) => !isFile(item));
  add('captures.csv', now).push(encoder.encode([CSV_HEADER, ...captures.map((item) => csvRow(item, origin)), ''].join('\r\n')), true);
  if (files.length > 0) add(FILES_CSV, now).push(encoder.encode(filesCsv(files, cell)), true);
  add('README.txt', now).push(encoder.encode(readme(origin) + (files.length > 0 ? downloadFilesReadme(origin) : '')), true);
  await flush();
  for (const { name, recordId, size, completedAt } of files.map(signatureEntry)) {
    const row = await readRecord(recordId);
    if (!row) throw new BundleError(recordId, 'missing');
    const bytes = signatureZip(row);
    if (bytes.length !== size) throw new BundleError(recordId, 'has another size');
    add(name, new Date(completedAt)).push(bytes, true);
    await flush();
  }
  for (const bundle of captures.map(bundleOf).filter(Boolean)) {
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

/**
 * Answers with a ZIP that is written while the client reads it.
 *
 * @param {ExecutionContext} ctx
 * @param {object} zip
 * @param {number} zip.bytes  The exact size, from exportParts
 * @param {string} zip.fileName
 * @param {(writer: WritableStreamDefaultWriter) => Promise<void>} zip.write  With writeExport
 * @param {(what: string, fields: object, severity?: number) => void} zip.told  Logs how it ended: 'exported', 'export_stopped' or 'export_fail'
 * @returns {Response}
 */
export function zipResponse(ctx, { bytes, fileName, write, told }) {
  const started = Date.now();
  const { readable, writable } = new FixedLengthStream(bytes);
  const send = async () => {
    const writer = writable.getWriter();
    const fields = () => ({ bytes, durationMs: Date.now() - started });
    try {
      await write(writer);
      await writer.close();
      told('exported', { ...fields(), responseStatus: 200 });
    } catch (error) {
      if (error instanceof ClientGoneError) {
        told('export_stopped', fields());
        return;
      }
      // The client sees fewer bytes than announced, so the file counts as broken
      told('export_fail', { ...fields(), captureId: error.captureId, errorMessage: String(error.message ?? '').slice(0, 256) }, 5);
      await writer.abort(error);
    }
  };
  ctx.waitUntil(send());
  return new Response(readable, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Content-Length': String(bytes),
      'Cache-Control': 'private, no-store',
    },
  });
}
