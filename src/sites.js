// tva
/*
 * sites.js -- sites: an account's captures of one host (phases 0220, 0222).
 *
 * A site is not a resource of its own: it is the host of a capture's URL, so
 * captures made by hand, by a schedule or through MCP all belong to it.
 */

import { jsonResponse, problemResponse } from './responses.js';
import { verifyApiKey } from './auth.js';
import { verifySession } from './session.js';
import { log } from './log.js';
import {
  listSites, getSiteSummary, listSitePages, SITE_PAGE_STATES,
  getSiteSettings, countSiteSettings, upsertSiteSettings, deleteSiteSettings,
  setSiteHookTokenHash, getSiteByHookTokenHash, recordSiteHookCall, requestSiteCheck,
  listPageCaptures, listSiteChanges, getSiteOwnership, countSiteOwnership, createSiteOwnership, deleteSiteOwnership,
} from './db.js';
import {
  newOwnershipToken, verifySiteOwnership, publicOwnership, MAX_OWNERSHIP_HOSTS, OWNERSHIP_CHECKS_PER_HOUR,
} from './ownership.js';
import { rateLimitCounter } from './kv.js';
import {
  parseHookBody, capturePages, hashHookToken, newHookToken, previewSiteSitemap,
  MAX_SITES, MAX_SITES_WITH_PAYMENT_METHOD, MAX_HOOK_BODY_BYTES, HOOK_CALLS_PER_HOUR,
} from './site-check.js';
import { RATE_LIMITS } from './rate-limits.js';
import { parseQualifiedTimestamp } from './qualified-timestamp.js';
import { hostOf, parseHost } from './host.js';
import { windowSize } from './page-version.js';
import { captureWarnings } from './capture-warnings.js';

export { hostOf, parseHost };

// ---------------------------------------------------------------------------
// GET /v1/sites, /v1/sites/{host}, /v1/sites/{host}/pages (phase 0222)
// ---------------------------------------------------------------------------

export const MAX_SITE_PAGES_PER_REQUEST = 5000;
const PAGE_FILTERS = [...SITE_PAGE_STATES, 'attention', 'changed'];

/** Session cookie first, then API key. */
export async function verifyAuth(request, env, requiredScope = 'read') {
  const cookieHeader = request.headers.get('Cookie');
  if (cookieHeader && cookieHeader.includes('__Host-wrl_session')) {
    const session = await verifySession(request, env);
    if (session.ok) return { ok: true, tenantId: session.tenantId, authMethod: 'session', keyHashPrefix: null };
    if (session.response.status >= 500) return session;
  }
  return verifyApiKey(request, env, { requiredScope });
}

const BAD_HOST = "The site must be a host name with an optional port, such as 'example.com'.";

function hostFromMatch(match) {
  try {
    return parseHost(decodeURIComponent(match[1]));
  } catch {
    return null;
  }
}

/** A site's settings as the API shows them; null when it has none. */
export function publicSettings(site) {
  if (!site) return null;
  return {
    sitemapUrl: site.sitemapUrl,
    dailyCheck: site.dailyCheck,
    maxCapturesPerCheck: site.maxCapturesPerCheck,
    hookDelaySeconds: site.hookDelaySeconds,
    qualifiedTimestamp: site.qualifiedTimestamp,
    hook: site.hook ? { createdAt: site.hook.createdAt, lastCallAt: site.hook.lastCallAt, lastCall: site.hook.lastCall } : null,
    checkRequestedAt: site.checkRequestedAt,
    checkRequestMax: site.checkRequestMax ?? null,
    lastCheckAt: site.lastCheckAt,
    lastCheck: site.lastCheck,
  };
}

/** Reads a request body as text, or null when it is larger than maxBytes. */
export async function readBodyCapped(request, maxBytes) {
  const declared = Number(request.headers.get('content-length'));
  if (declared > maxBytes) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.byteLength; }
  return new TextDecoder().decode(out);
}

/** Checks a settings body. Returns { error, status? } or the fields to store. */
export function validateSiteSettings(body, host, env) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { error: 'The body must be a JSON object.' };
  const allowed = ['sitemapUrl', 'dailyCheck', 'maxCapturesPerCheck', 'hookDelaySeconds', 'qualifiedTimestamp'];
  const unknown = Object.keys(body).filter((k) => !allowed.includes(k));
  if (unknown.length) return { error: `Unknown field '${unknown[0]}'. Allowed: ${allowed.join(', ')}.` };
  const out = {};
  if (body.sitemapUrl !== undefined) {
    let u;
    try { u = new URL(body.sitemapUrl); } catch { return { error: "'sitemapUrl' must be a URL." }; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return { error: "'sitemapUrl' must be an http or https URL." };
    if (hostOf(u.href) !== host) return { error: `'sitemapUrl' must be on ${host}.` };
    out.sitemapUrl = u.href;
  }
  if (body.dailyCheck !== undefined) {
    if (typeof body.dailyCheck !== 'boolean') return { error: "'dailyCheck' must be true or false." };
    out.dailyCheck = body.dailyCheck;
  }
  if (body.maxCapturesPerCheck !== undefined) {
    if (!Number.isInteger(body.maxCapturesPerCheck) || body.maxCapturesPerCheck < 1 || body.maxCapturesPerCheck > 1000) {
      return { error: "'maxCapturesPerCheck' must be an integer from 1 to 1000." };
    }
    out.maxCapturesPerCheck = body.maxCapturesPerCheck;
  }
  if (body.hookDelaySeconds !== undefined) {
    if (!Number.isInteger(body.hookDelaySeconds) || body.hookDelaySeconds < 0 || body.hookDelaySeconds > 600) {
      return { error: "'hookDelaySeconds' must be an integer from 0 to 600." };
    }
    out.hookDelaySeconds = body.hookDelaySeconds;
  }
  if (body.qualifiedTimestamp !== undefined) {
    const qualified = parseQualifiedTimestamp(body.qualifiedTimestamp, env);
    if (!qualified.ok) return { error: qualified.detail, status: qualified.status };
    out.qualifiedTimestamp = qualified.value;
  }
  return { fields: out };
}

/** How many sites an account has set up, and how many it can have (phase 0353). */
async function siteRoom(env, tenantId) {
  const { used, hasPaymentMethod } = await countSiteSettings(env.DB, tenantId);
  return { used, limit: hasPaymentMethod ? MAX_SITES_WITH_PAYMENT_METHOD : MAX_SITES };
}

function sitesFull({ used, limit }) {
  const most = limit === MAX_SITES
    ? `the most without a payment method. Add one in the dashboard under Billing to set up ${MAX_SITES_WITH_PAYMENT_METHOD}, or remove a site`
    : 'the most it can have. Remove one';
  return problemResponse(409, `Your account has ${used} sites set up, ${most} you no longer need with DELETE /v1/sites/{host}. Its captures stay.`);
}

/** The site's settings, created with defaults when it has none (within the limit). */
async function ensureSite(env, tenantId, host, fields = {}) {
  const existing = await getSiteSettings(env.DB, tenantId, host);
  if (!existing) {
    const room = await siteRoom(env, tenantId);
    if (room.used >= room.limit) return { response: sitesFull(room) };
  }
  if (existing && Object.keys(fields).length === 0) return { site: existing };
  return { site: await upsertSiteSettings(env.DB, tenantId, host, fields) };
}

/**
 * What a hook call or POST /v1/sites/{host}/check does with its body: capture
 * the URLs it names, or ask for a check. readOptions: the body may also set
 * maxCaptures and qualifiedTimestamp for this one call; a hook call may not.
 * 202 only when something is queued (phase 0351): a call that starts nothing is
 * 200, and one without a single usable address is an error with its reasons.
 */
async function runSiteRequest(env, ctx, site, text, delaySeconds, { readOptions = false } = {}) {
  const parsed = parseHookBody(text, site.host, { readOptions });
  if (parsed.error) return { status: 400, error: parsed.error };
  const qualified = parseQualifiedTimestamp(parsed.qualifiedTimestamp, env);
  if (!qualified.ok) return { status: qualified.status, error: qualified.detail };
  if (parsed.urls === null) {
    await requestSiteCheck(env.DB, site.tenantId, site.host, new Date().toISOString(), parsed.maxCaptures ?? null, qualified.value);
    const body = { site: site.host, mode: 'check', status: 'queued' };
    if (parsed.maxCaptures) body.maxCaptures = parsed.maxCaptures;
    if (qualified.value !== null) body.qualifiedTimestamp = qualified.value;
    return { status: 202, body };
  }
  const job = await capturePages(env, ctx, {
    tenantId: site.tenantId, host: site.host, urls: parsed.urls, source: 'publish', delaySeconds,
    qualifiedTimestamp: qualified.value ?? site.qualifiedTimestamp,
  });
  const body = {
    site: site.host,
    mode: 'urls',
    accepted: job.accepted.length,
    captures: job.accepted,
    skipped: job.skipped,
    rejected: [...parsed.rejected, ...job.rejected],
    leftOut: job.leftOut,
  };
  if (body.accepted > 0) return { status: 202, body };
  if (body.rejected.length > 0 && body.skipped.length === 0 && body.leftOut.length === 0) {
    return { status: 400, body, error: "WRL can't use any of the addresses in this call, so it captured nothing. 'rejected' says why." };
  }
  return { status: 200, body };
}

/** The answer to a hook call or a check that runSiteRequest refused. */
function siteRequestProblem(out) {
  return problemResponse(out.status, out.error, {}, out.body ? { rejected: out.body.rejected } : {});
}

/** The path, query included, of a URL on the site: what the tree shows. */
export function pagePath(url) {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
}

/** A page row as the API and MCP show it. */
export function publicPage(row, origin) {
  return {
    url: row.url,
    path: pagePath(row.url),
    state: row.state,
    captures: row.captures ?? 0,
    versions: row.versions ?? 0,
    firstCaptureAt: row.first_capture_at ?? null,
    lastCaptureAt: row.last_capture_at ?? null,
    lastChangeAt: row.captures ? (row.last_change_at ?? null) : null,
    last: {
      id: row.last_id,
      title: row.last_title ?? null,
      status: row.last_status,
      httpStatus: row.last_http_status ?? null,
      renderQuality: row.last_render_quality ?? null,
      // Only a complete capture has a verification page (live test, P3-15).
      verifyUrl: row.last_status === 'complete' ? `${origin}/v1/verify/${row.last_id}` : null,
    },
  };
}

/**
 * Checks the query of a pages request. Returns { error } or the options for
 * listSitePages.
 */
export function parsePagesQuery(params, host) {
  const state = params.get('state') ?? undefined;
  if (state !== undefined && !PAGE_FILTERS.includes(state)) {
    return { error: `Query parameter 'state' must be one of ${PAGE_FILTERS.join(', ')}.` };
  }
  let prefixes;
  const prefix = params.get('prefix');
  if (prefix !== null) {
    if (!prefix.startsWith('/') || prefix.length > 200) {
      return { error: "Query parameter 'prefix' must be a path starting with '/', such as '/blog/'." };
    }
    prefixes = [`https://${host}${prefix}`, `http://${host}${prefix}`];
  }
  let limit = 1000;
  const limitRaw = params.get('limit');
  if (limitRaw !== null) {
    limit = Number(limitRaw);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SITE_PAGES_PER_REQUEST) {
      return { error: `Query parameter 'limit' must be an integer from 1 to ${MAX_SITE_PAGES_PER_REQUEST}.` };
    }
  }
  const after = params.get('after') ?? undefined;
  if (after !== undefined && after.length > 4096) return { error: "Query parameter 'after' is too long." };
  return { state, prefixes, limit, after };
}

export async function handleListSites(request, env, ctx) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const [data, room] = await Promise.all([listSites(env.DB, auth.tenantId), siteRoom(env, auth.tenantId)]);
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.list', tenantId: auth.tenantId, count: data.length, authMethod: auth.authMethod, responseStatus: 200 }) ?? Promise.resolve());
  return jsonResponse({ data, ...room });
}

const EMPTY_SUMMARY = (host) => ({
  host, pages: 0, captures: 0, capturedPages: 0, firstCaptureAt: null, lastCaptureAt: null, lastChangeAt: null,
  states: Object.fromEntries([...SITE_PAGE_STATES, 'not_captured'].map((s) => [s, 0])), attention: 0,
});

export async function handleGetSite(request, env, ctx, match) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const host = hostFromMatch(match);
  if (!host) return problemResponse(400, BAD_HOST);
  const [summary, site, ownership] = await Promise.all([
    getSiteSummary(env.DB, auth.tenantId, host),
    getSiteSettings(env.DB, auth.tenantId, host),
    getSiteOwnership(env.DB, auth.tenantId, host),
  ]);
  if (!summary && !site && !ownership) return problemResponse(404, `Your account has no captures of '${host}' and no settings for it.`);
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.get', tenantId: auth.tenantId, host, authMethod: auth.authMethod, responseStatus: 200 }) ?? Promise.resolve());
  return jsonResponse({ ...(summary ?? EMPTY_SUMMARY(host)), settings: publicSettings(site), ownership: publicOwnership(ownership) });
}

export async function handlePutSite(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const host = hostFromMatch(match);
  if (!host) return problemResponse(400, BAD_HOST);
  const text = await readBodyCapped(request, 8 * 1024);
  if (text === null) return problemResponse(413, 'The body is larger than 8 KB.');
  let body;
  try { body = text.trim() ? JSON.parse(text) : {}; } catch { return problemResponse(400, 'The body must be JSON.'); }
  const checked = validateSiteSettings(body, host, env);
  if (checked.error) return problemResponse(checked.status ?? 400, checked.error);
  const { site, response } = await ensureSite(env, auth.tenantId, host, checked.fields);
  if (response) return response;
  const saved = Object.keys(checked.fields).length ? site : await upsertSiteSettings(env.DB, auth.tenantId, host, {});
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.settings', tenantId: auth.tenantId, host, authMethod: auth.authMethod, fields: Object.keys(checked.fields), responseStatus: 200 }) ?? Promise.resolve());
  return jsonResponse({ host, settings: publicSettings(saved) });
}

export async function handleDeleteSite(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const host = hostFromMatch(match);
  if (!host) return problemResponse(400, BAD_HOST);
  const removed = await deleteSiteSettings(env.DB, auth.tenantId, host);
  if (!removed) return problemResponse(404, `No settings for '${host}'.`);
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.settings_delete', tenantId: auth.tenantId, host, authMethod: auth.authMethod, responseStatus: 204 }) ?? Promise.resolve());
  return new Response(null, { status: 204 });
}

export async function handleCreateSiteHook(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const host = hostFromMatch(match);
  if (!host) return problemResponse(400, BAD_HOST);
  const { site, response } = await ensureSite(env, auth.tenantId, host);
  if (response) return response;
  const token = newHookToken();
  await setSiteHookTokenHash(env.DB, auth.tenantId, site.host, await hashHookToken(token));
  // The token itself is never logged.
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.hook_create', tenantId: auth.tenantId, host, rotated: Boolean(site.hook), authMethod: auth.authMethod, responseStatus: 201 }) ?? Promise.resolve());
  return jsonResponse({
    host,
    hookUrl: `${new URL(request.url).origin}/v1/hooks/site/${token}`,
    note: 'This URL is shown once. Anyone who has it can start captures of this site on your account; create a new one to replace it.',
  }, 201);
}

export async function handleDeleteSiteHook(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const host = hostFromMatch(match);
  if (!host) return problemResponse(400, BAD_HOST);
  const site = await getSiteSettings(env.DB, auth.tenantId, host);
  if (!site?.hook) return problemResponse(404, `'${host}' has no publish hook.`);
  await setSiteHookTokenHash(env.DB, auth.tenantId, host, null);
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.hook_delete', tenantId: auth.tenantId, host, authMethod: auth.authMethod, responseStatus: 204 }) ?? Promise.resolve());
  return new Response(null, { status: 204 });
}

export async function handleSiteCheck(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const host = hostFromMatch(match);
  if (!host) return problemResponse(400, BAD_HOST);
  const text = await readBodyCapped(request, MAX_HOOK_BODY_BYTES);
  if (text === null) return problemResponse(413, 'The body is larger than 256 KB.');
  const { site, response } = await ensureSite(env, auth.tenantId, host);
  if (response) return response;
  const out = await runSiteRequest(env, ctx, site, text, 0, { readOptions: true });
  if (out.error) return siteRequestProblem(out);
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.check_request', tenantId: auth.tenantId, host, mode: out.body.mode, authMethod: auth.authMethod, responseStatus: out.status }) ?? Promise.resolve());
  return jsonResponse(out.body, out.status);
}

/**
 * POST /v1/sites/{host}/sitemap (sites PR 32): the site's sitemap read as a
 * check reads it, counted; captures nothing and creates no settings. Body:
 * optional {"sitemapUrl": "..."}, else the site's sitemap or /sitemap.xml.
 * Shares the per-minute limit of POST /v1/sitemap.
 */
export async function handleSiteSitemap(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const host = hostFromMatch(match);
  if (!host) return problemResponse(400, BAD_HOST);
  const text = await readBodyCapped(request, 4096);
  if (text === null) return problemResponse(413, 'The body is larger than 4 KB.');
  let sitemapUrl = null;
  if (text.trim()) {
    let body;
    try { body = JSON.parse(text); } catch { return problemResponse(400, 'The body must be JSON, such as {"sitemapUrl": "https://example.com/sitemap.xml"}.'); }
    if (body && body.sitemapUrl !== undefined) {
      if (typeof body.sitemapUrl !== 'string' || !/^https?:\/\//i.test(body.sitemapUrl.trim())) {
        return problemResponse(400, "Field 'sitemapUrl' must be an http or https URL.");
      }
      sitemapUrl = body.sitemapUrl.trim();
    }
  }
  if (!sitemapUrl) {
    const site = await getSiteSettings(env.DB, auth.tenantId, host);
    sitemapUrl = site?.sitemapUrl ?? `https://${host}/sitemap.xml`;
  }
  const { limit, period } = RATE_LIMITS.sitemap;
  const counter = await rateLimitCounter(env.KV, auth.tenantId, 'sitemap', limit, period, 1);
  if (counter.writePromise) ctx.waitUntil(counter.writePromise);
  if (counter.exceeded) {
    return problemResponse(429, `Sitemap rate limit exceeded (${limit} per minute).`, { 'Retry-After': String(counter.resetIn || period) });
  }
  const out = await previewSiteSitemap(env, auth.tenantId, host, sitemapUrl);
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.sitemap_preview', tenantId: auth.tenantId, host, ok: out.ok, pages: out.body?.pages, authMethod: auth.authMethod, responseStatus: out.ok ? 200 : out.status }) ?? Promise.resolve());
  if (!out.ok) return problemResponse(out.status, out.detail);
  return jsonResponse(out.body);
}

/** POST /v1/sites/{host}/ownership: the host's ownership token, created once (sites PR 14). */
export async function handleCreateSiteOwnership(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const host = hostFromMatch(match);
  if (!host) return problemResponse(400, BAD_HOST);
  if (/:\d+$/.test(host)) return problemResponse(400, 'A host with a port can\'t be verified: DNS doesn\'t tell ports apart.');
  let rec = await getSiteOwnership(env.DB, auth.tenantId, host);
  const created = !rec;
  if (!rec) {
    if (await countSiteOwnership(env.DB, auth.tenantId) >= MAX_OWNERSHIP_HOSTS) {
      return problemResponse(409, `Your account can verify ${MAX_OWNERSHIP_HOSTS} hosts. Remove the verification of one with DELETE /v1/sites/{host}/ownership first.`);
    }
    await createSiteOwnership(env.DB, auth.tenantId, host, newOwnershipToken(), new Date().toISOString());
    rec = await getSiteOwnership(env.DB, auth.tenantId, host);
  }
  const status = created ? 201 : 200;
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.ownership_token', tenantId: auth.tenantId, host, created, authMethod: auth.authMethod, responseStatus: status }) ?? Promise.resolve());
  return jsonResponse({ host, ownership: publicOwnership(rec) }, status);
}

/** POST /v1/sites/{host}/ownership/check: looks for the token now. Body {"method": "file"|"dns"} limits it to one. */
export async function handleCheckSiteOwnership(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const host = hostFromMatch(match);
  if (!host) return problemResponse(400, BAD_HOST);
  const rec = await getSiteOwnership(env.DB, auth.tenantId, host);
  if (!rec) return problemResponse(404, `'${host}' has no ownership token. Ask for one with POST /v1/sites/${host}/ownership first.`);
  let method;
  const text = await readBodyCapped(request, 1024);
  if (text && text.trim()) {
    let body;
    try { body = JSON.parse(text); } catch { return problemResponse(400, 'The body must be JSON, such as {"method": "file"}.'); }
    if (body?.method !== undefined) {
      if (body.method !== 'file' && body.method !== 'dns') return problemResponse(400, "method must be 'file' or 'dns'.");
      method = body.method;
    }
  }
  const counter = await rateLimitCounter(env.KV, `ownership:${auth.tenantId}:${host}`, 'ownership', OWNERSHIP_CHECKS_PER_HOUR, 3600);
  await counter.writePromise;
  if (counter.exceeded) {
    return problemResponse(429, `A host can be checked ${OWNERSHIP_CHECKS_PER_HOUR} times an hour. Try again in ${counter.resetIn} seconds.`, { 'Retry-After': String(counter.resetIn) });
  }
  const ownership = await verifySiteOwnership(env, rec, { method });
  return jsonResponse({ host, ownership });
}

/** DELETE /v1/sites/{host}/ownership: removes the verification and the token. */
export async function handleDeleteSiteOwnership(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, 'capture');
  if (!auth.ok) return auth.response;
  const host = hostFromMatch(match);
  if (!host) return problemResponse(400, BAD_HOST);
  if (!await deleteSiteOwnership(env.DB, auth.tenantId, host)) return problemResponse(404, `'${host}' has no ownership token.`);
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.ownership_delete', tenantId: auth.tenantId, host, authMethod: auth.authMethod, responseStatus: 204 }) ?? Promise.resolve());
  return new Response(null, { status: 204 });
}

/** POST /v1/hooks/site/{token}: the publish hook. No API key; the token is the secret. */
export async function handleSiteHook(request, env, ctx, match) {
  const text = await readBodyCapped(request, MAX_HOOK_BODY_BYTES);
  if (text === null) return problemResponse(413, 'The body is larger than 256 KB.');
  const site = await getSiteByHookTokenHash(env.DB, await hashHookToken(match[1]));
  if (!site) return problemResponse(404, 'Unknown hook. It may have been replaced or removed.');
  const counter = await rateLimitCounter(env.KV, `site:${site.tenantId}:${site.host}`, 'hook', HOOK_CALLS_PER_HOUR, 3600);
  ctx.waitUntil(counter.writePromise);
  if (counter.exceeded) {
    return problemResponse(429, `This hook takes ${HOOK_CALLS_PER_HOUR} calls an hour. Try again in ${counter.resetIn} seconds.`, { 'Retry-After': String(counter.resetIn) });
  }
  const out = await runSiteRequest(env, ctx, site, text, site.hookDelaySeconds);
  if (!out.body) return siteRequestProblem(out);
  const at = new Date().toISOString();
  const summary = out.body.mode === 'check'
    ? { mode: 'check' }
    : { mode: 'urls', accepted: out.body.accepted, skipped: out.body.skipped.length, rejected: out.body.rejected.length, leftOut: out.body.leftOut.length };
  await recordSiteHookCall(env.DB, site.tenantId, site.host, at, summary);
  // Log the site, never the token.
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.hook_call', tenantId: site.tenantId, host: site.host, ...summary, responseStatus: out.status }) ?? Promise.resolve());
  return out.error ? siteRequestProblem(out) : jsonResponse(out.body, out.status);
}

/**
 * For MCP check_site: the same as POST /v1/sites/{host}/check.
 * @returns {Promise<{ status: number, body?: object, error?: string }>}
 */
export async function siteRequest(env, ctx, tenantId, host, text) {
  const { site, response } = await ensureSite(env, tenantId, host);
  if (response) return { status: response.status, error: (await response.json()).detail };
  return runSiteRequest(env, ctx, site, text, 0, { readOptions: true });
}

export function handleSiteHookMethodNotAllowed() {
  return problemResponse(405, 'The publish hook takes POST only.', { Allow: 'POST' });
}

export async function handleListSitePages(request, env, ctx, match) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const host = hostFromMatch(match);
  if (!host) return problemResponse(400, BAD_HOST);
  const opts = parsePagesQuery(new URL(request.url).searchParams, host);
  if (opts.error) return problemResponse(400, opts.error);
  const { rows, hasMore } = await listSitePages(env.DB, auth.tenantId, host, opts);
  const origin = new URL(request.url).origin;
  const data = rows.map((r) => publicPage(r, origin));
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.pages', tenantId: auth.tenantId, host, count: data.length, authMethod: auth.authMethod, responseStatus: 200 }) ?? Promise.resolve());
  return jsonResponse({ host, data, next: hasMore ? data[data.length - 1].url : null });
}

// ---------------------------------------------------------------------------
// Page history (sites PR 8): GET /v1/sites/{host}/history?url=
// ---------------------------------------------------------------------------

export const MAX_HISTORY_CAPTURES = 5000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/** `at` as an ISO time; a date means the end of that day in UTC. Null when invalid. */
export function parseAt(raw) {
  if (DATE_ONLY.test(raw)) {
    const d = new Date(`${raw}T23:59:59.999Z`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (!ISO_TIME.test(raw)) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** `since` as an ISO time; a date means the start of that day in UTC. Null when invalid. */
export function parseSince(raw) {
  if (DATE_ONLY.test(raw)) {
    const d = new Date(`${raw}T00:00:00.000Z`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return parseAt(raw);
}

export const MAX_CHANGES_PER_PAGE = 200;

/**
 * Shared by GET /v1/sites/{host}/changes and MCP list_site_changes (sites PR
 * 18): { status, body } or { status, error }.
 */
export async function siteChanges(env, tenantId, host, { since, before, limit } = {}, origin) {
  let sinceAt = null;
  let beforeAt = null;
  if (since) {
    sinceAt = parseSince(since);
    if (!sinceAt) return { status: 400, error: "Parameter 'since' must be an ISO 8601 date (2026-10-05) or time (2026-10-05T12:00:00Z)." };
  }
  if (before) {
    beforeAt = ISO_TIME.test(before) ? parseAt(before) : null;
    if (!beforeAt) return { status: 400, error: "Parameter 'before' must be an ISO 8601 time, as in nextBefore." };
  }
  let n = 50;
  if (limit !== undefined && limit !== null && limit !== '') {
    n = Number(limit);
    if (!Number.isInteger(n) || n < 1 || n > MAX_CHANGES_PER_PAGE) {
      return { status: 400, error: `Parameter 'limit' must be a whole number from 1 to ${MAX_CHANGES_PER_PAGE}.` };
    }
  }
  const rows = await listSiteChanges(env.DB, tenantId, host, { since: sinceAt, before: beforeAt, limit: n });
  let more = rows.length > n;
  let page = more ? rows.slice(0, n) : rows;
  // `before` is strictly earlier, so a page must not end between two changes
  // with the same time (sites PR 31): take every change at that time, then
  // see whether anything older is left.
  if (more && rows[n].at === rows[n - 1].at) {
    const tieAt = rows[n - 1].at;
    const justAfter = new Date(Date.parse(tieAt) + 1).toISOString();
    const ties = await listSiteChanges(env.DB, tenantId, host, { since: tieAt, before: justAfter, limit: MAX_CHANGES_PER_PAGE });
    page = [...page.filter((r) => r.at !== tieAt), ...ties.slice(0, MAX_CHANGES_PER_PAGE)];
    const older = await listSiteChanges(env.DB, tenantId, host, { since: sinceAt, before: tieAt, limit: 0 });
    more = older.length > 0;
  }
  return {
    status: 200,
    body: {
      host,
      changes: page.map((r) => [r, JSON.parse(r.changed_places ?? '{}')]).map(([r, { places = [], placeCount = null, hiddenOnly = null }]) => ({
        url: r.url,
        path: pagePath(r.url),
        at: r.at,
        captureId: r.id,
        version: r.version,
        previousCaptureId: r.prev_id,
        places,
        placeCount,
        hiddenOnly,
        diffUrl: `${origin}/v1/captures/${r.prev_id}/diff/${r.id}`,
        verifyUrl: `${origin}/v1/verify/${r.id}`,
        httpStatus: r.http_status ?? null,
        viewport: windowSize(r.window_size),
      })),
      nextBefore: more ? page[page.length - 1].at : null,
    },
  };
}

export async function handleSiteChanges(request, env, ctx, match) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const host = hostFromMatch(match);
  if (!host) return problemResponse(400, BAD_HOST);
  const params = new URL(request.url).searchParams;
  const out = await siteChanges(env, auth.tenantId, host, {
    since: params.get('since'), before: params.get('before'), limit: params.get('limit'),
  }, new URL(request.url).origin);
  if (out.error) return problemResponse(out.status, out.error);
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.changes', tenantId: auth.tenantId, host, changes: out.body.changes.length, authMethod: auth.authMethod, responseStatus: 200 }) ?? Promise.resolve());
  return jsonResponse(out.body);
}

function captureSource(row) {
  if (row.source) return row.source;
  return row.schedule_id ? 'schedule' : 'request';
}

/**
 * Versions of a page from its captures (newest first, as listPageCaptures
 * returns them). A version starts at the first complete capture and at each
 * complete capture whose text changed. Captures in a window of another size have
 * versions of their own, counted from 1 (phase 0350). Captures that aren't
 * complete are attempts, and those on which the site refused WRL or showed only a
 * login form are in withoutPage. Neither belongs to a version. The rows are in
 * the order of the requests.
 * "Seen" and `at` go by the time a capture was made, which is not always the
 * same order: a request that waited can finish after a later one (phase 0320).
 */
export function buildPageHistory(rows, origin, at = null) {
  const oldestFirst = [...rows].reverse();
  const versions = [];
  const attempts = [];
  const withoutPage = [];
  const shown = []; // the captures that belong to a version
  const windows = new Map(); // window size -> { count, current } of its versions
  for (const row of oldestFirst) {
    if (row.status !== 'complete') {
      attempts.push({ id: row.id, createdAt: row.created_at, status: row.status, error: row.error ?? null, source: captureSource(row) });
      continue;
    }
    const capture = {
      id: row.id,
      title: row.title ?? null,
      createdAt: row.created_at,
      completedAt: row.captured_at,
      source: captureSource(row),
      scheduleId: row.schedule_id ?? null,
      renderQuality: row.render_quality ?? null,
      httpStatus: row.http_status ?? null,
      textHash: row.text_hash ?? null,
      bundleHash: row.bundle_hash ?? null,
      verifyUrl: `${origin}/v1/verify/${row.id}`,
    };
    if (row.quarantined === 1) capture.quarantined = true;
    const viewport = windowSize(row.window_size);
    if (!row.shows_page) {
      const warnings = captureWarnings({ render: { httpStatus: row.http_status, loginWall: row.login_wall } });
      withoutPage.push({ ...capture, viewport, warnings });
      continue;
    }
    if (!windows.has(row.window_size)) windows.set(row.window_size, { count: 0, current: null });
    const ofSize = windows.get(row.window_size);
    if (!ofSize.current || row.text_changed === 1) {
      const previous = ofSize.current;
      const base = previous?.captures[previous.captures.length - 1];
      ofSize.count++;
      ofSize.current = {
        number: ofSize.count,
        viewport,
        textHash: row.text_hash ?? null,
        firstSeenAt: row.captured_at,
        lastSeenAt: row.captured_at,
        changeFromPrevious: base ? { baseId: base.id, targetId: row.id, diffUrl: `${origin}/v1/captures/${base.id}/diff/${row.id}` } : null,
        captures: [],
      };
      versions.push(ofSize.current);
    }
    const { current } = ofSize;
    if (row.captured_at < current.firstSeenAt) current.firstSeenAt = row.captured_at;
    if (row.captured_at > current.lastSeenAt) current.lastSeenAt = row.captured_at;
    if (!current.textHash && row.text_hash) current.textHash = row.text_hash;
    current.captures.push(capture);
    shown.push({ ...capture, version: current.number, compared: Boolean(row.text_hash), windowSize: row.window_size });
  }
  const out = {
    captures: rows.length - attempts.length,
    versions: versions.reverse().map((v) => ({ ...v, captures: v.captures.reverse() })),
    withoutPage: withoutPage.reverse(),
    attempts: attempts.reverse(),
  };
  if (at) out.at = capturesAround(shown, at);
  return out;
}

/**
 * The last capture made by a time, and the first one after it in a window of the
 * same size. Without one, the first of any size, and then nothing is said about
 * the text between the two.
 *
 * @param {object[]} captures  Those that show the page
 */
function capturesAround(captures, at) {
  const later = (a, b) => (!a || b.completedAt >= a.completedAt ? b : a);
  const earlier = (a, b) => (!a || b.completedAt < a.completedAt ? b : a);
  const before = captures.filter((c) => c.completedAt <= at).reduce(later, null);
  const next = captures.filter((c) => c.completedAt > at);
  const sameSize = next.filter((c) => c.windowSize === before?.windowSize);
  const after = (sameSize.length > 0 ? sameSize : next).reduce(earlier, null);
  // sites PR 22: two captures without a text hash were never compared, so
  // "same version" says nothing about their text.
  const compared = before && sameSize.length > 0 && before.compared && after.compared;
  // httpStatus: a capture of an error answer is the site failing (final pass on staging).
  const strip = (c) => (c ? { id: c.id, createdAt: c.createdAt, completedAt: c.completedAt, version: c.version, httpStatus: c.httpStatus, viewport: windowSize(c.windowSize) } : null);
  return { requested: at, before: strip(before), after: strip(after), sameText: compared ? before.version === after.version : null };
}

/** Shared by the route and MCP get_page_history: { status, body } or { status, error }. */
export async function pageHistory(env, tenantId, host, url, atRaw, origin) {
  if (typeof url !== 'string' || !url) return { status: 400, error: "Query parameter 'url' is required: the page's full URL." };
  if (hostOf(url) !== host) return { status: 400, error: `The url must be a page of ${host}.` };
  let at = null;
  if (atRaw) {
    at = parseAt(atRaw);
    if (!at) return { status: 400, error: "Parameter 'at' must be an ISO 8601 date (2026-10-05) or time (2026-10-05T12:00:00Z)." };
  }
  const rows = await listPageCaptures(env.DB, tenantId, url, MAX_HISTORY_CAPTURES);
  if (rows.length === 0) return { status: 404, error: `Your account has no captures of ${url}.` };
  const truncated = rows.length > MAX_HISTORY_CAPTURES;
  const history = buildPageHistory(truncated ? rows.slice(0, MAX_HISTORY_CAPTURES) : rows, origin, at);
  return { status: 200, body: { url, host, ...history, truncated } };
}

export async function handleSiteHistory(request, env, ctx, match) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const host = hostFromMatch(match);
  if (!host) return problemResponse(400, BAD_HOST);
  const params = new URL(request.url).searchParams;
  const out = await pageHistory(env, auth.tenantId, host, params.get('url'), params.get('at'), new URL(request.url).origin);
  if (out.error) return problemResponse(out.status, out.error);
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.history', tenantId: auth.tenantId, host, captures: out.body.captures, authMethod: auth.authMethod, responseStatus: 200 }) ?? Promise.resolve());
  return jsonResponse(out.body);
}
