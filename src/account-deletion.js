// tva
/*
 * account-deletion.js -- how an account ends (phases 0152 and 0356).
 *
 * Day 0: the owner asks for it in Settings, or the operator does (admin.js).
 * From then on the account makes no captures (checkQuota in quotas.js). Everything
 * in it stays readable, also with its API keys, and the owner can take it back.
 * Day 30: the hourly job deletes everything. A run takes a limited number of
 * captures, and a step that fails is tried again an hour later. The row of the
 * account goes near the end, so a run that stops always finds the rest.
 *
 * site/content/security/data-retention.md tells the owners about it.
 * Tests: test/leave-wrl.test.js, test/tenant-deletion.test.js
 */

import { ACCOUNT_CACHE, checkCsrf } from './account.js';
import { canPurge, purgeZone } from './cache.js';
import {
  cancelTenantDeletion, deleteTenantRows, deletionDate, dueBefore, getTenantDeletion, listDueDeletions, listTenantObjectKeys, ownerAddress, requestTenantDeletion,
} from './db.js';
import { accountDeletedEmail, accountDeletionEmail } from './email/templates/account-deletion.js';
import { log } from './log.js';
import { jsonResponse, problemResponse } from './responses.js';
import { CAPTURE_PURGE_BATCH, purgeTenantCaptures } from './retention.js';
import { deleteCustomer } from './stripe.js';

// A capture takes 4 requests to D1 and R2, and Cloudflare allows 10,000 in a run
const CAPTURES_A_RUN = 1000;

/** What the dashboard shows as the account, and what its owner types to delete it. */
const nameOf = ({ githubLogin, email }) => githubLogin ?? email;

/** Hands an email to the queue. Resolves with the address, or with null when there is none or the queue has an error. */
async function writeToOwner(env, tenantId, to, email) {
  if (!to) return null;
  try {
    await env.EMAIL_QUEUE.send({ tenantId, notificationType: 'account_deletion', to, ...email });
    return to;
  } catch (err) {
    await log(env, 5, 'account', { event: 'account.email_fail', tenantId, errorMessage: String(err?.message ?? err).slice(0, 200) });
    return null;
  }
}

/** POST /v1/account/deletion -- the owner deletes the account, in 30 days */
export async function handleRequestDeletion(request, env, ctx, _match) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) {
    return problemResponse(415, 'Content-Type must be application/json', ACCOUNT_CACHE);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return problemResponse(400, 'Request body must be valid JSON', ACCOUNT_CACHE);
  }
  const { tenantId } = env._session;
  const name = nameOf(env._session);
  const { confirm, ...more } = body ?? {};
  if (typeof confirm !== 'string' || confirm.trim().toLowerCase() !== name.toLowerCase() || Object.keys(more).length > 0) {
    return problemResponse(400, `Field 'confirm' must be the name of your account: ${name}`, ACCOUNT_CACHE);
  }

  const { deletionRequestedAt: asked } = await getTenantDeletion(env.DB, tenantId);
  const deletionRequestedAt = await requestTenantDeletion(env.DB, tenantId);
  const deletesAt = deletionDate(deletionRequestedAt);
  let emailTo = null;
  if (!asked) {
    const origin = env.VERIFICATION_BASE_URL?.replace(/\/$/, '') ?? new URL(request.url).origin;
    emailTo = await writeToOwner(env, tenantId, await ownerAddress(env.DB, tenantId),
      accountDeletionEmail({ name, deletionRequestedAt, deletesAt, settingsUrl: `${origin}/ui#/settings` }));
    ctx.waitUntil(log(env, 3, 'account', { event: 'account.deletion_requested', tenantId, deletionRequestedAt, emailed: emailTo !== null }) ?? Promise.resolve());
  }
  return jsonResponse({ deletionRequestedAt, deletesAt, emailTo }, 200, ACCOUNT_CACHE);
}

/** DELETE /v1/account/deletion -- the owner keeps the account */
export async function handleKeepAccount(request, env, ctx, _match) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;
  const { tenantId } = env._session;
  // From day 30 on the hourly job may have started, and a part of the captures is gone
  if (!await cancelTenantDeletion(env.DB, tenantId, dueBefore(new Date()))) {
    return problemResponse(409, 'The 30 days are over. WRL is deleting this account.', ACCOUNT_CACHE);
  }
  ctx.waitUntil(log(env, 3, 'account', { event: 'account.kept', tenantId }) ?? Promise.resolve());
  return jsonResponse({ deletionRequestedAt: null }, 200, ACCOUNT_CACHE);
}

/** The verification pages of the account's captures leave the cache with everything else in it, which fills again by itself. */
async function purgeCache(env, tenantId) {
  if (!canPurge(env)) {
    await log(env, 4, 'account', { event: 'account.cache_purge_skip', reason: 'not_configured', tenantId });
    return;
  }
  // The account is gone, and what is left in the cache expires within a day
  const failed = (fields) => log(env, 5, 'account', { event: 'account.cache_purge_fail', tenantId, ...fields });
  try {
    const { ok, httpStatus, body } = await purgeZone(env, { purge_everything: true });
    if (!ok) await failed({ httpStatus, cfErrors: body.errors });
  } catch (err) {
    await failed({ errorMessage: String(err?.message ?? err).slice(0, 200) });
  }
}

/**
 * Deletes an account with everything in it: captures and files, the customer at
 * Stripe, the rows, the copies in the cache. The caller has checked the 30 days.
 * Safe to run again after an error.
 *
 * @param {object} env
 * @param {string} tenantId
 * @param {number} [limit]  Captures to delete at most. With more, the rest of the account waits for the next call.
 * @returns {Promise<{ deleted: { captures: number, r2Objects: number }, remaining: number, stripeCustomerId: string|null }>}
 *   remaining: captures that are left, 0 when the account is gone
 */
export async function purgeTenant(env, tenantId, limit = CAPTURES_A_RUN) {
  const { stripeCustomerId } = await getTenantDeletion(env.DB, tenantId);
  const deleted = { captures: 0, r2Objects: 0 };
  let remaining;
  do {
    const batch = await purgeTenantCaptures(env, tenantId, Math.min(CAPTURE_PURGE_BATCH, limit - deleted.captures));
    if (batch.failed > 0) throw new Error(`${batch.failed} captures could not be deleted`);
    deleted.captures += batch.captures;
    deleted.r2Objects += batch.r2Objects;
    remaining = batch.remaining;
  } while (remaining > 0 && deleted.captures < limit);
  if (remaining > 0) return { deleted, remaining, stripeCustomerId };

  if (stripeCustomerId) await deleteCustomer(env, stripeCustomerId);
  // No captures any more: these are the signed lists of the crawls
  const { keys } = await listTenantObjectKeys(env.DB, tenantId);
  for (let i = 0; i < keys.length; i += 1000) await env.BUCKET.delete(keys.slice(i, i + 1000));
  deleted.r2Objects += keys.length;
  const to = await ownerAddress(env.DB, tenantId);
  await env.KV.delete(`first_key:${tenantId}`);
  await deleteTenantRows(env.DB, tenantId);
  await purgeCache(env, tenantId);
  await writeToOwner(env, tenantId, to, accountDeletedEmail());
  return { deleted, remaining, stripeCustomerId };
}

/**
 * Deletes the accounts whose 30 days are over. Runs hourly.
 *
 * @param {object} env
 * @param {Date} [now]
 * @param {number} [limit]  Captures to delete in this run, of all accounts together
 */
export async function purgeDueAccounts(env, now = new Date(), limit = CAPTURES_A_RUN) {
  let left = limit;
  for (const tenantId of await listDueDeletions(env.DB, dueBefore(now))) {
    if (left <= 0) break;
    try {
      const { deleted, remaining } = await purgeTenant(env, tenantId, left);
      left -= deleted.captures;
      await log(env, 3, 'account', { event: remaining > 0 ? 'account.purge_step' : 'account.purged', tenantId, ...deleted, remaining });
    } catch (err) {
      await log(env, 5, 'account', { event: 'account.purge_fail', tenantId, errorMessage: String(err?.message ?? err).slice(0, 200) });
    }
  }
}
