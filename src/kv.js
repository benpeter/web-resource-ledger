/*
 * kv.js -- KV access layer for rate limit counters only
 *
 * All metadata operations (captures, tenants, API keys, signing keys) have
 * been moved to db.js (D1/SQLite). This file retains only the rate limit
 * counter functions that require KV's atomic TTL semantics.
 *
 * TENANT_ID_RE is re-exported here for backward compatibility with modules
 * that import it from kv.js.
 *
 * KV key prefix used here:
 *   rl:{tenantId}:{group}:{windowId}  -- rate limit sliding window counters (TTL: period * 2)
 */ // tva

/** Regex for valid tenant IDs -- single source of truth, also exported from db.js */
export const TENANT_ID_RE = /^[a-z0-9_-]{1,64}$/;

// ---------------------------------------------------------------------------
// Rate limit counters
// ---------------------------------------------------------------------------

/**
 * Compute the window ID for the current time and period.
 * @param {number} period  Window size in seconds (10 or 60)
 * @returns {number}
 */
export function rateLimitWindowId(period) {
  return Math.floor(Date.now() / (period * 1000));
}

/**
 * Read and increment the rate limit counter for a tenant+group.
 *
 * A batch (count > 1) takes what is left of this window, and its rest the
 * windows after it: delays says how long each request has to wait. It is
 * refused only when nothing is left of this window (phase 0337). Until then a
 * batch larger than the limit was refused each time it was sent.
 *
 * Non-blocking: the KV write (increment) is returned as a Promise
 * for the caller to pass to ctx.waitUntil().
 *
 * @param {KVNamespace} kv
 * @param {string} tenantId
 * @param {string} group  Rate limit group name (e.g., 'capture')
 * @param {number} limit  The tenant's effective limit for this group
 * @param {number} period  Window size in seconds
 * @param {number} [count=1]  Number of tokens to consume (e.g., batch size)
 * @returns {Promise<{ remaining: number, resetIn: number, exceeded: boolean, delays: number[], writePromise: Promise<*> }>}
 *   resetIn: seconds until the window resets, or when exceeded, until the first one with room
 */
export async function rateLimitCounter(kv, tenantId, group, limit, period, count = 1) {
  const windowId = rateLimitWindowId(period);
  const keyOf = (i) => `rl:${tenantId}:${group}:${windowId + i}`;
  const usedIn = async (i) => parseInt(await kv.get(keyOf(i)) ?? '0', 10);
  // Seconds until window i starts; at least 1 for the ones after this one
  const startsIn = (i) => Math.max(1, (windowId + i) * period - Math.floor(Date.now() / 1000));

  let used = await usedIn(0);
  if (used >= limit) {
    // Skip write when exceeded to avoid inflating counter on blocked requests
    let i = 1;
    while (limit > 0 && await usedIn(i) >= limit) i += 1;
    return { remaining: 0, resetIn: startsIn(i), exceeded: true, delays: [], writePromise: Promise.resolve() };
  }

  const remaining = Math.max(0, limit - used - count);
  const delays = [];
  const writes = [];
  for (let i = 0; delays.length < count; i += 1) {
    if (i > 0) used = await usedIn(i);
    const take = Math.min(limit - used, count - delays.length);
    if (take > 0) {
      for (let n = 0; n < take; n += 1) delays.push(i === 0 ? 0 : startsIn(i));
      // Non-blocking write -- caller passes to ctx.waitUntil()
      writes.push(kv.put(keyOf(i), String(used + take), { expirationTtl: period * (i + 2) }));
    }
  }
  return { remaining, resetIn: startsIn(1), exceeded: false, delays, writePromise: Promise.all(writes) };
}
