// tva
/*
 * estimate.js -- what a schedule captures and costs in the next 30 days
 * (phase 0288). The form, the API and the MCP tools show it before a schedule
 * is saved, because a schedule can run every minute. And what a crawl costs at
 * most (phase 0292).
 */

import { Cron } from 'croner';
import { computePeriod } from './db.js';
import { readTenantUsage, formatEur, monthlySpending, FREE_CAPTURE_LIMIT } from './quotas.js';
import { calculateCharges, calculateEidasCharge } from './pricing.js';
import { getEffectiveLimit } from './rate-limits.js';

const ESTIMATE_DAYS = 30;
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const range = (n) => Array.from({ length: n }, (_, i) => i);
const cents = (amount) => Math.round(amount * 100) / 100;

/**
 * The times a schedule starts a run in the given days after `from`.
 *
 * A day either matches the cron expression or doesn't, and all days that match
 * have the same times, because WRL reads cron in UTC. So this asks croner about
 * 31 days, 24 hours and 60 minutes. Stepping through all runs of a schedule that
 * runs every minute takes seconds.
 *
 * @param {string} cron  Validated cron expression
 * @param {Date} from
 * @param {number} days
 * @param {{ minutesPerRun?: number, keep?: number }} [options]
 *   minutesPerRun: a start is left out while the run before still has pages
 *   waiting (src/scheduler.js). keep: how many of the times to return
 * @returns {{ count: number, starts: number[] }}  starts in ms
 */
function runStarts(cron, from, days, { minutesPerRun = 1, keep = Infinity } = {}) {
  const job = new Cron(cron, { legacyMode: false });
  const end = from.getTime() + days * DAY_MS;
  const first = job.nextRun(from)?.getTime() ?? Infinity;
  const starts = [];
  let count = 0;
  if (first > end) return { count, starts };

  const firstDay = Math.floor(first / DAY_MS) * DAY_MS;
  const firstMinute = (first - firstDay) / MINUTE_MS;
  const matches = (day, minute) => job.match(new Date(day + minute * MINUTE_MS));
  const hours = range(24).filter((hour) => matches(firstDay, hour * 60 + (firstMinute % 60)));
  const minutes = range(60).filter((minute) => matches(firstDay, firstMinute - (firstMinute % 60) + minute));

  let earliest = first;
  for (let day = firstDay; day <= end; day += DAY_MS) {
    if (!matches(day, firstMinute)) continue;
    for (const hour of hours) {
      for (const minute of minutes) {
        const at = day + (hour * 60 + minute) * MINUTE_MS;
        if (at < earliest || at > end) continue;
        count++;
        if (starts.length < keep) starts.push(at);
        earliest = at + minutesPerRun * MINUTE_MS;
      }
    }
  }
  return { count, starts };
}

/** How often a cron expression matches in the given days after `from`. */
export function runsInDays(cron, from, days) {
  return runStarts(cron, from, days, { keep: 0 }).count;
}

/**
 * Estimates the next 30 days of a schedule that is about to be saved.
 *
 * The cost is what the schedule adds: the price of all active schedules of the
 * account including this one, minus the price without it. Captures that no
 * schedule makes aren't in it.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {{ cron: string, urlCount: number, qualifiedTimestamp: boolean|null, crawl?: { maxPages: number }|null, paused?: boolean, scheduleId?: string|null }} schedule
 *   scheduleId: the schedule that is changed, so that it isn't counted twice.
 *   A paused schedule captures nothing. crawl: its page limit counts for each run, because
 *   nobody knows how many pages the site will have
 * @param {Date} [now]
 * @returns {Promise<object>}  ScheduleEstimate in openapi.yaml
 */
export async function estimateSchedule(db, tenantId, { cron, urlCount, qualifiedTimestamp, crawl = null, paused = false, scheduleId = null }, now = new Date()) {
  const [usage, { results: others }] = await Promise.all([
    readTenantUsage(db, tenantId, computePeriod(now)),
    db.prepare(
      `SELECT cron, qualified_timestamp, COALESCE(json_extract(crawl, '$.maxPages'), json_array_length(urls), 1) AS pages,
              crawl IS NOT NULL AS crawls, COUNT(*) AS n
       FROM schedules WHERE tenant_id = ? AND paused = 0 AND id <> ?
       GROUP BY cron, qualified_timestamp, pages, crawls`,
    ).bind(tenantId, scheduleId ?? '').all(),
  ]);

  const hasPaymentMethod = usage?.hasPaymentMethod ?? false;
  const { perMonth, leftThisMonth } = freeCaptures(usage);
  // Only freeCapturesLastUntil() needs the times, and not more of them than there are
  // free captures in the 3 months that 30 days can touch
  const keep = hasPaymentMethod ? 0 : leftThisMonth + 2 * perMonth + 1;

  const pace = getEffectiveLimit(usage?.config ?? null, 'capture').limit;
  const plan = (expression, pages, choice, crawls, n = 1) => {
    const minutesPerRun = Math.ceil(pages / pace);
    // A crawl can find fewer pages than its limit and be done sooner. So every start counts,
    // up to what the pace allows in the whole time.
    const { count, starts } = runStarts(expression, now, ESTIMATE_DAYS, { minutesPerRun: crawls ? 1 : minutesPerRun, keep });
    const captures = Math.min(count * pages, ESTIMATE_DAYS * 24 * 60 * pace);
    return {
      runs: count, starts, minutesPerRun, crawls, pages: pages * n, captures: captures * n,
      qualified: choice ?? usage?.eidasQualified ?? false,
    };
  };
  const pagesPerRun = crawl ? crawl.maxPages : urlCount;
  const mine = plan(cron, pagesPerRun, qualifiedTimestamp, crawl !== null);
  if (paused) Object.assign(mine, { runs: 0, starts: [], captures: 0 });
  const rest = others.map((row) => plan(row.cron, row.pages, row.qualified_timestamp === null ? null : row.qualified_timestamp === 1, row.crawls === 1, row.n));
  const all = price([mine, ...rest]);
  const without = price(rest);

  return {
    days: ESTIMATE_DAYS,
    runs: mine.runs,
    capturesPerRun: pagesPerRun,
    captures: mine.captures,
    atMost: mine.crawls,
    minutesPerRun: mine.minutesPerRun,
    cost: {
      currency: 'EUR',
      amount: cents(all.amount - without.amount),
      qualifiedTimestamps: cents(all.qualifiedTimestamps - without.qualifiedTimestamps),
    },
    allSchedules: { captures: all.captures, amount: all.amount, atMost: [mine, ...rest].some((plan) => plan.crawls && plan.captures > 0) },
    free: { perMonth, leftThisMonth },
    hasPaymentMethod,
    monthlyLimit: usage ? monthlySpending(usage).monthlyLimit : null,
    freeCapturesLastUntil: hasPaymentMethod ? null : freeCapturesLastUntil([mine, ...rest], leftThisMonth, perMonth, now),
    nextRuns: paused ? [] : new Cron(cron, { legacyMode: false }).nextRuns(3, now).map((run) => run.toISOString()),
    notes: tooOftenNotes(cron, pagesPerRun, mine, now),
  };
}

/**
 * Why a schedule can't be saved: with it, all schedules together cost more than the
 * monthly limit of the account. A change that makes the schedule no dearer is fine.
 *
 * @param {object} estimate  From estimateSchedule()
 * @param {object|null} [before]  The estimate without the change
 * @returns {string|null}
 */
export function monthlyLimitRefusal({ hasPaymentMethod, monthlyLimit, cost, allSchedules, atMost }, before = null) {
  if (!hasPaymentMethod || monthlyLimit === null || allSchedules.amount <= monthlyLimit) return null;
  if (cost.amount <= (before?.cost.amount ?? 0)) return null;
  const about = (most, amount) => `${most ? 'at most' : 'about'} ${formatEur(amount)}`;
  const all = allSchedules.amount > cost.amount ? `, and all your schedules together ${about(allSchedules.atMost, allSchedules.amount)}` : '';
  return `This schedule costs ${about(atMost, cost.amount)} a month${all}. Your monthly limit is ${formatEur(monthlyLimit)}. ` +
    'Capture less often or fewer pages, or raise the limit on the Billing page of the dashboard.';
}

/**
 * Estimates a crawl that is about to start. The cost is what its captures add to
 * the bill of this month.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {{ captures: number, atMost: boolean, minutes: number, qualifiedTimestamp: boolean|null }} crawl
 * @returns {Promise<object>}  CrawlEstimate in openapi.yaml
 */
export async function estimateCrawl(db, tenantId, { captures, atMost, minutes, qualifiedTimestamp }) {
  const usage = await readTenantUsage(db, tenantId);
  const used = (usage?.captureCount ?? 0) + (usage?.pendingCount ?? 0);
  const qualifiedUsed = usage?.eidasCaptureCount ?? 0;
  const qualified = qualifiedTimestamp ?? usage?.eidasQualified ?? false;
  const qualifiedTimestamps = qualified ? cents(calculateEidasCharge(qualifiedUsed + captures) - calculateEidasCharge(qualifiedUsed)) : 0;
  return {
    captures,
    atMost,
    minutes,
    cost: {
      currency: 'EUR',
      amount: cents(calculateCharges(used + captures).amount - calculateCharges(used).amount + qualifiedTimestamps),
      qualifiedTimestamps,
    },
    free: freeCaptures(usage),
    hasPaymentMethod: usage?.hasPaymentMethod ?? false,
  };
}

/** The free captures of an account and how many are left. Captures in progress count as used. */
function freeCaptures(usage) {
  const perMonth = usage?.hasPaymentMethod ? FREE_CAPTURE_LIMIT : (usage?.quota.capturesPerMonth ?? FREE_CAPTURE_LIMIT);
  return { perMonth, leftThisMonth: Math.max(0, perMonth - (usage?.captureCount ?? 0) - (usage?.pendingCount ?? 0)) };
}

/** Captures and price of some schedules, by the monthly tiers. */
function price(plans) {
  const sum = (list) => list.reduce((total, plan) => total + plan.captures, 0);
  const captures = sum(plans);
  const qualifiedTimestamps = calculateEidasCharge(sum(plans.filter((plan) => plan.qualified)));
  return { captures, qualifiedTimestamps, amount: cents(calculateCharges(captures).amount + qualifiedTimestamps) };
}

/**
 * The time of the run that uses the last free capture of its month, or null when
 * the free captures are enough for the next 30 days.
 */
function freeCapturesLastUntil(plans, leftThisMonth, perMonth, now) {
  const starts = plans.flatMap(({ starts: times, pages }) => times.map((at) => ({ at, pages })));
  starts.sort((a, b) => a.at - b.at);

  let month = computePeriod(now);
  let left = leftThisMonth;
  let last = now.getTime();
  for (const { at, pages } of starts) {
    const monthOfRun = computePeriod(new Date(at));
    if (monthOfRun !== month) {
      month = monthOfRun;
      left = perMonth;
    }
    if (left === 0) return new Date(last).toISOString();
    if (pages > left) return new Date(at).toISOString();
    left -= pages;
    last = at;
  }
  return null;
}

/** Says so when a run takes longer than the time to the next one. */
function tooOftenNotes(cron, pages, { runs, minutesPerRun, crawls }, now) {
  if (minutesPerRun === 1 || runs === 0) return [];
  const { count, starts } = runStarts(cron, now, ESTIMATE_DAYS);
  if (!crawls && count === runs) return [];
  let interval = Infinity;
  for (let i = 1; i < starts.length; i++) interval = Math.min(interval, (starts[i] - starts[i - 1]) / MINUTE_MS);
  const takes = durationText(minutesPerRun);
  if (crawls) return interval < minutesPerRun ? [`A run of up to ${pages.toLocaleString('en-US')} pages can take about ${takes}. The next one starts when it is done.`] : [];
  // "every 10 minutes, not every 5", but "every 2 hours, not every 60 minutes"
  const instead = minutesPerRun < 120 ? interval : durationText(interval);
  return [`A run of ${pages.toLocaleString('en-US')} pages takes about ${takes}, so it can start about every ${takes}, not every ${instead}.`];
}

export function durationText(minutes) {
  if (minutes < 120) return minutes === 1 ? '1 minute' : `${minutes} minutes`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} hours${rest === 0 ? '' : rest === 1 ? ' 1 minute' : ` ${rest} minutes`}`;
}
