// tva
/*
 * cases.js -- cases (phase 0299): named groups of an account's captures about
 * one subject, with a description and a note per capture.
 *
 * - A capture can be in any number of cases of its account. In each it has a
 *   number of its own, which starts at 1, goes up and is not used again.
 * - Deleting a case deletes its notes, never a capture.
 * - Another account's case gets the same answer as an unknown one, and no
 *   public route says which case a capture is in.
 * - Names, descriptions and notes are the owner's words. They are never logged.
 * - The files of a report are made in case-report.js, the download in
 *   case-export.js, the public page of a shared case in shared-case.js.
 * - A case also holds file records, the account's own files (case-files.js).
 *
 * Tests: test/cases.test.js, test/capture-case.test.js, test/case-report.test.js,
 * test/case-export.test.js, test/case-files.test.js
 */

import { jsonResponse, problemResponse } from './responses.js';
import { verifyApiKey } from './auth.js';
import { verifySession } from './session.js';
import { log } from './log.js';
import { parseHost } from './host.js';
import { rateLimitCounter } from './kv.js';
import { htmlToPdf } from './pdf.js';
import { caseFile, publicCaseFile } from './case-files.js';
import { captureFacts } from './capture-warnings.js';
import { sameText } from './change-detection.js';
import { caseFilePart, makeCaseReport } from './case-report.js';
import { ClientGoneError, bundleBytes, exportParts, writeExport } from './case-export.js';
import { resolveVerifyOrigin } from './admin.js';
import { newShareToken, shareUrl } from './shared-case.js';
import { quoteInNote, quoteUrl } from './quote.js';
import { searchCase, searchError } from './search.js';
import { readBodyCapped } from './sites.js';
import {
  CASE_ID_RE, createCase, countCases, listCases, getCase, listCaseItems, updateCase, deleteCase,
  MAX_CASE_CAPTURES, listCaseSources, findWatchedCase, addCaseItemIfRoom,
  findCapturesForCase, findCapturesBySpan, addCaseItems, setCaseItemNote, removeCaseItem, shareCase, unshareCase,
  addCaseRecords, findRecordsForCase, getFileRecord, listCaseRecordRows, removeCaseRecord, setCaseRecordNote,
} from './db.js';

export { MAX_CASE_CAPTURES };
export const MAX_CASES = 200;
export const MAX_CASE_NAME_LENGTH = 120;
export const MAX_CASE_TEXT_LENGTH = 2000;

const REPORTS_PER_MINUTE = 10;
const MAX_BODY_BYTES = 64 * 1024;
const PRIVATE = { 'Cache-Control': 'private, no-store' };
const CAPTURE_ID_RE = /^cap_[a-f0-9]{32}$/;
// Control characters, and the two separators that end a line in Unicode
const NOT_ONE_LINE_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const NOT_FOUND = 'Case not found';
const NOT_IN_CASE = 'Capture not in this case';
const RECORD_ID_RE = /^rec_[a-f0-9]{32}$/;
const RECORD_NOT_IN_CASE = 'File record not in this case';
const NONE_FINISHED = 'This case has no finished captures.';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const lengthOf = (text) => [...text].length;

async function verifyAuth(request, env, requiredScope = 'read') {
  const cookieHeader = request.headers.get('Cookie');
  if (cookieHeader && cookieHeader.includes('__Host-wrl_session')) {
    const session = await verifySession(request, env);
    if (session.ok) return { ok: true, tenantId: session.tenantId, authMethod: 'session', keyHashPrefix: null };
    if (session.response.status >= 500) return session;
  }
  return verifyApiKey(request, env, { requiredScope });
}

/** Logs what happened to a case: IDs and counts, never a name, a note or a URL. */
export function logCase(env, ctx, auth, event, fields, severity = 3) {
  ctx.waitUntil(log(env, severity, 'case', {
    event, tenantId: auth.tenantId, keyHashPrefix: auth.keyHashPrefix, authMethod: auth.authMethod, ...fields,
  }) ?? Promise.resolve());
}

// ---------------------------------------------------------------------------
// What a request may contain
// ---------------------------------------------------------------------------

/** A request body as an object with only the allowed fields, or { response }. */
async function readFields(request, allowed) {
  const text = await readBodyCapped(request, MAX_BODY_BYTES);
  if (text === null) return { response: problemResponse(413, 'Request body is too large') };
  let body;
  try { body = text.trim() ? JSON.parse(text) : {}; } catch { return { response: problemResponse(400, 'The body must be JSON') }; }
  if (!isObject(body)) return { response: problemResponse(400, 'The body must be a JSON object') };
  const unknown = Object.keys(body).find((key) => !allowed.includes(key));
  if (unknown !== undefined) {
    return { response: problemResponse(400, `Unknown field '${unknown.slice(0, 64)}'. Allowed: ${allowed.join(', ')}.`) };
  }
  return { body };
}

/** The error of a description or note, or null. */
function textError(field, value) {
  if (typeof value !== 'string') return `Field '${field}' must be a string`;
  if (lengthOf(value) > MAX_CASE_TEXT_LENGTH) return `Field '${field}' can have up to ${MAX_CASE_TEXT_LENGTH} characters`;
  return null;
}

/**
 * Checks the name and description of a case, as far as they are given.
 *
 * @param {{ name?: unknown, description?: unknown }} input
 * @returns {{ error: string } | { fields: { name?: string, description?: string } }}
 */
export function parseCaseFields({ name, description }) {
  const fields = {};
  if (name !== undefined) {
    const oneLine = `Field 'name' must be one line of 1 to ${MAX_CASE_NAME_LENGTH} characters`;
    if (typeof name !== 'string') return { error: oneLine };
    fields.name = name.trim();
    if (!fields.name) return { error: "Field 'name' is required" };
    if (lengthOf(fields.name) > MAX_CASE_NAME_LENGTH || NOT_ONE_LINE_RE.test(fields.name)) return { error: oneLine };
  }
  if (description !== undefined) {
    const error = textError('description', description);
    if (error) return { error };
    fields.description = description;
  }
  return { fields };
}

const isCaptureIdList = (ids) => Array.isArray(ids) && ids.length >= 1 && ids.length <= MAX_CASE_CAPTURES
  && ids.every((id) => typeof id === 'string' && CAPTURE_ID_RE.test(id));

/**
 * Checks the body of POST /v1/cases/{caseId}/captures: captures by ID, or the
 * account's captures of a time span, a website or both.
 *
 * @returns {{ error: string } | { captureIds: string[], note?: string } | { span: object }}
 */
export function parseCaseCaptures({ captureIds, note, createdAfter, createdBefore, host }) {
  const bySpan = createdAfter !== undefined || createdBefore !== undefined || host !== undefined;
  // An end alone would take everything the account has ever captured before it
  if ((captureIds !== undefined) === bySpan || (bySpan && createdAfter === undefined && host === undefined)) {
    return { error: "Give either 'captureIds', or 'createdAfter' or 'host'" };
  }
  if (note !== undefined) {
    const error = textError('note', note);
    if (error) return { error };
  }
  if (!bySpan) {
    if (!isCaptureIdList(captureIds)) return { error: `Field 'captureIds' must list 1 to ${MAX_CASE_CAPTURES} capture IDs` };
    const ids = [...new Set(captureIds)];
    if (note && ids.length !== 1) return { error: "Field 'note' needs exactly one capture ID" };
    return { captureIds: ids, note: ids.length === 1 ? note : undefined };
  }
  if (note) return { error: "Field 'note' needs exactly one capture ID" };
  const span = {};
  for (const [field, value] of Object.entries({ createdAfter, createdBefore })) {
    if (value === undefined) continue;
    if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) return { error: `Field '${field}' must be an ISO 8601 time` };
    span[field] = new Date(value).toISOString();
  }
  if (span.createdBefore && span.createdBefore <= span.createdAfter) return { error: "Field 'createdBefore' must be later than 'createdAfter'" };
  if (host !== undefined) {
    span.host = parseHost(host);
    if (!span.host) return { error: "Field 'host' must be a host name with an optional port, such as 'example.com'" };
  }
  return { span };
}

// ---------------------------------------------------------------------------
// Shared with the capture routes and MCP
// ---------------------------------------------------------------------------

/** The refusal when a case would hold more than it can, or null. */
function fullCaseRefusal({ captures, fileRecords }, adding) {
  const present = captures + fileRecords;
  if (present + adding <= MAX_CASE_CAPTURES) return null;
  return {
    status: 409,
    detail: `A case can hold ${MAX_CASE_CAPTURES} captures and file records. This one has ${present}, and you asked to add ${adding}. Nothing was added.`,
    limitType: 'case_captures',
  };
}

/**
 * Checks the case a new capture or batch goes into, before anything is
 * captured: a capture outside the case the caller named would go unnoticed.
 *
 * @param {object} env
 * @param {string} tenantId
 * @param {unknown} caseId  As sent; null and undefined mean no case
 * @param {number} [adding]  Captures the request asks for
 * @param {string} [field]  How the caller names the value
 * @returns {Promise<{ ok: true, caseId: string|null, present?: number } | { ok: false, status: number, detail: string, limitType?: string }>}
 */
export async function checkCaptureCase(env, tenantId, caseId, adding = 1, field = "Field 'caseId'") {
  if (caseId === undefined || caseId === null) return { ok: true, caseId: null };
  if (typeof caseId !== 'string' || !CASE_ID_RE.test(caseId)) {
    return { ok: false, status: 400, detail: `${field} must be a case ID (case_ and 32 hex characters)` };
  }
  const record = await getCase(env.DB, tenantId, caseId);
  if (!record) return { ok: false, status: 404, detail: NOT_FOUND };
  const refusal = fullCaseRefusal(record.counts, adding);
  return refusal ? { ok: false, ...refusal } : { ok: true, caseId, present: record.counts.captures + record.counts.fileRecords };
}

/**
 * checkCaptureCase() for a crawl, whose pages all have to fit into the case.
 *
 * @param {number} pages  The most pages the crawl can have
 */
export async function checkCrawlCase(env, tenantId, caseId, pages) {
  const check = await checkCaptureCase(env, tenantId, caseId);
  if (!check.ok || !check.caseId) return check;
  const { present } = check;
  const room = MAX_CASE_CAPTURES - present;
  if (pages <= room) return check;
  return {
    ok: false,
    status: 409,
    detail: `A case can hold ${MAX_CASE_CAPTURES} captures and file records. This one has ${present}, so a crawl into it can have ${room} ${room === 1 ? 'page' : 'pages'} at most. This crawl can have ${pages}.`,
    limitType: 'case_captures',
  };
}

/**
 * Puts the capture of a schedule into the case of the schedule, when the text of the
 * page differs from the newest capture of the same address in the case. Without a
 * text to compare it goes in too: one too many can be removed, a missing one can't
 * be noticed. Runs after detectChange(), which makes the text hash.
 *
 * @param {object} env
 * @param {string} captureId
 */
export async function addWatchedCapture(env, captureId) {
  const found = await findWatchedCase(env.DB, captureId);
  if (!found) return;
  const { tenantId, caseId, newestId } = found;
  if (newestId && await sameText(env, newestId, captureId)) return;
  const added = found.items < MAX_CASE_CAPTURES && await addCaseItemIfRoom(env.DB, tenantId, caseId, captureId);
  await log(env, added ? 3 : 4, 'case', { event: added ? 'case.watched_capture_added' : 'case.full', tenantId, caseId, captureId });
}

/** The answer to a refused checkCaptureCase. */
export function caseRefusalResponse({ status, detail, limitType }) {
  return limitType ? problemResponse(status, detail, {}, { limitType }) : problemResponse(status, detail);
}

/** A case (getCase) as the API shows it to its owner. */
function publicCase(record, request) {
  return { ...record, share: publicShare(record.share, request) };
}

function publicShare(share, request) {
  return share && { url: shareUrl(resolveVerifyOrigin(request), share.token), notes: share.notes, sharedAt: share.sharedAt };
}

/** A capture of a case (listCaseItems) as the API shows it. */
export function publicCaseItem(item, origin) {
  const shown = {
    itemNo: item.itemNo,
    note: item.note,
    addedAt: item.addedAt,
    id: item.captureId,
    status: item.status,
    url: item.url,
    createdAt: item.createdAt,
  };
  if (item.status === 'complete') {
    shown.completedAt = item.completedAt;
    shown.renderQuality = item.renderQuality ?? 'full';
    shown.httpStatus = item.render?.httpStatus ?? null;
    if (item.render?.finalUrl) shown.finalUrl = item.render.finalUrl;
    Object.assign(shown, captureFacts(item));
    if (item.wacz) {
      shown.bundleHash = item.wacz.bundleHash;
      shown.waczBytes = item.wacz.size;
      shown.timestamps = {
        standard: item.wacz.timestampStatus === 'present',
        qualified: item.wacz.qualifiedTimestampStatus === 'present',
      };
      shown.verifyUrl = `${origin}/v1/verify/${item.captureId}`;
      const quote = item.artifacts?.resource ? null : quoteInNote(item.note);
      if (quote) shown.quoteUrl = quoteUrl(origin, item.captureId, quote);
    }
  } else if (item.status === 'failed') {
    shown.failedAt = item.failedAt;
    shown.error = item.error;
    shown.retryable = item.retryable;
  } else if (item.status === 'quarantined') {
    shown.quarantinedAt = item.quarantinedAt;
  }
  return shown;
}

/**
 * Make a case. The caller has checked the fields.
 *
 * @returns {Promise<{ record: object } | { status: number, detail: string, limitType: string }>}
 */
export async function makeCase(env, tenantId, { name, description = '' }) {
  if (await countCases(env.DB, tenantId) >= MAX_CASES) {
    return {
      status: 409,
      detail: `Your account can keep ${MAX_CASES} cases. Delete one with DELETE /v1/cases/{caseId}, then try again.`,
      limitType: 'cases',
    };
  }
  const id = 'case_' + crypto.randomUUID().replace(/-/g, '');
  await createCase(env.DB, { id, tenantId, name, description });
  return { record: await getCase(env.DB, tenantId, id) };
}

/**
 * Add captures the account has to a case, all or none past the limit.
 *
 * @param {object} env
 * @param {string} tenantId
 * @param {string} caseId
 * @param {{ captureIds: string[], note?: string } | { span: object }} what  From parseCaseCaptures
 * @returns {Promise<{ result: { added: number, alreadyInCase: number, notFound: string[], counts: object } }
 *   | { status: number, detail: string, limitType?: string }>}
 */
export async function addCaptures(env, tenantId, caseId, { captureIds, note, span }) {
  const record = await getCase(env.DB, tenantId, caseId);
  if (!record) return { status: 404, detail: NOT_FOUND };

  let newIds;
  let newCount;
  let alreadyInCase;
  let notFound = [];
  if (span) {
    ({ newIds, newCount, inCaseCount: alreadyInCase } = await findCapturesBySpan(env.DB, tenantId, caseId, span, MAX_CASE_CAPTURES));
  } else {
    const found = await findCapturesForCase(env.DB, tenantId, caseId, captureIds);
    const known = new Set(found.map((c) => c.id));
    notFound = captureIds.filter((id) => !known.has(id));
    newIds = found.filter((c) => !c.inCase).map((c) => c.id);
    newCount = newIds.length;
    alreadyInCase = found.length - newCount;
  }
  const refusal = fullCaseRefusal(record.counts, newCount);
  if (refusal) return refusal;

  let added = 0;
  if (newIds.length > 0) {
    added = await addCaseItems(env.DB, tenantId, caseId, newIds, note);
  } else if (alreadyInCase > 0 && note !== undefined) {
    await setCaseItemNote(env.DB, tenantId, caseId, captureIds[0], note);
  }
  const after = await getCase(env.DB, tenantId, caseId);
  if (!after) return { status: 404, detail: NOT_FOUND }; // deleted meanwhile
  return { result: { added, alreadyInCase, notFound, counts: after.counts } };
}

/** The file records of a case as its items, by item number. */
export async function listCaseFiles(env, tenantId, caseId, recordId) {
  return (await listCaseRecordRows(env.DB, tenantId, caseId, recordId)).map(caseFile);
}

/**
 * Checks the body of POST /v1/cases/{caseId}/records.
 *
 * @returns {{ error: string } | { recordIds: string[], note?: string }}
 */
export function parseCaseRecords({ recordIds, note }) {
  if (!Array.isArray(recordIds) || recordIds.length < 1 || recordIds.length > MAX_CASE_CAPTURES
    || !recordIds.every((id) => typeof id === 'string' && RECORD_ID_RE.test(id))) {
    return { error: `Field 'recordIds' must list 1 to ${MAX_CASE_CAPTURES} file record IDs` };
  }
  if (note !== undefined) {
    const error = textError('note', note);
    if (error) return { error };
  }
  const ids = [...new Set(recordIds)];
  if (note && ids.length !== 1) return { error: "Field 'note' needs exactly one file record ID" };
  return { recordIds: ids, note: ids.length === 1 ? note : undefined };
}

/** Add file records the account has to a case, as addCaptures does for captures. */
export async function addFileRecords(env, tenantId, caseId, { recordIds, note }) {
  const record = await getCase(env.DB, tenantId, caseId);
  if (!record) return { status: 404, detail: NOT_FOUND };
  const found = await findRecordsForCase(env.DB, tenantId, caseId, recordIds);
  const known = new Set(found.map((r) => r.id));
  const newIds = found.filter((r) => !r.inCase).map((r) => r.id);
  const refusal = fullCaseRefusal(record.counts, newIds.length);
  if (refusal) return refusal;

  let added = 0;
  if (newIds.length > 0) {
    added = await addCaseRecords(env.DB, tenantId, caseId, newIds, note);
  } else if (found.length > 0 && note !== undefined) {
    await setCaseRecordNote(env.DB, tenantId, caseId, found[0].id, note);
  }
  const after = await getCase(env.DB, tenantId, caseId);
  if (!after) return { status: 404, detail: NOT_FOUND }; // deleted meanwhile
  return { result: { added, alreadyInCase: found.length - newIds.length, notFound: recordIds.filter((id) => !known.has(id)), counts: after.counts } };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

const CASE_FIELDS = ['name', 'description'];

export async function handleCreateCase(request, env, ctx) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const { body, response } = await readFields(request, CASE_FIELDS);
  if (response) return response;
  if (body.name === undefined) return problemResponse(400, "Field 'name' is required");
  const { fields, error } = parseCaseFields(body);
  if (error) return problemResponse(400, error);
  const made = await makeCase(env, auth.tenantId, fields);
  if (!made.record) return caseRefusalResponse(made);
  logCase(env, ctx, auth, 'case.created', { caseId: made.record.id, responseStatus: 201 });
  return jsonResponse(publicCase(made.record, request), 201, PRIVATE);
}

export async function handleListCases(request, env, _ctx) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const captureId = new URL(request.url).searchParams.get('capture_id') ?? undefined;
  if (captureId !== undefined && !CAPTURE_ID_RE.test(captureId)) {
    return problemResponse(400, "Query parameter 'capture_id' must be a capture ID (cap_ and 32 hex characters).");
  }
  const records = await listCases(env.DB, auth.tenantId, { captureId });
  return jsonResponse({ data: records.map((record) => publicCase(record, request)) }, 200, PRIVATE);
}

export async function handleGetCase(request, env, _ctx, match) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const [record, items, files, sources] = await Promise.all([
    getCase(env.DB, auth.tenantId, match[1]),
    listCaseItems(env.DB, auth.tenantId, match[1]),
    listCaseFiles(env, auth.tenantId, match[1]),
    listCaseSources(env.DB, auth.tenantId, match[1]),
  ]);
  if (!record) return problemResponse(404, NOT_FOUND);
  const { origin, searchParams } = new URL(request.url);
  const q = searchParams.get('q');
  if (q !== null && searchError(q)) return problemResponse(400, `Query parameter 'q' ${searchError(q)}`);
  const all = byItemNo(items, files);
  const found = q === null ? { items, files, snippets: new Map() } : await searchCase(env, auth.tenantId, record.id, { items, files }, q);
  return jsonResponse({
    ...publicCase(record, request),
    ...sources,
    export: {
      bytes: bundleBytes(all),
      parts: exportParts(all, origin).map((part) => ({ ...part, url: `${origin}/v1/cases/${record.id}/export?from=${part.from}&to=${part.to}` })),
    },
    captures: found.items.map((item) => ({
      ...publicCaseItem(item, origin),
      ...(found.snippets.has(item.captureId) ? { snippet: found.snippets.get(item.captureId) } : {}),
    })),
    fileRecords: found.files.map(publicCaseFile),
  }, 200, PRIVATE);
}

export async function handleUpdateCase(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const { body, response } = await readFields(request, CASE_FIELDS);
  if (response) return response;
  if (Object.keys(body).length === 0) {
    return problemResponse(400, `Provide at least one field to change: ${CASE_FIELDS.join(', ')}`);
  }
  const { fields, error } = parseCaseFields(body);
  if (error) return problemResponse(400, error);
  const changed = await updateCase(env.DB, auth.tenantId, match[1], fields);
  const record = changed ? await getCase(env.DB, auth.tenantId, match[1]) : null;
  if (!record) return problemResponse(404, NOT_FOUND);
  logCase(env, ctx, auth, 'case.updated', { caseId: match[1], fields: Object.keys(fields), responseStatus: 200 });
  return jsonResponse(publicCase(record, request), 200, PRIVATE);
}

export async function handleDeleteCase(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  if (!await deleteCase(env.DB, auth.tenantId, match[1])) return problemResponse(404, NOT_FOUND);
  logCase(env, ctx, auth, 'case.deleted', { caseId: match[1], responseStatus: 204 });
  return new Response(null, { status: 204, headers: PRIVATE });
}

export async function handleAddCaseCaptures(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const { body, response } = await readFields(request, ['captureIds', 'note', 'createdAfter', 'createdBefore', 'host']);
  if (response) return response;
  const what = parseCaseCaptures(body);
  if (what.error) return problemResponse(400, what.error);
  const { result, ...refusal } = await addCaptures(env, auth.tenantId, match[1], what);
  if (!result) return caseRefusalResponse(refusal);
  logCase(env, ctx, auth, 'case.captures_added', { caseId: match[1], count: result.added, byTime: Boolean(what.span), responseStatus: 200 });
  return jsonResponse(result, 200, PRIVATE);
}

export async function handleUpdateCaseCapture(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const [, caseId, captureId] = match;
  const { body, response } = await readFields(request, ['note']);
  if (response) return response;
  if (body.note === undefined) return problemResponse(400, "Field 'note' is required");
  const error = textError('note', body.note);
  if (error) return problemResponse(400, error);
  if (!await setCaseItemNote(env.DB, auth.tenantId, caseId, captureId, body.note)) return notInCase(env, auth, caseId);
  const [item] = await listCaseItems(env.DB, auth.tenantId, caseId, captureId);
  if (!item) return notInCase(env, auth, caseId); // removed meanwhile
  logCase(env, ctx, auth, 'case.note_saved', { caseId, captureId, responseStatus: 200 });
  return jsonResponse(publicCaseItem(item, new URL(request.url).origin), 200, PRIVATE);
}

export async function handleRemoveCaseCapture(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const [, caseId, captureId] = match;
  if (!await removeCaseItem(env.DB, auth.tenantId, caseId, captureId)) return notInCase(env, auth, caseId);
  logCase(env, ctx, auth, 'case.capture_removed', { caseId, captureId, responseStatus: 204 });
  return new Response(null, { status: 204, headers: PRIVATE });
}

export async function handleAddCaseRecords(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const { body, response } = await readFields(request, ['recordIds', 'note']);
  if (response) return response;
  const what = parseCaseRecords(body);
  if (what.error) return problemResponse(400, what.error);
  const { result, ...refusal } = await addFileRecords(env, auth.tenantId, match[1], what);
  if (!result) return caseRefusalResponse(refusal);
  logCase(env, ctx, auth, 'case.file_records_added', { caseId: match[1], count: result.added, responseStatus: 200 });
  return jsonResponse(result, 200, PRIVATE);
}

export async function handleUpdateCaseRecord(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const [, caseId, recordId] = match;
  const { body, response } = await readFields(request, ['note']);
  if (response) return response;
  if (body.note === undefined) return problemResponse(400, "Field 'note' is required");
  const error = textError('note', body.note);
  if (error) return problemResponse(400, error);
  if (!await setCaseRecordNote(env.DB, auth.tenantId, caseId, recordId, body.note)) return notInCase(env, auth, caseId, RECORD_NOT_IN_CASE);
  const [item] = await listCaseFiles(env, auth.tenantId, caseId, recordId);
  if (!item) return notInCase(env, auth, caseId, RECORD_NOT_IN_CASE); // removed meanwhile
  logCase(env, ctx, auth, 'case.note_saved', { caseId, recordId, responseStatus: 200 });
  return jsonResponse(publicCaseFile(item), 200, PRIVATE);
}

export async function handleRemoveCaseRecord(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const [, caseId, recordId] = match;
  if (!await removeCaseRecord(env.DB, auth.tenantId, caseId, recordId)) return notInCase(env, auth, caseId, RECORD_NOT_IN_CASE);
  logCase(env, ctx, auth, 'case.file_record_removed', { caseId, recordId, responseStatus: 204 });
  return new Response(null, { status: 204, headers: PRIVATE });
}

export async function handleShareCase(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const { body, response } = await readFields(request, ['notes']);
  if (response) return response;
  const { notes = false } = body;
  if (typeof notes !== 'boolean') return problemResponse(400, "Field 'notes' must be true or false");
  const shared = await shareCase(env.DB, auth.tenantId, match[1], { token: newShareToken(), notes });
  const record = shared ? await getCase(env.DB, auth.tenantId, match[1]) : null;
  if (!record?.share) return problemResponse(404, NOT_FOUND);
  logCase(env, ctx, auth, 'case.shared', { caseId: match[1], notes, captures: record.counts.captures, responseStatus: 200 });
  return jsonResponse(publicShare(record.share, request), 200, PRIVATE);
}

export async function handleUnshareCase(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  if (!await unshareCase(env.DB, auth.tenantId, match[1])) return problemResponse(404, NOT_FOUND);
  logCase(env, ctx, auth, 'case.share_ended', { caseId: match[1], responseStatus: 204 });
  return new Response(null, { status: 204, headers: PRIVATE });
}

/**
 * A report of the case as a ZIP. renderPdf is for tests, the router passes none.
 */
export async function handleCaseReport(request, env, ctx, match, renderPdf = htmlToPdf) {
  const started = Date.now();
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const { tenantId } = auth;
  const caseId = match[1];
  const { body, response } = await readFields(request, ['notes']);
  if (response) return response;
  const { notes = true } = body;
  if (typeof notes !== 'boolean') return problemResponse(400, "Field 'notes' must be true or false");
  const [caseRecord, items, files] = await Promise.all([
    getCase(env.DB, tenantId, caseId), listCaseItems(env.DB, tenantId, caseId), listCaseFiles(env, tenantId, caseId),
  ]);
  if (!caseRecord) return problemResponse(404, NOT_FOUND);
  if (files.length === 0 && !items.some((item) => item.status === 'complete')) return problemResponse(409, NONE_FINISHED);

  const counter = await rateLimitCounter(env.KV, tenantId, 'case_report', REPORTS_PER_MINUTE, 60);
  if (counter.exceeded) {
    return problemResponse(429, `You can make ${REPORTS_PER_MINUTE} reports a minute. Try again in ${counter.resetIn} seconds.`, { 'Retry-After': String(counter.resetIn) });
  }
  ctx.waitUntil(counter.writePromise);

  const report = await makeCaseReport(env, { caseRecord, items, files, origin: new URL(request.url).origin, notes }, renderPdf);
  if (!report.zip) {
    const { step, detail, error } = report;
    // A busy browser or a silent timestamp service passes. The others need someone to look.
    logCase(env, ctx, auth, 'case.report_fail', {
      caseId, step, captures: items.length, durationMs: Date.now() - started, responseStatus: 503,
      errorMessage: error ? String(error.message ?? '').slice(0, 256) : undefined,
    }, step === 'signing' || step === 'pdf' ? 5 : 4);
    return problemResponse(503, detail, step === 'signing' ? {} : { 'Retry-After': '60' });
  }
  const { captured, notCaptured, withheld, fileRecords } = report.record.counts;
  logCase(env, ctx, auth, 'case.report_made', {
    caseId, captured, notCaptured, withheld, fileRecords, notes, bytes: report.zip.byteLength, durationMs: Date.now() - started, responseStatus: 200,
  });
  return new Response(report.zip, {
    headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${report.fileName}"`, ...PRIVATE },
  });
}

/**
 * The bundles of some captures of the case as a ZIP. Any range of item numbers
 * that fits into one file will do, so a link stays good while the case grows.
 */
export async function handleCaseExport(request, env, ctx, match) {
  const started = Date.now();
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const caseId = match[1];
  const [record, captureItems, files] = await Promise.all([
    getCase(env.DB, auth.tenantId, caseId), listCaseItems(env.DB, auth.tenantId, caseId), listCaseFiles(env, auth.tenantId, caseId),
  ]);
  if (!record) return problemResponse(404, NOT_FOUND);
  const items = byItemNo(captureItems, files);
  const { origin, searchParams } = new URL(request.url);
  if (exportParts(items, origin).length === 0) return problemResponse(409, NONE_FINISHED);

  const [from, to] = ['from', 'to'].map((name) => (/^\d+$/.test(searchParams.get(name)) ? Number(searchParams.get(name)) : NaN));
  const chosen = items.filter((item) => item.itemNo >= from && item.itemNo <= to);
  const parts = exportParts(chosen, origin);
  if (parts.length !== 1) {
    return problemResponse(400, "Query parameters 'from' and 'to' must be item numbers of one part. GET /v1/cases/{caseId} lists the parts.");
  }

  const { captures, fileRecords, bytes } = parts[0];
  const { readable, writable } = new FixedLengthStream(bytes);
  const send = async () => {
    const writer = writable.getWriter();
    const fields = () => ({ caseId, from, to, captures, fileRecords, bytes, durationMs: Date.now() - started });
    try {
      await writeExport(writer, env.BUCKET, chosen, origin, (recordId) => getFileRecord(env.DB, recordId, auth.tenantId));
      await writer.close();
      logCase(env, ctx, auth, 'case.exported', { ...fields(), responseStatus: 200 });
    } catch (error) {
      if (error instanceof ClientGoneError) {
        logCase(env, ctx, auth, 'case.export_stopped', fields());
        return;
      }
      // The client sees fewer bytes than announced, so the file counts as broken
      logCase(env, ctx, auth, 'case.export_fail', {
        ...fields(), captureId: error.captureId, errorMessage: String(error.message ?? '').slice(0, 256),
      }, 5);
      await writer.abort(error);
    }
  };
  ctx.waitUntil(send());
  return new Response(readable, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="wrl-case-${caseFilePart(record.name)}-items-${from}-to-${to}.zip"`,
      'Content-Length': String(bytes),
      ...PRIVATE,
    },
  });
}

/** Which of the two is missing: the case, or the capture or file record in it. */
async function notInCase(env, auth, caseId, detail = NOT_IN_CASE) {
  return problemResponse(404, await getCase(env.DB, auth.tenantId, caseId) ? detail : NOT_FOUND);
}

/** The captures and the file records of a case as one list. */
const byItemNo = (items, files) => [...items, ...files].sort((a, b) => a.itemNo - b.itemNo);
