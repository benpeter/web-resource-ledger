// tva
/*
 * limit-emails.js -- the emails about a limit of an account: at 80% of it, and when a
 * capture is refused because it is reached. Each goes out once a month. The texts are in
 * email/templates/approaching-limit.js and limit-reached.js.
 *
 * Tests: test/limit-emails.test.js, test/notification-triggers.test.js
 */

import { checkNotificationSent, computePeriod } from './db.js';
import { dispatchNotification } from './email-dispatch.js';
import { log } from './log.js';
import {
  checkQuota, FREE_CAPTURE_LIMIT, approachingMonthlyLimitEmailData, approachingStorageEmailData, batchRefusedEmailData, billingEmailLinks, limitReachedEmailData,
} from './quotas.js';

/**
 * The email about a refused capture, if one is due.
 *
 * @param {object} env
 * @param {string} tenantId
 * @param {object} quotaCheck  A refusal of checkQuota() or quotaRoom()
 * @returns {Promise<boolean>}  Whether it went out
 */
export async function sendLimitEmail(env, tenantId, quotaCheck) {
  const reached = limitReachedEmailData(env, quotaCheck);
  // A new monthly limit is one more thing to reach, so it gets its own email
  if (reached) return dispatchNotification(env, tenantId, 'limit_reached', reached, reached.resource === 'cost' ? { dedupKey: `monthly_limit_reached:${reached.limit}` } : {});
  // A batch bigger than the free captures left (backlog #35)
  const batch = batchRefusedEmailData(env, quotaCheck);
  return batch ? dispatchNotification(env, tenantId, 'limit_reached', batch, { dedupKey: 'batch_refused' }) : false;
}

/**
 * The warnings at 80% of the free captures, the free storage and the monthly limit. For
 * every capture that is done, so it asks whether one went out before it does more.
 *
 * @param {object} env
 * @param {string} tenantId
 */
export async function sendApproachingEmails(env, tenantId) {
  const quota = await checkQuota(env.DB, tenantId);
  const due = [];
  if (quota.allowed && !quota.hasPaymentMethod && quota.captureCount >= Math.floor(FREE_CAPTURE_LIMIT * 0.8)) {
    due.push(['approaching_limit', { used: quota.captureCount, limit: FREE_CAPTURE_LIMIT, ...billingEmailLinks(env) }]);
  }
  const storage = approachingStorageEmailData(env, quota);
  if (storage) due.push(['approaching_storage_limit', storage]);
  const monthly = approachingMonthlyLimitEmailData(env, quota);
  if (monthly) due.push([`approaching_monthly_limit:${monthly.limit}`, monthly]);

  for (const [dedupKey, data] of due) {
    if (await checkNotificationSent(env.DB, tenantId, computePeriod(), dedupKey)) {
      await log(env, 1, 'email', { event: 'email.dispatch_skipped', tenantId, notificationType: 'approaching_limit', dedupKey, suppressionReason: 'callsite_dedup' });
    } else {
      await dispatchNotification(env, tenantId, 'approaching_limit', data, { dedupKey });
    }
  }
}
