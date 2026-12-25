// tva
/*
 * crawl-emails.js -- when an email about a crawl goes out (phase 0293). What it
 * says is in email/templates/crawl-finished.js. Runs of schedules send none.
 *
 * Tests: test/crawl-emails.test.js
 */

import { dispatchNotification } from './email-dispatch.js';
import { apiOrigin, describeCrawls, getCrawlRow } from './crawl-store.js';
import { estimateCrawl } from './estimate.js';
import { formatEur, formatStorage } from './quotas.js';
import { log } from './log.js';

// Someone who started a shorter crawl is still looking at it
const SHORT_CRAWL_MS = 5 * 60 * 1000;

/**
 * The email about a crawl that has ended. signCrawlList() calls it once, when the
 * signed list is there.
 *
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {{ id: string, tenant_id: string, schedule_id: string|null, status: string, created_at: string, finished_at: string }} row
 */
export async function sendFinishedEmail(env, ctx, row) {
  const ended = new Date(row.finished_at);
  const wasShort = ended.getTime() - Date.parse(row.created_at) <= SHORT_CRAWL_MS;
  if (row.schedule_id || row.status === 'cancelled' || (row.status === 'complete' && wasShort)) return;
  await send(env, ctx, { id: row.id, tenantId: row.tenant_id }, ended);
}

/**
 * The email about a crawl that waits for new captures.
 *
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {{ id: string, tenantId: string }} crawl
 * @param {object} quota  The refusal of quotaRoom()
 * @param {Date} now
 * @returns {Promise<boolean>}  Whether it went out
 */
export function sendWaitingEmail(env, ctx, crawl, quota, now) {
  return send(env, ctx, crawl, now, async ({ counts, maxPages, qualifiedTimestamp }) => {
    const storage = quota.reason === 'storage_limit';
    const monthly = quota.reason === 'monthly_limit';
    const captures = Math.min(counts.queued, maxPages - counts.captured - counts.capturing - counts.failed);
    const { cost } = await estimateCrawl(env.DB, crawl.tenantId, { captures, atMost: false, minutes: 1, qualifiedTimestamp });
    return {
      storage,
      monthly,
      limit: storage ? formatStorage(quota.limit) : monthly ? formatEur(quota.limit) : quota.limit.toLocaleString('en-US'),
      paying: quota.reason === 'capture_limit' || quota.hasPaymentMethod === true,
      resetsAt: quota.resetsAt,
      cost: cost.amount,
      billingUrl: `${apiOrigin(env)}/ui#/billing`,
    };
  });
}

/** An email that can't be made must not stop the tick. */
async function send(env, ctx, { id, tenantId }, now, waitOf = async () => null) {
  try {
    const [crawl] = await describeCrawls(env, tenantId, [await getCrawlRow(env.DB, tenantId, id)], now);
    return await dispatchNotification(env, tenantId, 'crawl_finished', { crawl, crawlUrl: crawl.dashboardUrl, wait: await waitOf(crawl) });
  } catch (err) {
    ctx.waitUntil(log(env, 5, 'crawl', {
      event: 'crawl.email_error', crawlId: id, tenantId, errorMessage: String(err?.message ?? '').slice(0, 128),
    }) ?? Promise.resolve());
    return false;
  }
}
