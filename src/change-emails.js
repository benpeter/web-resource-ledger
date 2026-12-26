// tva
/*
 * change-emails.js -- sends the emails about page changes (phase 0311).
 *
 * Runs in the minute cron. src/change-notifications.js stores each change in
 * change_events; a row without emailed_at waits for an email. So does a run of a
 * schedule with new or gone pages (src/crawl-compare.js) without pages_notified_at.
 * Three kinds of email:
 *   immediate  one per setting (watch) when its run is finished, or 10 minutes after
 *              the first change of captures without a run; at most one an hour
 *   daily      one per account at 07:00 UTC with the changes of all its settings
 *   weekly     the same on Mondays, and also when nothing changed (phase 0362). It is
 *              stored as email = 'daily' with weekly = 1; last_email_at has the end of
 *              its last week
 *
 * The rows are marked as sent before the email goes out. An error after that loses
 * the email, but no change is sent twice, also when two crons overlap. The changes
 * stay visible in the dashboard.
 *
 * Tests: test/page-change-emails.test.js
 */

import { emailBlocked, listWatches, watchesById } from './change-watches.js';
import { compareVersions, restlessPages } from './change-notifications.js';
import { checkedPages } from './checked-pages.js';
import { dispatchNotification } from './email-dispatch.js';
import { hostOf } from './host.js';
import { windowSql, windowSize, unusualWindow, USUAL_WINDOW } from './page-version.js';
import { log } from './log.js';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const WAIT_MS = 10 * MINUTE_MS;
const PAUSE_MS = 60 * MINUTE_MS;
// The last capture of a run is compared in the seconds after the run is finished
const SETTLE_MS = MINUTE_MS;
const SUMMARY_HOUR = 7;
const PAGES_PER_EMAIL = 20;
// New pages, and gone ones, of all parts of a daily summary
const FOUND_PER_SUMMARY = 100;
// Of each kind. D1 allows 1,000 queries per call; what is left goes out a minute later.
const EMAILS_PER_TICK = 20;

const EVENTS = `UPDATE change_events SET emailed_at = ?1 WHERE emailed_at IS NULL`;
const RETURNING = `RETURNING watch_id, capture_id, previous_capture_id, crawl_id, url, kind, added_words, removed_words,
  before_text, after_text, places, http_status, previous_status, created_at`;
// Done, and if it crawls, compared: the new and gone pages belong into the same email
const RUN_IS_DONE = `NOT EXISTS (SELECT 1 FROM crawls WHERE crawls.id = change_events.crawl_id
  AND (finished_at IS NULL OR finished_at > ?3 OR (compared IS NULL AND schedule_id IS NOT NULL AND scope <> 'list')))`;
const RUNS = `UPDATE crawls INDEXED BY idx_crawls_untold SET pages_notified_at = ?1 WHERE compared IS NOT NULL AND pages_notified_at IS NULL`;
const RUN_COLUMNS = "RETURNING id, schedule_id, created_at, json_extract(counts, '$.captured') AS captured, json_extract(compared, '$.at') AS compared_at";

const ago = (now, ms) => new Date(now.getTime() - ms).toISOString();

/**
 * Sends the emails that are due.
 *
 * @param {object} env
 * @param {Date} [now]
 */
export async function sendChangeEmails(env, now = new Date()) {
  for (const watch of await dueWatches(env.DB, now)) {
    await attempt(env, watch.tenant_id, () => sendWatchEmail(env, watch, now));
  }
  const to = lastSummaryTime(now);
  for (const tenantId of await dueAccounts(env.DB, to)) {
    await attempt(env, tenantId, () => sendSummary(env, tenantId, to, now));
  }
  const monday = new Date(to.getTime() - ((to.getUTCDay() + 6) % 7) * DAY_MS);
  for (const tenantId of await dueWeeklyAccounts(env.DB, monday)) {
    await attempt(env, tenantId, () => sendWeek(env, tenantId, monday, now));
  }
}

/** One account's error must not keep the others from their email. */
async function attempt(env, tenantId, send) {
  try {
    await send();
  } catch (err) {
    await log(env, 5, 'change', { event: 'change.email_error', tenantId, errorMessage: String(err?.message ?? '').slice(0, 256) });
  }
}

function lastSummaryTime(now) {
  const today = new Date(now);
  today.setUTCHours(SUMMARY_HOUR, 0, 0, 0);
  return today <= now ? today : new Date(today.getTime() - DAY_MS);
}

// Each with the setting of its schedule
const UNTOLD_RUNS = `crawls r INDEXED BY idx_crawls_untold
  JOIN change_watches w ON w.tenant_id = r.tenant_id AND w.scope = 'schedule' AND w.target = r.schedule_id
  WHERE r.compared IS NOT NULL AND r.pages_notified_at IS NULL`;

async function dueWatches(db, now) {
  const { results } = await db.prepare(
    `SELECT id, tenant_id FROM (
       SELECT w.id, w.tenant_id, w.email, w.last_email_at, change_events.created_at AS since
       FROM change_events JOIN change_watches w ON w.id = watch_id
       WHERE emailed_at IS NULL AND IIF(crawl_id IS NULL, change_events.created_at <= ?2, ${RUN_IS_DONE})
       UNION ALL
       SELECT w.id, w.tenant_id, w.email, w.last_email_at, json_extract(r.compared, '$.at')
       FROM ${UNTOLD_RUNS}
     ) WHERE email = 'immediate' AND (last_email_at IS NULL OR last_email_at <= ?1)
     GROUP BY id ORDER BY MIN(since) LIMIT ${EMAILS_PER_TICK}`,
  ).bind(ago(now, PAUSE_MS), ago(now, WAIT_MS), ago(now, SETTLE_MS)).all();
  return results;
}

async function dueAccounts(db, to) {
  const { results } = await db.prepare(
    `SELECT e.tenant_id FROM change_events e JOIN change_watches w ON w.id = e.watch_id
     WHERE e.emailed_at IS NULL AND w.email = 'daily' AND w.weekly = 0 AND e.created_at < ?1
     UNION
     SELECT w.tenant_id FROM ${UNTOLD_RUNS} AND w.email = 'daily' AND w.weekly = 0 AND json_extract(r.compared, '$.at') < ?1
     LIMIT ${EMAILS_PER_TICK}`,
  ).bind(to.toISOString()).all();
  return results.map((row) => row.tenant_id);
}

async function dueWeeklyAccounts(db, to) {
  const { results } = await db.prepare(`SELECT DISTINCT tenant_id FROM change_watches WHERE email = 'daily' AND weekly = 1 AND last_email_at < ? LIMIT ${EMAILS_PER_TICK}`)
    .bind(to.toISOString()).all();
  return results.map((row) => row.tenant_id);
}

async function sendWatchEmail(env, { id, tenant_id: tenantId }, now) {
  const blocked = await emailBlocked(env.DB, tenantId);
  // The hour until the next email starts only when one goes out
  if (!blocked && !await takeTurn(env.DB, id, now)) return;
  const [{ results: events }, { results: runs }] = await env.DB.batch([
    env.DB.prepare(`${EVENTS} AND watch_id = ?2 AND ${RUN_IS_DONE} ${RETURNING}`).bind(now.toISOString(), id, ago(now, SETTLE_MS)),
    env.DB.prepare(`${RUNS} AND schedule_id = (SELECT target FROM change_watches WHERE id = ?2 AND scope = 'schedule') ${RUN_COLUMNS}`).bind(now.toISOString(), id),
  ]);
  if (blocked) return;

  const { sections, ...counts } = await sectionsOf(env, tenantId, events, runs);
  const [section] = sections;
  // All pages of the runs can have a setting of their own
  if (!section) return;
  const crawlIds = new Set([...events.map((event) => event.crawl_id), ...runs.map((run) => run.id)]);
  if (section.scope === 'schedule' && crawlIds.size === 1) section.run = await runOf(env.DB, [...crawlIds][0]);
  await send(env, tenantId, section.scope, { summary: null, sections, ...counts, settingsUrl: section.settingsUrl, moreUrl: section.moreUrl });
}

/** Whether this cron may send the watch's email: only one within the hour gets a yes. */
async function takeTurn(db, id, now) {
  const { meta } = await db.prepare(
    "UPDATE change_watches SET last_email_at = ?1 WHERE id = ?2 AND email = 'immediate' AND (last_email_at IS NULL OR last_email_at <= ?3)",
  ).bind(now.toISOString(), id, ago(now, PAUSE_MS)).run();
  return meta.changes > 0;
}

async function runOf(db, crawlId) {
  const run = await db.prepare("SELECT created_at, json_extract(counts, '$.captured') AS captured FROM crawls WHERE id = ?").bind(crawlId).first();
  return run && { startedAt: run.created_at, captured: run.captured };
}

/** The changes from before `to` that wait for a daily email, or for a weekly one. */
async function takeChanges(env, tenantId, weekly, to, now) {
  const watched = (column) => `SELECT ${column} FROM change_watches WHERE tenant_id = ?2 AND email = 'daily' AND weekly = ?4`;
  const [{ results: events }, { results: runs }] = await env.DB.batch([
    env.DB.prepare(`${EVENTS} AND created_at < ?3 AND watch_id IN (${watched('id')}) ${RETURNING}`),
    env.DB.prepare(`${RUNS} AND json_extract(compared, '$.at') < ?3 AND schedule_id IN (${watched('target')} AND scope = 'schedule') ${RUN_COLUMNS}`),
  ].map((statement) => statement.bind(now.toISOString(), tenantId, to.toISOString(), Number(weekly))));
  return { events, runs };
}

const times = ({ events, runs }) => [...events.map((event) => event.created_at), ...runs.map((run) => run.compared_at)];
const errorsOf = (events) => events.filter((event) => event.kind === 'error').map((event) => event.url);

async function sendSummary(env, tenantId, to, now) {
  const { events, runs } = await takeChanges(env, tenantId, false, to, now);
  if (events.length + runs.length === 0 || await emailBlocked(env.DB, tenantId)) return;

  const { sections, ...counts } = await sectionsOf(env, tenantId, events, runs);
  if (sections.length === 0) return;
  // Longer than a day when the summary before could not go out
  const time = { from: [ago(to, DAY_MS), ...times({ events, runs })].sort()[0], to: to.toISOString() };
  const { results: watches } = await env.DB.prepare(
    "SELECT id, scope, target, ?2 AS since FROM change_watches WHERE tenant_id = ?1 AND email = 'daily' AND weekly = 0 AND muted = 0",
  ).bind(tenantId, time.from).all();
  const { notCompared } = await checkedPages(env.DB, tenantId, watches, time, errorsOf(events));
  await send(env, tenantId, 'account', {
    summary: { ...time, week: null }, sections, ...counts, notCompared, ...accountLinks(env),
  });
}

/** The email of a week. Unlike the summary of a day it also goes out when nothing changed. */
async function sendWeek(env, tenantId, to, now) {
  const watches = await takeWeek(env.DB, tenantId, to);
  if (!watches) return;
  const { events, runs } = await takeChanges(env, tenantId, true, to, now);
  if (await emailBlocked(env.DB, tenantId)) return;
  const active = watches.filter((watch) => !watch.muted);
  if (active.length === 0) return;

  const { sections, ...counts } = await sectionsOf(env, tenantId, events, runs);
  const time = { from: [...active.map((watch) => watch.since), ...times({ events, runs })].sort()[0], to: to.toISOString() };
  const { notCompared, ...week } = await checkedPages(env.DB, tenantId, active, time, errorsOf(events));
  await send(env, tenantId, 'account', {
    summary: { ...time, week }, sections, ...counts, notCompared, ...accountLinks(env),
  });
}

/** The weekly settings of an account, each with the start of its week, or null when another cron has them. */
async function takeWeek(db, tenantId, to) {
  const due = "WHERE tenant_id = ?1 AND email = 'daily' AND weekly = 1 AND last_email_at < ?2";
  const [{ results }, { meta }] = await db.batch([
    db.prepare(`SELECT id, scope, target, muted, last_email_at AS since FROM change_watches ${due}`),
    db.prepare(`UPDATE change_watches SET last_email_at = ?2 ${due}`),
  ].map((statement) => statement.bind(tenantId, to.toISOString())));
  return meta.changes > 0 ? results : null;
}

async function send(env, tenantId, scope, data) {
  await dispatchNotification(env, tenantId, 'page_changes', data);
  await log(env, 3, 'change', { event: 'change.email_sent', tenantId, scope, pageCount: data.pageCount });
}

const baseUrl = (env) => (env.VERIFICATION_BASE_URL ?? 'https://api.webresourceledger.com').replace(/\/$/, '');
const dashboard = (env, path) => `${baseUrl(env)}/ui#/${path}`;
const accountLinks = (env) => ({ settingsUrl: dashboard(env, 'notifications'), moreUrl: dashboard(env, 'captures') });
const historyPath = (url) => `sites/${encodeURIComponent(hostOf(url))}/history?url=${encodeURIComponent(url)}`;

/** Where the dashboard shows the setting, and what it captured. */
function linksOf(env, { scope, target }) {
  const links = (settings, more) => ({ settingsUrl: dashboard(env, settings), moreUrl: dashboard(env, more) });
  if (scope === 'schedule') return links(`schedules?edit=${target}`, `captures?schedule=${target}`);
  if (scope === 'site') return links(`sites/${encodeURIComponent(target)}/settings?section=changes`, `sites/${encodeURIComponent(target)}`);
  return links(historyPath(target), historyPath(target));
}

/**
 * The parts of an email: one per schedule and site, and one for the pages with a
 * setting of their own. Lists at most PAGES_PER_EMAIL pages, the first of each part
 * before the second of another, so that a long list doesn't hide the other parts. New
 * and gone pages come on top, as addresses only.
 *
 * @param {object} env
 * @param {string} tenantId
 * @param {object[]} events  Rows of change_events. Sorted by time here
 * @param {object[]} runs  Runs of schedules with new or gone pages
 * @returns {Promise<{ sections: object[], changedCount: number, pageCount: number }>}
 */
async function sectionsOf(env, tenantId, events, runs) {
  events.sort((a, b) => a.created_at.localeCompare(b.created_at));
  const watches = new Map([
    ...await watchesById(env.DB, [...new Set(events.map((event) => event.watch_id))]),
    ...(runs.length > 0 ? await listWatches(env.DB, tenantId, 'schedule') : []),
  ].map((watch) => [watch.id, watch]));
  const sections = new Map();
  const sectionOf = (watch, at) => {
    const partKey = watch.scope === 'page' ? 'pages' : watch.id;
    if (!sections.has(partKey)) {
      sections.set(partKey, {
        scope: watch.scope, name: watch.scheduleName ?? watch.target, run: null, from: at, to: at, pages: [], size: 0, added: null, gone: null, ...linksOf(env, watch),
      });
    }
    const section = sections.get(partKey);
    if (at < section.from) section.from = at;
    if (at > section.to) section.to = at;
    return section;
  };

  const found = await foundPages(env, tenantId, events, runs);
  const watchOf = new Map([...watches.values()].filter((watch) => watch.scope === 'schedule').map((watch) => [watch.target, watch]));
  for (const run of runs) {
    const lists = found.lists.get(run.schedule_id);
    if (lists && watchOf.has(run.schedule_id)) Object.assign(sectionOf(watchOf.get(run.schedule_id), run.created_at), lists, { runUrl: dashboard(env, `crawls/${run.id}`) });
  }

  const pages = new Map();
  for (const event of events) {
    const watch = watches.get(event.watch_id);
    // Deleted in this second, and with it the wish for an email
    if (!watch || found.goneCaptures.has(event.capture_id)) continue;
    const section = sectionOf(watch, event.created_at);
    const pageKey = `${watch.id} ${event.url}`;
    if (!pages.has(pageKey)) pages.set(pageKey, { section, watch, rank: section.size++, events: [] });
    pages.get(pageKey).events.push(event);
  }

  const listed = [...pages.values()].sort((a, b) => a.rank - b.rank).slice(0, PAGES_PER_EMAIL);
  const captureIds = listed.flatMap((page) => page.events.flatMap((event) => [event.capture_id, event.previous_capture_id]));
  const { results } = await env.DB.prepare(
    `SELECT id, COALESCE(completed_at, created_at) AS captured_at, json_extract(artifacts, '$.html') IS NULL AS is_file, ${windowSql()} AS window_size FROM captures WHERE id IN (SELECT value FROM json_each(?))`,
  ).bind(JSON.stringify(captureIds)).all();
  const captures = new Map(results.map((capture) => [capture.id, capture]));
  const restless = await restlessPages(env.DB, tenantId, listed.map(({ watch, events: [{ url }] }) => ({ watchId: watch.id, url })));
  for (const [i, { section, watch, events: ofPage }] of listed.entries()) {
    section.pages.push({ ...await describePage(env, watch, ofOneWindow(ofPage, captures), captures), changesEachTime: restless.has(i) });
  }
  const parts = [...sections.values()].filter((section) => section.pages.length > 0 || section.added || section.gone);
  const more = parts.reduce((n, { added, gone }) => n + (added?.total ?? 0) + (gone?.total ?? 0), 0);
  return { sections: parts, changedCount: pages.size, pageCount: pages.size + more };
}

/**
 * The new and gone pages of runs, without those that have a setting of their own and
 * those that came back since.
 *
 * @returns {Promise<{ lists: Map<string, { added: object|null, gone: object|null }>, goneCaptures: Set<string> }>}
 *   lists: per schedule, each { total, pages: [{ url, httpStatus }] } with the first pages.
 *   goneCaptures: the captures that show a gone page, so that it is not a change as well
 */
async function foundPages(env, tenantId, events, runs) {
  const lists = new Map();
  if (runs.length === 0) return { lists, goneCaptures: new Set() };
  const runIds = JSON.stringify(runs.map((run) => run.id));
  const back = JSON.stringify(events.filter((event) => event.kind === 'back').map((event) => event.url));
  const perList = Math.min(PAGES_PER_EMAIL, Math.ceil(FOUND_PER_SUMMARY / new Set(runs.map((run) => run.schedule_id)).size));
  const [{ results: rows }, { results: captures }] = await env.DB.batch([
    env.DB.prepare(
      `WITH found AS (
         SELECT c.schedule_id, p.change, p.url, MAX(p.http_status) AS http_status, MIN(c.created_at || printf(' %06d', p.n)) AS place
         FROM json_each(?1) run JOIN crawls c ON c.id = run.value JOIN crawl_pages p ON p.crawl_id = c.id
         WHERE p.change IN ('new', 'gone') AND p.url NOT IN (SELECT value FROM json_each(?2))
           AND NOT EXISTS (SELECT 1 FROM change_watches w WHERE w.tenant_id = ?3 AND w.scope = 'page' AND w.target = p.url)
         GROUP BY c.schedule_id, p.change, p.url)
       SELECT * FROM (
         SELECT *, ROW_NUMBER() OVER (PARTITION BY schedule_id, change ORDER BY place) AS rank, COUNT(*) OVER (PARTITION BY schedule_id, change) AS total FROM found)
       WHERE rank <= ?4 ORDER BY place`,
    ).bind(runIds, back, tenantId, perList),
    env.DB.prepare(
      `SELECT p.capture_id FROM json_each(?1) event JOIN crawl_pages p ON p.capture_id = event.value AND p.change = 'gone'
       WHERE p.crawl_id IN (SELECT value FROM json_each(?2)) AND p.url NOT IN (SELECT value FROM json_each(?3))`,
    ).bind(JSON.stringify(events.filter((event) => event.kind === 'error').map((event) => event.capture_id)), runIds, back),
  ]);
  for (const row of rows) {
    if (!lists.has(row.schedule_id)) lists.set(row.schedule_id, { added: null, gone: null });
    const list = (lists.get(row.schedule_id)[row.change === 'new' ? 'added' : 'gone'] ??= { total: row.total, pages: [] });
    list.pages.push({ url: row.url, httpStatus: row.http_status });
  }
  return { lists, goneCaptures: new Set(captures.map((row) => row.capture_id)) };
}

/** The changes seen in the usual window, or in that of the last change when there are none (phase 0350). */
function ofOneWindow(events, captures) {
  const window = (event) => captures.get(event.capture_id)?.window_size ?? USUAL_WINDOW;
  const inWindow = (size) => events.filter((event) => window(event) === size);
  const usual = inWindow(USUAL_WINDOW);
  return usual.length > 0 ? usual : inWindow(window(events.at(-1)));
}

/** The places that differ. A change from before phase 0360 has the first one only. */
function placesOf({ places, before_text: before, after_text: after }) {
  if (places) {
    const { count, shown, hiddenOnly = null } = JSON.parse(places);
    return { places: shown, placeCount: count, hiddenOnly };
  }
  return { places: before === null || after === null ? [] : [{ before, after }], placeCount: null, hiddenOnly: null };
}

/** What happened to a page, from its first change to its last. */
async function describePage(env, watch, events, captures) {
  const last = events.at(-1);
  const change = { ...last, sameTextAs: null, ...placesOf(last) };
  if (events.length > 1 && last.kind !== 'error') {
    if (events.some((event) => event.kind === 'back')) change.kind = 'back';
    const base = events[0].previous_capture_id;
    const difference = await compareVersions(env, base, last.capture_id, watch);
    if (difference) {
      Object.assign(change, {
        previous_capture_id: base, added_words: difference.addedWords, removed_words: difference.removedWords,
        places: difference.places, placeCount: difference.placeCount, hiddenOnly: difference.hiddenOnly,
      });
    } else if (difference === null) {
      Object.assign(change, { sameTextAs: captures.get(base)?.captured_at ?? null, added_words: 0, removed_words: 0, places: [], placeCount: 0, hiddenOnly: null });
    }
  }
  const capture = captures.get(last.capture_id);
  return {
    url: last.url,
    times: events.length,
    kind: change.kind,
    httpStatus: last.http_status,
    previousStatus: last.previous_status,
    addedWords: change.added_words,
    removedWords: change.removed_words,
    places: change.places,
    placeCount: change.placeCount,
    hiddenOnly: change.hiddenOnly,
    isFile: Boolean(capture?.is_file),
    window: capture ? unusualWindow(windowSize(capture.window_size)) : '',
    sameTextAs: change.sameTextAs,
    capturedAt: capture?.captured_at ?? last.created_at,
    comparedAt: captures.get(change.previous_capture_id)?.captured_at ?? null,
    compareUrl: dashboard(env, `diff/${change.previous_capture_id}/${last.capture_id}`),
    verifyUrl: `${baseUrl(env)}/v1/verify/${last.capture_id}`,
    settingsUrl: dashboard(env, historyPath(last.url)),
  };
}
