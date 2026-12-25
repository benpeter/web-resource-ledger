// tva
/*
 * case-report.js -- the report of a case (phase 0301): a ZIP with
 *
 *   report.pdf               for people
 *   record.json              for programs: WRL's record of the captures
 *   notes.json               the owner's words, absent when they are left out
 *   README.txt               how to check the ZIP
 *   datapackage.json         the files above with their SHA-256
 *   datapackage-digest.json  WRL's signature and the timestamp
 *
 * It is made anew on each request and not kept. The signature is that of a
 * capture (sign-datapackage.js), so `npx @w-r-l/verify` checks both.
 *
 * The texts say only what WRL can show: the hashes come from its records, the
 * owner chose the captures, and words of the owner are marked as such.
 *
 * Tests: test/case-report.test.js, test/integration/case-report.test.js
 */

import { zipSync } from 'fflate';
import { softwareId } from './build-info.js';
import { reportFile, reportFilesHtml, reportFilesReadme } from './case-files.js';
import { captureFacts } from './capture-warnings.js';
import { archiveSigningKey } from './db.js';
import { offlineCheckText } from './offline-check.js';
import { NoBrowserError } from './pdf.js';
import { readableUrl } from './readable-url.js';
import { signDatapackage } from './sign-datapackage.js';
import { getSigningKeys } from './signing.js';
import { escapeHtml } from './verify-page.js';
import { sha256 } from './warc.js';
import { waczFileHash } from './wacz.js';

const enc = new TextEncoder();
const NOTICE = 'This text was typed by the owner of the case. WRL stores it as typed and has not checked it. The signature shows that it has not been changed since the report was made. It does not show that it is true.';

/**
 * Makes the report.
 *
 * @param {object} env
 * @param {{ caseRecord: object, items: object[], files: object[], origin: string, notes: boolean }} input
 *   items: from listCaseItems, files: from listCaseFiles, both by item number
 * @param {(browserBinding: unknown, html: string, footer: string) => Promise<Uint8Array>} renderPdf
 * @returns {Promise<{ zip: Uint8Array, fileName: string, record: object }
 *   | { step: 'signing'|'browser'|'pdf'|'timestamp', detail: string, error?: Error }>}
 *   step and detail when there is no report: what failed, and the text for the user
 */
export async function makeCaseReport(env, { caseRecord, items, files: ownFiles = [], origin, notes }, renderPdf) {
  const signingKeys = await getSigningKeys(env);
  if (!signingKeys) return { step: 'signing', detail: 'Reports are not available: signing key not configured' };

  const generatedAt = new Date().toISOString();
  const fileName = reportFileName(caseRecord.name, generatedAt);
  const timestamp = Boolean(env.TSA_URL);
  const record = buildReportRecord(caseRecord, items, { origin, generatedAt, notes, ownFiles });
  const words = notes ? buildReportNotes(caseRecord, items, ownFiles) : null;

  let pdf;
  try {
    pdf = await renderPdf(env.BROWSER, reportHtml(record, words, { fileName, timestamp }), reportFooter(record));
  } catch (error) {
    return error instanceof NoBrowserError
      ? { step: 'browser', detail: 'The PDF could not be made because all browsers are busy. Try again in a minute.', error }
      : { step: 'pdf', detail: 'The PDF could not be made. Try again in a minute.', error };
  }

  const files = {
    'report.pdf': pdf,
    'record.json': enc.encode(JSON.stringify(record, null, 2)),
    ...(words ? { 'notes.json': enc.encode(JSON.stringify(words, null, 2)) } : {}),
    'README.txt': enc.encode(reportReadme({ fileName, origin, notes, timestamp, ownFiles: ownFiles.length, keyId: signingKeys.keyId })),
  };
  const signed = await signDatapackage({
    profile: 'data-package',
    title: `WRL case report: ${caseRecord.name}`,
    software: softwareId(),
    created: generatedAt,
    wrlRecord: { kind: 'case-report' },
    resources: await Promise.all(Object.entries(files).map(async ([path, bytes]) => ({
      name: path, path, hash: await sha256(bytes), bytes: bytes.byteLength,
    }))),
  }, generatedAt, env, { requireTimestamp: true });
  if (signed.timestampError) {
    return { step: 'timestamp', detail: 'The timestamp service did not answer, so no report was made. Try again in a minute.', error: signed.timestampError };
  }
  // The published list of keys, where the verifier looks up who signed
  await archiveSigningKey(env.DB, signed.keyId, signed.publicKeyBase64);

  const zip = zipSync({
    ...files,
    'datapackage.json': enc.encode(signed.datapackageText),
    'datapackage-digest.json': enc.encode(signed.digestText),
  }, { level: 0 });
  return { zip, fileName, record };
}

/** The part of a file name that says which case it is of, in letters every system takes. */
export function caseFilePart(name) {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, 40).replace(/-$/, '') || 'case';
}

export function reportFileName(name, generatedAt) {
  return `wrl-case-report-${caseFilePart(name)}-${generatedAt.replace(/\.\d+/, '').replace(/[-:]/g, '')}.zip`;
}

/** record.json: what WRL's records say about the captures of the case. */
export function buildReportRecord(caseRecord, items, { origin, generatedAt, notes, ownFiles = [] }) {
  const common = (item) => ({ itemNo: item.itemNo, captureId: item.captureId, url: item.url });
  const captures = items.filter((item) => item.status === 'complete').map((item) => ({
    ...common(item),
    ...(item.render?.finalUrl ? { finalUrl: item.render.finalUrl } : {}),
    ...captureFacts(item),
    requestedAt: item.createdAt,
    completedAt: item.completedAt,
    addedToCaseAt: item.addedAt,
    httpStatus: item.render?.httpStatus ?? null,
    renderQuality: item.renderQuality ?? 'full',
    // A capture whose bundle could not be made has none of these
    bundleHash: item.wacz?.bundleHash ?? null,
    waczSha256: waczFileHash(item.wacz),
    waczBytes: item.wacz?.size ?? null,
    keyId: item.wacz?.keyId ?? null,
    timestamps: {
      standard: item.wacz?.timestampStatus ?? 'skipped',
      qualified: item.wacz?.qualifiedTimestampStatus ?? 'skipped',
    },
    verifyUrl: item.wacz ? `${origin}/v1/verify/${item.captureId}` : null,
  }));
  const notCaptured = items.filter((item) => item.status === 'failed' || item.status === 'pending').map((item) => ({
    ...common(item),
    requestedAt: item.createdAt,
    ...(item.status === 'failed'
      ? { failedAt: item.failedAt, reason: item.error ?? 'No reason was recorded.' }
      : { reason: 'Still running when the report was made.' }),
  }));
  const withheld = items.filter((item) => item.status === 'quarantined').map((item) => ({
    ...common(item),
    requestedAt: item.createdAt,
    withheldAt: item.quarantinedAt,
    reason: 'A security check flagged this page.',
  }));
  return {
    recordType: 'wrl-case-report',
    recordVersion: 1,
    generatedAt,
    issuer: { name: 'Web Resource Ledger', origin },
    case: { id: caseRecord.id, name: caseRecord.name, nameWrittenBy: 'case owner', createdAt: caseRecord.createdAt },
    notesIncluded: notes,
    counts: { captured: captures.length, notCaptured: notCaptured.length, withheld: withheld.length, fileRecords: ownFiles.length },
    captures,
    notCaptured,
    withheld,
    fileRecords: ownFiles.map(reportFile),
  };
}

/** notes.json: what the owner typed. */
export function buildReportNotes(caseRecord, items, ownFiles = []) {
  return {
    writtenBy: 'case owner',
    notice: NOTICE,
    description: caseRecord.description,
    notes: [
      ...items.filter((item) => item.note).map(({ itemNo, captureId, note }) => ({ itemNo, captureId, note })),
      ...ownFiles.filter((item) => item.note).map(({ itemNo, recordId, note }) => ({ itemNo, recordId, note })),
    ],
  };
}

export function reportReadme({ fileName, origin, notes, timestamp, ownFiles = 0, keyId }) {
  return `Case report by Web Resource Ledger (WRL)

report.pdf               The report for people.
record.json              The same list for programs. WRL wrote it from its records.
${notes ? 'notes.json               The description and notes of the case owner. WRL has not checked them.\n' : ''}\
datapackage.json         The files above with their SHA-256 hashes.
datapackage-digest.json  WRL's signature${timestamp ? ' and the timestamp' : ''}.

To check that nothing was changed, install Node.js and run:

  ${checkCommand(fileName, origin)}

It fails when a file in this ZIP was changed or added.

The captures the report lists are separate files. To check them too, put their
.wacz files into a folder, such as the unpacked download of the case, and run:

  ${checkCommand(fileName, origin)} --captures FOLDER

To check a single capture, open its verifyUrl from record.json.
${reportFilesReadme(ownFiles, origin)}
${offlineCheckText(fileName, origin, keyId)}`;
}

const checkCommand = (fileName, origin) => `npx @w-r-l/verify@latest ${fileName} --origin ${origin}`;

// ---------------------------------------------------------------------------
// The PDF, as HTML. Everything that isn't written here goes through escapeHtml,
// and the policy lets the page load nothing should that ever fail.
// ---------------------------------------------------------------------------

const CSS = `
  body { font: 10pt/1.45 sans-serif; color: #1a1a1a; margin: 0; }
  h1 { font-size: 20pt; margin: 0 0 6pt; }
  h2 { font-size: 13pt; margin: 18pt 0 6pt; break-after: avoid; }
  h3 { font-size: 10pt; margin: 0 0 3pt; overflow-wrap: anywhere; break-after: avoid; }
  p, ul, ol { margin: 0 0 6pt; }
  ul, ol { padding-left: 16pt; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 1pt 8pt; margin: 0 0 6pt; }
  dt { color: #555; }
  dd { margin: 0; overflow-wrap: anywhere; }
  code { font: 8.5pt monospace; overflow-wrap: anywhere; }
  .name { font-size: 14pt; font-weight: bold; overflow-wrap: anywhere; }
  .item { margin: 0 0 12pt; break-inside: avoid; }
  .owner { border-left: 3pt solid #888; background: #f2f2f2; padding: 5pt 8pt; margin: 4pt 0 6pt; break-inside: avoid; }
  .owner-file { border-left: 3pt solid #1565c0; padding-left: 8pt; }
  .owner p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
`;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** 24 December 2026, 14:12:38 UTC */
function utc(iso) {
  const [date, time] = new Date(iso).toISOString().split('T');
  const [year, month, day] = date.split('-').map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}, ${time.slice(0, 8)} UTC`;
}

/** Labels with values. A value is text, or { html } when it is markup made here. */
function details(rows) {
  return `<dl>${rows.map(([label, value]) => `<dt>${label}:</dt> <dd>${value.html ?? escapeHtml(String(value))}</dd>`).join('')}</dl>`;
}

const ownerBox = (what, words) => `<div class="owner"><strong>Case owner: ${what}</strong><p dir="auto">${escapeHtml(words)}</p></div>`;
const code = (value) => ({ html: `<code>${escapeHtml(value)}</code>` });
const address = (url) => ({ html: `<bdi dir="ltr">${escapeHtml(readableUrl(url))}</bdi>` });
const itemHeading = ({ itemNo, url }) => `<h3>${itemNo}. ${address(url).html}</h3>`;

function timestampsText({ standard, qualified }) {
  const names = [standard === 'present' && 'Standard (RFC 3161)', qualified === 'present' && 'qualified (eIDAS)'].filter(Boolean).join(' and ');
  return names ? names[0].toUpperCase() + names.slice(1) : 'None';
}

function captureHtml(capture, note) {
  return `<div class="item">${itemHeading(capture)}${details([
    // The page wrote its own title, so the report says whose words they are
    ...(capture.title ? [['Title of the page', { html: `<bdi>${escapeHtml(capture.title)}</bdi>` }]] : []),
    ...(capture.finalUrl ? [['Final address', address(capture.finalUrl)]] : []),
    ['Captured', utc(capture.completedAt)],
    ...(capture.capturedFrom ? [['Captured from', capture.capturedFrom]] : []),
    ['Page answer', capture.httpStatus === null ? 'Not recorded' : `HTTP ${capture.httpStatus}`],
    ['Timestamps', timestampsText(capture.timestamps)],
    ...(capture.bundleHash
      ? [...(capture.waczSha256 ? [['SHA-256 of the file', code(capture.waczSha256)]] : []), ['Manifest hash', code(capture.bundleHash)]]
      : [['Signed file', 'None. WRL could not make a signed bundle of this capture.']]),
    ['Capture ID', code(capture.captureId)],
    ...(capture.verifyUrl ? [['Check this capture', { html: `<a href="${escapeHtml(capture.verifyUrl)}">${escapeHtml(capture.verifyUrl)}</a>` }]] : []),
  ])}${capture.warnings.map(({ label, text }) => `<p><strong>${escapeHtml(label)}.</strong> ${escapeHtml(text)}</p>`).join('')
  }${note ? ownerBox('note', note) : ''}</div>`;
}

/**
 * report.pdf as an HTML page.
 *
 * @param {object} record  From buildReportRecord
 * @param {object|null} words  From buildReportNotes, null when they are left out
 * @param {{ fileName: string, timestamp: boolean }} options
 */
export function reportHtml(record, words, { fileName, timestamp }) {
  const { captures, notCaptured, withheld, fileRecords, counts } = record;
  const noteOf = new Map(words?.notes.map(({ itemNo, note }) => [itemNo, note]));
  const qualified = captures.filter((c) => c.timestamps.qualified === 'present').length;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Case report: ${escapeHtml(record.case.name)}</title><style>${CSS}</style></head><body>
<h1>Case report</h1>
<p class="name" dir="auto">${escapeHtml(record.case.name)}</p>
<p>The case owner chose this name.</p>
${details([
    ['Case ID', code(record.case.id)],
    ['Report made', utc(record.generatedAt)],
    ['Captures listed', counts.captured],
    ['Captures with a warning', captures.filter((c) => c.warnings.length > 0).length],
    ['Not captured', counts.notCaptured],
    ['Withheld', counts.withheld],
    ...(counts.fileRecords > 0 ? [['Supplied by the case owner', counts.fileRecords]] : []),
    ['With a qualified timestamp (eIDAS)', `${qualified} of ${counts.captured}`],
    ['Description and notes', words ? 'included' : 'not included'],
  ])}
<h2>What this report shows</h2>
<p>Web Resource Ledger (WRL) made this list from its own records.</p>
<ul>
<li>Each capture listed here was in the case when the report was made.</li>
<li>The SHA-256 of the file is the hash of the signed file (.wacz) of a capture. A file with that SHA-256 is the one WRL made, byte for byte.</li>
<li>The manifest hash is the hash of the list of parts inside that file. It is the hash WRL signed when it captured the page, and the timestamps are for it.</li>
<li>The ZIP this PDF came in carries a signature by WRL${timestamp
    ? ' and an independent timestamp (RFC 3161). They cover' : '. It covers'} this PDF and the data files with it.</li>
</ul>
<h2>What it does not show</h2>
<ul>
<li>That a page told the truth, or who wrote it.</li>
<li>When a page was first or last online. WRL records what it received at the time of the capture.</li>
<li>That the case is complete. The case owner chooses the captures and can remove them. A missing item number belonged to an item that is no longer in the case.</li>
<li>How a court or an authority will treat it. This report is not legal advice and not an expert opinion.</li>
</ul>
${words && (words.description || words.notes.length > 0) ? `<h2>Text by the case owner</h2>
<p>Boxes marked "Case owner" hold text the case owner typed. WRL stores it as typed and has not checked it.</p>
${words.description ? ownerBox('description', words.description) : ''}` : ''}
${captures.length > 0 || fileRecords.length === 0 ? `<h2>Captures</h2>
${captures.map((capture) => captureHtml(capture, noteOf.get(capture.itemNo))).join('\n')}` : ''}
${notCaptured.length > 0 ? `<h2>Not captured</h2>
<p>WRL tried to capture these pages and could not, or was still working on them. This does not mean that a page did not exist.</p>
${notCaptured.map((item) => itemHtml(item, noteOf.get(item.itemNo))).join('\n')}` : ''}
${withheld.length > 0 ? `<h2>Withheld</h2>
<p>A security check flagged these pages. WRL keeps their files closed.</p>
${withheld.map((item) => itemHtml({ ...item, reason: null }, noteOf.get(item.itemNo))).join('\n')}` : ''}
${reportFilesHtml(fileRecords, noteOf, { details, code, ownerBox, timestampsText, utc })}<h2>How to check this report</h2>
<p>Keep the ZIP. This PDF cannot be checked without it.</p>
<ol>
<li>Install Node.js.</li>
<li>Run: <code>${escapeHtml(checkCommand(fileName, record.issuer.origin))}</code></li>
<li>To check one capture, open its link above.</li>
<li>To check all captures, download their bundles, unpack them into a folder and add <code>--captures FOLDER</code> to the command.</li>
</ol>
</body></html>`;
}

function itemHtml(item, note) {
  return `<div class="item">${itemHeading(item)}${details([
    ['Requested', utc(item.requestedAt)],
    ...(item.reason ? [['Reason', item.reason]] : []),
  ])}${note ? ownerBox('note', note) : ''}</div>`;
}

/** The footer of each page; the browser fills in the two numbers. */
export function reportFooter(record) {
  return `<div style="font: 7pt sans-serif; color: #555; width: 100%; text-align: center">Case report ${escapeHtml(record.case.id)}, made ${
    utc(record.generatedAt)}. Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>`;
}
