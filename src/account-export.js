// tva
/*
 * account-export.js -- "Download everything" in Settings (phase 0356): the list
 * of all captures as CSV and JSON, and all signed files in ZIP files. The same as
 * the download of a case (case-export.js), for captures in any number.
 *
 * - The database is read a page at a time and the lists are sent as they are
 *   read, so memory stays small.
 * - A ZIP file has up to 500 captures and 500 MB. Its address names the first and
 *   the last capture in it, so a capture that is made or deleted elsewhere moves
 *   none out of a part. The item numbers in it are for people: they are the same
 *   as in the lists, as long as nothing was deleted in between.
 * - The signature files of the account's own files are in the last ZIP file.
 *
 * Tests: test/account-export.test.js
 */

import { ACCOUNT_CACHE } from './account.js';
import { accountReadme, addToParts, bundleBytes, cell, exportParts, inert, writeExport, zipResponse } from './case-export.js';
import { caseFile } from './case-files.js';
import { captureFacts } from './capture-warnings.js';
import { getFileRecord, listCapturesForExport, listCasesForExport, listFileRecords } from './db.js';
import { log } from './log.js';
import { publicRecord } from './records.js';
import { jsonResponse, problemResponse } from './responses.js';
import { waczFileHash } from './wacz.js';

const MAX_PART_ITEMS = 500;
const PAGE = 500;
const CAPTURE_ID_RE = /^cap_[a-f0-9]{32}$/;
const ITEM_NO_RE = /^[1-9]\d{0,8}$/;

const encoder = new TextEncoder();

/** All captures of the account, oldest first, in pages. */
async function* capturePages(db, tenantId) {
  let after = null;
  for (;;) {
    const page = await listCapturesForExport(db, tenantId, { after, limit: PAGE });
    if (page.length > 0) yield page;
    if (page.length < PAGE) return;
    after = page.at(-1);
  }
}

/** All file records of the account, newest first. */
async function* fileRecordRows(db, tenantId) {
  let after = null;
  for (;;) {
    const { rows, hasMore } = await listFileRecords(db, tenantId, { limit: PAGE, after });
    yield* rows;
    if (!hasMore) return;
    after = { createdAt: rows.at(-1).created_at, id: rows.at(-1).id };
  }
}

/** The own files as items of a download, oldest first, numbered from `itemNo` on. */
async function fileItems(db, tenantId, itemNo) {
  const items = [];
  for await (const row of fileRecordRows(db, tenantId)) {
    items.unshift(caseFile({ ...row, item_no: 0, case_note: '', added_at: row.created_at, digest_bytes: encoder.encode(row.digest).length }));
  }
  return items.map((item, i) => ({ ...item, itemNo: itemNo + i }));
}

// ---------------------------------------------------------------------------
// The signed files
// ---------------------------------------------------------------------------

/** GET /v1/account/export -- how much there is, and the addresses of the ZIP files */
export async function handleExportPlan(request, env, _ctx, _match) {
  const { tenantId } = env._session;
  const { origin } = new URL(request.url);
  const parts = [];
  let captures = 0;
  let bytes = 0;
  for await (const page of capturePages(env.DB, tenantId)) {
    for (const capture of page) {
      captures += 1;
      const item = { ...capture, itemNo: captures };
      const part = addToParts(parts, item, origin, accountReadme, MAX_PART_ITEMS);
      part.first ??= { id: capture.captureId, at: capture.createdAt };
      part.last = { id: capture.captureId, at: capture.createdAt };
      bytes += bundleBytes([item]);
    }
  }
  const files = await fileItems(env.DB, tenantId, captures + 1);
  for (const item of files) addToParts(parts, item, origin, accountReadme);

  return jsonResponse({
    captures,
    fileRecords: files.length,
    bytes: bytes + bundleBytes(files),
    // A part can have only captures that failed. They are in the lists.
    parts: parts.filter((part) => part.captures + part.fileRecords > 0).map(({ first, last, ...part }) => ({
      ...part,
      firstAt: first?.at ?? null,
      lastAt: last?.at ?? null,
      url: `/v1/account/export/bundles?${[
        ...(first ? [`from=${first.id}&to=${last.id}&first=${part.from}`] : []),
        ...(part.fileRecords > 0 ? ['files=1'] : []),
      ].join('&')}`,
    })),
  }, 200, ACCOUNT_CACHE);
}

/** GET /v1/account/export/bundles?from=&to=&first=[&files=1] -- one of the ZIP files */
export async function handleExportBundles(request, env, ctx, _match) {
  const { tenantId } = env._session;
  const { origin, searchParams } = new URL(request.url);
  const notAPart = () => problemResponse(400, 'This is not the address of a part. GET /v1/account/export lists them.', ACCOUNT_CACHE);
  const gone = () => problemResponse(404, 'This part is not there any more. Open Settings again for the parts there are now.', ACCOUNT_CACHE);
  const [from, to, first] = ['from', 'to', 'first'].map((name) => searchParams.get(name) ?? '');
  const hasFiles = searchParams.get('files') === '1';
  const hasCaptures = Boolean(from || to || first);
  if (hasCaptures ? !CAPTURE_ID_RE.test(from) || !CAPTURE_ID_RE.test(to) || !ITEM_NO_RE.test(first) : !hasFiles) return notAPart();

  const captures = hasCaptures ? await listCapturesForExport(env.DB, tenantId, { from, to, limit: MAX_PART_ITEMS + 1 }) : [];
  if (captures.length > MAX_PART_ITEMS) return notAPart();
  // Without its first or last capture nobody can say where the part ends
  if (hasCaptures && (captures[0]?.captureId !== from || captures.at(-1).captureId !== to)) return gone();
  const items = captures.map((capture, i) => ({ ...capture, itemNo: Number(first) + i }));
  if (hasFiles) items.push(...await fileItems(env.DB, tenantId, (items.at(-1)?.itemNo ?? 0) + 1));
  const parts = exportParts(items, origin, accountReadme);
  if (parts.length === 0) return gone();
  if (parts.length > 1) return notAPart();

  const [part] = parts;
  return zipResponse(ctx, {
    bytes: part.bytes,
    fileName: `wrl-items-${part.from}-to-${part.to}.zip`,
    write: (writer) => writeExport(writer, env.BUCKET, items, origin, (recordId) => getFileRecord(env.DB, recordId, tenantId), accountReadme),
    told: (what, fields, severity = 3) => ctx.waitUntil(log(env, severity, 'account', {
      event: `account.${what}`, tenantId, captures: part.captures, fileRecords: part.fileRecords, ...fields,
    }) ?? Promise.resolve()),
  });
}

// ---------------------------------------------------------------------------
// The lists
// ---------------------------------------------------------------------------

/** What the lists say about a capture. One that a security check withheld has no title and no file. */
function listEntry(capture, item, origin) {
  const isComplete = capture.status === 'complete';
  const wacz = isComplete ? capture.wacz : null;
  const facts = isComplete ? { ...capture.render, ...captureFacts(capture) } : { warnings: [] };
  const base = `${origin}/v1`;
  return {
    item,
    id: capture.captureId,
    status: capture.status,
    url: capture.url,
    createdAt: capture.createdAt,
    capturedAt: capture.completedAt,
    failedAt: capture.failedAt,
    error: capture.error,
    bundleHash: wacz?.bundleHash ?? null,
    waczSha256: waczFileHash(wacz),
    waczBytes: wacz?.size ?? null,
    title: facts.title ?? null,
    finalUrl: facts.finalUrl ?? null,
    httpStatus: facts.httpStatus ?? null,
    warnings: facts.warnings.map(({ label }) => label),
    capturedFrom: facts.capturedFrom ?? null,
    verifyUrl: wacz ? `${base}/verify/${capture.captureId}` : null,
    waczUrl: wacz ? `${base}/captures/${capture.captureId}/artifacts/wacz` : null,
    cases: capture.cases,
  };
}

const CSV_HEADER = 'item,capture_id,status,url,created_at,captured_at,failed_at,error,bundle_hash,wacz_sha256,wacz_bytes,title,final_url,http_status,warnings,captured_from,verify_url,wacz_url,cases';

/** A line of the CSV, in the order of the fields of listEntry. */
const csvLine = ({ warnings, cases, ...entry }) => {
  const row = { ...entry, title: inert(entry.title ?? ''), error: inert(entry.error ?? '') };
  return [
    row.item, row.id, row.status, row.url, row.createdAt, row.capturedAt, row.failedAt, row.error, row.bundleHash, row.waczSha256, row.waczBytes,
    row.title, row.finalUrl, row.httpStatus, warnings.join('; '), row.capturedFrom, row.verifyUrl, row.waczUrl, inert(cases.map(({ name }) => name).join('; ')),
  ].map((value) => cell(String(value ?? ''))).join(',');
};

async function* csvList(db, { tenantId, origin }) {
  yield `${CSV_HEADER}\r\n`;
  let item = 0;
  for await (const page of capturePages(db, tenantId)) {
    yield page.map((capture) => `${csvLine(listEntry(capture, ++item, origin))}\r\n`).join('');
  }
}

async function* jsonList(db, { tenantId, origin, account }) {
  yield `{"account":${JSON.stringify(account)},"exportedAt":"${new Date().toISOString()}","captures":[`;
  let item = 0;
  for await (const page of capturePages(db, tenantId)) {
    const separator = item > 0 ? ',\n' : '\n';
    yield separator + page.map((capture) => JSON.stringify(listEntry(capture, ++item, origin))).join(',\n');
  }
  yield `\n],"cases":${JSON.stringify(await listCasesForExport(db, tenantId))},"fileRecords":[`;
  let separator = '\n';
  for await (const row of fileRecordRows(db, tenantId)) {
    yield separator + JSON.stringify(publicRecord(row));
    separator = ',\n';
  }
  yield '\n]}\n';
}

const LISTS = {
  csv: { list: csvList, name: 'wrl-captures', type: 'text/csv; charset=utf-8' },
  json: { list: jsonList, name: 'wrl-account', type: 'application/json' },
};

/** GET /v1/account/export/list.csv and list.json */
export async function handleExportList(request, env, _ctx, match) {
  const { tenantId, githubLogin, email } = env._session;
  const { list, name, type } = LISTS[match[1]];
  const chunks = list(env.DB, { tenantId, origin: new URL(request.url).origin, account: githubLogin ?? email });
  const body = new ReadableStream({
    async pull(controller) {
      try {
        const { value, done } = await chunks.next();
        if (done) controller.close();
        else controller.enqueue(encoder.encode(value));
      } catch (err) {
        await log(env, 5, 'account', { event: 'account.list_fail', tenantId, format: match[1], errorMessage: String(err?.message ?? err).slice(0, 200) });
        // The download breaks off, so nobody takes half a list for a whole one
        controller.error(err);
      }
    },
    async cancel() { await chunks.return(); },
  });
  return new Response(body, {
    headers: {
      'Content-Type': type,
      'Content-Disposition': `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.${match[1]}"`,
      ...ACCOUNT_CACHE,
    },
  });
}
