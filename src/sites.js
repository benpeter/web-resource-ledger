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
import { listSites, getSiteSummary, listSitePages, SITE_PAGE_STATES } from './db.js';
import { hostOf, parseHost } from './host.js';

export { hostOf, parseHost };

// ---------------------------------------------------------------------------
// GET /v1/sites, /v1/sites/{host}, /v1/sites/{host}/pages (phase 0222)
// ---------------------------------------------------------------------------

export const MAX_SITE_PAGES_PER_REQUEST = 5000;
const PAGE_FILTERS = [...SITE_PAGE_STATES, 'attention', 'changed'];

async function verifyAuth(request, env) {
  const cookieHeader = request.headers.get('Cookie');
  if (cookieHeader && cookieHeader.includes('__Host-wrl_session')) {
    const session = await verifySession(request, env);
    if (session.ok) return { ok: true, tenantId: session.tenantId, authMethod: 'session', keyHashPrefix: null };
  }
  return verifyApiKey(request, env, { requiredScope: 'read' });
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
      status: row.last_status,
      httpStatus: row.last_http_status ?? null,
      renderQuality: row.last_render_quality ?? null,
      verifyUrl: `${origin}/v1/verify/${row.last_id}`,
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
  const data = await listSites(env.DB, auth.tenantId);
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.list', tenantId: auth.tenantId, count: data.length, authMethod: auth.authMethod, responseStatus: 200 }) ?? Promise.resolve());
  return jsonResponse({ data });
}

export async function handleGetSite(request, env, ctx, match) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const host = parseHost(decodeURIComponent(match[1]));
  if (!host) return problemResponse(400, "The site must be a host name with an optional port, such as 'example.com'.");
  const summary = await getSiteSummary(env.DB, auth.tenantId, host);
  if (!summary) return problemResponse(404, `Your account has no captures of '${host}'.`);
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.get', tenantId: auth.tenantId, host, authMethod: auth.authMethod, responseStatus: 200 }) ?? Promise.resolve());
  return jsonResponse(summary);
}

export async function handleListSitePages(request, env, ctx, match) {
  const auth = await verifyAuth(request, env);
  if (!auth.ok) return auth.response;
  const host = parseHost(decodeURIComponent(match[1]));
  if (!host) return problemResponse(400, "The site must be a host name with an optional port, such as 'example.com'.");
  const opts = parsePagesQuery(new URL(request.url).searchParams, host);
  if (opts.error) return problemResponse(400, opts.error);
  const { rows, hasMore } = await listSitePages(env.DB, auth.tenantId, host, opts);
  const origin = new URL(request.url).origin;
  const data = rows.map((r) => publicPage(r, origin));
  ctx.waitUntil(log(env, 3, 'site', { event: 'site.pages', tenantId: auth.tenantId, host, count: data.length, authMethod: auth.authMethod, responseStatus: 200 }) ?? Promise.resolve());
  return jsonResponse({ host, data, next: hasMore ? data[data.length - 1].url : null });
}
