// tva
/*
 * crawl-compare.js -- compares a run of a schedule that crawls with the run before
 * (phase 0312, spec section 3.11): which pages are new, changed or gone.
 *
 * compareRuns() is the one place that knows what changed on the site as a whole. It
 * writes crawl_pages.change for each page and the numbers into crawls.compared. The
 * signed list, the webhook, the emails (change-emails.js) and the API read them there.
 *
 * It says "gone" and "new" only with proof. A page that could not be read this time
 * hides the pages it links to, so those are not called gone, and after a run that
 * did not see the whole site, a page is not called new if an earlier run had it.
 *
 * Tests: test/crawl-schedules.test.js
 */

import { log } from './log.js';

// The signed list makes one a tick too, and each takes a few queries
const RUNS_PER_TICK = 10;
const GIVE_UP_MS = 60 * 60 * 1000;

const GONE = '(404, 410)';
const statusOf = (alias) => `CAST(json_extract(${alias}.render, '$.httpStatus') AS INTEGER)`;
const answersWell = (alias) => `COALESCE(${alias}.http_status, 200) < 400`;
const wholeText = (alias) => `${alias}.render_quality IS NOT 'partial'`;

/** The runs that wait. One tick after the end, because the text of the last capture is compared after the capture. */
const WAITING = `SELECT * FROM crawls INDEXED BY idx_crawls_compare
  WHERE compared IS NULL AND schedule_id IS NOT NULL AND scope <> 'list' AND finished_at IS NOT NULL AND finished_at < ?
  ORDER BY finished_at LIMIT ${RUNS_PER_TICK}`;

/**
 * Compares the runs that ended before this tick, each with the last run of its
 * schedule that had the same settings and captured something.
 *
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {Date} now  The time of the tick
 */
export async function compareRuns(env, ctx, now) {
  const { results } = await env.DB.prepare(WAITING).bind(now.toISOString()).all();
  for (const run of results) {
    const say = (severity, data) => ctx.waitUntil(log(env, severity, 'crawl', { crawlId: run.id, tenantId: run.tenant_id, scheduleId: run.schedule_id, ...data }) ?? Promise.resolve());
    try {
      const previous = await runBefore(env.DB, run);
      if (previous) await compare(env.DB, run, previous, now);
      else await closeWithout(env.DB, run, now);
      say(3, { event: 'crawl.compared', previousCrawlId: previous?.id ?? null });
    } catch (err) {
      // The signed list and the emails wait for this, so it must end at some time
      const givenUp = now.getTime() - Date.parse(run.finished_at) >= GIVE_UP_MS;
      say(givenUp ? 5 : 4, { event: 'crawl.compare_error', givenUp, errorMessage: String(err?.message ?? '').slice(0, 128) });
      if (givenUp) await closeWithout(env.DB, run, now);
    }
  }
}

/** After a change of the settings, every page could look new or gone. So those have to be the same. */
function runBefore(db, run) {
  return db.prepare(
    `SELECT id, created_at, end_reason, not_listed, hosts FROM crawls INDEXED BY idx_crawls_schedule
     WHERE schedule_id = ? AND created_at < ? AND finished_at IS NOT NULL AND json_extract(counts, '$.captured') > 0
       AND scope = ? AND start_urls = ? AND path_prefix IS ? AND max_depth IS ? AND max_pages = ? AND use_sitemap = ? AND ignore_robots = ?
     ORDER BY created_at DESC LIMIT 1`,
  ).bind(run.schedule_id, run.created_at, run.scope, run.start_urls, run.path_prefix, run.max_depth, run.max_pages, run.use_sitemap, run.ignore_robots).first();
}

async function closeWithout(db, run, now) {
  await db.prepare('UPDATE crawls SET compared = ?1, pages_notified_at = ?2 WHERE id = ?3 AND compared IS NULL')
    .bind(JSON.stringify({ previousCrawlId: null, at: now.toISOString() }), now.toISOString(), run.id).run();
}

async function compare(db, run, previous, now) {
  const sawAll = (a, b) => a.end_reason === 'all_pages_done' && a.not_listed === 0 && readTheSitemapsOf(b, a);
  const unlinked = sawAll(run, previous) && previous.end_reason === 'all_pages_done' ? await unlinkedPages(db, run, previous) : [];
  const open = 'EXISTS (SELECT 1 FROM crawls WHERE id = ?1 AND compared IS NULL)';
  const count = (change) => `(SELECT COUNT(*) FROM crawl_pages WHERE crawl_id = ?1 AND change = '${change}')`;

  // One transaction. The last statement closes it, so a tick that overlaps changes nothing.
  await db.batch([
    db.prepare(
      `UPDATE crawl_pages SET change = found.change
       FROM (
         SELECT p.n, CASE
           WHEN p.http_status IN ${GONE} THEN IIF(q.state = 'captured' AND ${answersWell('q')}, 'gone', NULL)
           WHEN p.http_status >= 400 THEN NULL
           WHEN q.n IS NULL THEN IIF((?4 AND NOT EXISTS (${unreadPages('?2')})) OR NOT EXISTS (
             SELECT 1 FROM captures e
             WHERE e.tenant_id = ?5 AND e.host = p.host AND e.url = p.url AND e.created_at < ?6 AND e.crawl_id IS NOT ?1 AND e.schedule_id = ?3 AND e.status = 'complete'
               AND COALESCE(${statusOf('e')}, 200) < 400), 'new', NULL)
           WHEN q.reason = 'not_linked' OR q.http_status IN ${GONE} THEN 'new'
           WHEN cap.text_changed = 1 AND ${wholeText('cap')} AND ${wholeText('old')} AND q.state IN ('captured', 'failed') AND ${answersWell('q')} THEN 'changed'
         END AS change
         FROM crawl_pages p INDEXED BY idx_crawl_pages_state
         LEFT JOIN crawl_pages q ON q.crawl_id = ?2 AND q.url_key = p.url_key
         LEFT JOIN captures cap ON cap.id = p.capture_id
         LEFT JOIN captures old ON old.id = q.capture_id
         WHERE p.crawl_id = ?1 AND p.state = 'captured'
       ) found
       WHERE crawl_pages.crawl_id = ?1 AND crawl_pages.n = found.n AND found.change IS NOT NULL AND ${open}`,
    ).bind(run.id, previous.id, run.schedule_id, Number(sawAll(previous, run)), run.tenant_id, run.created_at),
    ...(unlinked.length > 0 ? [db.prepare(
      `INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, depth, found_by, state, reason, change)
       SELECT ?1, (SELECT MAX(n) FROM crawl_pages WHERE crawl_id = ?1) + ROW_NUMBER() OVER (ORDER BY p.n),
              p.url, p.url_key, p.host, p.depth, p.found_by, 'left_out', 'not_linked', 'gone'
       FROM json_each(?3) missing CROSS JOIN crawl_pages p ON p.crawl_id = ?2 AND p.n = missing.value
       WHERE ${open}`,
    ).bind(run.id, previous.id, JSON.stringify(unlinked))] : []),
    db.prepare(
      `UPDATE crawls SET
         compared = json_object('previousCrawlId', ?2, 'previousStartedAt', ?3, 'newPages', ${count('new')}, 'changedPages', ${count('changed')}, 'gonePages', ${count('gone')}, 'at', ?4),
         pages_notified_at = IIF(
           EXISTS (SELECT 1 FROM change_watches WHERE tenant_id = crawls.tenant_id AND scope = 'schedule' AND target = crawls.schedule_id AND email <> 'off')
             AND ${count('new')} + ${count('gone')} > 0, NULL, ?4)
       WHERE id = ?1 AND compared IS NULL`,
    ).bind(run.id, previous.id, previous.created_at, now.toISOString()),
  ]);
}

/** The pages of a run whose links WRL could not read. A page that answers 404 or 410 has none. */
function unreadPages(crawlId) {
  return `SELECT 1 FROM crawl_pages u LEFT JOIN captures uc ON uc.id = u.capture_id
    WHERE u.crawl_id = ${crawlId} AND u.state IN ('captured', 'failed')
      AND (u.state = 'failed' OR (u.http_status >= 400 AND u.http_status NOT IN ${GONE}) OR uc.render_quality = 'partial')`;
}

/** Whether a run could read each sitemap completely that the other one could read. */
function readTheSitemapsOf(other, run) {
  const hosts = JSON.parse(run.hosts ?? '{}');
  return Object.entries(JSON.parse(other.hosts ?? '{}')).filter(([, host]) => host.sitemapUrls !== undefined)
    .every(([name]) => hosts[name]?.sitemapUrls !== undefined && !hosts[name].sitemapPartial);
}

/**
 * The pages of the run before that no link and no sitemap leads to any more. The page
 * that led to one has to be readable now, or gone itself.
 *
 * @returns {Promise<number[]>}  Their numbers in the run before
 */
async function unlinkedPages(db, run, previous) {
  const status = statusOf('cap');
  const { results } = await db.prepare(
    `SELECT p.n, p.found_by, p.found_on,
            (SELECT ${status} IN ${GONE} OR (cap.status = 'complete' AND cap.quarantined = 0 AND ${wholeText('cap')} AND COALESCE(${status}, 200) < 400
                                             AND (?3 IS NULL OR here.depth < ?3))
             FROM crawl_pages parent
             JOIN crawl_pages here ON here.crawl_id = ?1 AND here.url_key = parent.url_key
             JOIN captures cap ON cap.id = here.capture_id
             WHERE parent.crawl_id = ?2 AND parent.n = p.found_on) AS parent_read
     FROM crawl_pages p INDEXED BY idx_crawl_pages_state
     WHERE p.crawl_id = ?2 AND p.state = 'captured' AND ${answersWell('p')}
       AND NOT EXISTS (SELECT 1 FROM crawl_pages same WHERE same.crawl_id = ?1 AND same.url_key = p.url_key)
     ORDER BY p.n`,
  ).bind(run.id, previous.id, run.max_depth).all();
  // A page is found after the page that links to it, so the parents come first
  const gone = new Set();
  for (const page of results) {
    if (page.found_by === 'sitemap' || page.parent_read === 1 || gone.has(page.found_on)) gone.add(page.n);
  }
  return [...gone];
}
