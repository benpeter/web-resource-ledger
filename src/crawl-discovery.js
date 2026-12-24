// tva
/*
 * crawl-discovery.js -- how a crawl finds its pages (phase 0292, spec sections 3.3
 * to 3.7): the links of captured pages, robots.txt, and the sitemap.
 *
 * Every address here comes from the site that is crawled. So each one goes through
 * validateUrl(), is compared with robots.txt before it can start, and everything a
 * site sends has a limit: links per page, stored pages, hosts, bytes, redirects, and
 * steps for comparing rules.
 *
 * A page that was found waits as queued with the reason 'unchecked'. The next tick
 * checks it, so a slow robots.txt never holds up the queue consumer.
 *
 * Tests: test/crawl.test.js
 */

import { extractLinks } from './links.js';
import { fetchRobots, parseRobots, robotsAllows } from './robots.js';
import { readSitemap } from './sitemap.js';
import { validateUrl, resolveOnce, UNRESOLVED_HOST } from './url-validation.js';
import { urlKey, captureAddress, crawlScope, leftOutReason } from './crawl-urls.js';
import { ACTIVE_CRAWLS, PAGES_BY_STATE, UNCHECKED, addPages, mergeHosts, hostPath } from './crawl-store.js';
import { hostOf } from './host.js';
import { log } from './log.js';

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;

// The queue consumer reads the links. A tick does it when that did not happen.
const LINKS_LATE_MS = 2 * MINUTE_MS;
const LINKS_GIVE_UP_MS = 10 * MINUTE_MS;
const LATE_LINKS_PER_TICK = 5;
// Checked per tick, over all crawls and for one crawl
const CHECKS_PER_TICK = 20_000;
const MIN_CHECKS_PER_CRAWL = 50;
const MAX_CHECKS_PER_CRAWL = 1000;
// robots.txt files read per tick, over all crawls and for one crawl
const ROBOTS_PER_TICK = 30;
const ROBOTS_PER_CRAWL = 10;
const ROBOTS_GIVE_UP_MS = 10 * MINUTE_MS;
// Steps for comparing addresses with rules, per crawl and tick. More than one address
// may take (robots.js), so each tick gets on by at least one page.
const ROBOTS_STEPS_PER_CRAWL = 4_000_000;
// Over all crawls, a fraction of a second. A tick has 30 seconds of CPU time for everything.
const ROBOTS_STEPS_PER_TICK = 200_000_000;
const MAX_HOSTS = 1000;
// The longest address WRL captures (url-validation.js), and crawl_pages stores
const MAX_URL_CHARS = 2048;
// Longer than a crawl can last (MAX_CRAWL_MS and MAX_WAIT_MS)
const RULES_TTL_SECONDS = 15 * 24 * 60 * 60;
// The limits of a site check (site-check.js)
const MAX_SITEMAP_URLS = 5000;
const MAX_SITEMAPS = 50;
const SITEMAP_RETRY_MS = 10 * MINUTE_MS;
const MAX_SITEMAP_TRIES = 3;

const rulesKey = (crawlId, host) => `crawl-robots:${crawlId}:${host}`;
const say = (env, ctx, severity, data) => ctx.waitUntil(log(env, severity, 'crawl', data) ?? Promise.resolve());
const errorText = (err) => String(err?.message ?? err).slice(0, 128);

/**
 * Adds the links of a captured page to its crawl. Does nothing when the capture is not
 * part of a crawl that follows links, or when its links were read before, so the queue
 * consumer and a tick can both call it.
 *
 * @param {object} env  DB and BUCKET
 * @param {string} captureId
 * @returns {Promise<void>}
 */
export async function readLinks(env, captureId) {
  const page = await env.DB.prepare(
    `SELECT p.crawl_id, p.n, p.url, p.depth, c.scope, c.start_urls, c.path_prefix, c.max_depth, c.max_pages, cap.artifacts, cap.render, cap.quarantined
     FROM crawl_pages p JOIN crawls c ON c.id = p.crawl_id JOIN captures cap ON cap.id = p.capture_id
     WHERE p.capture_id = ? AND p.started_at IS NOT NULL AND p.links_read = 0 AND c.scope <> 'list' AND cap.status = 'complete'`,
  ).bind(captureId).first();
  if (!page) return;

  const crawl = { scope: page.scope, startUrls: JSON.parse(page.start_urls), pathPrefix: page.path_prefix };
  const { httpStatus = null, finalUrl = null } = JSON.parse(page.render ?? '{}');
  const html = JSON.parse(page.artifacts ?? '{}').html;
  const inScope = crawlScope(crawl);
  const address = finalUrl ?? page.url;
  // The user named the start pages, so they may be outside the path prefix
  const stayed = page.depth === 0 ? crawlScope({ ...crawl, pathPrefix: null })(address) : inScope(address);
  const follow = stayed && html && !(httpStatus >= 400) && !page.quarantined && (page.max_depth === null || page.depth < page.max_depth);

  const { pages, outside } = follow ? sortLinks(await storedLinks(env, html, address), inScope) : { pages: [], outside: 0 };
  const unread = 'EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = ?1 AND p.n = ?7 AND p.links_read = 0)';
  const add = (list, depth) => addPages(env.DB, { id: page.crawl_id, maxPages: page.max_pages }, list, {
    depth, foundBy: 'link', foundOn: page.n, guard: unread, guardValue: page.n,
  });
  // One transaction, and links_read ends it: the second caller finds nothing to do
  await env.DB.batch([
    ...(finalUrl && inScope(finalUrl) && urlKey(finalUrl) !== urlKey(page.url) ? [
      // This page is captured now, under the address that redirected to it. The row also
      // keeps a later link from capturing it again.
      env.DB.prepare(
        "UPDATE crawl_pages SET state = 'left_out', reason = 'duplicate', capture_id = ? WHERE crawl_id = ? AND url_key = ? AND state = 'queued'",
      ).bind(captureId, page.crawl_id, urlKey(finalUrl)),
      ...add([{ url: captureAddress(finalUrl), key: urlKey(finalUrl), host: hostOf(finalUrl), state: 'left_out', reason: 'duplicate' }], page.depth),
      env.DB.prepare(
        "UPDATE crawl_pages SET capture_id = ? WHERE crawl_id = ? AND url_key = ? AND reason = 'duplicate' AND capture_id IS NULL",
      ).bind(captureId, page.crawl_id, urlKey(finalUrl)),
    ] : []),
    ...add(pages, page.depth + 1),
    env.DB.prepare(
      `UPDATE crawls SET outside_links = outside_links + ?2
       WHERE id = ?1 AND EXISTS (SELECT 1 FROM crawl_pages WHERE crawl_id = ?1 AND n = ?3 AND links_read = 0)`,
    ).bind(page.crawl_id, outside, page.n),
    env.DB.prepare('UPDATE crawl_pages SET links_read = 1 WHERE crawl_id = ? AND n = ?').bind(page.crawl_id, page.n),
  ]);
}

async function storedLinks(env, key, address) {
  const object = await env.BUCKET.get(key);
  if (!object) throw new Error('The HTML of the capture is not in R2');
  return extractLinks(new Response(object.body), address);
}

/** The links in scope as pages of the crawl, each page once, and the number of the others. */
export function sortLinks(links, inScope) {
  const pages = new Map();
  let outside = 0;
  for (const link of links) {
    if (!inScope(link)) {
      outside += 1;
      continue;
    }
    const url = captureAddress(link);
    const key = urlKey(url);
    if (pages.has(key) || url.length > MAX_URL_CHARS) continue;
    const reason = leftOutReason(url);
    pages.set(key, { url, key, host: hostOf(url), state: reason ? 'left_out' : 'queued', reason: reason ?? UNCHECKED });
  }
  return { pages: [...pages.values()], outside };
}

/** Links that the queue consumer did not read. A page they can't be read from must not keep the crawl open. */
export async function readLateLinks(env, ctx, now) {
  const before = (ms) => new Date(now.getTime() - ms).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT p.capture_id AS captureId, p.crawl_id AS crawlId, p.n, p.started_at < ? AS last
     FROM (SELECT id FROM ${ACTIVE_CRAWLS} AND scope <> 'list') c
     CROSS JOIN crawl_pages p INDEXED BY idx_crawl_pages_state ON p.crawl_id = c.id AND p.state = 'captured'
     WHERE p.links_read = 0 AND p.started_at < ? LIMIT ${LATE_LINKS_PER_TICK}`,
  ).bind(before(LINKS_GIVE_UP_MS), before(LINKS_LATE_MS)).all();
  for (const page of results) {
    try {
      await readLinks(env, page.captureId);
    } catch (err) {
      say(env, ctx, 4, { event: 'crawl.links_error', crawlId: page.crawlId, captureId: page.captureId, givenUp: page.last === 1, errorMessage: errorText(err) });
    }
    if (page.last) await env.DB.prepare('UPDATE crawl_pages SET links_read = 1 WHERE crawl_id = ? AND n = ?').bind(page.crawlId, page.n).run();
  }
}

/**
 * Reads robots.txt of the hosts a crawl needs, checks the pages it found against it,
 * and starts reading the sitemaps.
 *
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {Date} now
 * @param {{ fetchImpl?: typeof fetch, resolvers?: { resolve4: Function, resolve6: Function } }} deps
 */
export async function prepareCrawls(env, ctx, now, deps) {
  const crawls = await loadCrawls(env.DB, now);
  let reads = ROBOTS_PER_TICK;
  const reading = [];
  for (const crawl of crawls) {
    const hosts = hostsToAsk(crawl).slice(0, Math.min(reads, ROBOTS_PER_CRAWL));
    reads -= hosts.length;
    reading.push(...hosts.map((host) => readRobots(env, ctx, crawl, host, now, deps)));
  }
  // At the same time: each has its own limit of 10 seconds
  await Promise.all(reading);

  let stepsLeft = ROBOTS_STEPS_PER_TICK;
  for (const crawl of crawls) {
    try {
      const start = Math.min(ROBOTS_STEPS_PER_CRAWL, stepsLeft);
      const steps = { steps: start };
      await checkPages(env, crawl, steps, deps);
      stepsLeft -= start - steps.steps;
      for (const [host, entry] of Object.entries(crawl.hosts)) {
        // In the background: 50 slow sitemaps must not hold up the pages of other crawls
        if (entry.sitemapDue && (entry.robots || entry.notPublic)) ctx.waitUntil(addSitemap(env, ctx, crawl, host, now, deps));
      }
    } catch (err) {
      say(env, ctx, 5, { event: 'crawl.prepare_error', crawlId: crawl.id, tenantId: crawl.tenantId, errorMessage: errorText(err) });
    }
  }
}

/** The running crawls that follow links and wait for robots.txt, a sitemap or a check, with the pages to check. */
async function loadCrawls(db, now) {
  const { results } = await db.prepare(
    `SELECT id, tenant_id, scope, start_urls, path_prefix, max_pages, ignore_robots, hosts,
            (SELECT json_group_array(host) FROM site_ownership o
             WHERE o.tenant_id = crawls.tenant_id AND o.confirmed_at IS NOT NULL AND o.ended_at IS NULL) AS own_hosts
     FROM ${ACTIVE_CRAWLS} AND status = 'running' AND scope <> 'list' AND end_reason IS NULL
       AND (EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = crawls.id AND p.state = 'queued' AND p.reason = '${UNCHECKED}')
         OR EXISTS (SELECT 1 FROM json_each(crawls.hosts) h
                    WHERE json_extract(h.value, '$.sitemapDue') = 1 OR (json_extract(h.value, '$.start') = 1 AND json_extract(h.value, '$.robots') IS NULL)))
     ORDER BY id`,
  ).all();
  if (results.length === 0) return [];

  const crawls = results.map((row) => {
    const hosts = JSON.parse(row.hosts ?? '{}');
    const own = new Set(JSON.parse(row.own_hosts));
    return {
      id: row.id,
      tenantId: row.tenant_id,
      scope: row.scope,
      startUrls: JSON.parse(row.start_urls),
      pathPrefix: row.path_prefix,
      maxPages: row.max_pages,
      hosts,
      // Only the hosts the user started from, and only while the account owns them
      ignoresRobots: (host) => row.ignore_robots === 1 && hosts[host]?.start === 1 && own.has(host),
    };
  });
  const limit = Math.min(MAX_CHECKS_PER_CRAWL, Math.max(MIN_CHECKS_PER_CRAWL, Math.floor(CHECKS_PER_TICK / crawls.length)));
  const pages = await db.batch(crawls.map((crawl) => db.prepare(
    `SELECT n, url, host FROM ${PAGES_BY_STATE}
     WHERE crawl_id = ? AND state = 'queued' AND reason = '${UNCHECKED}' AND host NOT IN (SELECT value FROM json_each(?))
     ORDER BY depth, n LIMIT ?`,
  ).bind(crawl.id, JSON.stringify(Object.keys(crawl.hosts).filter((host) => crawl.hosts[host].robotsSince && !crawl.ignoresRobots(host))), limit)));
  crawls.forEach((crawl, i) => { crawl.pages = pages[i].results; });
  // Who goes first moves on each minute, in case the reads of a tick don't reach all
  const first = Math.floor(now.getTime() / MINUTE_MS) % crawls.length;
  return [...crawls.slice(first), ...crawls.slice(0, first)];
}

/** The hosts whose robots.txt a crawl has to read now: where it starts, those that did not answer, and new ones. */
function hostsToAsk({ hosts, pages }) {
  const known = Object.keys(hosts);
  const open = known.filter((host) => !hosts[host].robots && !hosts[host].notPublic && (hosts[host].start || hosts[host].robotsSince))
    .map((host) => ({ host, origin: hosts[host].origin }));
  const found = new Map(pages.filter((page) => !hosts[page.host]).map((page) => [page.host, new URL(page.url).origin]));
  const added = [...found].slice(0, Math.max(0, MAX_HOSTS - known.length)).map(([host, origin]) => ({ host, origin }));
  return [...open, ...added];
}

async function readRobots(env, ctx, crawl, { host, origin }, now, deps) {
  const known = crawl.hosts[host] ?? {};
  try {
    const file = await fetchRobots(origin, deps);
    let entry;
    if (file.ok) {
      const { rules, crawlDelay, sitemaps } = parseRobots(file.text);
      if (rules.length + sitemaps.length > 0) {
        await env.KV.put(rulesKey(crawl.id, host), JSON.stringify({ rules, sitemaps }), { expirationTtl: RULES_TTL_SECONDS });
      }
      entry = { robotsSince: null, robots: { status: file.status, sha256: file.sha256, crawlDelay, rules: rules.length, sitemaps: sitemaps.length, startAllowed: startAllowed(crawl.startUrls, host, rules) } };
    } else if (file.refused) {
      entry = { robotsSince: null, notPublic: 1 };
    } else {
      const since = known.robotsSince ?? now.toISOString();
      const givenUp = now.getTime() - Date.parse(since) >= ROBOTS_GIVE_UP_MS;
      entry = givenUp
        ? { robotsSince: null, robots: { status: file.status, unreadable: 1, startAllowed: known.start ? false : null } }
        : { robotsSince: since, origin };
      if (givenUp || !known.robotsSince) {
        say(env, ctx, 3, { event: 'crawl.robots_error', crawlId: crawl.id, tenantId: crawl.tenantId, host, httpStatus: file.status, reason: file.detail, givenUp });
      }
    }
    await mergeHosts(env.DB, crawl.id, { [host]: entry }).run();
    crawl.hosts[host] = { ...known, ...entry };
  } catch (err) {
    // KV or D1: the next tick reads the file again
    say(env, ctx, 5, { event: 'crawl.robots_store_error', crawlId: crawl.id, tenantId: crawl.tenantId, host, errorMessage: errorText(err) });
  }
}

/** Whether robots.txt allows all start addresses on a host, or null when there are none. */
export function startAllowed(startUrls, host, rules) {
  const starts = startUrls.filter((url) => hostOf(url) === host);
  const steps = { steps: ROBOTS_STEPS_PER_CRAWL };
  return starts.length === 0 ? null : starts.every((url) => robotsAllows({ rules }, url, steps) === true);
}

/** Decides for each page that was found whether the crawl may capture it. */
async function checkPages(env, crawl, steps, { resolvers }) {
  if (crawl.pages.length === 0) return;
  const dns = resolveOnce(resolvers);
  const full = Object.keys(crawl.hosts).length >= MAX_HOSTS;
  const checked = [];
  // Host by host, so only one set of rules is in memory
  for (const [host, pages] of Map.groupBy(crawl.pages, (page) => page.host)) {
    const known = crawl.hosts[host];
    if (!known && full) checked.push(...pages.map((page) => [page.n, 'host_limit']));
    if (!known) continue;
    if (known.notPublic || known.refused) {
      checked.push(...pages.map((page) => [page.n, known.notPublic ? 'not_public' : 'site_refused']));
      continue;
    }
    const free = crawl.ignoresRobots(host);
    if (!free && !known.robots) continue;
    if (!free && known.robots.unreadable) {
      checked.push(...pages.map((page) => [page.n, 'robots']));
      continue;
    }
    let rules = [];
    if (!free && known.robots.rules > 0) {
      const stored = await env.KV.get(rulesKey(crawl.id, host), 'json');
      if (!stored) {
        // KV lost it, or has not got it here yet: read the file again
        await mergeHosts(env.DB, crawl.id, { [host]: { robots: null, robotsSince: null } }).run();
        continue;
      }
      rules = stored.rules;
    }
    for (const page of pages) {
      const allowed = robotsAllows({ rules }, page.url, steps);
      if (allowed === null) break;
      checked.push([page.n, allowed ? await refusedAddress(page.url, dns) : 'robots']);
    }
  }
  if (checked.length === 0) return;
  await env.DB.prepare(
    `UPDATE crawl_pages SET state = IIF(v.reason IS NULL, 'queued', 'left_out'), reason = v.reason
     FROM (SELECT json_extract(value, '$[0]') AS n, json_extract(value, '$[1]') AS reason FROM json_each(?2)) v
     WHERE crawl_pages.crawl_id = ?1 AND crawl_pages.n = v.n AND crawl_pages.state = 'queued' AND crawl_pages.reason = '${UNCHECKED}'`,
  ).bind(crawl.id, JSON.stringify(checked)).run();
}

/**
 * SECURITY: no address that a site named is captured without this check. A name that
 * can't be resolved right now is no private address: its capture fails and says why.
 *
 * @returns {Promise<'not_public'|null>}
 */
export async function refusedAddress(url, resolvers) {
  const check = await validateUrl(url, resolvers);
  return check.ok || check.detail === UNRESOLVED_HOST ? null : 'not_public';
}

/** Adds the pages of the sitemap, after the links of the start pages. */
async function addSitemap(env, ctx, crawl, host, now, deps) {
  const path = (field) => hostPath(host, field);
  const entry = crawl.hosts[host];
  const tries = (entry.sitemapTries ?? 0) + 1;
  const done = (fields) => mergeHosts(env.DB, crawl.id, { [host]: { sitemapDue: null, sitemapAt: null, sitemapTries: null, ...fields } });
  try {
    if (entry.notPublic || (entry.robots.unreadable && !crawl.ignoresRobots(host))) {
      await done({ sitemapError: 'WRL could not read robots.txt' }).run();
      return;
    }
    // Reading can take longer than a minute, so the next tick has to see that it started
    const claim = await env.DB.prepare(
      `UPDATE crawls SET hosts = json_patch(hosts, ?2)
       WHERE id = ?1 AND status = 'running' AND end_reason IS NULL
         AND json_extract(hosts, ?3) = 1 AND COALESCE(json_extract(hosts, ?4), '') < ?5
         AND NOT EXISTS (SELECT 1 FROM crawl_pages p WHERE p.crawl_id = ?1 AND p.n <= ?6 AND p.depth = 0 AND p.host = ?7
                         AND (p.state IN ('queued', 'capturing') OR (p.state = 'captured' AND p.links_read = 0)))`,
    ).bind(crawl.id, JSON.stringify({ [host]: { sitemapAt: now.toISOString(), sitemapTries: tries } }), path('sitemapDue'), path('sitemapAt'),
      new Date(now.getTime() - SITEMAP_RETRY_MS).toISOString(), crawl.startUrls.length, host).run();
    if (claim.meta.changes === 0) return;

    const named = entry.robots?.sitemaps > 0 ? (await env.KV.get(rulesKey(crawl.id, host), 'json'))?.sitemaps : null;
    const sitemap = await readSitemaps(named ?? [`${entry.origin}/sitemap.xml`], deps);
    if (!sitemap.ok) {
      await done({ sitemapError: sitemap.detail }).run();
      return;
    }
    const { pages } = sortLinks(sitemap.urls, crawlScope(crawl));
    await env.DB.batch([
      ...addPages(env.DB, crawl, pages, {
        depth: 1, foundBy: 'sitemap', foundOn: null,
        guard: 'EXISTS (SELECT 1 FROM crawls c WHERE c.id = ?1 AND json_extract(c.hosts, ?7) = 1)', guardValue: path('sitemapDue'),
      }),
      done({ sitemapUrls: pages.length, ...(sitemap.complete ? {} : { sitemapPartial: 1 }) }),
    ]);
  } catch (err) {
    say(env, ctx, 5, { event: 'crawl.sitemap_error', crawlId: crawl.id, tenantId: crawl.tenantId, host, tries, errorMessage: errorText(err) });
    if (tries >= MAX_SITEMAP_TRIES) await done({ sitemapError: 'WRL could not read the sitemap' }).run();
  }
}

/**
 * The addresses of several sitemaps together, within the limits of one.
 *
 * @param {string[]} addresses
 * @param {{ fetchImpl?: typeof fetch, resolvers?: object }} deps
 * @returns {Promise<{ ok: true, urls: string[], complete: boolean } | { ok: false, detail: string }>}
 *   ok: false when none of them can be read, with the reason of the first.
 *   complete: false when a sitemap or a part of one is missing
 */
export async function readSitemaps(addresses, deps) {
  const urls = new Set();
  let detail = null;
  let read = 0;
  let left = MAX_SITEMAPS + 1;
  let truncated = false;
  for (const address of addresses) {
    if (left <= 0 || urls.size >= MAX_SITEMAP_URLS) {
      truncated = true;
      break;
    }
    const sitemap = await readSitemap(address, { ...deps, maxUrls: MAX_SITEMAP_URLS - urls.size, maxChildSitemaps: left - 1, stopAtMaxUrls: true });
    left -= sitemap.sitemapsRead ?? 1;
    if (sitemap.ok) {
      read += 1;
      truncated ||= sitemap.truncated;
      for (const url of sitemap.urls) urls.add(url);
    } else {
      detail ??= sitemap.detail;
    }
  }
  return read > 0 ? { ok: true, urls: [...urls], complete: !truncated && detail === null } : { ok: false, detail };
}
