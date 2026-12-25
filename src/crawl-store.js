// tva
/*
 * crawl-store.js -- what more than one crawl module needs from D1 (phase 0292):
 * the statements that find active crawls and add pages, and the crawls and pages
 * as the API shows them.
 *
 * Tests: test/crawl.test.js
 */

import { getTenantConfig, readComparison } from './db.js';
import { getEffectiveLimit } from './rate-limits.js';
import { MAX_QUERIES_PER_PATH } from './crawl-urls.js';
import { hostOf } from './host.js';
import { titleSql } from './page-title.js';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** A crawl with pages that wait and no start for this long waits for other captures. */
const QUIET_MINUTES = 3;

// These statements run every minute, and a schedule that runs every minute adds 43,200
// ended runs a month. So the indexes are named: SQLite would read all runs or all pages.
export const ACTIVE_CRAWLS = "crawls INDEXED BY idx_crawls_active WHERE status IN ('running', 'waiting')";
export const PAGES_BY_STATE = 'crawl_pages INDEXED BY idx_crawl_pages_state';

/** The reason of a queued page that a tick has not compared with robots.txt yet. Never shown. */
export const UNCHECKED = 'unchecked';

export const PAGE_STATES = ['queued', 'capturing', 'captured', 'failed', 'left_out'];
/** What a page of a scheduled run can be, compared with the run before (crawl-compare.js). */
export const PAGE_CHANGES = ['new', 'changed', 'gone'];
export const CRAWL_STATUSES = ['running', 'waiting', 'complete', 'cancelled', 'stopped'];

/** How long a crawl can take, not counting the time it waits. */
export const MAX_CRAWL_MS = 7 * DAY_MS;
/** How long a one-off crawl waits for new captures. */
export const MAX_WAIT_MS = 7 * DAY_MS;
/** Page starts per host and minute, over all accounts. */
export const HOST_STARTS_PER_MINUTE = 10;
/** Addresses a crawl stores on top of its page limit. More are counted. */
const MAX_PAGES_LEFT_OUT = 10_000;
/** Start addresses that a crawl shows. The list of its pages has all of them. */
const START_URLS_SHOWN = 100;

// One D1 value holds at most 2 MB
const PAGES_PER_INSERT = 2500;
const JSON_CHARS_PER_INSERT = 1_000_000;
// A page of 5,000 very long links has more. The rest is counted, not stored.
const MAX_INSERTS = 4;

// A crawl that ends early keeps the status in D1 until its last capture is done
const SHOWN_STATUS = `CASE WHEN finished_at IS NOT NULL OR end_reason IS NULL THEN status
  WHEN end_reason = 'cancelled' THEN 'cancelled' WHEN end_reason = 'page_limit' THEN 'complete' ELSE 'stopped' END`;

/**
 * Splits rows into JSON arrays that fit into one D1 value each.
 *
 * @param {object[]} rows
 * @returns {{ json: string, size: number }[]}
 */
export function jsonChunks(rows) {
  const chunks = [];
  let parts = [];
  let chars = 0;
  const close = () => {
    if (parts.length > 0) chunks.push({ json: `[${parts.join(',')}]`, size: parts.length });
    parts = [];
    chars = 0;
  };
  for (const row of rows) {
    const text = JSON.stringify(row);
    if (chars + text.length > JSON_CHARS_PER_INSERT || parts.length === PAGES_PER_INSERT) close();
    parts.push(text);
    chars += text.length + 1;
  }
  close();
  return chunks;
}

/** Where the API and the dashboard are, without a slash at the end. */
export const apiOrigin = (env) => (env.VERIFICATION_BASE_URL ?? 'https://api.webresourceledger.com').replace(/\/$/, '');

/** The path of a host in the JSON of crawls.hosts. A host has no quotes: it comes from a parsed URL. */
export const hostPath = (host, field) => `$."${host}".${field}`;

/** A statement that changes fields of hosts, and leaves alone what another tick wrote. null removes a field. */
export function mergeHosts(db, crawlId, patch) {
  return db.prepare("UPDATE crawls SET hosts = json_patch(COALESCE(hosts, '{}'), ?) WHERE id = ?").bind(JSON.stringify(patch), crawlId);
}

/**
 * Statements that add the pages a crawl found and doesn't know yet, and count the
 * ones that don't fit. They hold two limits, also when several pages are read at the
 * same time, because D1 runs them one after the other: the number of stored pages,
 * and the query strings of one path (as many again are listed as left out).
 *
 * @param {D1Database} db
 * @param {{ id: string, maxPages: number }} crawl
 * @param {{ url: string, key: string, host: string, state: string, reason: string|null }[]} pages
 *   Each key once
 * @param {{ depth: number, foundBy: 'link'|'sitemap', foundOn: number|null, guard: string, guardValue: string|number }} origin
 *   guard: a condition with the value as ?7. It has to be false once the pages are added.
 * @returns {D1PreparedStatement[]}
 */
export function addPages(db, crawl, pages, { depth, foundBy, foundOn, guard, guardValue }) {
  const open = `EXISTS (SELECT 1 FROM crawls c WHERE c.id = ?1 AND c.status IN ('running', 'waiting') AND c.end_reason IS NULL) AND ${guard}`;
  const chunks = jsonChunks(pages.map((page) => {
    const query = page.key.indexOf('?');
    return query === -1 ? page : { ...page, path: page.key.slice(0, query) };
  }));
  const statements = chunks.slice(0, MAX_INSERTS).flatMap(({ json }) => [
    db.prepare(
      `INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, depth, found_by, found_on, state, reason)
       WITH found AS (
         SELECT key AS i, json_extract(value, '$.url') AS url, json_extract(value, '$.key') AS url_key, json_extract(value, '$.path') AS path,
                json_extract(value, '$.host') AS host, json_extract(value, '$.state') AS state, json_extract(value, '$.reason') AS reason
         FROM json_each(?2)
       ), fresh AS (
         SELECT * FROM found f WHERE NOT EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = ?1 AND p.url_key = f.url_key)
       ), paths AS (
         -- "@" is the character after "?", so this is the range of all keys "path?..."
         SELECT path, (SELECT COUNT(*) FROM crawl_pages p WHERE p.crawl_id = ?1 AND p.url_key >= d.path || '?' AND p.url_key < d.path || '@') AS known
         FROM (SELECT DISTINCT path FROM fresh WHERE path IS NOT NULL) d
       ), counted AS (
         SELECT f.*, IIF(f.path IS NULL, 0, paths.known + ROW_NUMBER() OVER (PARTITION BY f.path ORDER BY f.i)) AS q
         FROM fresh f LEFT JOIN paths ON paths.path = f.path
       ), listed AS (
         SELECT *, ROW_NUMBER() OVER (ORDER BY i) AS r FROM counted WHERE q <= ${2 * MAX_QUERIES_PER_PATH}
       ), stored AS (
         SELECT COUNT(*) AS total, COALESCE(MAX(n), 0) AS top FROM crawl_pages WHERE crawl_id = ?1
       )
       SELECT ?1, stored.top + r, url, url_key, host, ?3, ?4, ?5,
              IIF(q > ${MAX_QUERIES_PER_PATH}, 'left_out', state),
              IIF(q > ${MAX_QUERIES_PER_PATH} AND state = 'queued', 'query_limit', reason)
       FROM listed CROSS JOIN stored
       WHERE stored.total + r <= ?6 AND ${open}`,
    ).bind(crawl.id, json, depth, foundBy, foundOn, crawl.maxPages + MAX_PAGES_LEFT_OUT, guardValue),
    db.prepare(
      `UPDATE crawls SET not_listed = not_listed + (
         SELECT COUNT(*) FROM json_each(?2) f
         WHERE NOT EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = ?1 AND p.url_key = json_extract(f.value, '$.key')))
       WHERE id = ?1 AND ${open}`,
    ).bind(crawl.id, json, null, null, null, null, guardValue),
  ]);
  const rest = chunks.slice(MAX_INSERTS).reduce((n, chunk) => n + chunk.size, 0);
  if (rest > 0) {
    statements.push(db.prepare(
      `UPDATE crawls SET not_listed = not_listed + ?2 WHERE id = ?1 AND ${open}`,
    ).bind(crawl.id, rest, null, null, null, null, guardValue));
  }
  return statements;
}

/**
 * How many starts a host takes now.
 *
 * @param {{ ownHost?: boolean, slowUntil?: string|null, crawlDelay?: number|null }} host
 * @param {Date} now
 * @returns {{ limit: number, seconds: number }}  limit starts within seconds; Infinity without a limit
 */
export function hostPace({ ownHost = false, slowUntil = null, crawlDelay = null }, now) {
  // An owner sets the pace of the site, but too much is too much for any server
  const slowed = slowUntil !== null && Date.parse(slowUntil) > now.getTime();
  if (ownHost) return { limit: slowed ? 1 : Infinity, seconds: 60 };
  if (crawlDelay > 60) return { limit: 1, seconds: crawlDelay };
  const asked = crawlDelay ? Math.floor(60 / crawlDelay) : HOST_STARTS_PER_MINUTE;
  return { limit: slowed ? 1 : Math.min(HOST_STARTS_PER_MINUTE, asked), seconds: 60 };
}

/**
 * How long starting the pages takes: the account's pace for all of them, and
 * for each host the pace of the host.
 *
 * @param {{ pages: number, perMinute: number }[]} hosts  perMinute: Infinity without a limit
 * @param {number} accountPerMinute
 * @returns {number}  Minutes, at least 1
 */
export function minutesFor(hosts, accountPerMinute) {
  const all = hosts.reduce((n, host) => n + host.pages, 0) / accountPerMinute;
  return Math.max(1, Math.ceil(Math.max(all, ...hosts.map((host) => host.pages / host.perMinute))));
}

/** Captures the account may start in a minute, and the hosts it has verified. */
export async function accountPace(db, tenantId) {
  const pace = getEffectiveLimit(await getTenantConfig(db, tenantId), 'capture');
  const { results } = await db.prepare(
    'SELECT host FROM site_ownership WHERE tenant_id = ? AND confirmed_at IS NOT NULL AND ended_at IS NULL',
  ).bind(tenantId).all();
  return { perMinute: Math.max(1, Math.floor((pace.limit * 60) / pace.period)), ownHosts: new Set(results.map((r) => r.host)) };
}

/** The first start address on a host that the account has not verified, or undefined. Only an owner may ignore robots.txt. */
export async function unverifiedHost(db, tenantId, startUrls) {
  const { ownHosts } = await accountPace(db, tenantId);
  return startUrls.map(hostOf).find((host) => !ownHosts.has(host));
}

/**
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} id
 * @returns {Promise<object|null>}  The row; null also for the crawl of another account
 */
export function getCrawlRow(db, tenantId, id) {
  return db.prepare(`SELECT *, ${SHOWN_STATUS} AS shown_status FROM crawls WHERE id = ? AND tenant_id = ?`).bind(id, tenantId).first();
}

/** A crawl of any account, for the pages that everybody with the link can read. */
export function getPublicCrawlRow(db, id) {
  return db.prepare('SELECT * FROM crawls WHERE id = ?').bind(id).first();
}

/**
 * The crawls of an account, newest first. Runs of schedules that capture a list
 * only when the schedule is given: one that runs each minute would fill the list.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {{ scheduleId?: string|null, status?: string|null, before?: { createdAt: string, id: string }|null, limit: number }} filter
 *   before: the last crawl of the page before. Crawls of one tick have the same time, so the id counts too.
 * @returns {Promise<object[]>}
 */
export async function listCrawlRows(db, tenantId, { scheduleId = null, status = null, before = null, limit }) {
  const conditions = ['tenant_id = ?'];
  const values = [tenantId];
  if (scheduleId) {
    conditions.push('schedule_id = ?');
    values.push(scheduleId);
  } else {
    // A run of a list never gets a manifest, also when its schedule is gone
    conditions.push("(scope <> 'list' OR manifest_state IS NOT NULL)");
  }
  if (status) {
    conditions.push(`${SHOWN_STATUS} = ?`);
    values.push(status);
  }
  if (before) {
    conditions.push('(created_at, id) < (?, ?)');
    values.push(before.createdAt, before.id);
  }
  const { results } = await db.prepare(
    `SELECT *, ${SHOWN_STATUS} AS shown_status FROM crawls WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ?`,
  ).bind(...values, limit).all();
  return results;
}

/**
 * Crawls as the API shows them. The counts of a crawl that has ended are stored,
 * those of an active one, and the reasons of a run of a schedule, are counted here.
 *
 * @param {object} env
 * @param {string} tenantId
 * @param {object[]} rows  Of getCrawlRow() or listCrawlRows()
 * @param {Date} now
 * @returns {Promise<object[]>}
 */
export async function describeCrawls(env, tenantId, rows, now) {
  if (rows.length === 0) return [];
  const db = env.DB;
  const stored = new Map(rows.map((row) => [row.id, JSON.parse(row.counts ?? '{}')]));
  const active = JSON.stringify(rows.filter((row) => !stored.get(row.id).reasons).map((row) => row.id));
  const lists = JSON.stringify(rows.filter((row) => row.scope === 'list').map((row) => row.id));
  const [states, waiting, progress, starts] = await db.batch([
    db.prepare(
      `SELECT crawl_id, state, reason, COUNT(*) AS pages FROM crawl_pages
       WHERE crawl_id IN (SELECT value FROM json_each(?)) GROUP BY crawl_id, state, reason`,
    ).bind(active),
    db.prepare(
      `SELECT crawl_id, host, COUNT(*) AS pages, SUM(reason IS NOT '${UNCHECKED}') AS checked FROM crawl_pages
       WHERE crawl_id IN (SELECT value FROM json_each(?)) AND state = 'queued' GROUP BY crawl_id, host`,
    ).bind(active),
    // The pace of the last hour. The others can only start when a start page has been read, so that one doesn't count.
    db.prepare(
      `SELECT crawl_id, MAX(started_at) AS last, SUM(counts) AS pages, MIN(IIF(counts, started_at, NULL)) AS first FROM (
         SELECT crawl_id, started_at, started_at > ?2 AND (found_by <> 'start' OR crawl_id IN (SELECT value FROM json_each(?3))) AS counts
         FROM crawl_pages WHERE crawl_id IN (SELECT value FROM json_each(?1)) AND started_at IS NOT NULL
       ) GROUP BY crawl_id`,
    ).bind(active, new Date(now.getTime() - HOUR_MS).toISOString(), lists),
    db.prepare(
      'SELECT crawl_id, url FROM crawl_pages WHERE crawl_id IN (SELECT value FROM json_each(?)) AND n <= ? ORDER BY crawl_id, n',
    ).bind(lists, START_URLS_SHOWN),
  ]);
  const account = await accountPace(db, tenantId);
  const of = (result, row) => result.results.filter((r) => r.crawl_id === row.id);

  return rows.map((row) => {
    const { reasons, ...counts } = stored.get(row.id).reasons ? stored.get(row.id) : countPages(of(states, row));
    const hosts = JSON.parse(row.hosts ?? '{}');
    const pace = (host) => {
      const { limit, seconds } = hostPace({ ownHost: account.ownHosts.has(host), slowUntil: hosts[host]?.slowUntil, crawlDelay: hosts[host]?.robots?.crawlDelay }, now);
      return Math.min(account.perMinute, (limit * 60) / seconds);
    };
    const outlook = row.shown_status === 'running'
      ? outlookOf(row, counts, of(waiting, row), of(progress, row)[0], hosts, pace, account.perMinute, now)
      : { estimatedEndAt: null, waitingForOthers: false };
    return {
      id: row.id,
      name: row.name ?? null,
      scheduleId: row.schedule_id ?? null,
      caseId: row.case_id ?? null,
      startUrls: row.start_urls ? JSON.parse(row.start_urls) : of(starts, row).map((r) => r.url),
      scope: row.scope,
      pathPrefix: row.path_prefix ?? null,
      maxDepth: row.max_depth ?? null,
      maxPages: row.max_pages,
      sitemap: row.use_sitemap === 1,
      robots: row.scope === 'list' ? null : row.ignore_robots === 1 ? 'ignore' : 'respect',
      qualifiedTimestamp: row.qualified_timestamp === null ? null : row.qualified_timestamp === 1,
      status: row.shown_status,
      endReason: row.end_reason ?? null,
      waitingUntil: row.shown_status === 'waiting'
        ? new Date(Math.min(Date.parse(row.waiting_since), Date.parse(row.created_at) + MAX_CRAWL_MS) + MAX_WAIT_MS).toISOString()
        : null,
      counts,
      leftOutReasons: reasons,
      linksOutsideScope: row.outside_links,
      notListed: row.not_listed,
      hosts: crawledHosts(row).map((host) => ({ ...host, startsPerMinute: Math.round(pace(host.host) * 100) / 100 })),
      createdAt: row.created_at,
      finishedAt: row.finished_at ?? null,
      ...outlook,
      compared: readComparison(row.compared),
      dashboardUrl: `${apiOrigin(env)}/ui#/crawls/${row.id}`,
      ...listLinks(env, row.id, row.manifest_state === 'done'),
    };
  });
}

/** Where the signed list of a crawl is, and the page that checks it. */
export function listLinks(env, crawlId, signed) {
  return {
    manifestUrl: signed ? `${apiOrigin(env)}/v1/crawls/${crawlId}/manifest` : null,
    verifyUrl: signed ? `${apiOrigin(env)}/v1/verify/${crawlId}` : null,
  };
}

/** What a crawl found out about its hosts: robots.txt, sitemap and whether the site refused WRL. */
export function crawledHosts(row) {
  return Object.entries(JSON.parse(row.hosts ?? '{}')).filter(([, host]) => host.robots).map(([name, host]) => ({
    host: name,
    robots: { status: host.robots.status ?? null, startAllowed: host.robots.startAllowed ?? null, crawlDelay: host.robots.crawlDelay ?? null },
    sitemapUrls: host.sitemapUrls ?? null,
    sitemapError: host.sitemapError ?? null,
    refused: host.refused ? { httpStatus: host.refused.httpStatus ?? null } : null,
  }));
}

/** The addresses a crawl started at. Of a list, whose pages all count as such, the first 100. */
export async function startUrlsOf(db, row) {
  if (row.start_urls) return JSON.parse(row.start_urls);
  const { results } = await db.prepare('SELECT url FROM crawl_pages WHERE crawl_id = ? AND n <= ? ORDER BY n').bind(row.id, START_URLS_SHOWN).all();
  return results.map((page) => page.url);
}

function countPages(rows) {
  const counts = { found: 0, queued: 0, capturing: 0, captured: 0, failed: 0, leftOut: 0 };
  const reasons = {};
  for (const { state, reason, pages } of rows) {
    counts.found += pages;
    counts[state === 'left_out' ? 'leftOut' : state] += pages;
    if (state === 'left_out') reasons[reason] = pages;
  }
  return { ...counts, reasons };
}

/**
 * When a running crawl will be done, or that it waits for other captures. The time comes
 * from the pages started so far, and from the last start: it doesn't move while nothing
 * starts, and there is none once it has passed (phase 0352).
 */
function outlookOf(row, counts, waiting, progress, hosts, pace, perMinute, now) {
  const left = Math.max(0, row.max_pages - counts.capturing - counts.captured - counts.failed);
  const lastStart = Date.parse(progress?.last ?? row.created_at);

  const ready = left > 0 ? waiting.filter((host) => host.checked > 0) : [];
  const minutesBetweenStarts = 1 / Math.max(...ready.map(({ host }) => pace(host)));
  if (ready.length > 0 && now.getTime() - lastStart > (minutesBetweenStarts + QUIET_MINUTES) * MINUTE_MS) {
    return { estimatedEndAt: null, waitingForOthers: true };
  }

  // Before the first page is read nobody knows how many pages there are, so the page limit counts
  const nothingRead = row.scope !== 'list' && counts.captured + counts.failed === 0;
  const starts = Object.keys(hosts).filter((host) => hosts[host].start);
  const known = nothingRead ? starts.map((host) => ({ host, pages: left / starts.length })) : waiting;
  const total = known.reduce((n, host) => n + host.pages, 0);
  const share = total > left ? left / total : 1;
  const atBest = minutesFor(known.map(({ host, pages }) => ({ pages: pages * share, perMinute: pace(host) })), perMinute);
  const soFar = progress?.pages > 0 ? progress.pages / ((lastStart - Date.parse(progress.first)) / MINUTE_MS + 1) : Infinity;
  const end = lastStart + Math.max(atBest, Math.ceil(Math.min(total, left) / soFar)) * MINUTE_MS;
  return { estimatedEndAt: end > now.getTime() ? new Date(end).toISOString() : null, waitingForOthers: false };
}

/**
 * The pages of a crawl in the order they were found.
 *
 * @param {object} env
 * @param {string} crawlId
 * @param {{ state?: string|null, reason?: string|null, change?: string|null, after: number, limit: number }} filter
 * @returns {Promise<object[]>}
 */
export async function listCrawlPages(env, crawlId, filter) {
  const rows = await readCrawlPages(env.DB, crawlId, filter);
  return rows.map((row) => ({
    n: row.n,
    url: row.url,
    state: row.state,
    reason: row.reason,
    change: row.change,
    error: row.state === 'failed' ? (row.error ?? null) : null,
    depth: row.depth,
    foundOn: row.found_on,
    foundBy: row.found_by,
    captureId: row.capture_id,
    httpStatus: row.http_status,
    title: row.title,
    finalUrl: row.final_url,
    duplicateOf: row.reason === 'duplicate' ? row.capture_url : null,
    capturedAt: row.capture_status === 'complete' ? row.completed_at : null,
    bundleHash: row.bundle_hash,
    verifyUrl: row.capture_status === 'complete' ? `${apiOrigin(env)}/v1/verify/${row.capture_id}` : null,
  }));
}

/**
 * The rows behind listCrawlPages() and the signed list, each with its capture. A page that
 * no link leads to any more was not found by the run, so only those who ask for it get it.
 */
export async function readCrawlPages(db, crawlId, { state = null, reason = null, change = null, after, limit }) {
  const { results } = await db.prepare(
    `SELECT p.n, p.url, p.state, NULLIF(p.reason, '${UNCHECKED}') AS reason, p.change, p.depth, p.found_by, f.url AS found_on, p.capture_id,
            p.http_status, p.final_url, ${titleSql('c')} AS title, c.status AS capture_status, c.error, c.url AS capture_url, c.completed_at,
            json_extract(c.wacz, '$.bundleHash') AS bundle_hash, json_extract(c.wacz, '$.key') AS wacz_key
     FROM crawl_pages p
     LEFT JOIN crawl_pages f ON f.crawl_id = p.crawl_id AND f.n = p.found_on
     LEFT JOIN captures c ON c.id = p.capture_id
     WHERE p.crawl_id = ?1 AND p.n > ?2 AND (?3 IS NULL OR p.state = ?3) AND (?4 IS NULL OR p.reason = ?4) AND (?5 IS NULL OR p.change = ?5)
       AND (p.reason IS NOT 'not_linked' OR ?4 IS NOT NULL OR ?5 IS NOT NULL)
     ORDER BY p.n LIMIT ?6`,
  ).bind(crawlId, after, state, reason, change, limit).all();
  return results;
}
