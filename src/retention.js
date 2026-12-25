/**
 * Retention jobs (phase 0129), run by the weekly cron.
 *
 * - Captures quarantined by threat detection are deleted 90 days after
 *   quarantine: R2 artifacts first, then the D1 rows. Re-running after a
 *   partial failure is safe, since deleting a missing R2 key is a no-op.
 * - Usage counters older than 12 billing periods are deleted.
 * - The page lists of schedule runs are deleted 30 days after the run ended.
 * - Reported page changes are deleted after 90 days, except the newest of a page.
 *
 * Captures older than CAPTURE_RETENTION_DAYS are deleted hourly from the
 * per-minute cron, when that variable is set (phase 0196). Staging sets 30;
 * production leaves it unset and keeps captures. The admin route that deletes
 * one tenant's captures uses the same per-capture deletion, and so does an owner
 * who deletes a capture (deleteOwnCapture, phase 0355).
 *
 * purgeExpiredSignIns runs hourly from the per-minute cron instead: expired
 * sessions, and sign-in links a day past their expiry.
 *
 * All match site/content/security/data-retention.md.
 */
import { log } from './log.js';
import { deleteExpiredSessions, deleteExpiredLoginTokens } from './db.js';
import { listKey } from './crawl-manifest.js';
import { waczFileHash } from './wacz.js';
import { showsPageSql, windowSql } from './page-version.js';

export const QUARANTINE_RETENTION_DAYS = 90;
export const USAGE_RETENTION_PERIODS = 12;
// Captures purged per run. The weekly cron has plenty of time for this many.
export const QUARANTINE_PURGE_BATCH = 100;
// Captures deleted per hourly run, and per call of the admin route.
export const CAPTURE_PURGE_BATCH = 100;
export const LIST_RUN_RETENTION_DAYS = 30;
export const CHANGE_EVENT_RETENTION_DAYS = 90;
// Runs, and pages of runs, deleted per transaction
const RUN_PURGE_BATCH = 500;
const RUN_PURGE_PAGES = 10_000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Oldest period to keep: the current period minus USAGE_RETENTION_PERIODS. */
export function usageCutoffPeriod(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - USAGE_RETENTION_PERIODS, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function parseJson(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

/** R2 keys of a capture row: its artifacts and its WACZ bundle. */
function r2KeysOf(row) {
  const artifacts = parseJson(row.artifacts) ?? {};
  const keys = Object.values(artifacts).filter((k) => typeof k === 'string' && k);
  const waczKey = parseJson(row.wacz)?.key;
  return { keys, waczKey: typeof waczKey === 'string' && waczKey ? waczKey : null };
}

// The changes of the page with this capture, in the settings of its account
const CHANGES_OF_PAGE = `watch_id IN (SELECT w.id FROM change_watches w JOIN captures c ON c.tenant_id = w.tenant_id WHERE c.id = ?1)
  AND url = (SELECT url FROM captures WHERE id = ?1)`;

// The captures of the page that were compared with this one, whose words they have
const COMPARED_WITH = `id IN (SELECT n.id FROM captures n JOIN captures c ON n.tenant_id = c.tenant_id AND n.host IS c.host AND n.url = c.url WHERE c.id = ?1)
  AND json_extract(changed_places, '$.previousCaptureId') = ?1`;

/**
 * Delete one capture: its R2 objects, then its threat checks, the changes that
 * were reported about it and its row. The row takes its places in cases and in
 * the search index with it (migrations 0036 and 0041). Re-running after a partial
 * failure is safe, since deleting a missing R2 key is a no-op.
 *
 * @param {object} env
 * @param {{ id: string, artifacts: string|null, wacz: string|null }} row
 * @param {D1PreparedStatement[]} [first]  Run in the same transaction, while the row is still there
 * @returns {Promise<number>} R2 objects deleted
 */
async function deleteCapture(env, row, first = []) {
  const { keys: named, waczKey } = r2KeysOf(row);
  // An attempt before the last one can have left a file the row doesn't name
  const { objects } = await env.BUCKET.list({ prefix: `captures/${row.id}/` });
  const keys = [...new Set([...named, ...objects.map((object) => object.key)])];
  if (waczKey) {
    // A WACZ key is content-addressed; keep the object if another capture uses it.
    const shared = await env.DB.prepare(
      `SELECT 1 FROM captures WHERE id != ? AND json_extract(wacz, '$.key') = ? LIMIT 1`,
    ).bind(row.id, waczKey).first();
    if (!shared) keys.push(waczKey);
  }
  if (keys.length > 0) await env.BUCKET.delete(keys);
  await env.DB.batch([
    ...first,
    env.DB.prepare(`DELETE FROM change_events WHERE capture_id = ?1 AND ${CHANGES_OF_PAGE}`).bind(row.id),
    env.DB.prepare(`UPDATE change_events SET before_text = NULL, places = NULL WHERE previous_capture_id = ?1 AND ${CHANGES_OF_PAGE}`).bind(row.id),
    env.DB.prepare(`UPDATE captures SET changed_places = NULL WHERE ${COMPARED_WITH}`).bind(row.id),
    env.DB.prepare('DELETE FROM threat_checks WHERE capture_id = ?').bind(row.id),
    env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(row.id),
  ]);
  return keys.length;
}

const SECURITY_CLOSED = `A security check closed this capture, so you can't delete it yourself. WRL deletes it ${QUARANTINE_RETENTION_DAYS} days after the check. Questions: hello@webresourceledger.com.`;

/**
 * Delete a capture for its owner (phase 0355). Its ID, its times and its hashes
 * stay in deleted_captures, for those who have a link to it. The address of the
 * page also leaves the crawl that found it, whose signed list is made again.
 *
 * @param {object} env
 * @param {string} tenantId
 * @param {string} captureId
 * @returns {Promise<{ row: object|null, refusal?: string }>}  row: the capture as it was, null for an
 *   unknown one and another tenant's. refusal: why it was not deleted
 */
export async function deleteOwnCapture(env, tenantId, captureId) {
  const row = await env.DB.prepare(
    `SELECT id, tenant_id, url, host, created_at, completed_at, status, quarantined, artifacts, wacz, crawl_id,
            ${windowSql()} AS window_size, ${showsPageSql()} AS shows_page
     FROM captures WHERE id = ? AND tenant_id = ?`,
  ).bind(captureId, tenantId).first();
  if (!row) return { row: null };
  if (row.quarantined) return { row, refusal: SECURITY_CLOSED };
  if (row.status === 'pending') return { row, refusal: 'This capture is still running. Delete it when it has finished.' };

  const crawl = row.crawl_id && await env.DB.prepare(
    'SELECT id, finished_at, manifest_hash FROM crawls WHERE id = ? AND tenant_id = ?',
  ).bind(row.crawl_id, tenantId).first();
  if (crawl && !crawl.finished_at) {
    return { row, refusal: `The crawl that made this capture is still running and could capture the page again. Wait until it ends, or cancel it with POST /v1/crawls/${crawl.id}/cancel.` };
  }

  const now = new Date().toISOString();
  const wacz = parseJson(row.wacz);
  if (crawl?.manifest_hash) await env.BUCKET.delete(listKey(crawl.id, crawl.manifest_hash));
  await deleteCapture(env, row, [
    env.DB.prepare(
      `INSERT OR IGNORE INTO deleted_captures (id, tenant_id, crawl_id, completed_at, bundle_hash, wacz_sha256, deleted_at)
       SELECT id, tenant_id, crawl_id, completed_at, ?, ?, ? FROM captures WHERE id = ? AND tenant_id = ?`,
    ).bind(wacz?.bundleHash ?? null, waczFileHash(wacz), now, row.id, tenantId),
    env.DB.prepare('UPDATE cases SET updated_at = ? WHERE tenant_id = ? AND id IN (SELECT case_id FROM case_items WHERE capture_id = ?)')
      .bind(now, tenantId, row.id),
    ...(crawl ? await leaveCrawlStatements(env.DB, crawl.id, row.id) : []),
  ]);
  return { row };
}

/** The page and its duplicates leave the crawl. The tick signs its list again (crawl-manifest.js). */
async function leaveCrawlStatements(db, crawlId, captureId) {
  const { results } = await db.prepare("SELECT url FROM crawl_pages WHERE crawl_id = ? AND capture_id = ? AND found_by = 'start'").bind(crawlId, captureId).all();
  return [
    db.prepare('DELETE FROM crawl_pages WHERE crawl_id = ? AND capture_id = ?').bind(crawlId, captureId),
    db.prepare("UPDATE crawls SET list_tries = 0, manifest_state = IIF(manifest_state = 'done', 'due', manifest_state) WHERE id = ?").bind(crawlId),
    // In the JSON text, so that two deletions at a time don't undo each other
    ...results.map(({ url }) => db.prepare('UPDATE crawls SET start_urls = REPLACE(start_urls, ?, ?) WHERE id = ?')
      .bind(JSON.stringify(url), JSON.stringify(`${new URL(url).origin}/[deleted]`), crawlId)),
  ];
}

/**
 * Delete the given capture rows one by one; a failure is logged and the rest go on.
 *
 * @returns {Promise<{ purged: number, failed: number, r2Objects: number }>}
 */
async function deleteCaptures(env, rows, failEvent) {
  let purged = 0;
  let failed = 0;
  let r2Objects = 0;
  for (const row of rows) {
    try {
      r2Objects += await deleteCapture(env, row);
      purged++;
    } catch (err) {
      failed++;
      await log(env, 4, 'retention', {
        event: failEvent,
        captureId: row.id,
        errorMessage: String(err?.message ?? err).slice(0, 200),
      });
    }
  }
  return { purged, failed, r2Objects };
}

export async function purgeQuarantinedCaptures(env, now = new Date(), limit = QUARANTINE_PURGE_BATCH) {
  const before = new Date(now.getTime() - QUARANTINE_RETENTION_DAYS * DAY_MS).toISOString();
  const { results = [] } = await env.DB.prepare(
    `SELECT id, artifacts, wacz FROM captures
     WHERE quarantined = 1 AND quarantined_at IS NOT NULL AND quarantined_at < ?
     ORDER BY quarantined_at LIMIT ?`,
  ).bind(before, limit).all();

  const { purged, failed } = await deleteCaptures(env, results, 'retention.quarantine_purge_fail');
  await log(env, 3, 'retention', { event: 'retention.quarantine_purged', purged, failed, before });
  return { purged, failed, before };
}

/** CAPTURE_RETENTION_DAYS as a whole number of days, or null when unset or invalid. */
export function captureRetentionDays(env) {
  const days = Number.parseInt(env.CAPTURE_RETENTION_DAYS ?? '', 10);
  return Number.isInteger(days) && days > 0 ? days : null;
}

/**
 * Delete captures created more than CAPTURE_RETENTION_DAYS ago, oldest first,
 * up to limit per run. Does nothing when the variable is unset (production).
 */
export async function purgeExpiredCaptures(env, now = new Date(), limit = CAPTURE_PURGE_BATCH) {
  const days = captureRetentionDays(env);
  if (!days) return { purged: 0, failed: 0, before: null };
  const before = new Date(now.getTime() - days * DAY_MS).toISOString();
  try {
    const { results = [] } = await env.DB.prepare(
      'SELECT id, artifacts, wacz FROM captures WHERE created_at < ? ORDER BY created_at LIMIT ?',
    ).bind(before, limit).all();
    const { purged, failed, r2Objects } = await deleteCaptures(env, results, 'retention.expired_purge_fail');
    if (purged > 0 || failed > 0) {
      await log(env, 3, 'retention', { event: 'retention.expired_purged', purged, failed, r2Objects, before, days });
    }
    return { purged, failed, before };
  } catch (err) {
    await log(env, 4, 'retention', {
      event: 'retention.job_fail',
      job: 'expired_captures',
      errorMessage: String(err?.message ?? err).slice(0, 200),
    });
    return { purged: 0, failed: 0, before };
  }
}

/**
 * Delete up to limit of a tenant's captures, oldest first, and keep the account.
 *
 * @returns {Promise<{ captures: number, failed: number, r2Objects: number, remaining: number }>}
 */
export async function purgeTenantCaptures(env, tenantId, limit = CAPTURE_PURGE_BATCH) {
  const { results = [] } = await env.DB.prepare(
    'SELECT id, artifacts, wacz FROM captures WHERE tenant_id = ? ORDER BY created_at LIMIT ?',
  ).bind(tenantId, limit).all();
  const { purged, failed, r2Objects } = await deleteCaptures(env, results, 'retention.tenant_capture_purge_fail');
  const left = await env.DB.prepare('SELECT count(*) AS n FROM captures WHERE tenant_id = ?').bind(tenantId).first();
  return { captures: purged, failed, r2Objects, remaining: left?.n ?? 0 };
}

export async function trimUsageCounters(env, now = new Date()) {
  const cutoff = usageCutoffPeriod(now);
  const res = await env.DB.prepare('DELETE FROM usage_counters WHERE period < ?').bind(cutoff).run();
  const deleted = res?.meta?.changes ?? 0;
  await log(env, 3, 'retention', { event: 'retention.usage_trimmed', cutoff, deleted });
  return { cutoff, deleted };
}

/**
 * Expired sessions and sign-in links a day past their expiry, hourly. Sign-ins
 * also delete them, but with few sign-ins the rows stayed for weeks.
 */
export async function purgeExpiredSignIns(env, now = new Date()) {
  try {
    const sessions = await deleteExpiredSessions(env.DB, now);
    const loginTokens = await deleteExpiredLoginTokens(env.DB, now);
    if (sessions > 0 || loginTokens > 0) {
      await log(env, 3, 'retention', { event: 'retention.sign_ins_purged', sessions, loginTokens });
    }
  } catch (err) {
    await log(env, 4, 'retention', {
      event: 'retention.job_fail',
      job: 'sign_ins',
      errorMessage: String(err?.message ?? err).slice(0, 200),
    });
  }
}

/**
 * Delete the runs of list schedules, with their pages, 30 days after they ended
 * (phase 0287). A page captured every minute adds 43,200 rows a month to each
 * table. The captures stay. A run of a list never gets a signed manifest, which
 * tells it apart from the crawls that are kept, also when its schedule is gone.
 *
 * @returns {Promise<{ runs: number }>}
 */
export async function purgeListRuns(env, now = new Date(), limit = RUN_PURGE_BATCH) {
  const before = new Date(now.getTime() - LIST_RUN_RETENTION_DAYS * DAY_MS).toISOString();
  let runs = 0;
  for (;;) {
    const { results } = await env.DB.prepare(
      `SELECT id, max_pages AS pages FROM crawls
       WHERE scope = 'list' AND manifest_state IS NULL AND finished_at < ? LIMIT ?`,
    ).bind(before, limit).all();
    if (results.length === 0) break;
    const ids = [];
    let pages = 0;
    for (const run of results) {
      if (ids.length > 0 && pages + run.pages > RUN_PURGE_PAGES) break;
      ids.push(run.id);
      pages += run.pages;
    }
    const list = JSON.stringify(ids);
    await env.DB.batch([
      env.DB.prepare('UPDATE captures SET crawl_id = NULL WHERE crawl_id IN (SELECT value FROM json_each(?))').bind(list),
      env.DB.prepare('DELETE FROM crawl_pages WHERE crawl_id IN (SELECT value FROM json_each(?))').bind(list),
      env.DB.prepare('DELETE FROM crawls WHERE id IN (SELECT value FROM json_each(?))').bind(list),
    ]);
    runs += ids.length;
  }
  await log(env, 3, 'retention', { event: 'retention.list_runs_purged', runs, before });
  return { runs };
}

/**
 * Delete the page changes that were reported more than 90 days ago (phase 0310). The
 * newest one of each page and setting stays: the next capture is compared with it.
 *
 * @returns {Promise<{ deleted: number }>}
 */
export async function purgeChangeEvents(env, now = new Date()) {
  const before = new Date(now.getTime() - CHANGE_EVENT_RETENTION_DAYS * DAY_MS).toISOString();
  const { meta } = await env.DB.prepare(
    `DELETE FROM change_events AS old
     WHERE created_at < ? AND EXISTS (
       SELECT 1 FROM change_events WHERE watch_id = old.watch_id AND url = old.url AND created_at > old.created_at
     )`,
  ).bind(before).run();
  await log(env, 3, 'retention', { event: 'retention.change_events_purged', deleted: meta.changes, before });
  return { deleted: meta.changes };
}

/** The jobs of the weekly cron, each on its own so one failing doesn't skip the others. */
export async function runRetentionJobs(env, now = new Date()) {
  for (const [job, fn] of [['quarantine', purgeQuarantinedCaptures], ['usage', trimUsageCounters], ['list_runs', purgeListRuns], ['change_events', purgeChangeEvents]]) {
    try {
      await fn(env, now);
    } catch (err) {
      await log(env, 4, 'retention', {
        event: 'retention.job_fail',
        job,
        errorMessage: String(err?.message ?? err).slice(0, 200),
      });
    }
  }
}
