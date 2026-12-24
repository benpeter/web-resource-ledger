// tva
/*
 * change-emails.js -- sends the emails about page changes (phase 0311).
 *
 * Runs in the minute cron. src/change-notifications.js stores each change in
 * change_events; a row without emailed_at waits for an email. Two kinds of email:
 *   immediate  one per setting (watch) when its run is finished, or 10 minutes after
 *              the first change of captures without a run; at most one an hour
 *   daily      one per account at 07:00 UTC with the changes of all its settings
 *
 * The rows are marked as sent before the email goes out. An error after that loses
 * the email, but no change is sent twice, also when two crons overlap. The changes
 * stay visible in the dashboard.
 *
 * Tests: test/page-change-emails.test.js
 */

import { emailBlocked, watchesById } from './change-watches.js';
import { compareVersions, restlessPages } from './change-notifications.js';
import { dispatchNotification } from './email-dispatch.js';
import { hostOf } from './host.js';
import { log } from './log.js';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const WAIT_MS = 10 * MINUTE_MS;
const PAUSE_MS = 60 * MINUTE_MS;
// The last capture of a run is compared in the seconds after the run is finished
const SETTLE_MS = MINUTE_MS;
const SUMMARY_HOUR = 7;
const PAGES_PER_EMAIL = 20;
// Of each kind. D1 allows 1,000 queries per call; what is left goes out a minute later.
const EMAILS_PER_TICK = 20;

const EVENTS = `UPDATE change_events SET emailed_at = ?1 WHERE emailed_at IS NULL`;
const RETURNING = `RETURNING watch_id, capture_id, previous_capture_id, crawl_id, url, kind, added_words, removed_words,
  before_text, after_text, http_status, previous_status, created_at`;
const RUN_IS_DONE = 'NOT EXISTS (SELECT 1 FROM crawls WHERE crawls.id = change_events.crawl_id AND (finished_at IS NULL OR finished_at > ?3))';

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

async function dueWatches(db, now) {
  const { results } = await db.prepare(
    `SELECT w.id, w.tenant_id FROM change_events JOIN change_watches w ON w.id = watch_id
     WHERE emailed_at IS NULL AND w.email = 'immediate' AND (w.last_email_at IS NULL OR w.last_email_at <= ?1)
       AND IIF(crawl_id IS NULL, change_events.created_at <= ?2, ${RUN_IS_DONE})
     GROUP BY w.id ORDER BY MIN(change_events.created_at) LIMIT ${EMAILS_PER_TICK}`,
  ).bind(ago(now, PAUSE_MS), ago(now, WAIT_MS), ago(now, SETTLE_MS)).all();
  return results;
}

async function dueAccounts(db, to) {
  const { results } = await db.prepare(
    `SELECT DISTINCT e.tenant_id FROM change_events e JOIN change_watches w ON w.id = e.watch_id
     WHERE e.emailed_at IS NULL AND w.email = 'daily' AND e.created_at < ? LIMIT ${EMAILS_PER_TICK}`,
  ).bind(to.toISOString()).all();
  return results.map((row) => row.tenant_id);
}

async function sendWatchEmail(env, { id, tenant_id: tenantId }, now) {
  const blocked = await emailBlocked(env.DB, tenantId);
  // The hour until the next email starts only when one goes out
  if (!blocked && !await takeTurn(env.DB, id, now)) return;
  const { results: events } = await env.DB.prepare(`${EVENTS} AND watch_id = ?2 AND ${RUN_IS_DONE} ${RETURNING}`)
    .bind(now.toISOString(), id, ago(now, SETTLE_MS)).all();
  if (blocked || events.length === 0) return;

  const { sections, pageCount } = await sectionsOf(env, tenantId, events);
  const [section] = sections;
  const crawlIds = new Set(events.map((event) => event.crawl_id));
  if (section.scope === 'schedule' && crawlIds.size === 1) section.run = await runOf(env.DB, events[0].crawl_id);
  await send(env, tenantId, section.scope, { summary: null, sections, pageCount, settingsUrl: section.settingsUrl, moreUrl: section.moreUrl });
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

async function sendSummary(env, tenantId, to, now) {
  const { results: events } = await env.DB.prepare(
    `${EVENTS} AND created_at < ?3 AND watch_id IN (SELECT id FROM change_watches WHERE tenant_id = ?2 AND email = 'daily') ${RETURNING}`,
  ).bind(now.toISOString(), tenantId, to.toISOString()).all();
  if (events.length === 0 || await emailBlocked(env.DB, tenantId)) return;

  const { sections, pageCount } = await sectionsOf(env, tenantId, events);
  // Longer than a day when the summary before could not go out
  const from = [ago(to, DAY_MS), events[0].created_at].sort()[0];
  await send(env, tenantId, 'account', {
    summary: { from, to: to.toISOString() }, sections, pageCount, settingsUrl: dashboard(env, 'notifications'), moreUrl: dashboard(env, 'captures'),
  });
}

async function send(env, tenantId, scope, data) {
  await dispatchNotification(env, tenantId, 'page_changes', data);
  await log(env, 3, 'change', { event: 'change.email_sent', tenantId, scope, pageCount: data.pageCount });
}

const baseUrl = (env) => (env.VERIFICATION_BASE_URL ?? 'https://api.webresourceledger.com').replace(/\/$/, '');
const dashboard = (env, path) => `${baseUrl(env)}/ui#/${path}`;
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
 * before the second of another, so that a long list doesn't hide the other parts.
 *
 * Sorts the events by time.
 */
async function sectionsOf(env, tenantId, events) {
  events.sort((a, b) => a.created_at.localeCompare(b.created_at));
  const watches = new Map((await watchesById(env.DB, [...new Set(events.map((event) => event.watch_id))])).map((watch) => [watch.id, watch]));
  const sections = new Map();
  const pages = new Map();
  for (const event of events) {
    const watch = watches.get(event.watch_id);
    // Deleted in this second, and with it the wish for an email
    if (!watch) continue;
    const partKey = watch.scope === 'page' ? 'pages' : watch.id;
    if (!sections.has(partKey)) {
      sections.set(partKey, {
        scope: watch.scope, name: watch.scheduleName ?? watch.target, run: null, from: event.created_at, to: null, pages: [], size: 0, ...linksOf(env, watch),
      });
    }
    const section = sections.get(partKey);
    section.to = event.created_at;
    const pageKey = `${watch.id} ${event.url}`;
    if (!pages.has(pageKey)) pages.set(pageKey, { section, watch, rank: section.size++, events: [] });
    pages.get(pageKey).events.push(event);
  }

  const listed = [...pages.values()].sort((a, b) => a.rank - b.rank).slice(0, PAGES_PER_EMAIL);
  const captureIds = listed.flatMap((page) => page.events.flatMap((event) => [event.capture_id, event.previous_capture_id]));
  const { results } = await env.DB.prepare(
    "SELECT id, created_at, json_extract(artifacts, '$.html') IS NULL AS is_file FROM captures WHERE id IN (SELECT value FROM json_each(?))",
  ).bind(JSON.stringify(captureIds)).all();
  const captures = new Map(results.map((capture) => [capture.id, capture]));
  const restless = await restlessPages(env.DB, tenantId, listed.map(({ watch, events: [{ url }] }) => ({ watchId: watch.id, url })));
  for (const [i, { section, watch, events: ofPage }] of listed.entries()) {
    section.pages.push({ ...await describePage(env, watch, ofPage, captures), changesEachTime: restless.has(i) });
  }
  return { sections: [...sections.values()].filter((section) => section.pages.length > 0), pageCount: pages.size };
}

/** What happened to a page, from its first change to its last. */
async function describePage(env, watch, events, captures) {
  const last = events.at(-1);
  const change = { ...last, sameTextAs: null };
  if (events.length > 1 && last.kind !== 'error') {
    if (events.some((event) => event.kind === 'back')) change.kind = 'back';
    const base = events[0].previous_capture_id;
    const difference = await compareVersions(env, base, last.capture_id, watch);
    if (difference) {
      Object.assign(change, {
        previous_capture_id: base, added_words: difference.addedWords, removed_words: difference.removedWords,
        before_text: difference.before, after_text: difference.after,
      });
    } else if (difference === null) {
      Object.assign(change, { sameTextAs: captures.get(base)?.created_at ?? null, added_words: 0, removed_words: 0, before_text: null, after_text: null });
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
    before: change.before_text,
    after: change.after_text,
    isFile: Boolean(capture?.is_file),
    sameTextAs: change.sameTextAs,
    capturedAt: capture?.created_at ?? last.created_at,
    comparedAt: captures.get(change.previous_capture_id)?.created_at ?? null,
    compareUrl: dashboard(env, `diff/${change.previous_capture_id}/${last.capture_id}`),
    verifyUrl: `${baseUrl(env)}/v1/verify/${last.capture_id}`,
    settingsUrl: dashboard(env, historyPath(last.url)),
  };
}
