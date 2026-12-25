// tva
/**
 * records.js -- file records (phase 0296): WRL signs and timestamps the
 * SHA-256 hashes of files the account already has, such as a chat export or a
 * web page the user saved because the site refuses WRL (`webpage`, phase 0332).
 *
 * - The files never reach WRL. The request takes hashes, sizes, extensions, the
 *   app and a private note, for a saved web page also its address and when it
 *   was seen, and refuses every other field, which catches a client that would
 *   send a file name or content. WRL signs that address and never opens it.
 * - A record is visible to its account only. Every query has the tenant in it,
 *   and a foreign id gets the same 404 as an unknown one.
 * - Logs hold ids, the number of files and their size. Never a note, a hash, an
 *   extension, the app or an address.
 * - The time is the point of a record: without the standard timestamp there is
 *   none (503, nothing stored or counted). Without the qualified one there is,
 *   with the status 'failed', and that one is not billed.
 *
 * The client puts the files next to the two signed files in a ZIP
 * (original/file-1.zip, ...), which @w-r-l/verify checks.
 *
 * Tests: test/records.test.js, test/integration/records.test.js
 */

import { zipSync } from 'fflate';
import { verifyApiKey } from './auth.js';
import { verifySession } from './session.js';
import { archiveSigningKey, deleteFileRecord, getFileRecord, incrementUsage, insertFileRecord, listFileRecords } from './db.js';
import { log } from './log.js';
import { parseQualifiedTimestamp } from './qualified-timestamp.js';
import { jsonResponse, problemResponse } from './responses.js';
import { signDatapackage } from './sign-datapackage.js';
import { softwareId } from './build-info.js';

export const RECORD_TOOLS = ['webpage', 'slack', 'teams', 'google_chat', 'zoom', 'discord', 'whatsapp', 'telegram', 'sms', 'email', 'other'];
export const MAX_RECORD_FILES = 20;
export const MAX_RECORD_BYTES = 500 * 1024 * 1024;
export const MAX_NOTE_LENGTH = 200;
const MAX_PAGE_URL_LENGTH = 2048;
const CLOCK_SKEW_MS = 5 * 60 * 1000;

const TIMESTAMP_ATTEMPTS = 2;
const TIMESTAMP_FAILED = 'The timestamp service did not answer. Nothing was recorded or counted. Try again in a few minutes.';
export const RECORD_NOT_FOUND = 'File record not found.';
// Signed with every record, so none can be passed on without it
const STATEMENT = 'The account holder gave WRL the SHA-256 hashes listed here. WRL did not receive the files and did not check where they come from.';
// For `webpage`. The page can say anything: WRL did not see it, so the text says so first
const WEBPAGE_STATEMENT = 'The account holder states that they saved this page in their own browser and gave WRL the SHA-256 hashes of the files. ' +
  'WRL did not open the page and did not receive the files. The page could have been changed before it was saved. ' +
  'WRL confirms the time, and that a file with one of these hashes has not changed since.';

const PRIVATE = { 'Cache-Control': 'private, no-store' };
const CURSOR_RE = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z),(rec_[a-f0-9]{32})$/;
const SEEN_AT_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/;

const enc = new TextEncoder();
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasOnly = (object, fields) => Object.keys(object).every((key) => fields.includes(key));

// The address of the page as WRL signs it, or null when it is none. WRL never opens it.
function pageUrlOf(value) {
  if (typeof value !== 'string' || value.length > MAX_PAGE_URL_LENGTH || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.href.length > MAX_PAGE_URL_LENGTH) return null;
  return url.href;
}

function seenAtOf(value) {
  if (typeof value !== 'string' || !SEEN_AT_RE.test(value)) return null;
  const time = Date.parse(value);
  return time <= Date.now() + CLOCK_SKEW_MS ? new Date(time).toISOString() : null; // NaN: null too
}

/**
 * Checks the body of POST /v1/records. The messages never repeat what was sent.
 *
 * @returns {{ error: string, status: number } | { tool: string, note: string|null,
 *   pageUrl: string|null, seenAt: string|null,
 *   files: { sha256: string, bytes: number, extension?: string }[], totalBytes: number,
 *   qualifiedTimestamp: boolean|null }}
 */
export function parseFileRecord(body, env) {
  const fail = (error, status = 400) => ({ error, status });
  if (!isObject(body)) return fail('Request body must be a JSON object');
  if (!hasOnly(body, ['tool', 'files', 'note', 'pageUrl', 'seenAt', 'qualifiedTimestamp', 'caseId'])) {
    return fail("Unknown field. Allowed are 'tool', 'files', 'note', 'pageUrl', 'seenAt', 'qualifiedTimestamp' and 'caseId'.");
  }
  const { tool, files, note = null, pageUrl = null, seenAt = null } = body;
  if (!RECORD_TOOLS.includes(tool)) return fail(`Field 'tool' must be one of ${RECORD_TOOLS.join(', ')}`);

  if (!Array.isArray(files) || files.length < 1 || files.length > MAX_RECORD_FILES) {
    return fail(`Field 'files' must be an array of 1 to ${MAX_RECORD_FILES} files`);
  }
  let totalBytes = 0;
  for (const [i, file] of files.entries()) {
    const name = `files[${i}]`;
    if (!isObject(file)) return fail(`Field '${name}' must be an object`);
    if (!hasOnly(file, ['sha256', 'bytes', 'extension'])) {
      return fail(`Unknown field in '${name}'. Allowed are 'sha256', 'bytes' and 'extension'.`);
    }
    if (typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(file.sha256)) {
      return fail(`Field '${name}.sha256' must be a SHA-256 hash as 64 lower-case hex characters`);
    }
    if (!Number.isSafeInteger(file.bytes) || file.bytes < 1) {
      return fail(`Field '${name}.bytes' must be an integer of 1 or more`);
    }
    if (file.extension !== undefined && (typeof file.extension !== 'string' || !/^[a-z0-9]{1,8}$/.test(file.extension))) {
      return fail(`Field '${name}.extension' must be 1 to 8 characters, a-z and 0-9`);
    }
    totalBytes += file.bytes;
  }
  if (totalBytes > MAX_RECORD_BYTES) {
    return fail(`The files are larger than ${MAX_RECORD_BYTES} bytes (500 MB) together`);
  }

  if (note !== null && (typeof note !== 'string' || [...note].length > MAX_NOTE_LENGTH)) {
    return fail(`Field 'note' must be a string of at most ${MAX_NOTE_LENGTH} characters`);
  }
  if (tool !== 'webpage' && (pageUrl !== null || seenAt !== null)) {
    return fail("Fields 'pageUrl' and 'seenAt' go with the tool 'webpage' only");
  }
  const page = { pageUrl: pageUrlOf(pageUrl), seenAt: seenAtOf(seenAt) };
  if (pageUrl !== null && !page.pageUrl) {
    return fail(`Field 'pageUrl' must be an http or https address of at most ${MAX_PAGE_URL_LENGTH} characters, without a user name or password`);
  }
  if (seenAt !== null && !page.seenAt) {
    return fail("Field 'seenAt' must be a past date and time with a time zone, such as 2026-12-25T09:30:00Z");
  }

  const qualified = parseQualifiedTimestamp(body.qualifiedTimestamp, env);
  if (!qualified.ok) return fail(qualified.detail, qualified.status);

  return { tool, files, totalBytes, ...page, note: note?.trim() || null, qualifiedTimestamp: qualified.value };
}

/**
 * Signs, timestamps and stores one record, and counts it as one capture. The
 * caller has checked the account's rate limit and quota.
 *
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {{ tenantId: string, authMethod: string, keyHashPrefix?: string|null, via?: string }} account
 * @param {unknown} body  As sent
 * @param {boolean} accountQualified  The account setting for qualified timestamps
 * @returns {Promise<{ record: object } | { error: string, status: number }>}
 */
export async function createFileRecord(env, ctx, account, body, accountQualified, caseId = null) {
  const input = parseFileRecord(body, env);
  if (input.error) return input;
  if (!env.TSA_URL) return { status: 503, error: 'Timestamps are not configured' };

  const id = 'rec_' + crypto.randomUUID().replace(/-/g, '');
  const createdAt = new Date().toISOString();
  const { tenantId, authMethod, keyHashPrefix = null, via } = account;
  const logFields = { recordId: id, tenantId, authMethod, keyHashPrefix, via };

  const signed = await signRecord(env, logFields, {
    profile: 'data-package',
    title: 'WRL file record',
    software: softwareId(),
    created: createdAt,
    wrlRecord: {
      version: 1,
      kind: 'file-hashes',
      id,
      tool: input.tool,
      toolStatedBy: 'account holder',
      ...signedPage(input),
      statement: input.tool === 'webpage' ? WEBPAGE_STATEMENT : STATEMENT,
    },
    resources: input.files.map(({ sha256, bytes, extension }, i) => ({
      name: `file-${i + 1}`,
      path: `original/file-${i + 1}${extension ? `.${extension}` : ''}`,
      hash: `sha256:${sha256}`,
      bytes,
    })),
  }, input.qualifiedTimestamp ?? accountQualified);
  if (signed.error) return signed;

  const row = {
    id,
    tenant_id: tenantId,
    created_at: createdAt,
    tool: input.tool,
    note: input.note,
    file_count: input.files.length,
    total_bytes: input.totalBytes,
    bundle_hash: signed.bundleHash,
    key_id: signed.keyId,
    timestamp_status: signed.timestampStatus,
    // 'error' in the signing code, for captures too. A record says what it means.
    qualified_timestamp_status: signed.qualifiedTimestampStatus === 'error' ? 'failed' : signed.qualifiedTimestampStatus,
    datapackage: signed.datapackageText,
    digest: signed.digestText,
  };
  try {
    // The published list of keys, where the verifier looks up who signed
    await archiveSigningKey(env.DB, signed.keyId, signed.publicKeyBase64);
    await insertFileRecord(env.DB, row, caseId);
  } catch (err) {
    // D1 names tables and columns in its messages, not values
    await log(env, 5, 'record', { event: 'record.store_fail', ...logFields, errorMessage: String(err?.message ?? '').slice(0, 128) });
    return { status: 500, error: 'Could not store the record. Nothing was recorded or counted.' };
  }

  const qualified = row.qualified_timestamp_status === 'present';
  ctx.waitUntil(incrementUsage(env.DB, tenantId, { captures: 1, eidasCaptures: qualified ? 1 : 0 })
    .catch((err) => log(env, 4, 'usage', { event: 'usage.increment_fail', recordId: id, tenantId, errorMessage: String(err?.message ?? '').slice(0, 128) })));
  ctx.waitUntil(log(env, 3, 'record', {
    event: 'record.created', ...logFields, fileCount: row.file_count, totalBytes: row.total_bytes,
    qualifiedTimestampStatus: row.qualified_timestamp_status,
  }) ?? Promise.resolve());

  // Read again for the item number the case gave it
  return { record: withSignatureFiles(caseId ? await getFileRecord(env.DB, id, tenantId) ?? row : row) };
}

function signedPage({ pageUrl, seenAt }) {
  if (!pageUrl && !seenAt) return {};
  return { page: { ...(pageUrl && { url: pageUrl }), ...(seenAt && { seenAt }), statedBy: 'account holder' } };
}

async function signRecord(env, logFields, datapackage, qualifiedTimestamps) {
  for (let attempt = 1; attempt <= TIMESTAMP_ATTEMPTS; attempt++) {
    const signed = await signDatapackage(datapackage, datapackage.created, env, { qualifiedTimestamps, requireTimestamp: true });
    if (!signed) return { status: 503, error: 'Signing is not configured' };
    if (!signed.timestampError) {
      if (signed.qualifiedTimestampError) {
        await logTimestampFailure(env, 'record.qualified_tsa_fail', logFields, signed.qualifiedTimestampError);
      }
      return signed;
    }
    await logTimestampFailure(env, 'record.tsa_fail', { ...logFields, attempt }, signed.timestampError);
  }
  return { status: 503, error: TIMESTAMP_FAILED };
}

function logTimestampFailure(env, event, fields, err) {
  return log(env, 4, 'record', {
    event, ...fields, errorName: err?.name, errorMessage: String(err?.message ?? '').slice(0, 256),
  });
}

// A row as the API returns it, in lists without the signature files
export function publicRecord(row) {
  const { resources, wrlRecord } = JSON.parse(row.datapackage);
  return {
    id: row.id,
    createdAt: row.created_at,
    tool: row.tool,
    pageUrl: wrlRecord?.page?.url ?? null,
    seenAt: wrlRecord?.page?.seenAt ?? null,
    note: row.note,
    files: resources.map(({ path, hash, bytes }) => ({ path, sha256: hash.slice('sha256:'.length), bytes })),
    bundleHash: row.bundle_hash,
    keyId: row.key_id,
    timestamps: {
      standard: row.timestamp_status === 'present',
      qualified: row.qualified_timestamp_status === 'present',
    },
    qualifiedTimestampStatus: row.qualified_timestamp_status,
    bundleUrl: `/v1/records/${row.id}/bundle`,
    cases: JSON.parse(row.cases ?? '[]').sort((a, b) => (a.name < b.name ? -1 : 1)),
  };
}

function withSignatureFiles(row) {
  return {
    ...publicRecord(row),
    signatureFiles: { 'datapackage.json': row.datapackage, 'datapackage-digest.json': row.digest },
  };
}

// ---------------------------------------------------------------------------
// Routes. POST /v1/records is in index.js, next to the checks it shares with
// captures.
// ---------------------------------------------------------------------------

async function verifyAuth(request, env, requiredScope = 'read') {
  if (request.headers.get('Cookie')?.includes('__Host-wrl_session')) {
    const session = await verifySession(request, env);
    if (session.ok) return { ok: true, tenantId: session.tenantId, authMethod: 'session', keyHashPrefix: null };
    if (session.response.status >= 500) return session;
  }
  return verifyApiKey(request, env, { requiredScope });
}

export async function handleListFileRecords(request, env, _ctx, _match) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;

  const params = new URL(request.url).searchParams;
  const limit = Number(params.get('limit') ?? 50);
  if (!Number.isInteger(limit) || limit < 1) {
    return problemResponse(400, "Query parameter 'limit' must be a positive integer.");
  }
  let after = null;
  if (params.has('cursor')) {
    after = params.get('cursor').match(CURSOR_RE);
    if (!after) return problemResponse(400, "Query parameter 'cursor' must be the 'next' value of the page before.");
  }

  const { rows, hasMore } = await listFileRecords(env.DB, auth.tenantId, {
    limit: Math.min(limit, 100),
    after: after && { createdAt: after[1], id: after[2] },
  });
  const last = rows[rows.length - 1];
  return jsonResponse({
    data: rows.map(publicRecord),
    next: hasMore ? `${last.created_at},${last.id}` : null,
  }, 200, PRIVATE);
}

export async function handleGetFileRecord(request, env, _ctx, match) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const row = await getFileRecord(env.DB, match[1], auth.tenantId);
  if (!row) return problemResponse(404, RECORD_NOT_FOUND);
  return jsonResponse(withSignatureFiles(row), 200, PRIVATE);
}

/** The two signed files of a record as a ZIP, without the files of the account. */
export function signatureZip(row) {
  return zipSync({
    'datapackage.json': enc.encode(row.datapackage),
    'datapackage-digest.json': enc.encode(row.digest),
  }, { level: 0, mtime: new Date(row.created_at) });
}

export async function handleGetFileRecordBundle(request, env, _ctx, match) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const row = await getFileRecord(env.DB, match[1], auth.tenantId);
  if (!row) return problemResponse(404, RECORD_NOT_FOUND);
  return new Response(signatureZip(row), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="wrl-record-${row.id}.zip"`,
      ...PRIVATE,
    },
  });
}

export async function handleDeleteFileRecord(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const deleted = await deleteFileRecord(env.DB, match[1], auth.tenantId);
  if (!deleted) return problemResponse(404, RECORD_NOT_FOUND);
  ctx.waitUntil(log(env, 3, 'record', {
    event: 'record.deleted', recordId: match[1], tenantId: auth.tenantId, authMethod: auth.authMethod,
    keyHashPrefix: auth.keyHashPrefix, responseStatus: 204,
  }) ?? Promise.resolve());
  return new Response(null, { status: 204 });
}
