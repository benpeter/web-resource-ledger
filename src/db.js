/*
 * db.js -- D1 (SQLite) data access layer for all WRL metadata operations
 *
 * Replaces the KV-based metadata layer (kv.js) for captures, tenants, API keys,
 * and signing keys. Rate limit counters remain in kv.js using env.KV.
 *
 * Schema (tables defined in migrations/):
 *   tenants         -- tenant records with optional config JSON
 *   captures        -- capture lifecycle with JSON artifact columns
 *   api_keys        -- hashed API key records with scopes JSON
 *   signing_keys    -- archived Ed25519 public keys (private keys live in Wrangler secrets)
 *   usage_counters  -- per-tenant monthly billing counters (capture count, storage bytes, API calls)
 *   webhooks        -- outbound webhook registrations per tenant
 *   cases, case_items, case_records -- named groups of a tenant's captures and
 *                    file records with notes
 *
 * All DB access is centralised here. No raw env.DB.prepare() calls should
 * exist outside this module.
 *
 * Record shapes returned by getCapture / listCaptures:
 *   { captureId, status, url, ip, tenantId, createdAt, completedAt,
 *     artifacts, wacz, renderQuality, render, captureSettings,
 *     failedAt, error, retryable }
 *
 * Tests: test/db.test.js
 */ // tva

import { hostOf } from './host.js';
import { addressParts, searchCondition } from './search.js';
import { titleSql } from './page-title.js';
import { windowSql, showsPageSql } from './page-version.js';
/** Regex for valid tenant IDs -- single source of truth, also exported from kv.js */
export const TENANT_ID_RE = /^[a-z0-9_-]{1,64}$/;

/** Allowed tier values. Application-layer validation (D1 ALTER TABLE has no CHECK support). */
export const VALID_TIERS = ['free', 'pro'];

/** Allowed billing status values. Application-layer validation (D1 ALTER TABLE has no CHECK support). */
export const VALID_BILLING_STATUSES = ['active', 'grace_period', 'blocked'];

/** Regex for valid webhook IDs: whk_ + 32 lowercase hex chars (total 36 chars) */
export const WEBHOOK_ID_RE = /^whk_[a-f0-9]{32}$/;

/** Regex for valid schedule IDs: sch_ + 32 lowercase hex chars (total 36 chars) */
export const SCHEDULE_ID_RE = /^sch_[a-f0-9]{32}$/;

/** Regex for valid case IDs: case_ + 32 lowercase hex chars (total 37 chars) */
export const CASE_ID_RE = /^case_[a-f0-9]{32}$/;

const SHA256HEX_RE = /^[a-f0-9]{64}$/;

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Transform a D1 captures row into the canonical camelCase shape used
 * throughout the application. Handles null JSON columns safely.
 *
 * @param {object} row
 * @returns {object}
 */
function rowToCapture(row) {
  return {
    captureId: row.id,
    // Quarantined captures remain status='complete' in the DB; map to 'quarantined' in responses.
    status: row.quarantined ? 'quarantined' : row.status,
    url: row.url,
    ip: row.ip,
    tenantId: row.tenant_id,
    scheduleId: row.schedule_id ?? null,
    crawlId: row.crawl_id ?? null,
    // 'publish' or 'check' for captures a site started (phase 0224)
    source: row.source ?? null,
    createdAt: row.created_at,
    completedAt: row.completed_at ?? null,
    artifacts: row.artifacts ? JSON.parse(row.artifacts) : null,
    wacz: row.wacz ? JSON.parse(row.wacz) : null,
    renderQuality: row.render_quality ?? null,
    render: row.render ? JSON.parse(row.render) : null,
    captureSettings: row.capture_settings ? JSON.parse(row.capture_settings) : null,
    failedAt: row.failed_at ?? null,
    // A pending capture may hold the reason of a failed attempt that is being
    // retried; users only see a reason once the capture has failed for good.
    error: row.status === 'failed' ? (row.error ?? null) : null,
    retryable: row.retryable != null ? Boolean(row.retryable) : false,
    quarantined: Boolean(row.quarantined),
    quarantineReason: row.quarantine_reason ?? null,
    quarantinedAt: row.quarantined_at ?? null,
    lastThreatCheckAt: row.last_threat_check_at ?? null,
    threatCheck: row.threat_check ?? null,
    changeSummary: row.change_summary ? JSON.parse(row.change_summary) : null,
  };
}

// ---------------------------------------------------------------------------
// Capture operations
// ---------------------------------------------------------------------------

/**
 * Insert a new pending capture record and ensure the tenant row exists.
 * Both statements run atomically via db.batch().
 *
 * @param {D1Database} db
 * @param {string} captureId
 * @param {string} url
 * @param {string} ip
 * @param {string} tenantId
 * @param {string|null} [scheduleId]  Optional originating schedule ID
 * @param {string|null} [source]  'publish' or 'check' for captures a site started (phase 0224)
 * @param {string|null} [caseId]  Case the capture goes into; ignored when the
 *   tenant has no such case (any more)
 * @param {{ width: number, height: number }|null} [viewport]  When the call names
 *   one, so that findRecentCapture knows it before the capture is complete
 */
export async function createCapture(db, captureId, url, ip, tenantId, scheduleId = null, source = null, caseId = null, viewport = null) {
  const createdAt = new Date().toISOString();
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
    db.prepare(
      'INSERT INTO captures (id, tenant_id, url, host, ip, status, created_at, schedule_id, source, capture_settings) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).bind(captureId, tenantId, url, hostOf(url), ip, 'pending', createdAt, scheduleId, source, viewport ? JSON.stringify({ viewport }) : null),
    ...(caseId ? addCaseItemStatements(db, tenantId, caseId, [captureId], createdAt) : []),
  ]);
}

/**
 * Statement that copies a capture's status onto its schedule's
 * last_capture_status, but only while that capture is still the schedule's
 * last one. A no-op for captures without a schedule. Phase 0132: the column
 * was set to 'pending' at dispatch and never updated, so the dashboard could
 * not show a failed run.
 *
 * @param {D1Database} db
 * @param {string} captureId
 * @returns {D1PreparedStatement}
 */
function syncScheduleStatusStatement(db, captureId) {
  return db.prepare(
    `UPDATE schedules
     SET last_capture_status = (SELECT status FROM captures WHERE id = ?1)
     WHERE id = (SELECT schedule_id FROM captures WHERE id = ?1)
       AND last_capture_id = ?1`,
  ).bind(captureId);
}

/**
 * Update a capture to complete status.
 * Returns early (no-op) if the capture does not exist.
 *
 * @param {D1Database} db
 * @param {string} captureId
 * @param {{ screenshot: string, screenshotBefore?: string, html: string, headers: string }} artifacts
 * @param {{ key: string, bundleHash: string, size: number } | null} [wacz=null]
 * @param {string | null} [renderQuality=null]
 * @param {object | null} [render=null]
 * @param {object | null} [captureSettings=null]
 */
export async function completeCapture(db, captureId, artifacts, wacz = null, renderQuality = null, render = null, captureSettings = null) {
  const [result] = await db.batch([db.prepare(
    `UPDATE captures
     SET status = 'complete',
         error = NULL,
         completed_at = ?,
         artifacts = ?,
         wacz = ?,
         render_quality = ?,
         render = ?,
         capture_settings = ?
     WHERE id = ?`,
  ).bind(
    new Date().toISOString(),
    artifacts ? JSON.stringify(artifacts) : null,
    wacz ? JSON.stringify(wacz) : null,
    renderQuality,
    render ? JSON.stringify(render) : null,
    captureSettings ? JSON.stringify(captureSettings) : null,
    captureId,
  ), syncScheduleStatusStatement(db, captureId)]);

  if (result.meta.changes === 0) return; // Capture not found -- nothing to update
}

/** The reason of a capture that the queue did not take. */
export const NOT_STARTED = 'WRL could not start this capture, because of a fault at WRL';

/**
 * Update a capture to failed status.
 * Returns early (no-op) if the capture does not exist.
 *
 * @param {D1Database} db
 * @param {string} captureId
 * @param {string} error Human-readable error message
 * @param {boolean} [retryable=false]
 */
export async function failCapture(db, captureId, error, retryable = false) {
  const [result] = await db.batch([db.prepare(
    `UPDATE captures
     SET status = 'failed',
         failed_at = ?,
         error = ?,
         retryable = ?
     WHERE id = ?`,
  ).bind(
    new Date().toISOString(),
    error,
    retryable ? 1 : 0,
    captureId,
  ), syncScheduleStatusStatement(db, captureId)]);

  if (result.meta.changes === 0) return; // Capture not found -- nothing to update
}

/**
 * Store the reason a capture attempt failed while the capture is retried. The
 * capture stays pending; failCaptureAfterRetries uses the reason if every
 * attempt fails.
 *
 * @param {D1Database} db
 * @param {string} captureId
 * @param {string} message User-facing reason (from categorizeError)
 */
export async function recordAttemptError(db, captureId, message) {
  await db.prepare(
    `UPDATE captures SET error = ? WHERE id = ? AND status = 'pending'`,
  ).bind(message, captureId).run();
}

/**
 * Mark a capture failed after its last attempt, naming the reason of the last
 * failed attempt when one was recorded.
 *
 * @param {D1Database} db
 * @param {string} captureId
 * @param {number} attempts How many times WRL tried
 */
export async function failCaptureAfterRetries(db, captureId, attempts) {
  await db.batch([db.prepare(
    `UPDATE captures
     SET status = 'failed',
         failed_at = ?,
         error = CASE
           WHEN error IS NOT NULL AND error <> '' THEN rtrim(error, '.') || '. WRL tried ' || ? || ' times.'
           ELSE 'The capture failed ' || ? || ' times without a recorded reason.'
         END,
         retryable = 0
     WHERE id = ?`,
  ).bind(new Date().toISOString(), String(attempts), String(attempts), captureId), // String: D1 binds numbers as REAL ("4.0")
  syncScheduleStatusStatement(db, captureId)]);
}

/**
 * Mark captures still pending before `before` as failed, keeping the reason of
 * the last failed attempt when one was recorded (phase 0139). Retries finish
 * within an hour, so such a capture lost its queue message and nothing else
 * would ever finish it.
 *
 * @param {D1Database} db
 * @param {string} before   ISO timestamp; captures created earlier are failed
 * @param {string} failedAt ISO timestamp written to failed_at
 * @returns {Promise<string[]>} IDs of the captures it failed
 */
export async function failStalePendingCaptures(db, before, failedAt) {
  const { results } = await db.prepare(
    `UPDATE captures
     SET status = 'failed',
         failed_at = ?,
         error = CASE
           WHEN error IS NOT NULL AND error <> '' THEN rtrim(error, '.') || '. WRL then lost track of the capture.'
           ELSE 'WRL lost track of this capture before it finished.'
         END,
         retryable = 1
     WHERE status = 'pending' AND created_at < ?
     RETURNING id`,
  ).bind(failedAt, before).all();
  const ids = results.map((r) => r.id);
  if (ids.length > 0) await db.batch(ids.map((id) => syncScheduleStatusStatement(db, id)));
  return ids;
}

/**
 * Read a single capture record by ID.
 *
 * @param {D1Database} db
 * @param {string} captureId
 * @returns {Promise<object|null>}
 */
export async function getCapture(db, captureId) {
  const row = await db.prepare('SELECT * FROM captures WHERE id = ?').bind(captureId).first();
  if (!row) return null;
  return rowToCapture(row);
}

/**
 * What stays of a capture that its owner deleted (phase 0355), or null.
 *
 * @param {D1Database} db
 * @param {string} captureId
 * @returns {Promise<{ tenantId: string, kept: { id: string, completedAt: string|null, deletedAt: string,
 *                     bundleHash: string|null, waczSha256: string|null } }|null>}
 */
export async function getDeletedCapture(db, captureId) {
  const row = await db.prepare('SELECT * FROM deleted_captures WHERE id = ?').bind(captureId).first();
  if (!row) return null;
  return {
    tenantId: row.tenant_id,
    kept: { id: row.id, completedAt: row.completed_at, deletedAt: row.deleted_at, bundleHash: row.bundle_hash, waczSha256: row.wacz_sha256 },
  };
}

/**
 * The latest capture of a page since a time that can stand in for a new one
 * (phase 0339): it still runs, or it shows the whole page and the site answered
 * without an error.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} url  as checkUrlForm gives it
 * @param {{ since: string, viewport: { width: number, height: number }, qualified: boolean }} wanted
 *   qualified: only with a qualified timestamp
 * @returns {Promise<object|null>}
 */
export async function findRecentCapture(db, tenantId, url, { since, viewport, qualified }) {
  const row = await db.prepare(
    `SELECT * FROM captures
     WHERE tenant_id = ? AND host = ? AND url = ? AND created_at >= ? AND quarantined = 0
       AND (status = 'pending' OR (status = 'complete' AND render_quality = 'full'
         AND COALESCE(json_extract(render, '$.httpStatus'), 200) < 400))
       AND COALESCE(json_extract(capture_settings, '$.viewport.width'), 1280) = ?
       AND COALESCE(json_extract(capture_settings, '$.viewport.height'), 720) = ?
       ${qualified ? "AND json_extract(wacz, '$.qualifiedTimestampStatus') = 'present'" : ''}
     ORDER BY created_at DESC LIMIT 1`,
  ).bind(tenantId, hostOf(url), url, since, viewport.width, viewport.height).first();
  return row ? rowToCapture(row) : null;
}

/**
 * List captures for a tenant with optional filtering, sorting, and offset pagination.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {{
 *   offset?: number,
 *   limit?: number,
 *   status?: string,
 *   url?: string,
 *   url_contains?: string,
 *   q?: string,
 *   created_after?: string,
 *   created_before?: string,
 *   sort?: string,
 *   schedule_id?: string,
 *   crawl_id?: string,
 *   changed?: boolean,
 *   host?: string
 * }} [opts]
 * @returns {Promise<{ data: object[], pagination: { total: number, offset: number, limit: number, hasMore: boolean } }>}
 */
export async function listCaptures(db, tenantId, {
  offset = 0,
  limit = 20,
  status,
  url,
  url_contains,
  q,
  created_after,
  created_before,
  sort = '-created_at',
  schedule_id,
  crawl_id,
  changed = false,
  host,
} = {}) {
  const conditions = ['tenant_id = ?'];
  const params = [tenantId];

  if (status) {
    if (status === 'quarantined') {
      // 'quarantined' is a virtual status: DB stores status='complete' + quarantined=1.
      conditions.push('status = ?');
      params.push('complete');
      conditions.push('quarantined = 1');
    } else if (status === 'complete') {
      // Exclude quarantined captures from the normal 'complete' bucket.
      conditions.push('status = ?');
      params.push('complete');
      conditions.push('quarantined = 0');
    } else {
      conditions.push('status = ?');
      params.push(status);
    }
  }

  if (url) {
    // Not LIKE: D1 takes at most 50 bytes in a pattern. The subquery is there for
    // the same reason as in url_contains.
    conditions.push('rowid IN (SELECT rowid FROM captures WHERE tenant_id = ? AND instr(lower(url), lower(?)) = 1)');
    params.push(tenantId, url);
  }

  if (url_contains) {
    // The subquery needs only idx_captures_tenant_host_url. Reading the rows of an
    // account with 100,000 captures instead takes several times as long.
    const parts = addressParts(url_contains);
    const matches = parts.map(() => "instr(lower(substr(url, instr(url, '://') + 3)), ?) > 0").join(' OR ');
    conditions.push(`rowid IN (SELECT rowid FROM captures WHERE tenant_id = ? AND (${matches}))`);
    params.push(tenantId, ...parts);
  }

  if (q) {
    const search = searchCondition(tenantId, q);
    conditions.push(search.sql);
    params.push(...search.params);
  }

  if (created_after) {
    conditions.push('created_at >= ?');
    params.push(created_after);
  }

  if (created_before) {
    conditions.push('created_at < ?');
    params.push(created_before);
  }

  if (schedule_id) {
    conditions.push('schedule_id = ?');
    params.push(schedule_id);
  }

  if (crawl_id) {
    conditions.push('crawl_id = ?');
    params.push(crawl_id);
  }

  if (changed) {
    conditions.push('text_changed = 1');
  }

  if (host) {
    conditions.push('host = ?');
    params.push(host);
  }

  const where = 'WHERE ' + conditions.join(' AND ');
  if (sort && sort !== 'created_at' && sort !== '-created_at') {
    throw new Error(`Invalid sort value: ${sort}`);
  }
  const order = sort === 'created_at' ? 'ORDER BY created_at ASC' : 'ORDER BY created_at DESC';

  const dataQuery = db.prepare(
    `SELECT * FROM captures ${where} ${order} LIMIT ? OFFSET ?`,
  ).bind(...params, limit, offset);

  const countQuery = db.prepare(
    `SELECT COUNT(*) AS total FROM captures ${where}`,
  ).bind(...params);

  const [dataResult, countResult] = await db.batch([dataQuery, countQuery]);

  const data = (dataResult.results ?? []).map(rowToCapture);
  const total = countResult.results[0]?.total ?? 0;
  const hasMore = offset + data.length < total;

  return {
    data,
    pagination: { total, offset, limit, hasMore },
  };
}

// ---------------------------------------------------------------------------
// Cases (phase 0299): named groups of a tenant's captures. Every function here
// takes the tenant, and none finds or changes a row of another one.
// ---------------------------------------------------------------------------

const CASE_COUNTS = `
  COUNT(cap.id) AS captures,
  COALESCE(SUM(cap.status = 'complete' AND cap.quarantined = 0), 0) AS complete,
  COALESCE(SUM(cap.status = 'pending'), 0) AS pending,
  COALESCE(SUM(cap.status = 'failed'), 0) AS failed,
  COALESCE(SUM(cap.quarantined = 1), 0) AS quarantined,
  (SELECT COUNT(*) FROM case_records x JOIN file_records r ON r.id = x.record_id AND r.tenant_id = c.tenant_id
   WHERE x.case_id = c.id) AS file_records`;

function rowToCase(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    counts: {
      captures: row.captures, complete: row.complete, pending: row.pending, failed: row.failed, quarantined: row.quarantined,
      fileRecords: row.file_records,
    },
    // The token opens the case to anyone. It goes to the owner only, and never into a log.
    share: row.share_token ? { token: row.share_token, notes: row.share_notes === 1, sharedAt: row.shared_at } : null,
  };
}

/** Most captures a case can hold. */
export const MAX_CASE_CAPTURES = 500;

/**
 * Statements that put captures into a case, in the order of the list. Captures
 * and cases of another tenant and captures the case holds already are skipped.
 * The list must not name a capture twice. Both belong in one db.batch.
 */
function addCaseItemStatements(db, tenantId, caseId, captureIds, now) {
  return [
    db.prepare(
      `INSERT INTO case_items (case_id, capture_id, item_no, added_at)
       SELECT c.id, cap.id, c.next_item_no + ROW_NUMBER() OVER (ORDER BY j.key) - 1, ?3
       FROM json_each(?2) j
       JOIN cases c ON c.id = ?1 AND c.tenant_id = ?4
       JOIN captures cap ON cap.id = j.value AND cap.tenant_id = c.tenant_id
       WHERE NOT EXISTS (SELECT 1 FROM case_items x WHERE x.case_id = c.id AND x.capture_id = cap.id)`,
    ).bind(caseId, JSON.stringify(captureIds), now, tenantId),
    db.prepare(
      `UPDATE cases SET updated_at = ?3,
         next_item_no = MAX(next_item_no, (SELECT COALESCE(MAX(item_no), 0) + 1 FROM case_items WHERE case_id = ?1))
       WHERE id = ?1 AND tenant_id = ?2`,
    ).bind(caseId, tenantId, now),
  ];
}

/**
 * The same for one capture, if the case has room. For captures that arrive one by
 * one: other captures can fill the case after the size of a crawl was checked.
 */
export function addCaseItemIfRoomStatements(db, tenantId, caseId, captureId, now) {
  return [
    db.prepare(
      `INSERT INTO case_items (case_id, capture_id, item_no, added_at)
       SELECT c.id, cap.id, c.next_item_no, ?3
       FROM cases c JOIN captures cap ON cap.id = ?2 AND cap.tenant_id = c.tenant_id
       WHERE c.id = ?1 AND c.tenant_id = ?4
         AND NOT EXISTS (SELECT 1 FROM case_items x WHERE x.case_id = c.id AND x.capture_id = cap.id)
         AND (SELECT COUNT(*) FROM case_items n WHERE n.case_id = c.id) + (SELECT COUNT(*) FROM case_records n WHERE n.case_id = c.id) < ${MAX_CASE_CAPTURES}`,
    ).bind(caseId, captureId, now, tenantId),
    db.prepare(
      `UPDATE cases SET updated_at = ?1, next_item_no = next_item_no + 1
       WHERE id = ?2 AND EXISTS (SELECT 1 FROM case_items i WHERE i.case_id = cases.id AND i.item_no = cases.next_item_no)`,
    ).bind(now, caseId),
  ];
}

/** Marks a case as changed when it holds the capture. Goes before the change, which may take the capture out. */
function touchCaseStatement(db, tenantId, caseId, captureId) {
  return db.prepare(
    `UPDATE cases SET updated_at = ?1 WHERE id = ?2 AND tenant_id = ?3
       AND EXISTS (SELECT 1 FROM case_items WHERE case_id = ?2 AND capture_id = ?4)`,
  ).bind(new Date().toISOString(), caseId, tenantId, captureId);
}

/**
 * Insert a case and ensure the tenant row exists: a case can be the first thing
 * an account makes.
 *
 * @param {D1Database} db
 * @param {{ id: string, tenantId: string, name: string, description: string }} record
 */
export async function createCase(db, { id, tenantId, name, description }) {
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
    db.prepare('INSERT INTO cases (id, tenant_id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, tenantId, name, description, now, now),
  ]);
}

/**
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<number>}
 */
export async function countCases(db, tenantId) {
  return db.prepare('SELECT COUNT(*) AS n FROM cases WHERE tenant_id = ?').bind(tenantId).first('n');
}

/**
 * The tenant's cases with their counts, the one changed last first.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {{ caseId?: string, captureId?: string }} [only]  One case, or the cases that hold a capture
 * @returns {Promise<object[]>}
 */
export async function listCases(db, tenantId, { caseId, captureId } = {}) {
  const { results } = await db.prepare(
    `SELECT c.*, ${CASE_COUNTS}
     FROM cases c
     LEFT JOIN case_items i ON i.case_id = c.id
     LEFT JOIN captures cap ON cap.id = i.capture_id
     WHERE c.tenant_id = ?
       ${caseId ? 'AND c.id = ?' : ''}
       ${captureId ? 'AND EXISTS (SELECT 1 FROM case_items x WHERE x.case_id = c.id AND x.capture_id = ?)' : ''}
     GROUP BY c.id ORDER BY c.updated_at DESC, c.id`,
  ).bind(tenantId, ...(caseId ? [caseId] : []), ...(captureId ? [captureId] : [])).all();
  return results.map(rowToCase);
}

/** One case with its counts, or null for an unknown one and another tenant's. */
export async function getCase(db, tenantId, caseId) {
  const [record] = await listCases(db, tenantId, { caseId });
  return record ?? null;
}

/**
 * The captures of a case by item number, each a capture record (rowToCapture)
 * with itemNo, note and addedAt.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} caseId
 * @param {string} [captureId]  Only this one
 * @returns {Promise<object[]>}
 */
export async function listCaseItems(db, tenantId, caseId, captureId) {
  const { results } = await db.prepare(
    `SELECT i.item_no, i.note, i.added_at, cap.id, cap.tenant_id, cap.url, cap.status, cap.created_at, cap.completed_at,
            cap.failed_at, cap.error, cap.retryable, cap.render_quality, cap.render, cap.wacz, cap.artifacts, cap.capture_settings,
            cap.quarantined, cap.quarantined_at
     FROM case_items i
     JOIN cases c ON c.id = i.case_id AND c.tenant_id = ?
     JOIN captures cap ON cap.id = i.capture_id
     WHERE i.case_id = ? ${captureId ? 'AND i.capture_id = ?' : ''}
     ORDER BY i.item_no`,
  ).bind(tenantId, caseId, ...(captureId ? [captureId] : [])).all();
  return results.map((row) => ({ ...rowToCapture(row), itemNo: row.item_no, note: row.note, addedAt: row.added_at }));
}

/**
 * Change a case's name and/or description.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} caseId
 * @param {{ name?: string, description?: string }} fields
 * @returns {Promise<boolean>} false when the tenant has no such case
 */
export async function updateCase(db, tenantId, caseId, { name, description }) {
  const { meta } = await db.prepare(
    'UPDATE cases SET name = COALESCE(?, name), description = COALESCE(?, description), updated_at = ? WHERE id = ? AND tenant_id = ?',
  ).bind(name ?? null, description ?? null, new Date().toISOString(), caseId, tenantId).run();
  return meta.changes > 0;
}

/**
 * Turn on the link of a case. A case that has one keeps it, and only the choice
 * about the notes changes.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} caseId
 * @param {{ token: string, notes: boolean }} share  The token for a case without a link
 * @returns {Promise<boolean>} false when the tenant has no such case
 */
export async function shareCase(db, tenantId, caseId, { token, notes }) {
  const { meta } = await db.prepare(
    `UPDATE cases SET share_token = COALESCE(share_token, ?), shared_at = COALESCE(shared_at, ?), share_notes = ?
     WHERE id = ? AND tenant_id = ?`,
  ).bind(token, new Date().toISOString(), notes ? 1 : 0, caseId, tenantId).run();
  return meta.changes > 0;
}

/**
 * Turn off the link of a case. Its token is gone and works never again.
 *
 * @returns {Promise<boolean>} false when the tenant has no such case
 */
export async function unshareCase(db, tenantId, caseId) {
  const { meta } = await db.prepare(
    'UPDATE cases SET share_token = NULL, shared_at = NULL, share_notes = 0 WHERE id = ? AND tenant_id = ?',
  ).bind(caseId, tenantId).run();
  return meta.changes > 0;
}

/**
 * The case a link opens.
 *
 * @param {D1Database} db
 * @param {string} token
 * @returns {Promise<{ caseId: string, tenantId: string } | null>}
 */
export async function findSharedCase(db, token) {
  const row = await db.prepare('SELECT id, tenant_id FROM cases WHERE share_token = ?').bind(token).first();
  return row ? { caseId: row.id, tenantId: row.tenant_id } : null;
}

/**
 * Delete a case with its items and notes. The captures stay.
 *
 * @returns {Promise<boolean>} false when the tenant has no such case
 */
export async function deleteCase(db, tenantId, caseId) {
  const { meta } = await db.prepare('DELETE FROM cases WHERE id = ? AND tenant_id = ?').bind(caseId, tenantId).run();
  return meta.changes > 0;
}

/**
 * Which of the given captures are the tenant's, in the order of the list, and
 * which of those the case holds already.
 *
 * @returns {Promise<Array<{ id: string, inCase: boolean }>>}
 */
export async function findCapturesForCase(db, tenantId, caseId, captureIds) {
  const { results } = await db.prepare(
    `SELECT cap.id, EXISTS (SELECT 1 FROM case_items x WHERE x.case_id = ?1 AND x.capture_id = cap.id) AS in_case
     FROM json_each(?2) j JOIN captures cap ON cap.id = j.value AND cap.tenant_id = ?3
     ORDER BY j.key`,
  ).bind(caseId, JSON.stringify(captureIds), tenantId).all();
  return results.map((row) => ({ id: row.id, inCase: row.in_case === 1 }));
}

/**
 * What puts captures into a case: the schedules that watch pages for it, and the
 * crawls that are running.
 *
 * @returns {Promise<{ schedules: { id: string, name: string, cron: string, paused: boolean }[],
 *   crawls: { id: string, name: string|null, pagesLeft: number }[] }>}
 */
export async function listCaseSources(db, tenantId, caseId) {
  const [schedules, crawls] = await db.batch([
    db.prepare('SELECT id, name, cron, paused FROM schedules WHERE case_id = ? AND tenant_id = ? ORDER BY created_at, id').bind(caseId, tenantId),
    db.prepare(
      `SELECT id, name, (SELECT COUNT(*) FROM crawl_pages p WHERE p.crawl_id = crawls.id AND p.state IN ('queued', 'capturing')) AS pages_left
       FROM crawls WHERE case_id = ? AND tenant_id = ? AND schedule_id IS NULL AND finished_at IS NULL ORDER BY created_at, id`,
    ).bind(caseId, tenantId),
  ]);
  return {
    schedules: schedules.results.map((row) => ({ ...row, paused: row.paused === 1 })),
    crawls: crawls.results.map((row) => ({ id: row.id, name: row.name, pagesLeft: row.pages_left })),
  };
}

/**
 * The case that a capture of a schedule may go into, or null when it has none or
 * the capture doesn't show the page. newestId: the newest capture in the case that can
 * be compared with it (src/page-version.js).
 *
 * @returns {Promise<{ tenantId: string, caseId: string, items: number, newestId: string|null } | null>}
 */
export async function findWatchedCase(db, captureId) {
  const row = await db.prepare(
    `SELECT cap.tenant_id, r.case_id,
            (SELECT COUNT(*) FROM case_items WHERE case_id = r.case_id) + (SELECT COUNT(*) FROM case_records WHERE case_id = r.case_id) AS items,
            (SELECT old.id FROM case_items i JOIN captures old ON old.id = i.capture_id
             WHERE i.case_id = r.case_id AND old.url = cap.url AND ${showsPageSql('old')} AND ${windowSql('old')} = ${windowSql('cap')}
             ORDER BY old.created_at DESC, i.item_no DESC LIMIT 1) AS newest_id
     FROM captures cap JOIN crawls r ON r.id = cap.crawl_id
     WHERE cap.id = ? AND ${showsPageSql('cap')} AND r.schedule_id IS NOT NULL AND r.case_id IS NOT NULL`,
  ).bind(captureId).first();
  return row && { tenantId: row.tenant_id, caseId: row.case_id, items: row.items, newestId: row.newest_id };
}

/** Puts one capture into a case that has room. @returns {Promise<boolean>} false when it was full or had it */
export async function addCaseItemIfRoom(db, tenantId, caseId, captureId) {
  const [added] = await db.batch(addCaseItemIfRoomStatements(db, tenantId, caseId, captureId, new Date().toISOString()));
  return added.meta.changes > 0;
}

/**
 * The tenant's captures of a time span, a website or both, oldest first, for
 * adding them to a case. The bounds work as in listCaptures.
 *
 * @param {{ createdAfter?: string, createdBefore?: string, host?: string }} span
 * @param {number} limit  Most IDs to read; newCount counts all
 * @returns {Promise<{ newIds: string[], newCount: number, inCaseCount: number }>}
 */
export async function findCapturesBySpan(db, tenantId, caseId, { createdAfter, createdBefore, host }, limit) {
  const where = `cap.tenant_id = ? ${createdAfter ? 'AND cap.created_at >= ?' : ''}
    ${createdBefore ? 'AND cap.created_at < ?' : ''} ${host ? 'AND cap.host = ?' : ''}`;
  const params = [tenantId, createdAfter, createdBefore, host].filter(Boolean);
  const inCase = 'EXISTS (SELECT 1 FROM case_items x WHERE x.case_id = ? AND x.capture_id = cap.id)';
  const [counts, ids] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(${inCase}), 0) AS in_case FROM captures cap WHERE ${where}`).bind(caseId, ...params),
    db.prepare(`SELECT cap.id FROM captures cap WHERE ${where} AND NOT ${inCase} ORDER BY cap.created_at, cap.id LIMIT ?`)
      .bind(...params, caseId, limit),
  ]);
  const { total, in_case: inCaseCount } = counts.results[0];
  return { newIds: ids.results.map((row) => row.id), newCount: total - inCaseCount, inCaseCount };
}

/**
 * Put captures into a case (see addCaseItemStatements) and, with one capture
 * and a note, set its note.
 *
 * @returns {Promise<number>} Captures added
 */
export async function addCaseItems(db, tenantId, caseId, captureIds, note) {
  const now = new Date().toISOString();
  const [added] = await db.batch([
    ...addCaseItemStatements(db, tenantId, caseId, captureIds, now),
    ...(note === undefined ? [] : [setNoteStatement(db, tenantId, caseId, captureIds[0], note)]),
  ]);
  return added.meta.changes;
}

function setNoteStatement(db, tenantId, caseId, captureId, note) {
  return db.prepare(
    `UPDATE case_items SET note = ?1 WHERE case_id = ?2 AND capture_id = ?3
       AND EXISTS (SELECT 1 FROM cases WHERE id = ?2 AND tenant_id = ?4)`,
  ).bind(note, caseId, captureId, tenantId);
}

/** @returns {Promise<boolean>} false when the capture is not in the case */
export async function setCaseItemNote(db, tenantId, caseId, captureId, note) {
  const [, changed] = await db.batch([
    touchCaseStatement(db, tenantId, caseId, captureId),
    setNoteStatement(db, tenantId, caseId, captureId, note),
  ]);
  return changed.meta.changes > 0;
}

/** Take a capture out of a case. @returns {Promise<boolean>} false when it is not in the case */
export async function removeCaseItem(db, tenantId, caseId, captureId) {
  const [, removed] = await db.batch([
    touchCaseStatement(db, tenantId, caseId, captureId),
    db.prepare(
      `DELETE FROM case_items WHERE case_id = ?1 AND capture_id = ?2
         AND EXISTS (SELECT 1 FROM cases WHERE id = ?1 AND tenant_id = ?3)`,
    ).bind(caseId, captureId, tenantId),
  ]);
  return removed.meta.changes > 0;
}

// ---------------------------------------------------------------------------
// File records in cases (phase 0333): the same for the files the account has
// itself. Items of both tables get their numbers from cases.next_item_no.
// ---------------------------------------------------------------------------

/**
 * Statements that put file records into a case, in the order of the list, as
 * addCaseItemStatements does for captures: the tenant of the case and of the
 * record comes from the rows, and a record the case holds already is skipped.
 */
function addCaseRecordStatements(db, tenantId, caseId, recordIds, now) {
  return [
    db.prepare(
      `INSERT INTO case_records (case_id, record_id, item_no, added_at)
       SELECT c.id, r.id, c.next_item_no + ROW_NUMBER() OVER (ORDER BY j.key) - 1, ?3
       FROM json_each(?2) j
       JOIN cases c ON c.id = ?1 AND c.tenant_id = ?4
       JOIN file_records r ON r.id = j.value AND r.tenant_id = c.tenant_id
       WHERE NOT EXISTS (SELECT 1 FROM case_records x WHERE x.case_id = c.id AND x.record_id = r.id)`,
    ).bind(caseId, JSON.stringify(recordIds), now, tenantId),
    db.prepare(
      `UPDATE cases SET updated_at = ?3,
         next_item_no = MAX(next_item_no, (SELECT COALESCE(MAX(item_no), 0) + 1 FROM case_records WHERE case_id = ?1))
       WHERE id = ?1 AND tenant_id = ?2`,
    ).bind(caseId, tenantId, now),
  ];
}

/** Marks a case as changed when it holds the record. Goes before the change, as touchCaseStatement. */
function touchCaseOfRecordStatement(db, tenantId, caseId, recordId) {
  return db.prepare(
    `UPDATE cases SET updated_at = ?1 WHERE id = ?2 AND tenant_id = ?3
       AND EXISTS (SELECT 1 FROM case_records WHERE case_id = ?2 AND record_id = ?4)`,
  ).bind(new Date().toISOString(), caseId, tenantId, recordId);
}

/**
 * Which of the given file records are the tenant's, in the order of the list,
 * and which of those the case holds already.
 *
 * @returns {Promise<Array<{ id: string, inCase: boolean }>>}
 */
export async function findRecordsForCase(db, tenantId, caseId, recordIds) {
  const { results } = await db.prepare(
    `SELECT r.id, EXISTS (SELECT 1 FROM case_records x WHERE x.case_id = ?1 AND x.record_id = r.id) AS in_case
     FROM json_each(?2) j JOIN file_records r ON r.id = j.value AND r.tenant_id = ?3
     ORDER BY j.key`,
  ).bind(caseId, JSON.stringify(recordIds), tenantId).all();
  return results.map((row) => ({ id: row.id, inCase: row.in_case === 1 }));
}

/**
 * Put file records into a case and, with one record and a note, set its note.
 *
 * @returns {Promise<number>} Records added
 */
export async function addCaseRecords(db, tenantId, caseId, recordIds, note) {
  const [added] = await db.batch([
    ...addCaseRecordStatements(db, tenantId, caseId, recordIds, new Date().toISOString()),
    ...(note === undefined ? [] : [setRecordNoteStatement(db, tenantId, caseId, recordIds[0], note)]),
  ]);
  return added.meta.changes;
}

function setRecordNoteStatement(db, tenantId, caseId, recordId, note) {
  return db.prepare(
    `UPDATE case_records SET note = ?1 WHERE case_id = ?2 AND record_id = ?3
       AND EXISTS (SELECT 1 FROM cases WHERE id = ?2 AND tenant_id = ?4)`,
  ).bind(note, caseId, recordId, tenantId);
}

/** @returns {Promise<boolean>} false when the record is not in the case */
export async function setCaseRecordNote(db, tenantId, caseId, recordId, note) {
  const [, changed] = await db.batch([
    touchCaseOfRecordStatement(db, tenantId, caseId, recordId),
    setRecordNoteStatement(db, tenantId, caseId, recordId, note),
  ]);
  return changed.meta.changes > 0;
}

/** Take a file record out of a case. @returns {Promise<boolean>} false when it is not in the case */
export async function removeCaseRecord(db, tenantId, caseId, recordId) {
  const [, removed] = await db.batch([
    touchCaseOfRecordStatement(db, tenantId, caseId, recordId),
    db.prepare(
      `DELETE FROM case_records WHERE case_id = ?1 AND record_id = ?2
         AND EXISTS (SELECT 1 FROM cases WHERE id = ?1 AND tenant_id = ?3)`,
    ).bind(caseId, recordId, tenantId),
  ]);
  return removed.meta.changes > 0;
}

/**
 * The file records of a case by item number, as rows of file_records with
 * item_no, case_note and added_at. In place of the signature there is only its
 * size in bytes: a case can hold hundreds of them.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} caseId
 * @param {string} [recordId]  Only this one
 * @returns {Promise<object[]>}
 */
export async function listCaseRecordRows(db, tenantId, caseId, recordId) {
  const { results } = await db.prepare(
    `SELECT i.item_no, i.note AS case_note, i.added_at, r.id, r.created_at, r.tool, r.bundle_hash, r.key_id,
            r.timestamp_status, r.qualified_timestamp_status, r.datapackage, LENGTH(CAST(r.digest AS BLOB)) AS digest_bytes
     FROM case_records i
     JOIN cases c ON c.id = i.case_id AND c.tenant_id = ?
     JOIN file_records r ON r.id = i.record_id AND r.tenant_id = c.tenant_id
     WHERE i.case_id = ? ${recordId ? 'AND i.record_id = ?' : ''}
     ORDER BY i.item_no`,
  ).bind(tenantId, caseId, ...(recordId ? [recordId] : [])).all();
  return results;
}

// ---------------------------------------------------------------------------
// Tenant configuration
// ---------------------------------------------------------------------------

/**
 * Read tenant configuration. Returns null if no config exists or tenant has no config set.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<object|null>}
 */
export async function getTenantConfig(db, tenantId) {
  if (!TENANT_ID_RE.test(tenantId)) {
    throw new Error(`Invalid tenantId: ${tenantId}`);
  }
  const row = await db.prepare('SELECT config FROM tenants WHERE id = ?').bind(tenantId).first();
  if (!row || row.config == null) return null;
  return JSON.parse(row.config);
}

/**
 * Write tenant configuration (UPSERT -- creates tenant if not present).
 * Validates rate limit values before writing.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {object} config
 * @param {string} updatedBy
 * @returns {Promise<object>} The saved record with updatedAt
 */
export async function setTenantConfig(db, tenantId, config, updatedBy) {
  if (!TENANT_ID_RE.test(tenantId)) {
    throw new Error(`Invalid tenantId: ${tenantId}`);
  }

  // Validate rate limit overrides if present
  if (config.rateLimit) {
    for (const [group, limits] of Object.entries(config.rateLimit)) {
      if (typeof limits.limit !== 'number' || limits.limit < 1 || !Number.isInteger(limits.limit)) {
        throw new Error(`rateLimit.${group}.limit must be a positive integer`);
      }
      if (limits.period !== undefined && limits.period !== 10 && limits.period !== 60) {
        throw new Error(`rateLimit.${group}.period must be 10 or 60 (Cloudflare constraint)`);
      }
    }
  }

  // Validate per-tenant quota overrides if present
  if (config.quotas) {
    if (config.quotas.capturesPerMonth !== undefined) {
      if (typeof config.quotas.capturesPerMonth !== 'number' ||
          config.quotas.capturesPerMonth < 1 ||
          !Number.isInteger(config.quotas.capturesPerMonth)) {
        throw new Error('quotas.capturesPerMonth must be a positive integer');
      }
    }
    if (config.quotas.storageBytes !== undefined) {
      if (typeof config.quotas.storageBytes !== 'number' ||
          config.quotas.storageBytes < 1 ||
          !Number.isInteger(config.quotas.storageBytes)) {
        throw new Error('quotas.storageBytes must be a positive integer');
      }
    }
  }

  // Validate per-tenant schedule limit overrides if present
  if (config.schedules) {
    if (config.schedules.maxSchedules !== undefined) {
      if (typeof config.schedules.maxSchedules !== 'number' ||
          config.schedules.maxSchedules < 1 ||
          !Number.isInteger(config.schedules.maxSchedules)) {
        throw new Error('schedules.maxSchedules must be a positive integer');
      }
    }
  }

  const updatedAt = new Date().toISOString();
  const record = {
    ...config,
    updatedAt,
    updatedBy,
  };

  await db.prepare(
    `INSERT INTO tenants (id, config, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       config = excluded.config,
       updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`,
  ).bind(tenantId, JSON.stringify(record), updatedAt, updatedBy).run();

  return record;
}

/**
 * Update the tier for a tenant. The tenant row must already exist.
 * Validates the tier value against VALID_TIERS before writing.
 *
 * @deprecated Tier-based billing is replaced by usage-based billing (payment_method_added_at).
 *   Use billing functions (setBillingStatus, setPaymentMethodAdded) for new billing logic.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} tier  'free' | 'pro'
 * @param {string} updatedBy
 * @returns {Promise<void>}
 */
export async function setTenantTier(db, tenantId, tier, updatedBy) {
  if (!TENANT_ID_RE.test(tenantId)) {
    throw new Error(`Invalid tenantId: ${tenantId}`);
  }
  if (!VALID_TIERS.includes(tier)) {
    throw new Error(`Invalid tier '${tier}'; must be one of: ${VALID_TIERS.join(', ')}`);
  }
  const updatedAt = new Date().toISOString();
  await db.prepare(
    `UPDATE tenants SET tier = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
  ).bind(tier, updatedAt, updatedBy, tenantId).run();
}

// ---------------------------------------------------------------------------
// API key operations
// ---------------------------------------------------------------------------

/**
 * Write a new API key record.
 * Guards against hash collisions with existing non-revoked keys.
 * Ensures the tenant row exists before inserting.
 *
 * @param {D1Database} db
 * @param {string} sha256hex  64 lowercase hex chars
 * @param {object} record  Full key record (tenantId, scopes, name, createdAt, createdBy, revoked, revokedAt)
 * @returns {Promise<{ created: true } | { created: false, reason: 'hash_collision' }>}
 */
export async function createApiKeyRecord(db, sha256hex, record) {
  if (!SHA256HEX_RE.test(sha256hex)) {
    throw new Error(`Invalid sha256hex: expected 64 lowercase hex chars, got "${sha256hex}"`);
  }

  // Check for existing non-revoked key with this hash
  const existing = await db.prepare(
    'SELECT revoked FROM api_keys WHERE key_hash = ?',
  ).bind(sha256hex).first();

  if (existing && !existing.revoked) {
    return { created: false, reason: 'hash_collision' };
  }

  // INSERT OR REPLACE handles the case where a revoked record with this hash already exists.
  // Non-revoked duplicates are blocked above so REPLACE only fires for revoked overwrites.
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(record.tenantId),
    db.prepare(
      `INSERT OR REPLACE INTO api_keys (key_hash, tenant_id, scopes, name, created_at, created_by, revoked, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      sha256hex,
      record.tenantId,
      JSON.stringify(record.scopes),
      record.name,
      record.createdAt,
      record.createdBy,
      record.revoked ? 1 : 0,
      record.revokedAt ?? null,
    ),
  ]);

  return { created: true };
}

/**
 * Read an API key record by its SHA-256 hex fingerprint.
 *
 * @param {D1Database} db
 * @param {string} sha256hex  64 lowercase hex chars
 * @returns {Promise<object|null>}
 */
export async function getApiKeyRecord(db, sha256hex) {
  if (!SHA256HEX_RE.test(sha256hex)) {
    throw new Error(`Invalid sha256hex: expected 64 lowercase hex chars, got "${sha256hex}"`);
  }
  const row = await db.prepare('SELECT * FROM api_keys WHERE key_hash = ?').bind(sha256hex).first();
  if (!row) return null;
  return {
    tenantId: row.tenant_id,
    scopes: JSON.parse(row.scopes),
    name: row.name,
    createdAt: row.created_at,
    createdBy: row.created_by,
    revoked: Boolean(row.revoked),
    revokedAt: row.revoked_at ?? null,
  };
}

/**
 * Revoke an API key record.
 * Returns not_found for missing keys, already-revoked check for idempotency.
 *
 * @param {D1Database} db
 * @param {string} sha256hex  64 lowercase hex chars
 * @returns {Promise<
 *   { revoked: false, reason: 'not_found' } |
 *   { revoked: true, record: object }
 * >}
 */
export async function revokeApiKeyRecord(db, sha256hex) {
  if (!SHA256HEX_RE.test(sha256hex)) {
    throw new Error(`Invalid sha256hex: expected 64 lowercase hex chars, got "${sha256hex}"`);
  }

  const existing = await getApiKeyRecord(db, sha256hex);
  if (!existing) {
    return { revoked: false, reason: 'not_found' };
  }
  if (existing.revoked) {
    return { revoked: true, record: existing };
  }

  const revokedAt = new Date().toISOString();
  await db.prepare(
    'UPDATE api_keys SET revoked = 1, revoked_at = ? WHERE key_hash = ?',
  ).bind(revokedAt, sha256hex).run();

  const updated = { ...existing, revoked: true, revokedAt };
  return { revoked: true, record: updated };
}

/**
 * List API key records with optional tenant and revocation filters.
 * Returns sorted by created_at ascending.
 *
 * @param {D1Database} db
 * @param {{ tenantId?: string, includeRevoked?: boolean }} [opts]
 * @returns {Promise<Array<{ keyHash: string, tenantId: string, scopes: string[], name: string, createdAt: string, createdBy: string, revoked: boolean, revokedAt: string|null }>>}
 */
export async function listApiKeyRecords(db, { tenantId, includeRevoked = false } = {}) {
  const conditions = [];
  const params = [];

  if (tenantId !== undefined) {
    conditions.push('tenant_id = ?');
    params.push(tenantId);
  }

  if (!includeRevoked) {
    conditions.push('revoked = 0');
  }

  const where = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';
  const rows = await db.prepare(
    `SELECT * FROM api_keys ${where} ORDER BY created_at ASC`,
  ).bind(...params).all();

  return (rows.results ?? []).map(row => ({
    keyHash: row.key_hash,
    tenantId: row.tenant_id,
    scopes: JSON.parse(row.scopes),
    name: row.name,
    createdAt: row.created_at,
    createdBy: row.created_by,
    revoked: Boolean(row.revoked),
    revokedAt: row.revoked_at ?? null,
  }));
}

// ---------------------------------------------------------------------------
// Signing key archive
// ---------------------------------------------------------------------------

/**
 * Archive an Ed25519 public key. Idempotent -- INSERT OR IGNORE skips duplicates.
 * Only public keys are stored here; private key material lives in Wrangler secrets.
 *
 * @param {D1Database} db
 * @param {string} keyId  8-char hex fingerprint
 * @param {string} publicKeyBase64  Base64-encoded raw 32-byte public key
 */
export async function archiveSigningKey(db, keyId, publicKeyBase64) {
  // Validate key decodes to exactly 32 bytes (Ed25519 public key length)
  const decoded = atob(publicKeyBase64);
  if (decoded.length !== 32) {
    throw new Error(`Expected 32-byte public key, got ${decoded.length}`);
  }
  const archivedAt = new Date().toISOString();
  await db.prepare(
    'INSERT OR IGNORE INTO signing_keys (id, public_key, algorithm, archived_at) VALUES (?, ?, ?, ?)',
  ).bind(keyId, publicKeyBase64, 'Ed25519', archivedAt).run();
}

/**
 * Retrieve an archived signing key by keyId.
 *
 * @param {D1Database} db
 * @param {string} keyId  8-char hex fingerprint
 * @returns {Promise<{ algorithm: string, publicKey: string, archivedAt: string } | null>}
 */
export async function getArchivedSigningKey(db, keyId) {
  const row = await db.prepare('SELECT * FROM signing_keys WHERE id = ?').bind(keyId).first();
  if (!row) return null;
  return {
    algorithm: row.algorithm,
    publicKey: row.public_key,
    archivedAt: row.archived_at,
  };
}

/**
 * List all archived signing keys.
 *
 * @param {D1Database} db
 * @returns {Promise<Array<{ keyId: string, algorithm: string, publicKey: string, archivedAt: string }>>}
 */
export async function listArchivedSigningKeys(db) {
  const rows = await db.prepare('SELECT * FROM signing_keys ORDER BY archived_at ASC').all();
  return (rows.results ?? []).map(row => ({
    keyId: row.id,
    algorithm: row.algorithm,
    publicKey: row.public_key,
    archivedAt: row.archived_at,
  }));
}

// ---------------------------------------------------------------------------
// Webhook operations
// ---------------------------------------------------------------------------

/**
 * Transform a D1 webhooks row into the canonical camelCase shape.
 * Parses events JSON to array. Converts active INTEGER to boolean.
 * Secret is omitted by default -- pass opts.includeSecret = true on show-once paths.
 *
 * @param {object} row
 * @param {{ includeSecret?: boolean }} [opts]
 * @returns {object}
 */
function rowToWebhook(row, opts = {}) {
  const record = {
    webhookId: row.id,
    tenantId: row.tenant_id,
    url: row.url,
    name: row.name,
    events: JSON.parse(row.events),
    active: Boolean(row.active),
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? null,
  };
  if (opts.includeSecret) {
    record.secret = row.secret;
  }
  return record;
}

/**
 * Insert a new webhook registration.
 * Returns the created record WITH secret (show-once in API response).
 *
 * @param {D1Database} db
 * @param {{ id: string, tenantId: string, url: string, name: string, secret: string, events: string[] }} params
 * @returns {Promise<object>}
 */
export async function createWebhook(db, { id, tenantId, url, name, secret, events }) {
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
    db.prepare(
      `INSERT INTO webhooks (id, tenant_id, url, name, secret, events)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(id, tenantId, url, name, secret, JSON.stringify(events)),
  ]);

  const row = await db.prepare('SELECT * FROM webhooks WHERE id = ?').bind(id).first();
  return rowToWebhook(row, { includeSecret: true });
}

/**
 * Read a single webhook by ID, scoped to tenantId for authorization.
 * Returns null if not found or tenant does not match.
 *
 * @param {D1Database} db
 * @param {string} webhookId
 * @param {string} tenantId
 * @param {{ includeSecret?: boolean }} [opts]
 * @returns {Promise<object|null>}
 */
export async function getWebhook(db, webhookId, tenantId, opts = {}) {
  const row = await db.prepare(
    'SELECT * FROM webhooks WHERE id = ? AND tenant_id = ?',
  ).bind(webhookId, tenantId).first();
  if (!row) return null;
  return rowToWebhook(row, opts);
}

/**
 * List all webhooks for a tenant, ordered by created_at ascending.
 * Secrets are not included.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<object[]>}
 */
export async function listWebhooks(db, tenantId) {
  const rows = await db.prepare(
    'SELECT * FROM webhooks WHERE tenant_id = ? ORDER BY created_at ASC',
  ).bind(tenantId).all();
  return (rows.results ?? []).map(row => rowToWebhook(row));
}

/**
 * Delete a webhook by ID, scoped to tenantId for authorization.
 * Returns { deleted: true } on success, null if not found or wrong tenant.
 *
 * @param {D1Database} db
 * @param {string} webhookId
 * @param {string} tenantId
 * @returns {Promise<{ deleted: true }|null>}
 */
export async function deleteWebhook(db, webhookId, tenantId) {
  const result = await db.prepare(
    'DELETE FROM webhooks WHERE id = ? AND tenant_id = ?',
  ).bind(webhookId, tenantId).run();
  if (result.meta.changes === 0) return null;
  return { deleted: true };
}

/**
 * Change a webhook's url, name, events or active flag, scoped to tenantId.
 * Only the fields present in `changes` are written; updated_at is set.
 * Returns the updated record without the secret, or null if not found.
 *
 * @param {D1Database} db
 * @param {string} webhookId
 * @param {string} tenantId
 * @param {{ url?: string, name?: string, events?: string[], active?: boolean }} changes
 * @returns {Promise<object|null>}
 */
export async function updateWebhook(db, webhookId, tenantId, changes) {
  const sets = [];
  const values = [];
  if (changes.url !== undefined) { sets.push('url = ?'); values.push(changes.url); }
  if (changes.name !== undefined) { sets.push('name = ?'); values.push(changes.name); }
  if (changes.events !== undefined) { sets.push('events = ?'); values.push(JSON.stringify(changes.events)); }
  if (changes.active !== undefined) { sets.push('active = ?'); values.push(changes.active ? 1 : 0); }
  sets.push('updated_at = ?');
  values.push(new Date().toISOString());

  const result = await db.prepare(
    `UPDATE webhooks SET ${sets.join(', ')} WHERE id = ? AND tenant_id = ?`,
  ).bind(...values, webhookId, tenantId).run();
  if (result.meta.changes === 0) return null;
  return getWebhook(db, webhookId, tenantId);
}

/**
 * Count all webhooks (active + inactive) for a tenant.
 * Used to enforce the 5-per-tenant limit.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<number>}
 */
export async function countWebhooks(db, tenantId) {
  const row = await db.prepare(
    'SELECT COUNT(*) AS total FROM webhooks WHERE tenant_id = ?',
  ).bind(tenantId).first();
  return row?.total ?? 0;
}

/**
 * Fetch all active webhooks for a tenant that should receive a given event type.
 * Event filtering is performed in application code (max 5 rows per tenant makes
 * json_each unnecessary overhead). Returns records WITH secrets for HMAC signing.
 * This is the hot-path query called from the queue consumer.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} eventType  e.g. "capture.complete" or "capture.failed"
 * @returns {Promise<object[]>}
 */
export async function getActiveWebhooksForEvent(db, tenantId, eventType) {
  const rows = await db.prepare(
    'SELECT * FROM webhooks WHERE tenant_id = ? AND active = 1',
  ).bind(tenantId).all();
  return (rows.results ?? [])
    .filter(row => {
      const events = JSON.parse(row.events);
      return events.includes(eventType);
    })
    .map(row => rowToWebhook(row, { includeSecret: true }));
}

// ---------------------------------------------------------------------------
// Usage counters
// ---------------------------------------------------------------------------

/**
 * Derive the billing period string ('YYYY-MM') from a Date.
 * Defaults to current UTC time. Exported for testing.
 *
 * @param {Date} [date]
 * @returns {string}
 */
export function computePeriod(date = new Date()) {
  return date.toISOString().slice(0, 7);
}

/**
 * Increment usage counters for a tenant in the current billing period.
 * Uses UPSERT: creates the row on first write, increments on subsequent.
 * Caller should pass this to ctx.waitUntil() for non-blocking execution.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {{ captures?: number, storageBytes?: number, apiCalls?: number, eidasCaptures?: number }} deltas
 * @returns {Promise<void>}
 */
export async function incrementUsage(db, tenantId, deltas) {
  const period = computePeriod();
  const captures = deltas.captures ?? 0;
  const storageBytes = deltas.storageBytes ?? 0;
  const apiCalls = deltas.apiCalls ?? 0;
  const eidasCaptures = deltas.eidasCaptures ?? 0;

  if (captures === 0 && storageBytes === 0 && apiCalls === 0 && eidasCaptures === 0) return;

  await db.prepare(
    `INSERT INTO usage_counters (tenant_id, period, capture_count, storage_bytes, api_call_count, eidas_capture_count)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(tenant_id, period) DO UPDATE SET
       capture_count = capture_count + excluded.capture_count,
       storage_bytes = storage_bytes + excluded.storage_bytes,
       api_call_count = api_call_count + excluded.api_call_count,
       eidas_capture_count = eidas_capture_count + excluded.eidas_capture_count,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  ).bind(tenantId, period, captures, storageBytes, apiCalls, eidasCaptures).run();
}

/**
 * Read usage counters for a tenant in a specific billing period.
 * Returns zeroed counters if no row exists (tenant had no activity).
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} period  'YYYY-MM' format
 * @returns {Promise<{ tenantId: string, period: string, captureCount: number,
 *   storageBytes: number, apiCallCount: number, updatedAt: string|null }>}
 */
export async function getUsage(db, tenantId, period) {
  const row = await db.prepare(
    'SELECT * FROM usage_counters WHERE tenant_id = ? AND period = ?',
  ).bind(tenantId, period).first();

  if (!row) {
    return {
      tenantId,
      period,
      captureCount: 0,
      storageBytes: 0,
      apiCallCount: 0,
      eidasCaptureCount: 0,
      updatedAt: null,
    };
  }

  return {
    tenantId: row.tenant_id,
    period: row.period,
    captureCount: row.capture_count,
    storageBytes: row.storage_bytes,
    apiCallCount: row.api_call_count,
    eidasCaptureCount: row.eidas_capture_count ?? 0,
    updatedAt: row.updated_at ?? null,
  };
}

/**
 * Check whether a tenant row exists in D1.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<boolean>}
 */
export async function tenantExists(db, tenantId) {
  const row = await db.prepare('SELECT 1 FROM tenants WHERE id = ?').bind(tenantId).first();
  return row !== null;
}

// ---------------------------------------------------------------------------
// GitHub user operations
// ---------------------------------------------------------------------------

/**
 * Transform a D1 github_users row into the canonical camelCase shape.
 *
 * @param {object} row
 * @returns {object}
 */
function rowToGitHubUser(row) {
  return {
    githubId: row.github_id,
    githubLogin: row.github_login,
    tenantId: row.tenant_id,
    tosAcceptedAt: row.tos_accepted_at ?? null,
    tosVersion: row.tos_version ?? null,
    createdAt: row.created_at,
  };
}

/**
 * Look up a GitHub user by their stable GitHub numeric ID.
 * Returns null if the user has not yet completed onboarding.
 *
 * @param {D1Database} db
 * @param {number} githubId  GitHub's stable numeric user ID
 * @returns {Promise<{ githubId: number, githubLogin: string, tenantId: string,
 *   tosAcceptedAt: string|null, tosVersion: string|null, createdAt: string } | null>}
 */
export async function findGitHubUser(db, githubId) {
  const row = await db.prepare(
    'SELECT * FROM github_users WHERE github_id = ?',
  ).bind(githubId).first();
  if (!row) return null;
  return rowToGitHubUser(row);
}

/**
 * Insert a new GitHub user record and ensure the associated tenant row exists.
 * Both statements run atomically via db.batch().
 *
 * Self-serve tenants follow the format gh-{github_numeric_id}. When these
 * tenants later create API keys via the self-serve flow, the api_keys.created_by
 * field is set to 'github:{githubId}' (e.g. 'github:12345') -- a TEXT convention
 * with no schema enforcement.
 *
 * @param {D1Database} db
 * @param {{ githubId: number, githubLogin: string, tenantId: string,
 *   tosAcceptedAt: string|null, tosVersion: string|null }} params
 * @returns {Promise<{ githubId: number, githubLogin: string, tenantId: string,
 *   tosAcceptedAt: string|null, tosVersion: string|null, createdAt: string }>}
 */
export async function createGitHubUser(db, { githubId, githubLogin, tenantId, tosAcceptedAt, tosVersion }) {
  const createdAt = new Date().toISOString();
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
    db.prepare(
      `INSERT INTO github_users (github_id, github_login, tenant_id, tos_accepted_at, tos_version, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(githubId, githubLogin, tenantId, tosAcceptedAt ?? null, tosVersion ?? null, createdAt),
  ]);
  return { githubId, githubLogin, tenantId, tosAcceptedAt: tosAcceptedAt ?? null, tosVersion: tosVersion ?? null, createdAt };
}

/**
 * Update the github_login display name for a GitHub user.
 * Called on every OAuth login callback to keep the display name current
 * (GitHub users can rename themselves between logins).
 *
 * @param {D1Database} db
 * @param {number} githubId
 * @param {string} githubLogin
 * @returns {Promise<void>}
 */
export async function updateGitHubLogin(db, githubId, githubLogin) {
  await db.prepare(
    `UPDATE github_users SET github_login = ?, updated_at = ? WHERE github_id = ?`,
  ).bind(githubLogin, new Date().toISOString(), githubId).run();
}

/**
 * Record ToS acceptance for a GitHub user. Idempotent -- the WHERE clause
 * prevents overwriting an existing acceptance timestamp, so repeated calls
 * are safe.
 *
 * @param {D1Database} db
 * @param {number} githubId
 * @param {string} tosVersion  The ToS version string the user accepted
 * @returns {Promise<void>}
 */
export async function acceptTos(db, githubId, tosVersion) {
  await db.prepare(
    `UPDATE github_users
     SET tos_accepted_at = ?, tos_version = ?, updated_at = ?
     WHERE github_id = ? AND tos_accepted_at IS NULL`,
  ).bind(new Date().toISOString(), tosVersion, new Date().toISOString(), githubId).run();
}

// ---------------------------------------------------------------------------
// Session operations
// ---------------------------------------------------------------------------

/**
 * Insert a new server-side session record.
 * The raw session cookie value must never be stored -- only its SHA-256 hex hash.
 *
 * @param {D1Database} db
 * @param {{ idHash: string, githubId: number, tenantId: string, expiresAt: string }} params
 * @returns {Promise<void>}
 */
export async function createSession(db, { idHash, githubId = null, email = null, tenantId, expiresAt }) {
  await db.prepare(
    `INSERT INTO sessions (id_hash, github_id, email, tenant_id, expires_at) VALUES (?, ?, ?, ?, ?)`,
  ).bind(idHash, githubId, email, tenantId, expiresAt).run();
}

// ---------------------------------------------------------------------------
// Email sign-in (phase 0131)
// ---------------------------------------------------------------------------

/**
 * Store a sign-in link token (only its SHA-256 hex hash).
 *
 * @param {D1Database} db
 * @param {{ tokenHash: string, email: string, source?: string|null, expiresAt: string }} record
 */
export async function createLoginToken(db, { tokenHash, email, source = null, expiresAt }) {
  await db.prepare(
    `INSERT INTO login_tokens (token_hash, email, source, expires_at) VALUES (?, ?, ?, ?)`,
  ).bind(tokenHash, email, source, expiresAt).run();
}

/**
 * Use a sign-in token. Succeeds once per token and only before it expires;
 * the single UPDATE makes two concurrent uses impossible.
 *
 * @param {D1Database} db
 * @param {string} tokenHash
 * @returns {Promise<{ email: string, source: string|null } | null>}
 */
export async function consumeLoginToken(db, tokenHash) {
  const now = new Date().toISOString();
  const row = await db.prepare(
    `UPDATE login_tokens SET used_at = ?
     WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?
     RETURNING email, source`,
  ).bind(now, tokenHash, now).first();
  return row ? { email: row.email, source: row.source ?? null } : null;
}

/**
 * Delete sign-in tokens that expired more than a day ago.
 *
 * @param {D1Database} db
 * @param {Date} [now]
 * @returns {Promise<number>} Count of deleted rows
 */
export async function deleteExpiredLoginTokens(db, now = new Date()) {
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const result = await db.prepare('DELETE FROM login_tokens WHERE expires_at < ?').bind(cutoff).run();
  return result.meta.changes ?? 0;
}

/**
 * @param {D1Database} db
 * @param {string} email  lower-cased
 * @returns {Promise<{ email: string, tenantId: string, tosAcceptedAt: string|null, tosVersion: string|null } | null>}
 */
export async function findEmailUser(db, email) {
  const row = await db.prepare('SELECT * FROM email_users WHERE email = ?').bind(email).first();
  if (!row) return null;
  return {
    email: row.email,
    tenantId: row.tenant_id,
    tosAcceptedAt: row.tos_accepted_at ?? null,
    tosVersion: row.tos_version ?? null,
    createdAt: row.created_at,
  };
}

/**
 * Create an email user for a tenant, creating the tenant row if needed.
 *
 * @param {D1Database} db
 * @param {{ email: string, tenantId: string }} record
 */
export async function createEmailUser(db, { email, tenantId }) {
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
    db.prepare(
      `INSERT INTO email_users (email, tenant_id, created_at, last_login_at) VALUES (?, ?, ?, ?)`,
    ).bind(email, tenantId, now, now),
  ]);
}

/**
 * @param {D1Database} db
 * @param {string} email
 */
export async function touchEmailUserLogin(db, email) {
  await db.prepare('UPDATE email_users SET last_login_at = ? WHERE email = ?')
    .bind(new Date().toISOString(), email).run();
}

/**
 * The tenant whose verified notification email is this address, if exactly one
 * tenant has it. Used to sign an email user into an existing account.
 *
 * @param {D1Database} db
 * @param {string} email  lower-cased
 * @returns {Promise<string|null>}
 */
export async function findTenantByVerifiedEmail(db, email) {
  const { results } = await db.prepare(
    `SELECT tenant_id FROM notification_preferences
     WHERE lower(email) = ? AND email_verified = 1
     LIMIT 2`,
  ).bind(email).all();
  return results.length === 1 ? results[0].tenant_id : null;
}

/**
 * A permanent bounce from Resend (backlog #63): the address stops counting as
 * verified for every tenant that has it as notification address, so no more
 * notification email goes there and email sign-in with it stops.
 *
 * @param {D1Database} db
 * @param {string} email
 * @returns {Promise<number>}  how many tenants had it
 */
export async function markNotificationEmailBounced(db, email) {
  const result = await db.prepare(
    `UPDATE notification_preferences SET email_verified = 0
     WHERE lower(email) = ? AND email_verified = 1`,
  ).bind(String(email).toLowerCase()).run();
  return result.meta?.changes ?? 0;
}

/**
 * A spam complaint from Resend (backlog #63): every notification type is
 * turned off for the tenants that have this notification address. The
 * address stays verified, so the owner can still sign in with it.
 *
 * @param {D1Database} db
 * @param {string} email
 * @returns {Promise<number>}  how many tenants had it
 */
export async function turnOffNotificationsForEmail(db, email) {
  const columns = NOTIFICATION_TYPES.map((type) => `notify_${type} = 0`).join(', ');
  const result = await db.prepare(
    `UPDATE notification_preferences SET ${columns} WHERE lower(email) = ?`,
  ).bind(String(email).toLowerCase()).run();
  return result.meta?.changes ?? 0;
}

/**
 * Record ToS acceptance for an email user (first acceptance wins).
 *
 * @param {D1Database} db
 * @param {string} email
 * @param {string} tosVersion
 */
export async function acceptTosEmail(db, email, tosVersion) {
  await db.prepare(
    `UPDATE email_users SET tos_accepted_at = ?, tos_version = ?
     WHERE email = ? AND tos_accepted_at IS NULL`,
  ).bind(new Date().toISOString(), tosVersion, email).run();
}

// ---------------------------------------------------------------------------
// Billing operations
// ---------------------------------------------------------------------------

/**
 * Set the Stripe customer ID for a tenant.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} customerId  Stripe's cus_xxx identifier
 * @returns {Promise<void>}
 */
export async function setStripeCustomerId(db, tenantId, customerId) {
  const updatedAt = new Date().toISOString();
  await db.prepare(
    `UPDATE tenants SET stripe_customer_id = ?, updated_at = ? WHERE id = ?`,
  ).bind(customerId, updatedAt, tenantId).run();
}

/**
 * Transition a tenant's billing_status. Validates the new status against
 * VALID_BILLING_STATUSES. Uses a WHERE clause on the current state to make
 * transitions idempotent (concurrent calls produce the same result).
 *
 * - 'grace_period' requires gracePeriodEnd (ISO 8601 timestamp).
 * - 'active' clears grace_period_end.
 * - 'blocked' leaves grace_period_end unchanged (record for audit purposes).
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} status  'active' | 'grace_period' | 'blocked'
 * @param {string|null} [gracePeriodEnd]  Required when status = 'grace_period'
 * @returns {Promise<void>}
 */
export async function setBillingStatus(db, tenantId, status, gracePeriodEnd = null) {
  if (!VALID_BILLING_STATUSES.includes(status)) {
    throw new Error(`Invalid billing status '${status}'; must be one of: ${VALID_BILLING_STATUSES.join(', ')}`);
  }
  const updatedAt = new Date().toISOString();

  if (status === 'grace_period') {
    // Transition to grace period: set end timestamp, only if not already in grace period
    await db.prepare(
      `UPDATE tenants
       SET billing_status = ?, grace_period_end = ?, updated_at = ?
       WHERE id = ? AND billing_status != 'grace_period'`,
    ).bind(status, gracePeriodEnd, updatedAt, tenantId).run();
  } else if (status === 'active') {
    // Transition to active: clear grace_period_end
    await db.prepare(
      `UPDATE tenants
       SET billing_status = ?, grace_period_end = NULL, updated_at = ?
       WHERE id = ? AND billing_status != 'active'`,
    ).bind(status, updatedAt, tenantId).run();
  } else {
    // 'blocked': only transition from grace_period
    await db.prepare(
      `UPDATE tenants
       SET billing_status = ?, updated_at = ?
       WHERE id = ? AND billing_status = 'grace_period'`,
    ).bind(status, updatedAt, tenantId).run();
  }
}

/**
 * Record that a tenant has added a payment method. Idempotent -- the WHERE
 * clause ensures payment_method_added_at is never overwritten. endPaidPlan() clears it.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<void>}
 */
export async function setPaymentMethodAdded(db, tenantId) {
  const now = new Date().toISOString();
  await db.prepare(
    `UPDATE tenants
     SET payment_method_added_at = ?, updated_at = ?
     WHERE id = ? AND payment_method_added_at IS NULL`,
  ).bind(now, now, tenantId).run();
}

/**
 * Save when the paid plan ends, or that it goes on. A free account has no end date:
 * Stripe can deliver this event after the one that ended the plan.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string|null} planEndsAt  ISO 8601
 * @returns {Promise<void>}
 */
export async function setPlanEndsAt(db, tenantId, planEndsAt) {
  await db.prepare(
    `UPDATE tenants SET plan_ends_at = ?, updated_at = ?
     WHERE id = ? AND payment_method_added_at IS NOT NULL`,
  ).bind(planEndsAt, new Date().toISOString(), tenantId).run();
}

/**
 * The subscription is over: the account is on the free plan and can subscribe again.
 * An unpaid bill blocks it until that is paid. In a grace period it keeps the rest of
 * it to pay.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {{ unpaid: boolean }} options  unpaid: the subscription ended for non-payment
 * @returns {Promise<void>}
 */
export async function endPaidPlan(db, tenantId, { unpaid }) {
  await db.prepare(
    `UPDATE tenants
     SET payment_method_added_at = NULL, plan_ends_at = NULL,
         billing_status = CASE WHEN ? THEN 'blocked' ELSE billing_status END,
         stripe_invoice_amount_cents = NULL, stripe_invoice_currency = NULL,
         stripe_invoice_cached_at = NULL, updated_at = ?
     WHERE id = ?`,
  ).bind(unpaid ? 1 : 0, new Date().toISOString(), tenantId).run();
}

/**
 * Read billing fields for a tenant.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<{
 *   stripeCustomerId: string|null,
 *   billingStatus: string,
 *   gracePeriodEnd: string|null,
 *   paymentMethodAddedAt: string|null
 * }|null>}
 */
export async function getTenantBilling(db, tenantId) {
  const row = await db.prepare(
    `SELECT stripe_customer_id, billing_status, grace_period_end, payment_method_added_at
     FROM tenants WHERE id = ?`,
  ).bind(tenantId).first();
  if (!row) return null;
  return {
    stripeCustomerId: row.stripe_customer_id ?? null,
    billingStatus: row.billing_status,
    gracePeriodEnd: row.grace_period_end ?? null,
    paymentMethodAddedAt: row.payment_method_added_at ?? null,
  };
}

/**
 * Save what Stripe has on the tenant's next bill besides the usage of this month.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {number} amountCents  can be negative (a credit)
 * @param {string} currency     e.g. 'eur'
 * @returns {Promise<void>}
 */
export async function cacheStripeInvoice(db, tenantId, amountCents, currency) {
  const now = new Date().toISOString();
  await db.prepare(
    `UPDATE tenants
     SET stripe_invoice_amount_cents = ?, stripe_invoice_currency = ?,
         stripe_invoice_cached_at = ?, updated_at = ?
     WHERE id = ?`,
  ).bind(amountCents, currency, now, now, tenantId).run();
}

/**
 * What cacheStripeInvoice() saved this month, or null: an older amount was on another bill.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} period  'YYYY-MM', the current one
 * @returns {Promise<number|null>}  cents
 */
export async function getNextBillExtras(db, tenantId, period) {
  return db.prepare(
    'SELECT stripe_invoice_amount_cents AS cents FROM tenants WHERE id = ? AND substr(stripe_invoice_cached_at, 1, 7) = ?',
  ).bind(tenantId, period).first('cents');
}

/**
 * Clear the cached Stripe invoice data for a tenant.
 * Used when the customer has no subscription.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<void>}
 */
export async function clearStripeInvoiceCache(db, tenantId) {
  const now = new Date().toISOString();
  await db.prepare(
    `UPDATE tenants
     SET stripe_invoice_amount_cents = NULL, stripe_invoice_currency = NULL,
         stripe_invoice_cached_at = NULL, updated_at = ?
     WHERE id = ?`,
  ).bind(now, tenantId).run();
}

/**
 * Set the eidas_qualified flag for a tenant. Creates the tenant row if absent.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {boolean} enabled
 * @returns {Promise<void>}
 */
export async function setEidasQualified(db, tenantId, enabled) {
  if (!TENANT_ID_RE.test(tenantId)) {
    throw new Error(`Invalid tenantId: ${tenantId}`);
  }
  const updatedAt = new Date().toISOString();
  await db.prepare(
    `INSERT INTO tenants (id, eidas_qualified, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       eidas_qualified = excluded.eidas_qualified,
       updated_at = excluded.updated_at`,
  ).bind(tenantId, enabled ? 1 : 0, updatedAt).run();
}

/**
 * Set the most an account wants to pay a month (phase 0365).
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {number|null} cents  null for no limit
 */
export async function setMonthlyLimit(db, tenantId, cents) {
  await db.prepare('UPDATE tenants SET monthly_limit_cents = ?, updated_at = ? WHERE id = ?')
    .bind(cents, new Date().toISOString(), tenantId).run();
}

/**
 * Read the eidas_qualified flag for a tenant.
 * Returns false if the tenant row does not exist.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<boolean>}
 */
export async function getEidasQualified(db, tenantId) {
  const row = await db.prepare(
    'SELECT eidas_qualified FROM tenants WHERE id = ?',
  ).bind(tenantId).first();
  return Boolean(row?.eidas_qualified);
}

/**
 * Look up a tenant by Stripe customer ID.
 * Used by the Stripe webhook handler to resolve the affected tenant.
 *
 * @param {D1Database} db
 * @param {string} customerId  Stripe's cus_xxx identifier
 * @returns {Promise<{
 *   id: string,
 *   billingStatus: string,
 *   gracePeriodEnd: string|null,
 *   paymentMethodAddedAt: string|null
 * }|null>}
 */
export async function getTenantByStripeCustomerId(db, customerId) {
  const row = await db.prepare(
    `SELECT id, billing_status, grace_period_end, payment_method_added_at
     FROM tenants WHERE stripe_customer_id = ?`,
  ).bind(customerId).first();
  if (!row) return null;
  return {
    id: row.id,
    billingStatus: row.billing_status,
    gracePeriodEnd: row.grace_period_end ?? null,
    paymentMethodAddedAt: row.payment_method_added_at ?? null,
  };
}

// ---------------------------------------------------------------------------
// Notification preferences operations
// ---------------------------------------------------------------------------

/**
 * Notification type keys -- single source of truth for all notification columns.
 * Used for validation and dynamic column access (SQL injection prevention).
 * Maps event type key to the column name in notification_preferences.
 */
export const NOTIFICATION_TYPES = [
  'capture_failure',
  'approaching_limit',
  'limit_reached',
  'invoice_generated',
  'payment_failure',
  'weekly_digest',
  'site_check_problems',
  'site_ownership',
  'site_first_run',
  // Only for the schedules, sites and pages that have it on (src/change-watches.js)
  'page_changes',
  'crawl_finished',
];

/**
 * Validate an email address at write time.
 * Rejects CRLF characters, null bytes, and values over 254 chars.
 * Returns null if valid, or an error message string if invalid.
 *
 * @param {string} email
 * @returns {string|null}
 */
function validateEmail(email) {
  if (typeof email !== 'string') return 'email must be a string';
  if (email.length > 254) return 'email must be 254 characters or fewer';
  if (/[\r\n\x00]/.test(email)) return 'email must not contain control characters';
  const EMAIL_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
  if (!EMAIL_RE.test(email)) return 'email is not a valid email address';
  return null;
}

/**
 * Transform a D1 notification_preferences row into the canonical camelCase shape.
 *
 * @param {object} row
 * @returns {object}
 */
function rowToNotificationPreferences(row) {
  return {
    tenantId: row.tenant_id,
    email: row.email ?? null,
    emailVerified: Boolean(row.email_verified),
    emailSource: row.email_source,
    notifications: {
      capture_failure:   Boolean(row.notify_capture_failure),
      approaching_limit: Boolean(row.notify_approaching_limit),
      limit_reached:     Boolean(row.notify_limit_reached),
      invoice_generated: Boolean(row.notify_invoice_generated),
      payment_failure:   Boolean(row.notify_payment_failure),
      weekly_digest:     Boolean(row.notify_weekly_digest),
      site_check_problems: Boolean(row.notify_site_check_problems ?? 1),
      site_ownership: Boolean(row.notify_site_ownership ?? 1),
      site_first_run: Boolean(row.notify_site_first_run ?? 1),
      page_changes: Boolean(row.notify_page_changes ?? 1),
      crawl_finished: Boolean(row.notify_crawl_finished ?? 1),
    },
    pendingEmail: row.pending_email ?? null,
    verificationSentAt: row.verification_sent_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? null,
  };
}

/**
 * Read notification preferences for a tenant.
 * Returns null if no row exists (caller synthesises defaults).
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<object|null>}
 */
export async function getNotificationPreferences(db, tenantId) {
  const row = await db.prepare(
    'SELECT * FROM notification_preferences WHERE tenant_id = ?',
  ).bind(tenantId).first();
  if (!row) return null;
  return rowToNotificationPreferences(row);
}

/**
 * UPSERT notification preferences with partial update semantics.
 * Only fields present in `fields` are changed. Recognised field names:
 *   email (string|null), emailVerified (boolean), emailSource (string),
 *   notifications (object of NOTIFICATION_TYPES keys -> boolean).
 *
 * Changing `email` resets emailVerified to false and sets emailSource to 'manual'
 * (caller may pass emailSource to override this behaviour if needed).
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {object} fields  Partial update fields
 * @returns {Promise<{ ok: true, prefs: object } | { ok: false, error: string }>}
 */
export async function upsertNotificationPreferences(db, tenantId, fields) {
  // Email validation
  if (Object.prototype.hasOwnProperty.call(fields, 'email') && fields.email !== null) {
    const err = validateEmail(fields.email);
    if (err) return { ok: false, error: err };
  }

  const updatedAt = new Date().toISOString();

  // Build the SET clause dynamically from provided fields only.
  // All column names are hardcoded here -- never interpolated from user input.
  const setClauses = ['updated_at = ?'];
  const params = [updatedAt];

  if (Object.prototype.hasOwnProperty.call(fields, 'email')) {
    setClauses.push('email = ?');
    params.push(fields.email ?? null);
    // Changing email resets verification (unless caller explicitly provides emailVerified)
    if (!Object.prototype.hasOwnProperty.call(fields, 'emailVerified')) {
      setClauses.push('email_verified = 0');
    }
    // And sets source to manual (unless caller explicitly provides emailSource)
    if (fields.email !== null && !Object.prototype.hasOwnProperty.call(fields, 'emailSource')) {
      setClauses.push("email_source = 'manual'");
    }
    // Clearing email: leave emailSource as-is (no semantic meaning with null email)
  }

  if (Object.prototype.hasOwnProperty.call(fields, 'emailVerified')) {
    setClauses.push('email_verified = ?');
    params.push(fields.emailVerified ? 1 : 0);
  }

  if (Object.prototype.hasOwnProperty.call(fields, 'emailSource')) {
    setClauses.push('email_source = ?');
    params.push(fields.emailSource);
  }

  if (fields.notifications && typeof fields.notifications === 'object') {
    const colMap = {
      capture_failure:   'notify_capture_failure',
      approaching_limit: 'notify_approaching_limit',
      limit_reached:     'notify_limit_reached',
      invoice_generated: 'notify_invoice_generated',
      payment_failure:   'notify_payment_failure',
      weekly_digest:     'notify_weekly_digest',
      site_check_problems: 'notify_site_check_problems',
      site_ownership: 'notify_site_ownership',
      site_first_run: 'notify_site_first_run',
      page_changes: 'notify_page_changes',
      crawl_finished: 'notify_crawl_finished',
    };
    for (const [key, col] of Object.entries(colMap)) {
      if (Object.prototype.hasOwnProperty.call(fields.notifications, key)) {
        setClauses.push(`${col} = ?`);
        params.push(fields.notifications[key] ? 1 : 0);
      }
    }
  }

  const setClause = setClauses.join(', ');

  // Two-step: INSERT OR IGNORE to create the row with schema defaults, then
  // UPDATE with the requested fields. This avoids the ON CONFLICT pattern where
  // the SET clause does not execute on the first insert (only on conflict).
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
    db.prepare('INSERT OR IGNORE INTO notification_preferences (tenant_id) VALUES (?)').bind(tenantId),
    db.prepare(`UPDATE notification_preferences SET ${setClause} WHERE tenant_id = ?`).bind(...params, tenantId),
  ]);

  const row = await db.prepare(
    'SELECT * FROM notification_preferences WHERE tenant_id = ?',
  ).bind(tenantId).first();

  return { ok: true, prefs: rowToNotificationPreferences(row) };
}

/**
 * Set a specific notification type to 0 (unsubscribed) for a tenant.
 * Creates the preferences row if it does not exist.
 *
 * IMPORTANT: eventType is validated against NOTIFICATION_TYPES before use.
 * Never interpolate unvalidated strings into SQL column names.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} eventType  Must be in NOTIFICATION_TYPES
 * @returns {Promise<{ ok: true } | { ok: false, error: string }>}
 */
export async function unsubscribeNotificationType(db, tenantId, eventType) {
  if (!NOTIFICATION_TYPES.includes(eventType)) {
    return { ok: false, error: `Unknown notification type: ${eventType}` };
  }
  // Column name is safe: derived from the NOTIFICATION_TYPES allowlist above
  const col = `notify_${eventType}`;
  const updatedAt = new Date().toISOString();

  await db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId).run();

  await db.prepare(
    `INSERT INTO notification_preferences (tenant_id, ${col}, updated_at)
     VALUES (?, 0, ?)
     ON CONFLICT(tenant_id) DO UPDATE SET ${col} = 0, updated_at = excluded.updated_at`,
  ).bind(tenantId, updatedAt).run();

  return { ok: true };
}

/**
 * Check whether a notification has already been sent for the given period + event_type.
 * Returns true if a row exists (already sent), false otherwise.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} period  'YYYY-MM' format
 * @param {string} eventType
 * @returns {Promise<boolean>}
 */
export async function checkNotificationSent(db, tenantId, period, eventType) {
  const row = await db.prepare(
    'SELECT 1 FROM notification_sent WHERE tenant_id = ? AND period = ? AND event_type = ?',
  ).bind(tenantId, period, eventType).first();
  return row !== null;
}

/**
 * Record that a notification has been sent for the given period + event_type.
 * INSERT OR IGNORE makes this idempotent.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} period  'YYYY-MM' format
 * @param {string} eventType
 * @returns {Promise<void>}
 */
export async function markNotificationSent(db, tenantId, period, eventType) {
  await db.prepare(
    'INSERT OR IGNORE INTO notification_sent (tenant_id, period, event_type) VALUES (?, ?, ?)',
  ).bind(tenantId, period, eventType).run();
}

/**
 * Delete notification preferences for a tenant (right-to-erasure / GDPR).
 * Also removes the notification_sent deduplication rows for this tenant.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<void>}
 */
export async function deleteNotificationPreferences(db, tenantId) {
  await db.batch([
    db.prepare('DELETE FROM notification_sent WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM notification_preferences WHERE tenant_id = ?').bind(tenantId),
  ]);
}

/**
 * Set the pending email and record the verification send timestamp.
 * Creates the preferences row if it does not exist.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} email  The new address awaiting verification
 * @returns {Promise<void>}
 */
export async function setPendingEmail(db, tenantId, email) {
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
    db.prepare('INSERT OR IGNORE INTO notification_preferences (tenant_id) VALUES (?)').bind(tenantId),
    db.prepare(
      `UPDATE notification_preferences
          SET pending_email = ?, verification_sent_at = ?, updated_at = ?
        WHERE tenant_id = ?`,
    ).bind(email, now, now, tenantId),
  ]);
}

/**
 * Atomically promote pending_email to the verified primary email.
 * Sets email = pending_email, email_verified = 1, email_source = 'manual',
 * and clears pending_email and verification_sent_at.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} expectedEmail - must match pending_email for the swap to proceed (TOCTOU guard)
 * @returns {Promise<{ ok: true, prefs: object } | { ok: false, error: string }>}
 */
export async function swapVerifiedEmail(db, tenantId, expectedEmail) {
  const now = new Date().toISOString();
  const result = await db.prepare(
    `UPDATE notification_preferences
        SET email                = pending_email,
            email_verified       = 1,
            email_source         = 'manual',
            pending_email        = NULL,
            verification_sent_at = NULL,
            updated_at           = ?
      WHERE tenant_id = ?
        AND pending_email = ?`,
  ).bind(now, tenantId, expectedEmail).run();

  if (result.meta.changes === 0) {
    return { ok: false, error: 'no pending email verification found' };
  }

  const row = await db.prepare(
    'SELECT * FROM notification_preferences WHERE tenant_id = ?',
  ).bind(tenantId).first();

  return { ok: true, prefs: rowToNotificationPreferences(row) };
}

/**
 * Clear any in-flight email verification for a tenant without promoting it.
 * No-op if no pending verification exists.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<void>}
 */
export async function clearPendingEmail(db, tenantId) {
  const now = new Date().toISOString();
  await db.prepare(
    `UPDATE notification_preferences
        SET pending_email = NULL, verification_sent_at = NULL, updated_at = ?
      WHERE tenant_id = ?`,
  ).bind(now, tenantId).run();
}

/**
 * Fetch a session record joined with GitHub user display info.
 * Does NOT filter by expiry -- the caller is responsible for checking
 * expiresAt (expired records may still be needed for logging purposes).
 *
 * @param {D1Database} db
 * @param {string} idHash  SHA-256 hex of the session cookie value
 * @returns {Promise<{ idHash: string, githubId: number, tenantId: string,
 *   githubLogin: string, tosAcceptedAt: string|null,
 *   createdAt: string, expiresAt: string } | null>}
 */
export async function getSession(db, idHash) {
  // A session belongs to a GitHub user or an email user (migration 0018).
  const row = await db.prepare(
    `SELECT s.id_hash, s.github_id, s.email, s.tenant_id, s.created_at, s.expires_at,
            u.github_login, COALESCE(u.tos_accepted_at, e.tos_accepted_at) AS tos_accepted_at
     FROM sessions s
     LEFT JOIN github_users u ON s.github_id = u.github_id
     LEFT JOIN email_users e ON s.email = e.email
     WHERE s.id_hash = ? AND (u.github_id IS NOT NULL OR e.email IS NOT NULL)`,
  ).bind(idHash).first();
  if (!row) return null;
  return {
    idHash: row.id_hash,
    githubId: row.github_id ?? null,
    email: row.email ?? null,
    tenantId: row.tenant_id,
    githubLogin: row.github_login ?? null,
    tosAcceptedAt: row.tos_accepted_at ?? null,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

/**
 * Delete a single session by its hash. Used on explicit logout.
 *
 * @param {D1Database} db
 * @param {string} idHash  SHA-256 hex of the session cookie value
 * @returns {Promise<void>}
 */
export async function deleteSession(db, idHash) {
  await db.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(idHash).run();
}

/**
 * Purge all sessions whose expires_at timestamp has passed. expires_at is an
 * ISO timestamp, so it is compared with one: SQLite's datetime('now') has a
 * space where ISO has a T and sorted every session of the same day as unexpired.
 *
 * @param {D1Database} db
 * @param {Date} [now]
 * @returns {Promise<number>} Count of deleted rows
 */
export async function deleteExpiredSessions(db, now = new Date()) {
  const result = await db.prepare(
    'DELETE FROM sessions WHERE expires_at < ?',
  ).bind(now.toISOString()).run();
  return result.meta.changes ?? 0;
}

/**
 * Delete all active sessions for a GitHub user. Used when a user account
 * is deleted or when a forced sign-out of all devices is required.
 *
 * @param {D1Database} db
 * @param {number} githubId
 * @returns {Promise<void>}
 */
export async function deleteSessionsForUser(db, githubId) {
  await db.prepare('DELETE FROM sessions WHERE github_id = ?').bind(githubId).run();
}

// ---------------------------------------------------------------------------
// Schedule operations
// ---------------------------------------------------------------------------

// A qualified_timestamp column: NULL follows the account setting (phase 0285)
const choiceFromRow = (value) => (value === null || value === undefined ? null : value === 1);
const choiceToRow = (choice) => (choice === null || choice === undefined ? null : choice ? 1 : 0);

/** What a run of a schedule found compared with the run before (crawl-compare.js), or null when there was none. */
export function readComparison(text) {
  const { at: _, ...compared } = JSON.parse(text ?? '{}');
  return compared.previousCrawlId ? compared : null;
}

const URL_COUNT = 'json_array_length(s.urls) AS url_count'; // NULL for a single URL
const LISTED_URLS = 100;

/**
 * Transform a D1 schedules row into the canonical camelCase shape.
 * Converts paused INTEGER to boolean.
 *
 * @param {object} row
 * @returns {object}
 */
function rowToSchedule(row) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    url: row.url,
    // A watch list keeps all its URLs in urls (backlog #59); a single-URL
    // schedule lists its one URL, so clients can always read urls.
    urls: row.urls ? JSON.parse(row.urls) : [row.url],
    urlCount: row.url_count ?? 1,
    name: row.name,
    cron: row.cron,
    paused: Boolean(row.paused),
    qualifiedTimestamp: choiceFromRow(row.qualified_timestamp),
    crawl: row.crawl ? JSON.parse(row.crawl) : null,
    caseId: row.case_id ?? null,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at ?? null,
    lastCaptureId: row.last_capture_id ?? null,
    lastCaptureStatus: row.last_capture_status ?? null,
    lastRun: null,
    changeSummary: row.change_summary ? JSON.parse(row.change_summary) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? null,
  };
}

/**
 * Fill in lastRun, the newest run of each schedule (phase 0287). The counts of a
 * run that has ended are stored; those of a running one are counted here.
 *
 * @param {D1Database} db
 * @param {object[]} schedules  From rowToSchedule
 * @returns {Promise<object[]>}  The same schedules
 */
async function withLastRuns(db, schedules) {
  if (schedules.length === 0) return schedules;
  const { results: runs } = await db.prepare(
    `SELECT r.*, (SELECT COUNT(*) FROM captures WHERE crawl_id = r.id AND text_changed = 1) AS changed
     FROM json_each(?) s
     JOIN crawls r ON r.id = ${NEWEST_RUN.replace('?', 's.value')}`,
  ).bind(JSON.stringify(schedules.map((s) => s.id))).all();

  const going = new Map(runs.filter((r) => !r.counts).map((r) => [r.id, {}]));
  if (going.size > 0) {
    const { results } = await db.prepare(
      `SELECT crawl_id, state, COUNT(*) AS n FROM crawl_pages
       WHERE crawl_id IN (SELECT value FROM json_each(?)) GROUP BY crawl_id, state`,
    ).bind(JSON.stringify([...going.keys()])).all();
    for (const row of results) going.get(row.crawl_id)[row.state] = row.n;
  }

  const bySchedule = new Map(runs.map((run) => [run.schedule_id, run]));
  for (const schedule of schedules) {
    const run = bySchedule.get(schedule.id);
    if (!run) continue;
    const { queued = 0, capturing = 0, captured = 0, failed = 0, left_out: leftOut = 0 } = going.get(run.id) ?? {};
    // The reasons of a crawl are in the crawl
    const { reasons: _, ...counts } = JSON.parse(run.counts ?? '{}');
    schedule.lastRun = {
      crawlId: run.id,
      status: run.status,
      startedAt: run.created_at,
      finishedAt: run.finished_at ?? null,
      counts: run.counts
        ? counts
        : { found: queued + capturing + captured + failed + leftOut, queued, capturing, captured, failed, leftOut },
      endReason: run.end_reason ?? null,
      changed: run.changed,
      compared: readComparison(run.compared),
      skippedStarts: run.skipped_starts,
    };
  }
  return schedules;
}

// The newest run of a schedule. Only this one can have pages that wait to be started.
const NEWEST_RUN = '(SELECT id FROM crawls WHERE schedule_id = ? ORDER BY created_at DESC LIMIT 1)';
const PAGES_WAIT = "EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = crawls.id AND p.state = 'queued')";
// Without a page that waits, a list is done. A crawl can still find pages until it ends.
const STILL_STARTS = `(${PAGES_WAIT} OR (scope <> 'list' AND finished_at IS NULL AND end_reason IS NULL))`;

/**
 * Statements that cancel the run of a schedule: pages that wait are left out,
 * pages that have started finish. src/crawls.js ends the crawl after them.
 */
function cancelRunStatements(db, scheduleId) {
  return [
    db.prepare(`UPDATE crawls SET end_reason = 'cancelled' WHERE id = ${NEWEST_RUN} AND ${STILL_STARTS}`).bind(scheduleId),
    db.prepare(
      `UPDATE crawl_pages SET state = 'left_out', reason = 'cancelled' WHERE state = 'queued' AND crawl_id = ${NEWEST_RUN}`,
    ).bind(scheduleId),
  ];
}

/**
 * Insert a new schedule and ensure the tenant row exists.
 * Both statements run atomically via db.batch().
 *
 * @param {D1Database} db
 * @param {string} id          Schedule ID (sch_ + 32 hex chars)
 * @param {string} tenantId
 * @param {string} url
 * @param {string} name
 * @param {string} cron        Cron expression string
 * @param {string} nextRunAt   ISO 8601 timestamp of first scheduled run
 * @param {string[]|null} [urls]  All URLs of a watch list (url is the first);
 *                               null or one entry for a single-URL schedule
 * @param {boolean|null} [qualifiedTimestamp]  null follows the account setting
 * @param {object|null} [crawl]  The crawl that starts at the URLs (crawl-settings.js); null captures them only
 * @param {string|null} [caseId]  The case that changed pages go into; the caller has checked it
 * @returns {Promise<object>}  The created schedule record
 */
export async function createSchedule(db, id, tenantId, url, name, cron, nextRunAt, urls = null, qualifiedTimestamp = null, crawl = null, caseId = null) {
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
    db.prepare(
      `INSERT INTO schedules (id, tenant_id, url, urls, name, cron, next_run_at, qualified_timestamp, crawl, case_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, tenantId, url, urls && urls.length > 1 ? JSON.stringify(urls) : null, name, cron, nextRunAt, choiceToRow(qualifiedTimestamp), crawl && JSON.stringify(crawl), caseId),
  ]);

  const row = await db.prepare(`SELECT *, ${URL_COUNT} FROM schedules s WHERE id = ?`).bind(id).first();
  return rowToSchedule(row);
}

/**
 * Read a single schedule by ID, scoped to tenantId for authorization (IDOR protection).
 * Returns null if not found or tenant does not match.
 *
 * @param {D1Database} db
 * @param {string} id
 * @param {string} tenantId
 * @returns {Promise<object|null>}
 */
export async function getSchedule(db, id, tenantId) {
  const row = await db.prepare(
    `SELECT *, ${URL_COUNT} FROM schedules s WHERE id = ? AND tenant_id = ?`,
  ).bind(id, tenantId).first();
  if (!row) return null;
  return (await withLastRuns(db, [rowToSchedule(row)]))[0];
}

/**
 * List all schedules for a tenant, ordered by created_at descending. urls holds the
 * first LISTED_URLS of each: 10,000 URLs are up to 1 MB per schedule.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<object[]>}
 */
export async function listSchedules(db, tenantId) {
  const rows = await db.prepare(
    `SELECT s.id, s.tenant_id, s.url, s.name, s.cron, s.paused, s.qualified_timestamp, s.crawl, s.case_id, s.next_run_at, s.last_run_at,
            s.last_capture_id, s.last_capture_status, s.created_at, s.updated_at, c.change_summary, ${URL_COUNT},
            IIF(json_array_length(s.urls) > ${LISTED_URLS},
                (SELECT json_group_array(value) FROM (SELECT value FROM json_each(s.urls) LIMIT ${LISTED_URLS})),
                s.urls) AS urls
     FROM schedules s
     LEFT JOIN captures c ON s.last_capture_id = c.id
     WHERE s.tenant_id = ?
     ORDER BY s.created_at DESC`,
  ).bind(tenantId).all();
  return withLastRuns(db, (rows.results ?? []).map(rowToSchedule));
}

/**
 * Delete a schedule by ID, scoped to tenantId for authorization.
 * Cancels its run, deletes its change notifications and nulls out schedule_id on the
 * captures and runs that reference it before deleting, all in one db.batch().
 * Returns { deleted: true } on success, null if not found or wrong tenant.
 *
 * @param {D1Database} db
 * @param {string} id
 * @param {string} tenantId
 * @returns {Promise<{ deleted: true }|null>}
 */
export async function deleteSchedule(db, id, tenantId) {
  // Verify ownership first to distinguish "not found / wrong tenant" from "found and deleted".
  const existing = await db.prepare(
    'SELECT id FROM schedules WHERE id = ? AND tenant_id = ?',
  ).bind(id, tenantId).first();
  if (!existing) return null;

  await db.batch([
    ...cancelRunStatements(db, id),
    db.prepare('UPDATE crawls SET schedule_id = NULL WHERE schedule_id = ?').bind(id),
    db.prepare(
      'UPDATE captures SET schedule_id = NULL WHERE schedule_id = ?',
    ).bind(id),
    ...deleteWatchStatements(db, tenantId, 'schedule', id),
    db.prepare(
      'DELETE FROM schedules WHERE id = ? AND tenant_id = ?',
    ).bind(id, tenantId),
  ]);

  return { deleted: true };
}

/**
 * The statements that delete the change notifications of a schedule, a site or a page
 * (src/change-watches.js), with the changes that were reported for them. What waits for
 * an email of a schedule, the new and gone pages of its runs, is not sent any more.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {'schedule'|'site'|'page'} scope
 * @param {string} target
 * @returns {D1PreparedStatement[]}
 */
export function deleteWatchStatements(db, tenantId, scope, target) {
  return [
    db.prepare(
      'DELETE FROM change_events WHERE watch_id = (SELECT id FROM change_watches WHERE tenant_id = ? AND scope = ? AND target = ?)',
    ).bind(tenantId, scope, target),
    db.prepare('DELETE FROM change_watches WHERE tenant_id = ? AND scope = ? AND target = ?').bind(tenantId, scope, target),
    ...(scope === 'schedule' ? [db.prepare(
      `UPDATE crawls SET pages_notified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE tenant_id = ? AND schedule_id = ? AND compared IS NOT NULL AND pages_notified_at IS NULL`,
    ).bind(tenantId, target)] : []),
  ];
}

/**
 * Update a schedule's name, url, urls, cron, paused flag, qualified timestamp choice,
 * crawl, case and/or next run time, scoped to tenantId (IDOR protection). Only the fields present
 * in `fields` change. Pausing also cancels the run that is going: with a long list,
 * pages could go on starting for hours.
 * Returns the updated record, or null if not found or wrong tenant.
 *
 * @param {D1Database} db
 * @param {string} id
 * @param {string} tenantId
 * @param {{ name?: string, url?: string, urls?: string[]|null, cron?: string, paused?: boolean, qualifiedTimestamp?: boolean|null, crawl?: object|null, caseId?: string|null, nextRunAt?: string }} fields
 * @returns {Promise<object|null>}
 */
export async function updateSchedule(db, id, tenantId, fields) {
  const columns = { name: 'name', url: 'url', urls: 'urls', cron: 'cron', paused: 'paused', qualifiedTimestamp: 'qualified_timestamp', crawl: 'crawl', caseId: 'case_id', nextRunAt: 'next_run_at' };
  const sets = [];
  const params = [];
  for (const [key, column] of Object.entries(columns)) {
    if (fields[key] === undefined) continue;
    sets.push(`${column} = ?`);
    if (key === 'paused') params.push(fields[key] ? 1 : 0);
    else if (key === 'qualifiedTimestamp') params.push(choiceToRow(fields[key]));
    else if (key === 'crawl') params.push(fields.crawl && JSON.stringify(fields.crawl));
    else if (key === 'urls') params.push(fields.urls && fields.urls.length > 1 ? JSON.stringify(fields.urls) : null);
    else params.push(fields[key]);
  }
  sets.push("updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')");

  const result = await db.prepare(
    `UPDATE schedules SET ${sets.join(', ')} WHERE id = ? AND tenant_id = ?`,
  ).bind(...params, id, tenantId).run();
  if ((result.meta.changes ?? 0) === 0) return null;
  if (fields.paused) await db.batch(cancelRunStatements(db, id));

  return getSchedule(db, id, tenantId);
}

/**
 * Count all schedules for a tenant.
 * Used to enforce the per-tenant schedule limit.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<number>}
 */
export async function countSchedules(db, tenantId) {
  const row = await db.prepare(
    'SELECT COUNT(*) AS total FROM schedules WHERE tenant_id = ?',
  ).bind(tenantId).first();
  return row?.total ?? 0;
}

/**
 * Fetch the unpaused schedules whose next_run_at is at or before the given timestamp.
 * Used by the Cron Trigger handler to find work due for execution; what is over the
 * limit comes in the next tick. Accounts take turns, the longest overdue schedule of
 * each first: an account can have any number of schedules, and they must not hold up
 * another's. Without the URLs, which can be 1 MB each: see getScheduleUrls().
 *
 * @param {D1Database} db
 * @param {string} asOf  ISO 8601 timestamp (e.g. new Date().toISOString())
 * @param {number} [limit]
 * @returns {Promise<{ id: string, tenant_id: string, url: string, name: string, cron: string, nextRunAt: string, qualifiedTimestamp: boolean|null, crawl: object|null, caseId: string|null }[]>}
 */
export async function getDueSchedules(db, asOf, limit = 500) {
  const rows = await db.prepare(
    `SELECT id, tenant_id, url, name, cron, next_run_at, qualified_timestamp, crawl, case_id FROM schedules
     WHERE paused = 0 AND next_run_at <= ?
     ORDER BY ROW_NUMBER() OVER (PARTITION BY tenant_id ORDER BY next_run_at, id), next_run_at, id LIMIT ?`,
  ).bind(asOf, limit).all();
  return (rows.results ?? []).map((row) => ({
    id: row.id,
    tenant_id: row.tenant_id,
    url: row.url,
    name: row.name,
    cron: row.cron,
    nextRunAt: row.next_run_at,
    qualifiedTimestamp: choiceFromRow(row.qualified_timestamp),
    crawl: row.crawl ? JSON.parse(row.crawl) : null,
    caseId: row.case_id ?? null,
  }));
}

/**
 * All URLs of a schedule, in order.
 *
 * @param {D1Database} db
 * @param {string} id  Schedule ID
 * @returns {Promise<string[]>}
 */
export async function getScheduleUrls(db, id) {
  const row = await db.prepare('SELECT url, urls FROM schedules WHERE id = ?').bind(id).first();
  return row.urls ? JSON.parse(row.urls) : [row.url];
}

/**
 * Move a due schedule to its next run, before its run starts. Only one caller gets
 * true: a second tick, or a schedule paused or changed in between, finds another
 * next_run_at. So an error after this can't start the run again each minute.
 *
 * @param {D1Database} db
 * @param {{ id: string, nextRunAt: string }} schedule  As read by getDueSchedules
 * @param {string} nextRunAt  ISO 8601 timestamp of the next run
 * @returns {Promise<boolean>}
 */
export async function claimDueSchedule(db, schedule, nextRunAt) {
  const result = await db.prepare(
    `UPDATE schedules
     SET next_run_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ? AND paused = 0 AND next_run_at = ?`,
  ).bind(nextRunAt, schedule.id, schedule.nextRunAt).run();
  return result.meta.changes > 0;
}

/**
 * Count a skipped start on the run of a schedule that still has pages waiting to
 * be started, or that crawls and has not ended.
 *
 * @param {D1Database} db
 * @param {string} id  Schedule ID
 * @returns {Promise<boolean>}  false when the next run may start
 */
export async function skipStartIfWaiting(db, id) {
  const result = await db.prepare(
    `UPDATE crawls SET skipped_starts = skipped_starts + 1 WHERE id = ${NEWEST_RUN} AND (${PAGES_WAIT} OR (scope <> 'list' AND finished_at IS NULL))`,
  ).bind(id).run();
  return result.meta.changes > 0;
}

/**
 * Record a run that captured nothing, because the account can't capture.
 *
 * @param {D1Database} db
 * @param {string} id  Schedule ID
 * @param {string} at  ISO 8601 timestamp of the run
 */
export async function markScheduleSkipped(db, id, at) {
  await db.prepare(
    "UPDATE schedules SET last_run_at = ?, last_capture_id = NULL, last_capture_status = 'skipped' WHERE id = ?",
  ).bind(at, id).run();
}

/**
 * Return how many schedules a tenant may create: the limit the operator set for
 * it, or null. By default there is none, because the quota and the pace bound what
 * schedules can do (phase 0288). Pure function -- no DB call.
 *
 * @param {object|null} tenantConfig  From getTenantConfig(), may be null
 * @returns {number|null}
 */
export function getEffectiveScheduleLimit(tenantConfig) {
  return tenantConfig?.schedules?.maxSchedules ?? null;
}

// ---------------------------------------------------------------------------
// Threat intelligence / quarantine operations
// ---------------------------------------------------------------------------

/**
 * Set the threat_check result on a capture (called during capture creation).
 * Also stamps last_threat_check_at so the re-scan cron ignores this capture
 * until the check interval has elapsed.
 *
 * @param {D1Database} db
 * @param {string} captureId
 * @param {'pass'|'unavailable'} value
 * @returns {Promise<void>}
 */
export async function setCaptureThreatCheck(db, captureId, value) {
  const now = new Date().toISOString();
  await db.prepare(
    `UPDATE captures
     SET threat_check = ?, last_threat_check_at = ?
     WHERE id = ?`,
  ).bind(value, now, captureId).run();
}

/**
 * SQL condition (on `captures`) that leaves out captures an operator released
 * from quarantine. The re-scan neither checks nor quarantines them again, so a
 * release holds even while Web Risk still lists the URL (backlog #65).
 */
const NOT_RELEASED_BY_OPERATOR =
  `NOT EXISTS (SELECT 1 FROM threat_checks t WHERE t.capture_id = captures.id AND t.source = 'operator')`;

/**
 * Release a quarantined capture, or with byUrl every quarantined capture of
 * its URL across tenants. Clears the quarantine columns and writes a 'safe'
 * threat_checks row with source 'operator' for each released capture, in one
 * batch.
 *
 * @param {D1Database} db
 * @param {string} captureId
 * @param {{ byUrl?: boolean }} [options]
 * @returns {Promise<null | { url: string, quarantined: boolean, released: Array<{ captureId: string, tenantId: string }> }>}
 *   null when the capture does not exist; quarantined false (nothing released)
 *   when it is not quarantined.
 */
export async function releaseQuarantine(db, captureId, { byUrl = false } = {}) {
  const capture = await db.prepare(
    'SELECT id, tenant_id, url, quarantined FROM captures WHERE id = ?',
  ).bind(captureId).first();
  if (!capture) return null;
  if (!capture.quarantined) return { url: capture.url, quarantined: false, released: [] };

  const targets = byUrl
    ? (await db.prepare(
      'SELECT id, tenant_id FROM captures WHERE url = ? AND quarantined = 1 ORDER BY id',
    ).bind(capture.url).all()).results
    : [capture];

  const now = new Date().toISOString();
  const statements = [];
  for (const target of targets) {
    statements.push(
      db.prepare(
        `UPDATE captures SET quarantined = 0, quarantine_reason = NULL, quarantined_at = NULL
         WHERE id = ?`,
      ).bind(target.id),
      db.prepare(
        `INSERT INTO threat_checks (capture_id, checked_at, verdict, threat_types, source)
         VALUES (?, ?, 'safe', NULL, 'operator')`,
      ).bind(target.id, now),
    );
  }
  await db.batch(statements);

  return {
    url: capture.url,
    quarantined: true,
    released: targets.map(target => ({ captureId: target.id, tenantId: target.tenant_id })),
  };
}

/**
 * Quarantine a single complete, non-quarantined capture by ID.
 * Sets quarantined=1, quarantine_reason, quarantined_at, and inserts an
 * audit row into threat_checks. Both writes run atomically via db.batch().
 * The WHERE clause is idempotent: a second call on an already-quarantined
 * capture produces zero changes and no duplicate audit row.
 *
 * Used by the re-scan handler when quarantining by URL is not desired
 * (e.g. when only a specific snapshot needs to be blocked).
 *
 * @param {D1Database} db
 * @param {string} captureId
 * @param {string} reason        Threat type string (e.g. 'MALWARE')
 * @param {string|null} threatTypes  Raw threat type string(s) from provider
 * @returns {Promise<number>}  Rows affected on the captures UPDATE (0 = no-op)
 */
export async function quarantineCapture(db, captureId, reason, threatTypes) {
  const now = new Date().toISOString();
  const [captureResult] = await db.batch([
    db.prepare(
      `UPDATE captures
       SET quarantined = 1, quarantine_reason = ?, quarantined_at = ?
       WHERE id = ? AND status = 'complete' AND quarantined = 0`,
    ).bind(reason, now, captureId),
    db.prepare(
      `INSERT INTO threat_checks (capture_id, checked_at, verdict, threat_types)
       VALUES (?, ?, 'threat', ?)`,
    ).bind(captureId, now, threatTypes ?? null),
  ]);
  return captureResult.meta.changes ?? 0;
}

/**
 * Quarantine ALL complete, non-quarantined captures sharing a given URL.
 * Returns an array of { captureId, tenantId } objects for every row that was
 * updated -- callers use this to dispatch quarantine webhooks per tenant.
 * Uses db.batch() for atomicity: SELECT + batch of UPDATE/INSERT statements.
 *
 * @param {D1Database} db
 * @param {string} url
 * @param {string} reason        Threat type string (e.g. 'MALWARE')
 * @param {string|null} threatTypes  Raw threat type string(s) from provider
 * @returns {Promise<Array<{ captureId: string, tenantId: string }>>}
 */
export async function quarantineCapturesByUrl(db, url, reason, threatTypes) {
  // Fetch the captures to quarantine first so we can return tenantId per capture
  // and build the batch update list.
  const { results } = await db.prepare(
    `SELECT id, tenant_id FROM captures
     WHERE url = ? AND status = 'complete' AND quarantined = 0
       AND ${NOT_RELEASED_BY_OPERATOR}`,
  ).bind(url).all();

  if (!results || results.length === 0) return [];

  const now = new Date().toISOString();
  const statements = [];

  for (const row of results) {
    statements.push(
      db.prepare(
        `UPDATE captures
         SET quarantined = 1, quarantine_reason = ?, quarantined_at = ?
         WHERE id = ? AND status = 'complete' AND quarantined = 0`,
      ).bind(reason, now, row.id),
    );
    statements.push(
      db.prepare(
        `INSERT INTO threat_checks (capture_id, checked_at, verdict, threat_types)
         VALUES (?, ?, 'threat', ?)`,
      ).bind(row.id, now, threatTypes ?? null),
    );
  }

  await db.batch(statements);

  return results.map(row => ({ captureId: row.id, tenantId: row.tenant_id }));
}

/**
 * Record a completed threat check for a capture and advance its last_threat_check_at
 * timestamp. Both the audit insert and the timestamp update run atomically via
 * db.batch(). Called for 'safe' and 'threat' verdicts alike.
 *
 * @param {D1Database} db
 * @param {string} captureId
 * @param {'safe'|'threat'} verdict
 * @param {string|null} threatTypes  Raw threat type string(s); NULL on 'safe'
 * @returns {Promise<void>}
 */
export async function recordThreatCheck(db, captureId, verdict, threatTypes) {
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(
      `INSERT INTO threat_checks (capture_id, checked_at, verdict, threat_types)
       VALUES (?, ?, ?, ?)`,
    ).bind(captureId, now, verdict, threatTypes ?? null),
    db.prepare(
      `UPDATE captures SET last_threat_check_at = ? WHERE id = ?`,
    ).bind(now, captureId),
  ]);
}

/**
 * Return captures that need a threat re-scan.
 * Selects complete, non-quarantined captures whose last_threat_check_at is
 * either NULL (never checked) or older than the given olderThan timestamp.
 * Results are de-duplicated by URL so the cron handler checks each URL once
 * regardless of how many captures share it.
 *
 * SQLite ASC ordering puts NULLs first, so never-checked captures are always
 * processed before recently-checked ones.
 *
 * @param {D1Database} db
 * @param {string} olderThan  ISO 8601 timestamp -- captures checked before this are included
 * @param {number} [limit=500]  Maximum rows to return (API call budget control)
 * @returns {Promise<Array<{ captureId: string, url: string, tenantId: string }>>}
 */
export async function listCapturesNeedingThreatCheck(db, olderThan, limit = 500) {
  const { results } = await db.prepare(
    `SELECT MIN(id) AS capture_id, url, MIN(tenant_id) AS tenant_id
     FROM captures
     WHERE status = 'complete'
       AND quarantined = 0
       AND ${NOT_RELEASED_BY_OPERATOR}
       AND (last_threat_check_at IS NULL OR last_threat_check_at < ?)
     GROUP BY url
     ORDER BY MIN(last_threat_check_at) ASC
     LIMIT ?`,
  ).bind(olderThan, limit).all();

  return (results ?? []).map(row => ({
    captureId: row.capture_id,
    url: row.url,
    tenantId: row.tenant_id,
  }));
}

// ---------------------------------------------------------------------------
// Change detection
// ---------------------------------------------------------------------------

/**
 * Find the most recent complete capture for a schedule created before the
 * given capture, for the same URL. Uses two sequential queries to avoid
 * OFFSET-based fragility with historical data. Same URL only (phase 0132):
 * after a schedule's URL is edited, the next capture starts a new baseline
 * instead of being compared with a different page.
 *
 * @param {D1Database} db
 * @param {string} scheduleId
 * @param {string} captureId  The current capture to look behind
 * @returns {Promise<string|null>}  The previous capture's ID, or null if none
 */
export async function getPreviousCaptureId(db, scheduleId, captureId) {
  const current = await db.prepare(
    'SELECT created_at, url FROM captures WHERE id = ?',
  ).bind(captureId).first();
  if (!current) return null;

  const previous = await db.prepare(
    `SELECT id FROM captures
     WHERE schedule_id = ? AND url = ? AND status = 'complete' AND created_at < ?
     ORDER BY created_at DESC LIMIT 1`,
  ).bind(scheduleId, current.url, current.created_at).first();

  return previous?.id ?? null;
}

/**
 * Persist a JSON change summary on a capture record. Called asynchronously
 * after capture completion once the diff has been computed.
 *
 * @param {D1Database} db
 * @param {string} captureId
 * @param {object} summary  Plain JS object matching the change_summary JSON schema
 * @returns {Promise<void>}
 */
export async function setChangeSummary(db, captureId, summary) {
  await db.prepare(
    'UPDATE captures SET change_summary = ? WHERE id = ?',
  ).bind(JSON.stringify(summary), captureId).run();
}

// ---------------------------------------------------------------------------
// Admin dashboard operations
// ---------------------------------------------------------------------------

/**
 * List all tenants with their current-period usage counters in a single query.
 * Active key count is included as a correlated subquery so no second round-trip
 * is needed. Tenants with no usage row for the period return zeroed counters via
 * COALESCE.
 *
 * @param {D1Database} db
 * @param {string} period  'YYYY-MM' billing period (use computePeriod() for current)
 * @returns {Promise<Array<{
 *   id: string,
 *   tier: string,
 *   billingStatus: string,
 *   paymentMethodAddedAt: string|null,
 *   eidasQualified: boolean,
 *   config: string|null,
 *   createdAt: string,
 *   captureCount: number,
 *   storageBytes: number,
 *   apiCallCount: number,
 *   eidasCaptureCount: number,
 *   keyCount: number
 * }>>}
 */
export async function listTenantsWithUsage(db, period) {
  const { results } = await db.prepare(
    `SELECT
       t.id,
       t.tier,
       t.billing_status,
       t.payment_method_added_at,
       t.eidas_qualified,
       t.config,
       t.created_at,
       COALESCE(u.capture_count, 0) AS capture_count,
       COALESCE(u.storage_bytes, 0) AS storage_bytes,
       COALESCE(u.api_call_count, 0) AS api_call_count,
       COALESCE(u.eidas_capture_count, 0) AS eidas_capture_count,
       (SELECT COUNT(*) FROM api_keys ak WHERE ak.tenant_id = t.id AND ak.revoked = 0) AS key_count
     FROM tenants t
     LEFT JOIN usage_counters u
       ON u.tenant_id = t.id AND u.period = ?
     ORDER BY t.created_at DESC`,
  ).bind(period).all();

  return (results ?? []).map(row => ({
    id: row.id,
    tier: row.tier,
    billingStatus: row.billing_status,
    paymentMethodAddedAt: row.payment_method_added_at ?? null,
    eidasQualified: Boolean(row.eidas_qualified),
    config: row.config ?? null,
    createdAt: row.created_at,
    captureCount: row.capture_count,
    storageBytes: row.storage_bytes,
    apiCallCount: row.api_call_count,
    eidasCaptureCount: row.eidas_capture_count,
    keyCount: row.key_count,
  }));
}

/**
 * Return comprehensive data for a single tenant in one db.batch() round-trip:
 * the tenant row, recent usage history, and active API key summaries.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {number} [periodLimit=6]  Number of billing periods of history to return
 * @returns {Promise<{
 *   tenant: object,
 *   usageHistory: object[],
 *   keys: object[]
 * }|null>}  null if the tenant does not exist
 */
export async function getTenantDetail(db, tenantId, periodLimit = 6) {
  const [tenantResult, usageResult, keysResult] = await db.batch([
    db.prepare('SELECT * FROM tenants WHERE id = ?').bind(tenantId),
    db.prepare(
      `SELECT period, capture_count, storage_bytes, api_call_count, eidas_capture_count, updated_at
       FROM usage_counters WHERE tenant_id = ? ORDER BY period DESC LIMIT ?`,
    ).bind(tenantId, periodLimit),
    db.prepare(
      `SELECT key_hash, name, scopes, created_at, created_by
       FROM api_keys WHERE tenant_id = ? AND revoked = 0 ORDER BY created_at DESC`,
    ).bind(tenantId),
  ]);

  const tenantRow = tenantResult.results?.[0] ?? null;
  if (!tenantRow) return null;

  const tenant = {
    id: tenantRow.id,
    tier: tenantRow.tier,
    billingStatus: tenantRow.billing_status,
    gracePeriodEnd: tenantRow.grace_period_end ?? null,
    paymentMethodAddedAt: tenantRow.payment_method_added_at ?? null,
    stripeCustomerId: tenantRow.stripe_customer_id ?? null,
    eidasQualified: Boolean(tenantRow.eidas_qualified),
    deletionRequestedAt: tenantRow.deletion_requested_at ?? null,
    config: tenantRow.config ?? null,
    createdAt: tenantRow.created_at,
    updatedAt: tenantRow.updated_at ?? null,
  };

  const usageHistory = (usageResult.results ?? []).map(row => ({
    period: row.period,
    captureCount: row.capture_count,
    storageBytes: row.storage_bytes,
    apiCallCount: row.api_call_count,
    eidasCaptureCount: row.eidas_capture_count ?? 0,
    updatedAt: row.updated_at ?? null,
  }));

  const keys = (keysResult.results ?? []).map(row => ({
    keyHash: row.key_hash,
    name: row.name,
    scopes: JSON.parse(row.scopes),
    createdAt: row.created_at,
    createdBy: row.created_by,
  }));

  return { tenant, usageHistory, keys };
}

/**
 * Return platform-wide aggregate statistics in a single db.batch() round-trip.
 * Tenant breakdown and usage aggregates are fetched simultaneously and merged
 * into a flat result object.
 *
 * @param {D1Database} db
 * @param {string} period  'YYYY-MM' billing period for current-period metrics
 * @returns {Promise<{
 *   totalTenants: number,
 *   tenantsByTier: { free: number, pro: number },
 *   tenantsByBillingStatus: { active: number, gracePeriod: number, blocked: number },
 *   totalCapturesCurrentPeriod: number,
 *   totalCapturesAllTime: number,
 *   currentPeriodStorageBytes: number,
 *   totalEidasCaptures: number,
 *   activeApiKeys: number
 * }>}
 */
export async function getOverviewStats(db, period) {
  const [tenantsResult, usageResult] = await db.batch([
    db.prepare(
      `SELECT
         COUNT(*) AS total_tenants,
         SUM(CASE WHEN tier = 'free' THEN 1 ELSE 0 END) AS free_count,
         SUM(CASE WHEN tier = 'pro' THEN 1 ELSE 0 END) AS pro_count,
         SUM(CASE WHEN billing_status = 'active' THEN 1 ELSE 0 END) AS active_count,
         SUM(CASE WHEN billing_status = 'grace_period' THEN 1 ELSE 0 END) AS grace_count,
         SUM(CASE WHEN billing_status = 'blocked' THEN 1 ELSE 0 END) AS blocked_count,
         (SELECT COUNT(*) FROM api_keys WHERE revoked = 0) AS active_api_keys
       FROM tenants`,
    ),
    db.prepare(
      `SELECT
         SUM(CASE WHEN period = ? THEN capture_count ELSE 0 END) AS current_captures,
         SUM(capture_count) AS all_time_captures,
         SUM(CASE WHEN period = ? THEN storage_bytes ELSE 0 END) AS current_storage,
         SUM(CASE WHEN period = ? THEN eidas_capture_count ELSE 0 END) AS current_eidas_captures
       FROM usage_counters`,
    ).bind(period, period, period),
  ]);

  const t = tenantsResult.results?.[0] ?? {};
  const u = usageResult.results?.[0] ?? {};

  return {
    totalTenants: t.total_tenants ?? 0,
    tenantsByTier: {
      free: t.free_count ?? 0,
      pro: t.pro_count ?? 0,
    },
    tenantsByBillingStatus: {
      active: t.active_count ?? 0,
      gracePeriod: t.grace_count ?? 0,
      blocked: t.blocked_count ?? 0,
    },
    totalCapturesCurrentPeriod: u.current_captures ?? 0,
    totalCapturesAllTime: u.all_time_captures ?? 0,
    currentPeriodStorageBytes: u.current_storage ?? 0,
    totalEidasCaptures: u.current_eidas_captures ?? 0,
    activeApiKeys: t.active_api_keys ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Account deletion (phase 0152)
// ---------------------------------------------------------------------------

/** Days between a deletion request and the purge (data-retention page). */
export const DELETION_GRACE_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** When an account is deleted for which this was asked at `deletionRequestedAt`. */
export function deletionDate(deletionRequestedAt) {
  return new Date(Date.parse(deletionRequestedAt) + DELETION_GRACE_DAYS * DAY_MS).toISOString();
}

/** Requests from this time or earlier are due at `now`. */
export function dueBefore(now) {
  return new Date(now.getTime() - DELETION_GRACE_DAYS * DAY_MS).toISOString();
}

/**
 * Record a deletion request. A pending request keeps its first date.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<string|null>} deletion_requested_at, or null for an unknown tenant
 */
export async function requestTenantDeletion(db, tenantId) {
  const row = await db.prepare(
    `UPDATE tenants SET deletion_requested_at = COALESCE(deletion_requested_at, ?)
     WHERE id = ? RETURNING deletion_requested_at`,
  ).bind(new Date().toISOString(), tenantId).first();
  return row ? row.deletion_requested_at : null;
}

/**
 * Withdraw a deletion request.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string|null} [madeAfter]  Not one made at this time or before
 * @returns {Promise<boolean>} false for an unknown tenant, and for a request made before
 */
export async function cancelTenantDeletion(db, tenantId, madeAfter = null) {
  const row = await db.prepare(
    `UPDATE tenants SET deletion_requested_at = NULL
     WHERE id = ?1 AND (?2 IS NULL OR deletion_requested_at IS NULL OR deletion_requested_at > ?2) RETURNING id`,
  ).bind(tenantId, madeAfter).first();
  return row !== null;
}

/**
 * The accounts to delete, the oldest request first.
 *
 * @param {D1Database} db
 * @param {string} before  From dueBefore()
 * @returns {Promise<string[]>} Tenant ids
 */
export async function listDueDeletions(db, before) {
  const { results } = await db.prepare(
    'SELECT id FROM tenants WHERE deletion_requested_at <= ? ORDER BY deletion_requested_at',
  ).bind(before).all();
  return results.map((row) => row.id);
}

/**
 * Where to write to the owner of an account: the address of the email sign-in,
 * else the verified one for notifications.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<string|null>}
 */
export function ownerAddress(db, tenantId) {
  return db.prepare(
    `SELECT COALESCE((SELECT email FROM email_users WHERE tenant_id = ?1 LIMIT 1),
                     (SELECT email FROM notification_preferences WHERE tenant_id = ?1 AND email_verified = 1)) AS email`,
  ).bind(tenantId).first('email');
}

/**
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<{ deletionRequestedAt: string|null, stripeCustomerId: string|null }|null>}
 *   null for an unknown tenant
 */
export async function getTenantDeletion(db, tenantId) {
  const row = await db.prepare(
    'SELECT deletion_requested_at, stripe_customer_id FROM tenants WHERE id = ?',
  ).bind(tenantId).first();
  if (!row) return null;
  return { deletionRequestedAt: row.deletion_requested_at ?? null, stripeCustomerId: row.stripe_customer_id ?? null };
}

/**
 * R2 keys of a tenant's capture artifacts and WACZ bundles, from the capture rows,
 * and of the signed lists of its crawls.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<{ captureCount: number, keys: string[] }>}
 */
export async function listTenantObjectKeys(db, tenantId) {
  const [{ results }, lists] = await db.batch([
    db.prepare('SELECT artifacts, wacz FROM captures WHERE tenant_id = ?').bind(tenantId),
    db.prepare('SELECT id, manifest_hash FROM crawls WHERE tenant_id = ? AND manifest_hash IS NOT NULL').bind(tenantId),
  ]);
  // As listKey() in src/crawl-manifest.js
  const keys = lists.results.map((crawl) => `crawls/${crawl.id}/${crawl.manifest_hash}.zip`);
  for (const row of results) {
    const artifacts = row.artifacts ? JSON.parse(row.artifacts) : {};
    for (const key of Object.values(artifacts)) {
      if (typeof key === 'string') keys.push(key);
    }
    const wacz = row.wacz ? JSON.parse(row.wacz) : null;
    if (wacz?.key) keys.push(wacz.key);
  }
  return { captureCount: results.length, keys };
}

/**
 * Delete every row that belongs to a tenant, children before parents, in one
 * batch (a single transaction). Sign-in links are found through the tenant's
 * email address, threat checks through its captures.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<void>}
 */
export async function deleteTenantRows(db, tenantId) {
  await db.batch([
    db.prepare('DELETE FROM threat_checks WHERE capture_id IN (SELECT id FROM captures WHERE tenant_id = ?)').bind(tenantId),
    db.prepare('DELETE FROM login_tokens WHERE email IN (SELECT email FROM email_users WHERE tenant_id = ?)').bind(tenantId),
    db.prepare('DELETE FROM sessions WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM case_items WHERE case_id IN (SELECT id FROM cases WHERE tenant_id = ?)').bind(tenantId),
    db.prepare('DELETE FROM case_records WHERE case_id IN (SELECT id FROM cases WHERE tenant_id = ?)').bind(tenantId),
    db.prepare('DELETE FROM cases WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM captures WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM deleted_captures WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM crawl_pages WHERE crawl_id IN (SELECT id FROM crawls WHERE tenant_id = ?)').bind(tenantId),
    db.prepare('DELETE FROM crawls WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM schedules WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM change_events WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM change_watches WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM webhooks WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM api_keys WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM usage_counters WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM sites WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM site_ownership WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM file_records WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM notification_sent WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM notification_preferences WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM github_users WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM email_users WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM tenants WHERE id = ?').bind(tenantId),
  ]);
}

// ---------------------------------------------------------------------------
// Everything of an account, for its owner to download (phase 0356)
// ---------------------------------------------------------------------------

/**
 * Captures of a tenant, oldest first, each with the tenant's cases it is in.
 * Captures of the same millisecond are in id order.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {{ after?: object|null, from?: string, to?: string, limit: number }} range
 *   after: go on after this capture, which may be gone by now. from, to: ids of the
 *   first and the last one; no rows when the tenant doesn't have one of them
 * @returns {Promise<object[]>}  As from getCapture, with `cases`
 */
export async function listCapturesForExport(db, tenantId, { after = null, from, to, limit }) {
  const position = '(SELECT created_at, id FROM captures WHERE id = ? AND tenant_id = ?)';
  const ends = [
    ...(after ? [['> (?, ?)', after.createdAt, after.captureId]] : []),
    ...(from ? [[`>= ${position}`, from, tenantId]] : []),
    ...(to ? [[`<= ${position}`, to, tenantId]] : []),
  ];
  const { results } = await db.prepare(
    `SELECT cap.id, cap.tenant_id, cap.url, cap.status, cap.created_at, cap.completed_at, cap.failed_at, cap.error, cap.retryable,
            cap.render_quality, cap.render, cap.wacz, cap.artifacts, cap.capture_settings, cap.quarantined, cap.quarantined_at,
            (SELECT json_group_array(json_object('id', c.id, 'name', c.name, 'itemNo', i.item_no, 'note', i.note))
             FROM case_items i JOIN cases c ON c.id = i.case_id AND c.tenant_id = cap.tenant_id WHERE i.capture_id = cap.id) AS cases
     FROM captures cap
     WHERE cap.tenant_id = ? ${ends.map(([end]) => `AND (cap.created_at, cap.id) ${end}`).join(' ')}
     ORDER BY cap.created_at, cap.id LIMIT ?`,
  ).bind(tenantId, ...ends.flatMap(([, ...values]) => values), limit).all();
  return results.map((row) => ({ ...rowToCapture(row), cases: JSON.parse(row.cases) }));
}

/**
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<{ id: string, name: string, description: string, createdAt: string, updatedAt: string }[]>}
 */
export async function listCasesForExport(db, tenantId) {
  const { results } = await db.prepare(
    'SELECT id, name, description, created_at AS createdAt, updated_at AS updatedAt FROM cases WHERE tenant_id = ? ORDER BY created_at, id',
  ).bind(tenantId).all();
  return results;
}

// ---------------------------------------------------------------------------
// File records (phase 0296). A record is visible to its account only: every
// function here takes the tenant, and none finds a row without it.
// ---------------------------------------------------------------------------

/**
 * @param {D1Database} db
 * @param {object} row  All columns of file_records
 * @param {string|null} [caseId]  Case the record goes into; ignored when the tenant has no such case
 * @returns {Promise<void>}
 */
export async function insertFileRecord(db, row, caseId = null) {
  const columns = [
    'id', 'tenant_id', 'created_at', 'tool', 'note', 'file_count', 'total_bytes', 'bundle_hash', 'key_id',
    'timestamp_status', 'qualified_timestamp_status', 'datapackage', 'digest',
  ];
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(row.tenant_id),
    db.prepare(`INSERT INTO file_records (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
      .bind(...columns.map((column) => row[column])),
    ...(caseId ? addCaseRecordStatements(db, row.tenant_id, caseId, [row.id], row.created_at) : []),
  ]);
}

// The tenant's cases a record is in, as JSON
const RECORD_CASES = `(
  SELECT json_group_array(json_object('id', c.id, 'name', c.name, 'itemNo', i.item_no))
  FROM case_records i JOIN cases c ON c.id = i.case_id AND c.tenant_id = r.tenant_id WHERE i.record_id = r.id) AS cases`;

/**
 * @param {D1Database} db
 * @param {string} id
 * @param {string} tenantId
 * @returns {Promise<object|null>} The row, or null for an unknown id and for another tenant's
 */
export function getFileRecord(db, id, tenantId) {
  return db.prepare(`SELECT r.*, ${RECORD_CASES} FROM file_records r WHERE r.id = ? AND r.tenant_id = ?`).bind(id, tenantId).first();
}

/**
 * A tenant's records, newest first. Records of the same millisecond are in id
 * order, so a page can start after any of them.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {{ limit: number, after?: { createdAt: string, id: string }|null }} opts
 * @returns {Promise<{ rows: object[], hasMore: boolean }>}
 */
export async function listFileRecords(db, tenantId, { limit, after }) {
  const { results } = await db.prepare(
    `SELECT r.*, ${RECORD_CASES} FROM file_records r
     WHERE r.tenant_id = ? ${after ? 'AND (r.created_at < ? OR (r.created_at = ? AND r.id > ?))' : ''}
     ORDER BY r.created_at DESC, r.id LIMIT ?`,
  ).bind(tenantId, ...(after ? [after.createdAt, after.createdAt, after.id] : []), limit + 1).all();
  return { rows: results.slice(0, limit), hasMore: results.length > limit };
}

/**
 * Deletes a record. It leaves its cases by ON DELETE CASCADE, and they count as changed.
 *
 * @param {D1Database} db
 * @param {string} id
 * @param {string} tenantId
 * @returns {Promise<boolean>} false for an unknown id and for another tenant's
 */
export async function deleteFileRecord(db, id, tenantId) {
  const [, { meta }] = await db.batch([
    db.prepare('UPDATE cases SET updated_at = ? WHERE tenant_id = ? AND id IN (SELECT case_id FROM case_records WHERE record_id = ?)')
      .bind(new Date().toISOString(), tenantId, id),
    db.prepare('DELETE FROM file_records WHERE id = ? AND tenant_id = ?').bind(id, tenantId),
  ]);
  return meta.changes > 0;
}

// ---------------------------------------------------------------------------
// Sites (phase 0222): an account's captures of one host, grouped by URL
// ---------------------------------------------------------------------------

/**
 * Per-URL rows of one host: complete captures, versions, first and last complete
 * capture, the latest text change, and the latest capture of any status with the
 * page state derived from it. Versions are counted per window size, from the
 * captures that show the page (src/page-version.js), and the highest number
 * counts: a page seen at two sizes has not changed because of that. The oldest
 * such capture starts version 1 as in buildPageHistory, also when it is marked as
 * changed because the one before it was deleted (phase 0318).
 * Used by listSitePages and getSiteSummary.
 */
const SITE_PAGES_CTE = `
  WITH c AS (
    SELECT url, id, status, COALESCE(completed_at, created_at) AS captured_at, quarantined, render_quality, text_changed,
           CAST(json_extract(render, '$.httpStatus') AS INTEGER) AS http_status,
           ${windowSql()} AS window_size, ${showsPageSql()} AS shows_page,
           ROW_NUMBER() OVER (PARTITION BY url ORDER BY created_at DESC, id DESC) AS rn
    FROM captures
    WHERE tenant_id = ? AND host = ?
  ),
  marked AS (
    SELECT *, shows_page = 1 AND text_changed IS 1 AND COALESCE(SUM(shows_page) OVER (
             PARTITION BY url, window_size ORDER BY rn DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) > 0 AS is_change
    FROM c
  ),
  pages AS (
    SELECT agg.url, agg.captures, agg.versions, agg.first_capture_at, agg.last_capture_at,
           COALESCE(agg.last_change_at, agg.first_capture_at) AS last_change_at, agg.changes,
           l.id AS last_id, l.status AS last_status, l.http_status AS last_http_status,
           l.render_quality AS last_render_quality,
           CASE
             WHEN l.status = 'pending' THEN 'capturing'
             WHEN l.status = 'failed' THEN 'failed'
             WHEN l.quarantined = 1 THEN 'quarantined'
             WHEN l.http_status >= 400 THEN 'error_status'
             WHEN l.render_quality = 'partial' THEN 'partial'
             ELSE 'on_record'
           END AS state
    FROM (
      SELECT url, SUM(captures) AS captures, MAX(versions) AS versions, SUM(changes) AS changes,
             MIN(first_capture_at) AS first_capture_at, MAX(last_capture_at) AS last_capture_at, MAX(last_change_at) AS last_change_at
      FROM (
        SELECT url,
               SUM(status = 'complete') AS captures,
               IIF(SUM(shows_page) > 0, 1 + SUM(is_change), 0) AS versions,
               SUM(is_change) AS changes,
               MIN(CASE WHEN status = 'complete' THEN captured_at END) AS first_capture_at,
               MAX(CASE WHEN status = 'complete' THEN captured_at END) AS last_capture_at,
               MAX(CASE WHEN is_change THEN captured_at END) AS last_change_at
        FROM marked GROUP BY url, window_size
      ) GROUP BY url
    ) agg
    JOIN c l ON l.url = agg.url AND l.rn = 1
  )`;

export const SITE_PAGE_STATES = ['on_record', 'capturing', 'failed', 'error_status', 'partial', 'quarantined'];
const ATTENTION_STATES = "('failed', 'error_status', 'partial')";

/**
 * The hosts an account has captures of, most pages first.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @returns {Promise<Array<{ host: string, pages: number, captures: number, lastCaptureAt: string|null }>>}
 */
/** Pages the last check read in the sitemap, or null without a readable check. */
function sitemapPagesOf(set) {
  const lc = set ? parseJson(set.last_check) : null;
  return lc && !lc.error && Number.isInteger(lc.pagesRead) ? lc.pagesRead : null;
}

/**
 * The account's sites: hosts it has captures of, plus hosts with settings and
 * no capture yet. Sites with settings come first (sites PR 28), with how they
 * are kept current and how many pages need attention; the rest by pages.
 * Every site carries its ownership status, or null.
 */
export async function listSites(db, tenantId) {
  const [caps, sets, owns] = await db.batch([
    db.prepare(
      `SELECT host, COUNT(DISTINCT url) AS pages, SUM(status = 'complete') AS captures,
              COUNT(DISTINCT CASE WHEN status = 'complete' THEN url END) AS captured_pages,
              MAX(CASE WHEN status = 'complete' THEN COALESCE(completed_at, created_at) END) AS last_capture_at
       FROM captures WHERE tenant_id = ? AND host IS NOT NULL
       GROUP BY host ORDER BY pages DESC, host ASC LIMIT 1000`,
    ).bind(tenantId),
    db.prepare('SELECT host, hook_token_hash, daily_check, last_check FROM sites WHERE tenant_id = ?').bind(tenantId),
    db.prepare('SELECT * FROM site_ownership WHERE tenant_id = ?').bind(tenantId),
  ]);
  const settings = new Map((sets.results ?? []).map((r) => [r.host, r]));
  const ownership = new Map((owns.results ?? []).map((r) => [r.host, rowToOwnership(r).status]));
  const byHost = new Map((caps.results ?? []).map((r) => [r.host, r]));
  for (const host of settings.keys()) {
    if (!byHost.has(host)) byHost.set(host, { host, pages: 0, captures: 0, captured_pages: 0, last_capture_at: null });
  }
  const sites = [...byHost.values()].map((r) => {
    const set = settings.get(r.host);
    return {
      host: r.host,
      pages: r.pages,
      captures: r.captures ?? 0,
      // Sites PR 50: the list says what the site page says.
      capturedPages: r.captured_pages ?? 0,
      sitemapPages: sitemapPagesOf(set),
      lastCaptureAt: r.last_capture_at ?? null,
      keptCurrent: set ? { onPublish: Boolean(set.hook_token_hash), dailyCheck: set.daily_check === 1 } : null,
      attention: set ? 0 : null,
      ownership: ownership.get(r.host) ?? null,
    };
  });
  // One query for each site that is set up (at most 100), in one round trip
  const counted = sites.filter((site) => site.keptCurrent && site.pages > 0);
  if (counted.length > 0) {
    const counts = await db.batch(counted.map((site) => db.prepare(
      `${SITE_PAGES_CTE} SELECT COUNT(*) AS n FROM pages WHERE state IN ${ATTENTION_STATES}`,
    ).bind(tenantId, site.host)));
    counted.forEach((site, i) => { site.attention = counts[i].results[0].n; });
  }
  return sites.sort((a, b) => (Number(Boolean(b.keptCurrent)) - Number(Boolean(a.keptCurrent)))
    || (b.pages - a.pages) || (a.host < b.host ? -1 : a.host > b.host ? 1 : 0));
}

/**
 * Totals of one host, or null when the account has no capture of it.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} host
 */
export async function getSiteSummary(db, tenantId, host) {
  const [totals, states] = await db.batch([
    db.prepare(
      `${SITE_PAGES_CTE}
       SELECT COUNT(*) AS pages, SUM(captures) AS captures, MIN(first_capture_at) AS first_capture_at,
              MAX(last_capture_at) AS last_capture_at,
              MAX(CASE WHEN changes > 0 THEN last_change_at END) AS last_change_at,
              SUM(state IN ${ATTENTION_STATES}) AS attention,
              SUM(captures > 0) AS captured_pages
       FROM pages`,
    ).bind(tenantId, host),
    db.prepare(`${SITE_PAGES_CTE} SELECT state, COUNT(*) AS n FROM pages GROUP BY state`).bind(tenantId, host),
  ]);
  const t = totals.results?.[0];
  if (!t || !t.pages) return null;
  const byState = Object.fromEntries([...SITE_PAGE_STATES, 'not_captured'].map((s) => [s, 0]));
  for (const r of states.results ?? []) byState[r.state] = r.n;
  return {
    host,
    pages: t.pages,
    captures: t.captures ?? 0,
    capturedPages: t.captured_pages ?? 0,
    firstCaptureAt: t.first_capture_at ?? null,
    lastCaptureAt: t.last_capture_at ?? null,
    lastChangeAt: t.last_change_at ?? null,
    states: byState,
    attention: t.attention ?? 0,
  };
}

/**
 * The pages of one host in URL order, after the `after` cursor.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} host
 * @param {{ state?: string, prefixes?: string[], after?: string, limit?: number }} [opts]
 *   state: a page state, 'attention' or 'changed'; prefixes: URL prefixes (one
 *   per scheme) the page URL must start with
 * @returns {Promise<{ rows: object[], hasMore: boolean }>}
 */
export async function listSitePages(db, tenantId, host, { state, prefixes, after, limit = 1000 } = {}) {
  const conditions = [];
  const params = [tenantId, host];
  if (state === 'attention') conditions.push(`state IN ${ATTENTION_STATES}`);
  else if (state === 'changed') conditions.push('changes > 0');
  else if (state) { conditions.push('state = ?'); params.push(state); }
  if (prefixes?.length) {
    conditions.push('(' + prefixes.map(() => "substr(url, 1, length(?)) = ?").join(' OR ') + ')');
    for (const p of prefixes) params.push(p, p);
  }
  if (after) { conditions.push('url > ?'); params.push(after); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { results } = await db.prepare(
    `${SITE_PAGES_CTE} SELECT *, (SELECT ${titleSql()} FROM captures WHERE id = last_id) AS last_title FROM pages ${where} ORDER BY url LIMIT ?`,
  ).bind(...params, limit + 1).all();
  const rows = results ?? [];
  return { rows: rows.slice(0, limit), hasMore: rows.length > limit };
}

// ---------------------------------------------------------------------------
// Site settings and the publish hook (phase 0224)
// ---------------------------------------------------------------------------

const parseJson = (v) => {
  try { return v ? JSON.parse(v) : null; } catch { return null; }
};

function rowToSite(r) {
  if (!r) return null;
  return {
    tenantId: r.tenant_id,
    host: r.host,
    sitemapUrl: r.sitemap_url,
    dailyCheck: r.daily_check === 1,
    maxCapturesPerCheck: r.max_captures_per_check,
    hookDelaySeconds: r.hook_delay_seconds,
    qualifiedTimestamp: choiceFromRow(r.qualified_timestamp),
    hook: r.hook_token_hash
      ? { createdAt: r.hook_created_at, lastCallAt: r.hook_last_call_at ?? null, lastCall: parseJson(r.hook_last_call) }
      : null,
    checkRequestedAt: r.check_requested_at ?? null,
    checkRequestMax: r.check_request_max ?? null,
    checkRequestQualified: choiceFromRow(r.check_request_qualified),
    lastCheckAt: r.last_check_at ?? null,
    lastCheck: parseJson(r.last_check),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function getSiteSettings(db, tenantId, host) {
  return rowToSite(await db.prepare('SELECT * FROM sites WHERE tenant_id = ? AND host = ?').bind(tenantId, host).first());
}

/** How many sites an account has set up, and whether it has a payment method. */
export async function countSiteSettings(db, tenantId) {
  const row = await db.prepare(
    `SELECT (SELECT COUNT(*) FROM sites WHERE tenant_id = ?1) AS used,
            (SELECT payment_method_added_at FROM tenants WHERE id = ?1) IS NOT NULL AS paying`,
  ).bind(tenantId).first();
  return { used: row.used, hasPaymentMethod: row.paying === 1 };
}

/**
 * Creates or changes a site's settings. Fields left undefined keep their
 * value (or the default for a new site). A null qualifiedTimestamp is a value:
 * it goes back to the account setting.
 */
export async function upsertSiteSettings(db, tenantId, host, { sitemapUrl, dailyCheck, maxCapturesPerCheck, hookDelaySeconds, qualifiedTimestamp }) {
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
    db.prepare(
      `INSERT INTO sites (tenant_id, host, sitemap_url, daily_check, max_captures_per_check, hook_delay_seconds, qualified_timestamp, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, host) DO UPDATE SET
         sitemap_url = COALESCE(?, sitemap_url),
         daily_check = COALESCE(?, daily_check),
         max_captures_per_check = COALESCE(?, max_captures_per_check),
         hook_delay_seconds = COALESCE(?, hook_delay_seconds),
         qualified_timestamp = CASE WHEN ? THEN ? ELSE qualified_timestamp END,
         updated_at = ?`,
    ).bind(
      tenantId, host,
      sitemapUrl ?? `https://${host}/sitemap.xml`,
      dailyCheck === undefined ? 0 : dailyCheck ? 1 : 0,
      maxCapturesPerCheck ?? 100,
      hookDelaySeconds ?? 60,
      choiceToRow(qualifiedTimestamp),
      now, now,
      sitemapUrl ?? null,
      dailyCheck === undefined ? null : dailyCheck ? 1 : 0,
      maxCapturesPerCheck ?? null,
      hookDelaySeconds ?? null,
      qualifiedTimestamp === undefined ? 0 : 1, choiceToRow(qualifiedTimestamp),
      now,
    ),
  ]);
  return getSiteSettings(db, tenantId, host);
}

export async function deleteSiteSettings(db, tenantId, host) {
  const r = await db.prepare('DELETE FROM sites WHERE tenant_id = ? AND host = ?').bind(tenantId, host).run();
  return (r.meta?.changes ?? 0) > 0;
}

/** Sets (or with null, removes) the hash of a site's hook token. */
export async function setSiteHookTokenHash(db, tenantId, host, tokenHash) {
  const now = new Date().toISOString();
  await db.prepare(
    `UPDATE sites SET hook_token_hash = ?, hook_created_at = ?, hook_last_call_at = NULL, hook_last_call = NULL, updated_at = ?
     WHERE tenant_id = ? AND host = ?`,
  ).bind(tokenHash, tokenHash ? now : null, now, tenantId, host).run();
}

export async function getSiteByHookTokenHash(db, tokenHash) {
  return rowToSite(await db.prepare('SELECT * FROM sites WHERE hook_token_hash = ?').bind(tokenHash).first());
}

export async function recordSiteHookCall(db, tenantId, host, at, summary) {
  await db.prepare('UPDATE sites SET hook_last_call_at = ?, hook_last_call = ? WHERE tenant_id = ? AND host = ?')
    .bind(at, JSON.stringify(summary), tenantId, host).run();
}

/**
 * Asks for a check. Stores the time of the newest request, so a request that
 * arrives while a check runs stays later than that check's start time and the
 * next check is due (sites PR 24). The 5-minute pace is in listSitesDueForCheck.
 */
export async function requestSiteCheck(db, tenantId, host, at, maxCaptures = null, qualifiedTimestamp = null) {
  // maxCaptures (sites PR 17): a cap for the next check only; a later request
  // without one leaves an earlier one in place until a check has run. The same
  // for qualifiedTimestamp (phase 0285).
  await db.prepare(
    `UPDATE sites SET check_requested_at = ?,
       check_request_max = COALESCE(?, check_request_max),
       check_request_qualified = COALESCE(?, check_request_qualified)
     WHERE tenant_id = ? AND host = ?`,
  ).bind(at, maxCaptures, choiceToRow(qualifiedTimestamp), tenantId, host).run();
}

/**
 * Sites with a check due at `now`: a check was requested after the last one
 * and the last one is at least 5 minutes old, or the daily check is on and the
 * last check is at least 24 hours old. Up to `limit` of each kind, so that 100
 * daily checks of one account don't hold up a check somebody asked for, or the
 * other way round (phase 0353). First those that waited longest.
 */
export async function listSitesDueForCheck(db, now, limit = 5) {
  const fiveMinAgo = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const requested = `check_requested_at IS NOT NULL
    AND (last_check_at IS NULL OR (check_requested_at > last_check_at AND last_check_at <= ?1))`;
  const daily = `daily_check = 1 AND (last_check_at IS NULL OR last_check_at <= ?2)
    AND NOT COALESCE((${requested}), 0)`;
  const kinds = await db.batch([
    db.prepare(`SELECT * FROM sites WHERE ${requested} ORDER BY COALESCE(last_check_at, '') ASC LIMIT ?2`).bind(fiveMinAgo, limit),
    db.prepare(`SELECT * FROM sites WHERE ${daily} ORDER BY COALESCE(last_check_at, '') ASC LIMIT ?3`).bind(fiveMinAgo, dayAgo, limit),
  ]);
  return kinds.flatMap(({ results }) => (results ?? []).map(rowToSite));
}

/**
 * Stores a finished check. `usedMax` is the one-off cap the check ran with: it
 * is cleared, unless a request that came in during the check (later than `at`)
 * brought another number, which then stays for the next check (sites PR 24).
 * `usedQualified` is the same for the one-off qualified timestamp choice.
 */
export async function recordSiteCheck(db, tenantId, host, at, result, usedMax = null, usedQualified = null) {
  // sitemap_failures counts the checks in a row that could not read the
  // sitemap, for the "Site check problems" email (sites PR 11).
  const row = await db.prepare(
    `UPDATE sites SET last_check_at = ?, last_check = ?,
       check_request_max = CASE
         WHEN check_requested_at > ? AND check_request_max IS NOT ? THEN check_request_max
         ELSE NULL END,
       check_request_qualified = CASE
         WHEN check_requested_at > ? AND check_request_qualified IS NOT ? THEN check_request_qualified
         ELSE NULL END,
       sitemap_failures = CASE WHEN ? THEN sitemap_failures + 1 ELSE 0 END
     WHERE tenant_id = ? AND host = ? RETURNING sitemap_failures`,
  ).bind(at, JSON.stringify(result), at, usedMax, at, choiceToRow(usedQualified), result.error ? 1 : 0, tenantId, host).first();
  return row?.sitemap_failures ?? 0;
}

/** The report of a first run (sites PR 19): {at, ids} of the captures it started, or null to clear it. */
export async function setSiteRunReport(db, tenantId, host, report) {
  await db.prepare('UPDATE sites SET run_report = ? WHERE tenant_id = ? AND host = ?')
    .bind(report ? JSON.stringify(report) : null, tenantId, host).run();
}

/** Sites with a first run to report on, oldest first. */
export async function listSiteRunReports(db, limit = 10) {
  const { results } = await db.prepare(
    'SELECT tenant_id, host, run_report FROM sites WHERE run_report IS NOT NULL ORDER BY tenant_id, host LIMIT ?',
  ).bind(limit).all();
  return (results ?? []).map((r) => ({ tenantId: r.tenant_id, host: r.host, report: parseJson(r.run_report) }));
}

/** How many of these captures are complete, failed and pending. */
export async function countCaptureStatuses(db, tenantId, ids) {
  const row = await db.prepare(
    `SELECT SUM(status = 'complete') AS complete, SUM(status = 'failed') AS failed, SUM(status = 'pending') AS pending
     FROM captures WHERE tenant_id = ? AND id IN (SELECT value FROM json_each(?))`,
  ).bind(tenantId, JSON.stringify(ids)).first();
  return { complete: row?.complete ?? 0, failed: row?.failed ?? 0, pending: row?.pending ?? 0 };
}

/** URLs of a host with a complete or pending capture in the account. */
export async function listCapturedUrls(db, tenantId, host) {
  const { results } = await db.prepare(
    "SELECT DISTINCT url FROM captures WHERE tenant_id = ? AND host = ? AND status IN ('complete', 'pending')",
  ).bind(tenantId, host).all();
  return new Set((results ?? []).map((r) => r.url));
}

/**
 * The time of the latest complete or pending capture of each URL of a host,
 * for site checks that compare it with the sitemap's lastmod (sites PR 9).
 * @returns {Promise<Map<string, string>>}
 */
export async function listLatestCaptureTimes(db, tenantId, host) {
  const { results } = await db.prepare(
    "SELECT url, MAX(created_at) AS at FROM captures WHERE tenant_id = ? AND host = ? AND status IN ('complete', 'pending') GROUP BY url",
  ).bind(tenantId, host).all();
  return new Map((results ?? []).map((r) => [r.url, r.at]));
}

/**
 * Every URL of a host with a capture of any status (sites PR 37), and when the
 * last one was started.
 * @returns {Promise<Map<string, string>>}
 */
export async function listLastTries(db, tenantId, host) {
  const { results } = await db.prepare(
    'SELECT url, MAX(created_at) AS at FROM captures WHERE tenant_id = ? AND host = ? GROUP BY url',
  ).bind(tenantId, host).all();
  return new Map((results ?? []).map((r) => [r.url, r.at]));
}

/** Of `urls`, the ones with a pending capture or one created since `sinceIso`. */
export async function listRecentlyCapturedUrls(db, tenantId, host, urls, sinceIso) {
  if (urls.length === 0) return new Set();
  const { results } = await db.prepare(
    `SELECT DISTINCT url FROM captures
     WHERE tenant_id = ? AND host = ? AND (status = 'pending' OR created_at >= ?) AND status != 'failed'
       AND url IN (SELECT value FROM json_each(?))`,
  ).bind(tenantId, host, sinceIso, JSON.stringify(urls)).all();
  return new Set((results ?? []).map((r) => r.url));
}

/**
 * The captures of one URL in an account, newest first, for the page history
 * (sites PR 8). Up to `limit` + 1 rows, so the caller can tell it was cut.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} url
 * @param {number} [limit]
 */
/**
 * Text changes across a site (sites PR 18): complete captures whose text
 * differs from the capture of the same page before them, newest first. Only
 * captures in a window of the same size that show the page are compared
 * (src/page-version.js). version counts as in the page history: the first such
 * capture is version 1 and each change after it adds one. The captures of a page are
 * compared in the order they were requested, so the versions follow that order;
 * `at`, `since` and `before` are the time a capture was made (phase 0320).
 */
export async function listSiteChanges(db, tenantId, host, { since = null, before = null, limit = 50 } = {}) {
  const { results } = await db.prepare(
    `WITH c AS (
       SELECT id, url, created_at, COALESCE(completed_at, created_at) AS at, text_changed, changed_places,
              CAST(json_extract(render, '$.httpStatus') AS INTEGER) AS http_status, ${windowSql()} AS window_size
       FROM captures
       WHERE tenant_id = ? AND host = ? AND ${showsPageSql()}
     ), n AS (
       SELECT *, ROW_NUMBER() OVER w AS rn, LAG(id) OVER w AS prev_id
       FROM c WINDOW w AS (PARTITION BY url, window_size ORDER BY created_at, id)
     ), v AS (
       SELECT *, 1 + SUM(CASE WHEN text_changed IS 1 AND rn > 1 THEN 1 ELSE 0 END)
                 OVER (PARTITION BY url, window_size ORDER BY created_at, id ROWS UNBOUNDED PRECEDING) AS version
       FROM n
     )
     SELECT id, url, at, prev_id, version, http_status, window_size,
            IIF(json_extract(changed_places, '$.previousCaptureId') = prev_id, changed_places, NULL) AS changed_places FROM v
     WHERE text_changed IS 1 AND rn > 1
       AND (? IS NULL OR at >= ?) AND (? IS NULL OR at < ?)
     ORDER BY at DESC, id DESC LIMIT ?`,
  ).bind(tenantId, host, since, since, before, before, limit + 1).all();
  return results ?? [];
}

export async function listPageCaptures(db, tenantId, url, limit = 5000) {
  const { results } = await db.prepare(
    `SELECT id, created_at, COALESCE(completed_at, created_at) AS captured_at, status, error, source, schedule_id, render_quality, quarantined,
            text_hash, text_changed, CAST(json_extract(render, '$.httpStatus') AS INTEGER) AS http_status,
            json_extract(render, '$.loginWall') AS login_wall, ${titleSql()} AS title, ${windowSql()} AS window_size, ${showsPageSql()} AS shows_page,
            json_extract(wacz, '$.bundleHash') AS bundle_hash
     FROM captures WHERE tenant_id = ? AND url = ?
     ORDER BY created_at DESC, id DESC LIMIT ?`,
  ).bind(tenantId, url, limit + 1).all();
  return results ?? [];
}

// ---------------------------------------------------------------------------
// Site ownership (sites PR 14): a table of its own, keyed by account and host
// ---------------------------------------------------------------------------

function rowToOwnership(r) {
  if (!r) return null;
  let status = 'pending';
  if (r.ended_at) status = 'ended';
  else if (r.confirmed_at) status = r.failed_checks > 0 ? 'failing' : 'confirmed';
  return {
    tenantId: r.tenant_id,
    host: r.host,
    token: r.token,
    status,
    method: r.method ?? null,
    confirmedAt: r.confirmed_at ?? null,
    lastFoundAt: r.last_found_at ?? null,
    lastCheckedAt: r.last_checked_at ?? null,
    nextCheckAt: r.next_check_at ?? null,
    failedChecks: r.failed_checks ?? 0,
    unreachableSince: r.unreachable_since ?? null,
    lastCheck: parseJson(r.last_check),
    endedAt: r.ended_at ?? null,
    publicEnabled: r.public_enabled === 1,
    createdAt: r.created_at,
  };
}

export async function getSiteOwnership(db, tenantId, host) {
  return rowToOwnership(await db.prepare('SELECT * FROM site_ownership WHERE tenant_id = ? AND host = ?').bind(tenantId, host).first());
}

export async function countSiteOwnership(db, tenantId) {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM site_ownership WHERE tenant_id = ?').bind(tenantId).first();
  return r?.n ?? 0;
}

/** Creates the record with its token; an existing record is left as it is. */
export async function createSiteOwnership(db, tenantId, host, token, at) {
  await db.prepare(
    'INSERT OR IGNORE INTO site_ownership (tenant_id, host, token, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).bind(tenantId, host, token, at, at).run();
}

export async function deleteSiteOwnership(db, tenantId, host) {
  const r = await db.prepare('DELETE FROM site_ownership WHERE tenant_id = ? AND host = ?').bind(tenantId, host).run();
  return (r.meta?.changes ?? 0) > 0;
}

/**
 * Writes the outcome of a check. `fields` are column values computed by
 * ownership.js; only the keys given change.
 */
export async function updateSiteOwnership(db, tenantId, host, fields) {
  const cols = Object.keys(fields);
  if (cols.length === 0) return;
  await db.prepare(
    `UPDATE site_ownership SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE tenant_id = ? AND host = ?`,
  ).bind(...cols.map((c) => fields[c]), new Date().toISOString(), tenantId, host).run();
}

/** Confirmed or failing records whose 30-day check is due, oldest first. */
export async function listOwnershipDue(db, now, limit = 20) {
  const { results } = await db.prepare(
    `SELECT * FROM site_ownership
     WHERE confirmed_at IS NOT NULL AND ended_at IS NULL AND next_check_at <= ?
     ORDER BY next_check_at ASC LIMIT ?`,
  ).bind(now.toISOString(), limit).all();
  return (results ?? []).map(rowToOwnership);
}
