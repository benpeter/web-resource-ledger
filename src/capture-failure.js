// tva
/**
 * What the account hears when a capture failed for good: the capture.failed
 * webhooks and the failure email. Used by the queue consumer, the dead-letter
 * queue, the hourly sweep of lost captures and the run engine.
 */
import { getCapture } from './db.js';
import { dispatchNotification } from './email-dispatch.js';
import { log } from './log.js';
import { dispatchWebhooks } from './webhook-dispatch.js';

/** Never throws: the capture's own record is already written. */
export async function reportFailedCapture(env, captureId) {
  try {
    const record = await getCapture(env.DB, captureId);
    if (!record) return;
    const { tenantId } = record;
    await dispatchWebhooks(env, tenantId, 'capture.failed', record);
    const baseUrl = env.VERIFICATION_BASE_URL
      ? env.VERIFICATION_BASE_URL.replace(/\/$/, '')
      : 'https://api.webresourceledger.com';
    await dispatchNotification(env, tenantId, 'capture_failure', {
      url: record.url,
      errorCategory: record.error,
      failedAt: record.failedAt,
      captureDetailUrl: `${baseUrl}/v1/captures/${captureId}`,
    }).catch(err => log(env, 4, 'email', { event: 'email.dispatch_error', error: err?.message, tenantId }));
  } catch (err) {
    await log(env, 4, 'webhook', { event: 'webhook.dispatch_error', captureId, errorCategory: 'unexpected', error: err?.message });
  }
}
