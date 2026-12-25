// tva
/*
 * capture-rate-limit.js -- the rate limit of the routes that capture or list captures.
 */

import { getTenantConfig } from './db.js';
import { getEffectiveLimit } from './rate-limits.js';
import { rateLimitCounter } from './kv.js';

/**
 * Dual-layer rate limit check for authenticated capture endpoints.
 * - Legacy auth: IP-only via CF binding (unchanged behavior)
 * - KV auth: CF ceiling → KV counter → IP guard
 * delays: seconds each capture of a batch waits, see rateLimitCounter().
 */
export async function checkCaptureRateLimit(env, auth, clientIp, group, count = 1) {
  // Legacy auth: IP-only using existing CF binding (unchanged behavior)
  if (auth.authMethod === 'legacy') {
    if (env.CAPTURE_RATE_LIMITER) {
      const { success } = await env.CAPTURE_RATE_LIMITER.limit({ key: clientIp });
      if (!success) {
        return { exceeded: true, type: 'ip' };
      }
    }
    return { exceeded: false };
  }

  // KV auth: three-layer check
  // Layer 1: CF binding ceiling (tenantId key -- hard backstop at 100/60s)
  if (env.CAPTURE_RATE_LIMITER) {
    const { success } = await env.CAPTURE_RATE_LIMITER.limit({ key: auth.tenantId });
    if (!success) {
      return { exceeded: true, type: 'tenant' };
    }
  }

  // Layer 2: KV counter (per-tenant, respects custom overrides)
  const tenantConfig = await getTenantConfig(env.DB, auth.tenantId);
  const effective = getEffectiveLimit(tenantConfig, group);
  const counter = await rateLimitCounter(env.KV, auth.tenantId, group, effective.limit, effective.period, count);

  if (counter.exceeded) {
    return {
      exceeded: true,
      type: 'tenant',
      remaining: 0,
      resetIn: counter.resetIn,
      limit: effective.limit,
      writePromise: counter.writePromise,
    };
  }

  // Layer 3: IP secondary guard (per-IP abuse prevention)
  if (env.CAPTURE_IP_GUARD) {
    const { success } = await env.CAPTURE_IP_GUARD.limit({ key: clientIp });
    if (!success) {
      return {
        exceeded: true,
        type: 'ip_guard',
        remaining: counter.remaining,
        resetIn: counter.resetIn,
        limit: effective.limit,
        writePromise: counter.writePromise,
      };
    }
  }

  return {
    exceeded: false,
    remaining: counter.remaining,
    resetIn: counter.resetIn,
    limit: effective.limit,
    delays: counter.delays,
    writePromise: counter.writePromise,
  };
}
