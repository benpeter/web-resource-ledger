// tva
/*
 * checked-pages.js -- what WRL looked at for the emails about page changes (phase 0362):
 * how many pages it compared, and which it could not compare, and why.
 *
 * "Nothing changed" is only worth something next to these numbers. A page counts as
 * compared when one of its captures in the time can be compared (VERSIONS in
 * src/change-notifications.js) and has an earlier one. If none of them can, the last
 * one gives the reason.
 *
 * Tests: test/page-change-emails.test.js
 */

import { VERSIONS, STATUS } from './change-notifications.js';
import { answeredStatus, REFUSED_STATUS } from './site-refusal.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const LISTED = 20;

const watchOf = (scope, target) => `(SELECT id FROM change_watches w WHERE w.tenant_id = captures.tenant_id AND w.scope = '${scope}' AND w.target = captures.${target})`;

/**
 * ended: the captures that ended in the time, each with the watch that covers it, as
 * findWatch has it. They can have started before, so created_at gets a day more.
 */
const CTES = `watch AS MATERIALIZED (
    SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.scope') AS scope, json_extract(value, '$.target') AS target, json_extract(value, '$.since') AS since
    FROM json_each(?2)
  ), ended AS MATERIALIZED (
    SELECT id, url, host, schedule_id, status, error, quarantined, render, text_changed, ${STATUS} AS http_status,
      COALESCE(completed_at, failed_at) AS ended_at, (${VERSIONS} AND COALESCE(${STATUS}, 200) < 400) AS usable,
      COALESCE(${watchOf('page', 'url')}, ${watchOf('schedule', 'schedule_id')}, ${watchOf('site', 'host')}) AS watch_id
    FROM captures WHERE tenant_id = ?1 AND created_at >= ?6 AND created_at < ?4 AND status IN ('complete', 'failed')
      AND COALESCE(completed_at, failed_at) >= ?3 AND COALESCE(completed_at, failed_at) < ?4
  ), pages AS MATERIALIZED (
    SELECT url, MAX(ended_at), status, error, quarantined, render, http_status, SUM(usable) AS usable,
      SUM(usable AND text_changed IS NOT NULL) AS compared, SUM(usable AND text_changed IS 1) AS changed,
      SUM(EXISTS (SELECT 1 FROM crawl_pages p WHERE p.capture_id = ended.id AND p.change = 'new')) AS is_new,
      url IN (SELECT value FROM json_each(?5)) AS told
    FROM ended JOIN watch ON watch.id = watch_id
    WHERE ended_at >= since
    GROUP BY url
  )`;

/** Why a capture can't be compared, to follow the address of the page. */
function reasonOf({ status, error, quarantined, http_status: httpStatus, render: json }) {
  const render = JSON.parse(json ?? '{}');
  const answered = answeredStatus({ httpStatus, error });
  if (REFUSED_STATUS.has(answered)) return `the site refused WRL (HTTP ${answered})`;
  if (status === 'failed') return error || 'the capture failed';
  if (quarantined) return 'flagged as unsafe';
  if (httpStatus >= 400) return `it answers HTTP ${httpStatus}`;
  if (render.loginWall === 'form') return 'it shows only a login form';
  // The limits of src/capture.js
  if (render.sizeLimitReached) return 'larger than 50 MB';
  if (render.subresourceLimitReached) return 'it makes more than 2,000 requests';
  return render.timedOut ? 'it did not finish loading in time' : 'the browser could not capture all of it';
}

/**
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {Array<{ id: string, scope: string, target: string, since: string }>} watches  Each with the start of its time
 * @param {{ from: string, to: string }} time  All of them
 * @param {string[]} told  Pages the email reports with an error. They count as compared
 * @returns {Promise<{ checked: number, firstTime: number, changed: number, silent: object[], notCompared: { total: number, pages: object[] } }>}
 *   firstTime: pages without an earlier capture. changed: pages whose text changed, also if a
 *   setting ignores it. silent: the watches without any capture. notCompared: { url, reason } of the first 20
 */
export async function checkedPages(db, tenantId, watches, { from, to }, told) {
  const args = [tenantId, JSON.stringify(watches), from, to, JSON.stringify(told), new Date(Date.parse(from) - DAY_MS).toISOString()];
  const [{ results: [counts] }, { results: missed }, { results: silent }] = await db.batch([
    `SELECT COUNT(*) FILTER (WHERE compared OR is_new OR told) AS checked, COUNT(*) FILTER (WHERE usable AND NOT (compared OR is_new)) AS firstTime,
            COUNT(*) FILTER (WHERE changed) AS changed FROM pages`,
    `SELECT *, COUNT(*) OVER () AS total FROM pages WHERE NOT (usable OR told) ORDER BY url LIMIT ${LISTED}`,
    `SELECT scope, target, (SELECT name FROM schedules WHERE id = target AND scope = 'schedule') AS name FROM watch
     WHERE NOT CASE scope
       WHEN 'page' THEN target IN (SELECT url FROM ended)
       WHEN 'site' THEN target IN (SELECT host FROM ended WHERE host IS NOT NULL)
       ELSE target IN (SELECT schedule_id FROM ended WHERE schedule_id IS NOT NULL) END
     ORDER BY scope, name, target`,
  ].map((query) => db.prepare(`WITH ${CTES} ${query}`).bind(...args)));
  return { ...counts, silent, notCompared: { total: missed[0]?.total ?? 0, pages: missed.map((page) => ({ url: page.url, reason: reasonOf(page) })) } };
}
