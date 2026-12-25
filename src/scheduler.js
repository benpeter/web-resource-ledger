// tva
/**
 * scheduler.js -- turns due schedules into runs
 *
 * Called once per minute by the Cloudflare cron trigger. Creates a crawl for
 * each due schedule. The crawl's pages are started by advanceCrawls()
 * (src/crawls.js), which runs right after this in the same tick, so a schedule
 * due at 09:00 starts its captures at 09:00.
 *
 * Design constraints:
 *   - No catch-up logic: always advances to the NEXT FUTURE occurrence.
 *   - next_run_at moves before the run is created, so an error can't start a
 *     run again every minute.
 *   - A run doesn't start while pages of the run before wait to be started.
 *   - Individual schedule failures are isolated; others continue.
 */

import { getDueSchedules, getScheduleUrls, claimDueSchedule, skipStartIfWaiting, markScheduleSkipped } from './db.js';
import { createCrawl } from './crawls.js';
import { quotaRoom, limitReachedEmailData } from './quotas.js';
import { dispatchNotification } from './email-dispatch.js';
import { nextRunAfter } from './cron.js';
import { log } from './log.js';

/**
 * Handle a scheduled cron tick.
 *
 * @param {ScheduledController} controller
 * @param {object} env  Worker env bindings
 * @param {ExecutionContext} ctx
 */
export async function handleScheduledTick(controller, env, ctx) {
  const start = Date.now();
  const now = new Date(controller.scheduledTime);
  const triggerTime = now.toISOString();

  // Query the schedules due at or before the trigger time.
  const dueSchedules = await getDueSchedules(env.DB, triggerTime);

  if (dueSchedules.length === 0) {
    ctx.waitUntil(log(env, 3, 'schedule', {
      event: 'schedule.tick_empty',
      triggerTime,
    }) ?? Promise.resolve());
    return;
  }

  ctx.waitUntil(log(env, 3, 'schedule', {
    event: 'schedule.tick_start',
    triggerTime,
    schedulesFound: dueSchedules.length,
  }) ?? Promise.resolve());

  const rooms = new Map(); // tenant -> quotaRoom(), read once per tick
  let executed = 0;
  let skipped = 0;
  for (const schedule of dueSchedules) {
    try {
      if (await startRun(env, ctx, schedule, now, rooms)) executed++;
      else skipped++;
    } catch (err) {
      skipped++;
      ctx.waitUntil(log(env, 5, 'schedule', {
        event: 'schedule.execute_fail',
        scheduleId: schedule.id,
        tenantId: schedule.tenant_id,
        url: schedule.url,
        errorMessage: String(err?.message ?? '').slice(0, 128),
      }) ?? Promise.resolve());
    }
  }

  ctx.waitUntil(log(env, 3, 'schedule', {
    event: 'schedule.tick_complete',
    triggerTime,
    executed,
    skipped,
    durationMs: Date.now() - start,
  }) ?? Promise.resolve());
}

/**
 * Starts the run of one due schedule.
 *
 * @returns {Promise<boolean>} false when the run is skipped
 */
async function startRun(env, ctx, schedule, now, rooms) {
  const tenantId = schedule.tenant_id;
  const skip = (skipReason) => ctx.waitUntil(log(env, 4, 'schedule', {
    event: 'schedule.execute_skip',
    scheduleId: schedule.id,
    tenantId,
    url: schedule.url,
    skipReason,
  }) ?? Promise.resolve());

  // Before the claim: if this fails, the next tick tries again
  if (!rooms.has(tenantId)) rooms.set(tenantId, await quotaRoom(env.DB, tenantId));
  const { room, quota } = rooms.get(tenantId);

  // The next future occurrence strictly after the trigger time.
  if (!(await claimDueSchedule(env.DB, schedule, nextRunAfter(schedule.cron, now)))) return false;

  if (await skipStartIfWaiting(env.DB, schedule.id)) {
    skip('previous_run_waiting');
    return false;
  }

  if (room === 0) {
    await markScheduleSkipped(env.DB, schedule.id, now.toISOString());
    skip(quota.reason === 'deletion_requested' ? 'deletion_requested' : 'quota_exhausted');
    const limitEmail = limitReachedEmailData(env, quota);
    // Awaited: a second one in this tick then finds that the email of this month is sent
    if (limitEmail) await dispatchNotification(env, tenantId, 'limit_reached', limitEmail);
    return false;
  }

  const { robots, ...settings } = schedule.crawl ?? { scope: 'list' };
  const crawl = await createCrawl(env.DB, {
    ...settings,
    ignoreRobots: robots === 'ignore',
    // The name of a run with a list is shown nowhere: the schedule has it
    name: schedule.crawl ? schedule.name : null,
    tenantId,
    scheduleId: schedule.id,
    urls: await getScheduleUrls(env.DB, schedule.id),
    qualifiedTimestamp: schedule.qualifiedTimestamp,
    caseId: schedule.caseId,
    now,
  });
  ctx.waitUntil(log(env, 3, 'crawl', {
    event: 'crawl.started',
    crawlId: crawl.id,
    tenantId,
    scheduleId: schedule.id,
    pages: crawl.pages,
  }) ?? Promise.resolve());
  return true;
}
