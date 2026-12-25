// tva
/*
 * case-files.js -- the account's own files in a case (phase 0333). A file
 * record (records.js) is an item of the case with a number and a note, next to
 * the captures.
 *
 * WRL has the hashes of these files and nothing else, so each place that lists
 * them says who supplied them, in the words of suppliedNotice, and none calls
 * them captured. They have a list of their own in every answer, report and
 * download: a program that reads the captures finds nothing else there.
 *
 * Tests: test/case-files.test.js
 */

import { publicRecord } from './records.js';
import { escapeHtml } from './verify-page.js';

const encoder = new TextEncoder();

/** 'File supplied by the owner of the case. ...', wherever a record is listed. */
export function suppliedNotice(files) {
  return files.length === 1
    ? 'File supplied by the owner of the case. WRL has not seen its content.'
    : `${files.length} files supplied by the owner of the case. WRL has not seen their content.`;
}

export const FILE_TITLES = {
  webpage: 'Saved web page', slack: 'Slack export', teams: 'Microsoft Teams export', google_chat: 'Google Chat export', zoom: 'Zoom export',
  discord: 'Discord export', whatsapp: 'WhatsApp export', telegram: 'Telegram export', sms: 'SMS export', email: 'Email export', other: 'Files',
};

/** What the record is of, as its owner says: 'Saved web page: https://x.com/NASA'. */
export function fileTitle({ tool, pageUrl }) {
  return `${FILE_TITLES[tool] ?? FILE_TITLES.other}${pageUrl ? `: ${pageUrl}` : ''}`;
}

/** A row of listCaseRecordRows as an item of the case. */
export function caseFile(row) {
  const { id, tool, pageUrl, seenAt, createdAt, files, bundleHash, keyId, timestamps } = publicRecord(row);
  return {
    itemNo: row.item_no, note: row.case_note, addedAt: row.added_at, recordId: id, tool, pageUrl, seenAt, createdAt, files, bundleHash, keyId, timestamps,
    qualifiedTimestampStatus: row.qualified_timestamp_status, timestampStatus: row.timestamp_status,
    signatureBytes: signatureZipBytes(encoder.encode(row.datapackage).length, row.digest_bytes),
  };
}

/** A file record of a case as the API shows it to the owner. */
export function publicCaseFile(item) {
  return { itemNo: item.itemNo, note: item.note, addedAt: item.addedAt, ...fileFacts(item), keyId: item.keyId };
}

/** The same on a shared page: without the dates of the case, and with the note only when the owner shows it. */
export function sharedCaseFile(item, notes) {
  return { itemNo: item.itemNo, ...fileFacts(item), ...(notes ? { note: item.note } : {}) };
}

function fileFacts({ recordId, tool, pageUrl, seenAt, createdAt, files, bundleHash, timestamps }) {
  return { id: recordId, suppliedBy: 'case owner', tool, pageUrl, seenAt, createdAt, files, bundleHash, timestamps };
}

// ---------------------------------------------------------------------------
// The shared page and the report, as HTML. All of it goes through escapeHtml.
// ---------------------------------------------------------------------------

const fileType = (path) => /\.([a-z0-9]+)$/.exec(path)?.[1].toUpperCase() ?? 'File';

const hashList = (files) => `<ul>${files.map(({ path, bytes, sha256 }) => `<li>${escapeHtml(fileType(path))}, ${bytes} bytes. SHA-256: <code>${escapeHtml(sha256)}</code></li>`).join('')}</ul>`;

/** An item of the shared page. ownerBox makes the note, utc a time. */
export function sharedFileHtml(item, { ownerBox, utc }) {
  return `<li class="owner-file"><h2><span class="no">${item.itemNo}</span> ${escapeHtml(fileTitle(item))}</h2>
<p><span class="owner-badge">Supplied by the case owner</span></p>
<p>${suppliedNotice(item.files)}</p>
${item.seenAt ? `<p>Seen ${utc(item.seenAt)}, as stated by the owner</p>` : ''}
<p>${item.files.length === 1 ? 'WRL signed and timestamped its hash' : 'WRL signed and timestamped their hashes'} on ${utc(item.createdAt)}. A file with the same hash has not changed since. Ask the owner of the case for ${item.files.length === 1 ? 'the file' : 'the files'}.</p>
${hashList(item.files)}${item.note ? ownerBox('note', item.note) : ''}</li>`;
}

export const SHARED_FILE_STYLE = `
.items .owner-file { border-left: 4px solid var(--color-info); }
.owner-file ul { margin: 0; padding-left: var(--space-4); }
.items .owner-file li { background: none; border: 0; padding: 0; margin: 0; overflow-wrap: anywhere; }
.owner-badge { display: inline-block; background: var(--color-info-bg); color: var(--color-info-text); border-radius: var(--radius-sm); padding: 0 var(--space-2); font-weight: var(--weight-medium); }
`;

/** An own file in record.json of the report. */
export function reportFile(item) {
  const { itemNo, recordId, tool, pageUrl, seenAt, createdAt, addedAt, files, bundleHash, keyId } = item;
  return {
    itemNo, recordId, suppliedBy: 'case owner', notice: suppliedNotice(files), tool, pageUrl, seenAt, createdAt, addedToCaseAt: addedAt, files, bundleHash, keyId,
    timestamps: { standard: item.timestampStatus, qualified: item.qualifiedTimestampStatus },
  };
}

/** The section of the PDF, '' without own files. The helpers are those of the captures. */
export function reportFilesHtml(files, noteOf, { details, code, ownerBox, timestampsText, utc }) {
  if (files.length === 0) return '';
  return `<h2>Files supplied by the case owner</h2>
<p>These are not captures. WRL did not receive the files. It signed and timestamped their SHA-256 hashes, which shows that a file with the same hash existed at that time and has not been changed since. It does not show where the file comes from or who made it.</p>
${files.map((item) => `<div class="item owner-file"><h3>${item.itemNo}. ${escapeHtml(fileTitle(item))}</h3><p><strong>${item.notice}</strong></p>${details([
    ...(item.seenAt ? [['Seen', `${utc(item.seenAt)}, as stated by the case owner`]] : []),
    ['Hashes signed', utc(item.createdAt)],
    ['Timestamps', timestampsText(item.timestamps)],
    ['Files', { html: hashList(item.files) }],
    ['Record ID', code(item.recordId)],
  ])}${noteOf.get(item.itemNo) ? ownerBox('note', noteOf.get(item.itemNo)) : ''}</div>`).join('\n')}
`;
}

/** What README.txt of the report says about own files, '' without them. */
export function reportFilesReadme(count, origin) {
  return count === 0 ? '' : `
The report also lists files the case owner supplied. WRL has only their hashes.
Ask the owner for the record of a file, a ZIP with the file in it, and run:

  npx @w-r-l/verify@latest RECORD.zip --origin ${origin}
`;
}

// ---------------------------------------------------------------------------
// The download of the case: owner-files.csv, and per record the ZIP of its
// signature files that GET /v1/records/{id}/bundle sends too.
// ---------------------------------------------------------------------------

export const FILES_CSV = 'owner-files.csv';
const FILES_CSV_HEADER = 'item,source,record_id,what,page_as_stated,seen_as_stated,recorded_at,file,bytes,sha256,signature_files';
const SOURCE = 'supplied by the owner of the case, WRL has not seen its content';

/** What README.txt of a download says when it has own files. */
export const downloadFilesReadme = (origin) => `
owner-files.csv lists files the owner of the case supplied. They are not
captures, and WRL has not seen their content. The folder files/ has WRL's
signature on the hashes of each record, not the files. Check the signature and
the timestamp of one with:

  npx @w-r-l/verify@latest RECORD.zip --origin ${origin} --without-files

To check a file too, add it to that ZIP under its name in the column "file" and
leave out --without-files.
`;

/** The ZIP of a record's signature files in the download. */
export const signatureEntry = (item) => ({
  name: `files/${String(item.itemNo).padStart(3, '0')}-${item.recordId}.zip`, recordId: item.recordId, size: item.signatureBytes, completedAt: item.createdAt,
});

/** The size of signatureZip (records.js) for two files of these sizes, stored and not compressed. */
function signatureZipBytes(datapackageBytes, digestBytes) {
  const entry = (name, size) => 30 + 46 + 2 * name.length + size;
  return entry('datapackage.json', datapackageBytes) + entry('datapackage-digest.json', digestBytes) + 22;
}

/** The lines of a record in owner-files.csv, one per file. cell quotes a value. */
export function filesCsvRows(item, cell) {
  return item.files.map(({ path, bytes, sha256 }) => [
    String(item.itemNo), `"${SOURCE}"`, item.recordId, item.tool, cell(item.pageUrl ?? ''), item.seenAt ?? '', item.createdAt, path, String(bytes), sha256, signatureEntry(item).name,
  ].join(','));
}

/** owner-files.csv of these records. */
export const filesCsv = (items, cell) => [FILES_CSV_HEADER, ...items.flatMap((item) => filesCsvRows(item, cell)), ''].join('\r\n');
