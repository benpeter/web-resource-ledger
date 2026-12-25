/*
 * schedules.js -- CRUD HTTP handlers for WRL scheduled capture registrations
 *
 * Endpoints:
 *   POST   /v1/schedules                        -- create a schedule
 *   POST   /v1/schedules/estimate               -- captures and cost of a schedule, before saving it
 *   GET    /v1/schedules                        -- list schedules for tenant
 *   GET    /v1/schedules/:scheduleId            -- get a single schedule
 *   PATCH  /v1/schedules/:scheduleId            -- edit name/url/urls/cron/qualifiedTimestamp/crawl/caseId, pause or resume
 *   DELETE /v1/schedules/:scheduleId            -- delete a schedule
 *
 * Auth: all routes support dual auth (session cookie or API key with 'capture' scope;
 * for the estimate the 'read' scope is enough).
 *
 * Security invariants:
 *   - Every URL is checked for SSRF, those of a watch list (urls, backlog #59)
 *     included. The queue consumer checks each URL again before its capture.
 *   - Cron expression validated through validateCron().
 *   - Schedule IDs validated by route regex before handlers are invoked.
 *   - A schedule limit that the operator set for a tenant is enforced before insert.
 */ // tva

import { jsonResponse, problemResponse } from './responses.js';
import { verifyApiKey } from './auth.js';
import { verifySession } from './session.js';
import { checkUrlForm, checkHost } from './url-validation.js';
import { validateCron, nextRun } from './cron.js';
import { parseQualifiedTimestamp } from './qualified-timestamp.js';
import { estimateSchedule, monthlyLimitRefusal } from './estimate.js';
import { parseScheduleCrawl, MAX_START_URLS } from './crawl-settings.js';
import { unverifiedHost } from './crawl-store.js';
import { checkCaptureCase, caseRefusalResponse } from './cases.js';
import { rateLimitCounter } from './kv.js';
import { RATE_LIMITS } from './rate-limits.js';
import { readBodyCapped } from './sites.js';
import { validateWatch, saveWatch, deleteWatch, getWatch, listWatches, emailBlocked, scheduleWatch, WATCHES_FULL } from './change-watches.js';
import {
  SCHEDULE_ID_RE,
  createSchedule,
  getSchedule,
  listSchedules,
  updateSchedule,
  deleteSchedule,
  countSchedules,
  getTenantConfig,
  getEffectiveScheduleLimit,
} from './db.js';
import { log } from './log.js';
import { trackServerEvent } from './pirsch.js';
import { isAnalyticsExcluded } from './analytics.js';

export const NAME_RE = /^[a-zA-Z0-9 _.:-]{1,128}$/;
const ALLOWED_CREATE_FIELDS = ['url', 'urls', 'cron', 'name', 'qualifiedTimestamp', 'crawl', 'caseId', 'changeNotifications'];
const ALLOWED_UPDATE_FIELDS = ['name', 'url', 'urls', 'cron', 'paused', 'qualifiedTimestamp', 'crawl', 'caseId', 'changeNotifications'];
const ALLOWED_ESTIMATE_FIELDS = ['url', 'urls', 'urlCount', 'cron', 'name', 'qualifiedTimestamp', 'crawl', 'caseId', 'changeNotifications', 'scheduleId'];

/** Most URLs one schedule (a watch list) captures per run. */
export const MAX_SCHEDULE_URLS = 10_000;
const MAX_BODY_BYTES = 1024 * 1024;
// One D1 value holds at most 2 MB, and an address with other letters than ASCII
// grows when it is encoded
const MAX_LIST_CHARS = 1_900_000;
// Hosts looked up when a list is saved. A lookup is two requests, and a Worker may
// make 10,000 per call; the queue consumer checks every URL before its capture.
const MAX_HOSTS_CHECKED = 100;

const has = (body, field) => Object.prototype.hasOwnProperty.call(body, field);

function unknownFieldsDetail(body, allowed) {
  const unknown = Object.keys(body).filter((field) => !allowed.includes(field));
  if (unknown.length === 0) return null;
  return `Unknown field(s): ${unknown.map((f) => `'${f}'`).join(', ')}. Allowed fields: ${allowed.join(', ')}`;
}

/**
 * Reads the JSON object of a request.
 *
 * @param {Request} request
 * @returns {Promise<{ body: object } | { response: Response }>}
 */
async function readScheduleBody(request) {
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) {
    return { response: problemResponse(415, 'Content-Type must be application/json') };
  }
  const text = await readBodyCapped(request, MAX_BODY_BYTES);
  if (text === null) return { response: problemResponse(413, 'Request body is larger than 1 MB') };
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return { response: problemResponse(400, 'Request body must be valid JSON') };
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { response: problemResponse(400, 'Request body must be a JSON object') };
  }
  return { body };
}

/**
 * Validate the URL part of a schedule body: either url (one page) or urls (a
 * watch list of 1 to MAX_SCHEDULE_URLS pages). The form of every URL is checked,
 * and the first MAX_HOSTS_CHECKED hosts are looked up once each (SSRF). A URL
 * listed twice is refused, since the run would capture it once only.
 *
 * @param {object} body
 * @param {{ lookup?: boolean, resolvers?: object }} [options]
 *   lookup false: only the form, for an estimate, which fetches nothing
 * @returns {Promise<{ ok: true, given: false } | { ok: true, given: true, url: string, urls: string[] } | { ok: false, status: number, detail: string }>}
 *   urls holds the normalized list (one entry for url)
 */
export async function validateScheduleUrls(body, { lookup = true, resolvers } = {}) {
  const fail = (status, detail) => ({ ok: false, status, detail });
  const isList = has(body, 'urls');
  if (has(body, 'url') && isList) {
    return fail(400, "Give either 'url' or 'urls', not both");
  }
  if (!has(body, 'url') && !isList) return { ok: true, given: false };

  if (isList && (!Array.isArray(body.urls) || body.urls.length < 1 || body.urls.length > MAX_SCHEDULE_URLS)) {
    return fail(400, `Field 'urls' must be an array of 1 to ${MAX_SCHEDULE_URLS} URLs`);
  }
  const given = isList ? body.urls : [body.url];
  const bad = given.findIndex((u) => typeof u !== 'string');
  if (bad !== -1) {
    return fail(400, `Field '${isList ? `urls[${bad}]` : 'url'}' must be a string`);
  }

  const refused = (i, check) => fail(check.status, isList ? `urls[${i}]: ${check.detail}` : check.detail);
  const positions = new Map(); // URL -> its place in the list
  const hosts = new Map(); // host name -> place of its first URL
  for (const [i, raw] of given.entries()) {
    const form = checkUrlForm(raw);
    if (!form.ok) return refused(i, form);
    if (positions.has(form.url)) return fail(400, `urls[${i}] repeats urls[${positions.get(form.url)}]: ${form.url}`);
    positions.set(form.url, i);
    if (!form.ip && !hosts.has(form.hostname)) hosts.set(form.hostname, i);
  }
  const urls = [...positions.keys()];
  if (JSON.stringify(urls).length > MAX_LIST_CHARS) {
    return fail(413, 'The URLs are too long to be stored as one list. Split them into two schedules.');
  }

  if (lookup) {
    const checks = await Promise.all([...hosts].slice(0, MAX_HOSTS_CHECKED).map(async ([hostname, i]) => [i, await checkHost(hostname, resolvers)]));
    const failed = checks.find(([, check]) => !check.ok);
    if (failed) return refused(...failed);
  }
  return { ok: true, given: true, url: urls[0], urls };
}

/**
 * Checks the crawl of a schedule together with the addresses it starts at. A list can be
 * longer, so this looks at both, whichever of them changes.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {object|null} crawl  From parseScheduleCrawl
 * @param {string[]} urls
 * @returns {Promise<{ ok: true } | { ok: false, status: number, detail: string }>}
 */
export async function checkScheduleCrawl(db, tenantId, crawl, urls) {
  if (!crawl) return { ok: true };
  const tooMany = tooManyStarts(crawl, urls.length);
  if (tooMany) return { ok: false, status: 400, detail: tooMany };
  const foreign = crawl.robots === 'ignore' ? await unverifiedHost(db, tenantId, urls) : undefined;
  return foreign
    ? { ok: false, status: 403, detail: `Field 'crawl.robots' can be 'ignore' only for hosts you have verified. ${foreign} is not verified.` }
    : { ok: true };
}

const tooManyStarts = (crawl, count) => (crawl && count > MAX_START_URLS ? `A crawl can start at 1 to ${MAX_START_URLS} addresses. This list has ${count}.` : null);

// A schedule as the API returns it: without the tenant_id the scheduler reads, with
// its change notifications.
function publicSchedule({ tenant_id, ...schedule }, watch, blocked) {
  return { ...schedule, changeNotifications: scheduleWatch(watch, blocked) };
}

/**
 * Checks the changeNotifications of a schedule body.
 *
 * @param {unknown} value
 * @returns {{ ok: true, value: object|null|undefined } | { ok: false, status: number, detail: string }}
 *   the fields to set, null to remove them, undefined to leave them
 */
function parseChangeNotifications(value) {
  if (value === undefined || value === null) return { ok: true, value };
  if (typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, status: 400, detail: "Field 'changeNotifications' must be an object or null" };
  }
  const check = validateWatch(value, 'schedule', 'changeNotifications.');
  return check.ok ? { ok: true, value: check.fields } : check;
}

// ---------------------------------------------------------------------------
// Local dual auth: session cookie first, then API key
// ---------------------------------------------------------------------------

async function verifyAuth(request, env, options) {
  const cookieHeader = request.headers.get('Cookie');
  if (cookieHeader && cookieHeader.includes('__Host-wrl_session')) {
    const session = await verifySession(request, env);
    if (session.ok) {
      return {
        ok: true,
        tenantId: session.tenantId,
        authMethod: 'session',
        keyName: null,
        keyHashPrefix: null,
      };
    }
    if (session.response.status >= 500) return session;
  }
  return verifyApiKey(request, env, options);
}

// ---------------------------------------------------------------------------
// POST /v1/schedules -- create schedule
// ---------------------------------------------------------------------------

/**
 * @param {Request} request
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {RegExpMatchArray} _match
 */
export async function handleCreateSchedule(request, env, ctx, _match) {
  const auth = await verifyAuth(request, env, { requiredScope: 'capture' });
  if (!auth.ok) return auth.response;

  const { body, response } = await readScheduleBody(request);
  if (response) return response;

  const unknownFields = unknownFieldsDetail(body, ALLOWED_CREATE_FIELDS);
  if (unknownFields) return problemResponse(400, unknownFields);

  // Validate name
  if (!has(body, 'name')) {
    return problemResponse(400, "Field 'name' is required");
  }
  if (typeof body.name !== 'string') {
    return problemResponse(400, "Field 'name' must be a string");
  }
  if (!NAME_RE.test(body.name)) {
    return problemResponse(400, "Field 'name' must be 1-128 characters using letters, digits, spaces, and _ . : -");
  }

  // Validate url, or urls for a watch list
  const urlCheck = await validateScheduleUrls(body);
  if (!urlCheck.ok) {
    return problemResponse(urlCheck.status, urlCheck.detail);
  }
  if (!urlCheck.given) {
    return problemResponse(400, "Field 'url' or 'urls' is required");
  }

  // Validate cron
  if (!has(body, 'cron')) {
    return problemResponse(400, "Field 'cron' is required");
  }
  if (typeof body.cron !== 'string') {
    return problemResponse(400, "Field 'cron' must be a string");
  }
  const cronCheck = validateCron(body.cron);
  if (!cronCheck.ok) {
    return problemResponse(400, cronCheck.detail);
  }

  // Optional qualifiedTimestamp (phase 0285); null follows the account setting
  const qualifiedCheck = parseQualifiedTimestamp(body.qualifiedTimestamp, env);
  if (!qualifiedCheck.ok) {
    return problemResponse(qualifiedCheck.status, qualifiedCheck.detail);
  }

  const changeCheck = parseChangeNotifications(body.changeNotifications);
  if (!changeCheck.ok) {
    return problemResponse(changeCheck.status, changeCheck.detail);
  }

  // Optional crawl (phase 0312): the URLs are where it starts
  const crawlCheck = parseScheduleCrawl(body.crawl);
  if (!crawlCheck.ok) return problemResponse(crawlCheck.status, crawlCheck.detail);
  const crawl = crawlCheck.value ?? null;
  const startCheck = await checkScheduleCrawl(env.DB, auth.tenantId, crawl, urlCheck.urls);
  if (!startCheck.ok) return problemResponse(startCheck.status, startCheck.detail);

  const caseCheck = await checkCaptureCase(env, auth.tenantId, body.caseId);
  if (!caseCheck.ok) return caseRefusalResponse(caseCheck);

  // Only when the operator has set a limit for this account
  const scheduleLimit = getEffectiveScheduleLimit(await getTenantConfig(env.DB, auth.tenantId));
  if (scheduleLimit !== null && await countSchedules(env.DB, auth.tenantId) >= scheduleLimit) {
    return problemResponse(429, `Schedule limit reached (${scheduleLimit}). Delete an existing schedule to create a new one.`, {}, { limitType: 'schedules' });
  }

  // Before the insert: if it fails, there is no schedule whose cost nobody was told
  const estimate = await estimateSchedule(env.DB, auth.tenantId, {
    cron: cronCheck.cron, urlCount: urlCheck.urls.length, qualifiedTimestamp: qualifiedCheck.value, crawl,
  });
  const tooDear = monthlyLimitRefusal(estimate);
  if (tooDear) return problemResponse(409, tooDear, {}, { limitType: 'monthly_limit', estimate });

  // Generate ID and compute first run time
  const id = 'sch_' + crypto.randomUUID().replace(/-/g, '');
  const nextRunAt = nextRun(cronCheck.cron);

  // Before the insert too: an account with too many settings gets no schedule
  const watch = changeCheck.value ? await saveWatch(env.DB, auth.tenantId, 'schedule', id, changeCheck.value) : null;
  if (changeCheck.value && !watch) return problemResponse(409, WATCHES_FULL);

  const record = await createSchedule(env.DB, id, auth.tenantId, urlCheck.url, body.name, cronCheck.cron, nextRunAt, urlCheck.urls, qualifiedCheck.value, crawl, caseCheck.caseId);

  ctx.waitUntil(log(env, 3, 'schedule', {
    event: 'schedule.created',
    scheduleId: id,
    tenantId: auth.tenantId,
    url: urlCheck.url,
    urlCount: urlCheck.urls.length,
    maxPages: crawl?.maxPages ?? null,
    cron: cronCheck.cron,
    keyHashPrefix: auth.keyHashPrefix,
    authMethod: auth.authMethod,
    responseStatus: 201,
  }) ?? Promise.resolve());

  // Server event: API clients aren't browsers, so Pirsch's bot filter would drop
  // a normal event. No tenant or schedule ids (see src/analytics.js).
  if (!isAnalyticsExcluded(env, auth.tenantId)) {
    ctx.waitUntil(trackServerEvent(env, 'Schedule Created', {
      path: '/v1/schedules',
      ip: request.headers.get('CF-Connecting-IP'),
      userAgent: request.headers.get('User-Agent'),
      meta: { source: auth.authMethod === 'session' ? 'dashboard' : 'api' },
    }) ?? Promise.resolve());
  }

  return jsonResponse({ ...publicSchedule(record, watch, await emailBlocked(env.DB, auth.tenantId)), estimate }, 201);
}

// ---------------------------------------------------------------------------
// POST /v1/schedules/estimate -- what a schedule captures and costs
// ---------------------------------------------------------------------------

/**
 * Takes the body of POST /v1/schedules and saves nothing. The name is optional,
 * and urlCount can stand in for the URLs, so that the form doesn't send 10,000 of
 * them each time a field changes. With scheduleId it estimates a change to that
 * schedule: what the body leaves out comes from the schedule.
 *
 * @param {Request} request
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {RegExpMatchArray} _match
 */
export async function handleEstimateSchedule(request, env, ctx, _match) {
  const auth = await verifyAuth(request, env, { requiredScope: 'read' });
  if (!auth.ok) return auth.response;

  const { limit, period } = RATE_LIMITS.estimate;
  const counter = await rateLimitCounter(env.KV, auth.tenantId, 'estimate', limit, period);
  ctx.waitUntil(counter.writePromise);
  if (counter.exceeded) {
    return problemResponse(429, `Estimate rate limit exceeded (${limit} per minute).`, { 'Retry-After': String(counter.resetIn) });
  }

  const { body, response } = await readScheduleBody(request);
  if (response) return response;
  const unknownFields = unknownFieldsDetail(body, ALLOWED_ESTIMATE_FIELDS);
  if (unknownFields) return problemResponse(400, unknownFields);

  const { scheduleId = null, urlCount, ...rest } = body;
  if (scheduleId !== null && !SCHEDULE_ID_RE.test(scheduleId)) {
    return problemResponse(400, "Field 'scheduleId' must be a schedule ID (sch_ followed by 32 hex characters)");
  }
  if (urlCount !== undefined) {
    if (has(rest, 'url') || has(rest, 'urls')) return problemResponse(400, "Give one of 'url', 'urls' and 'urlCount'");
    if (!Number.isInteger(urlCount) || urlCount < 1 || urlCount > MAX_SCHEDULE_URLS) {
      return problemResponse(400, `Field 'urlCount' must be a whole number from 1 to ${MAX_SCHEDULE_URLS}`);
    }
  }
  const check = await validateScheduleFields(rest, env, { lookup: false });
  if (!check.ok) return problemResponse(check.status, check.detail);

  let existing = null;
  if (scheduleId !== null) {
    existing = await getSchedule(env.DB, scheduleId, auth.tenantId);
    if (!existing) return problemResponse(404, `Schedule '${scheduleId}' not found.`);
  }
  const { fields } = check;
  const cron = fields.cron ?? existing?.cron;
  if (!cron) return problemResponse(400, "Field 'cron' is required");
  const pages = urlCount ?? fields.urls?.length ?? existing?.urlCount;
  if (!pages) return problemResponse(400, "Field 'url', 'urls' or 'urlCount' is required");
  const crawl = fields.crawl !== undefined ? fields.crawl : (existing?.crawl ?? null);
  const tooMany = tooManyStarts(crawl, pages);
  if (tooMany) return problemResponse(400, tooMany);

  return jsonResponse(await estimateSchedule(env.DB, auth.tenantId, {
    cron,
    urlCount: pages,
    qualifiedTimestamp: fields.qualifiedTimestamp !== undefined ? fields.qualifiedTimestamp : (existing?.qualifiedTimestamp ?? null),
    crawl,
    scheduleId,
  }));
}

// ---------------------------------------------------------------------------
// GET /v1/schedules -- list schedules for tenant
// ---------------------------------------------------------------------------

/**
 * @param {Request} request
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {RegExpMatchArray} _match
 */
export async function handleListSchedules(request, env, ctx, _match) {
  const auth = await verifyAuth(request, env, { requiredScope: 'capture' });
  if (!auth.ok) return auth.response;

  const [records, watches, blocked] = await Promise.all([
    listSchedules(env.DB, auth.tenantId), listWatches(env.DB, auth.tenantId, 'schedule'), emailBlocked(env.DB, auth.tenantId),
  ]);
  const watchOf = new Map(watches.map((watch) => [watch.target, watch]));
  const limit = getEffectiveScheduleLimit(await getTenantConfig(env.DB, auth.tenantId));

  ctx.waitUntil(log(env, 3, 'schedule', {
    event: 'schedule.list',
    tenantId: auth.tenantId,
    count: records.length,
    keyHashPrefix: auth.keyHashPrefix,
    authMethod: auth.authMethod,
    responseStatus: 200,
  }) ?? Promise.resolve());

  return jsonResponse({ data: records.map((record) => publicSchedule(record, watchOf.get(record.id), blocked)), limit });
}

// ---------------------------------------------------------------------------
// GET /v1/schedules/:scheduleId -- get a single schedule
// ---------------------------------------------------------------------------

/**
 * @param {Request} request
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {RegExpMatchArray} match  match[1] = scheduleId (validated by route regex)
 */
export async function handleGetSchedule(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, { requiredScope: 'capture' });
  if (!auth.ok) return auth.response;

  const scheduleId = match[1];

  const record = await getSchedule(env.DB, scheduleId, auth.tenantId);
  if (!record) {
    return problemResponse(404, `Schedule '${scheduleId}' not found.`);
  }

  ctx.waitUntil(log(env, 3, 'schedule', {
    event: 'schedule.get',
    scheduleId,
    tenantId: auth.tenantId,
    keyHashPrefix: auth.keyHashPrefix,
    authMethod: auth.authMethod,
    responseStatus: 200,
  }) ?? Promise.resolve());

  const watch = await getWatch(env.DB, auth.tenantId, 'schedule', scheduleId);
  return jsonResponse(publicSchedule(record, watch, await emailBlocked(env.DB, auth.tenantId)));
}

// ---------------------------------------------------------------------------
// Schedule update checks, shared by PATCH /v1/schedules/:id and the MCP
// update_schedule tool
// ---------------------------------------------------------------------------

/**
 * Validate a schedule update body. Either url or urls replaces the schedule's
 * URLs: url makes it a single-URL schedule, urls a watch list whose first entry
 * becomes url.
 *
 * @param {unknown} body
 * @param {object} env
 * @returns {Promise<{ ok: true, fields: { name?: string, url?: string, urls?: string[], cron?: string, paused?: boolean, qualifiedTimestamp?: boolean|null, crawl?: object|null, caseId?: unknown, changeNotifications?: object|null } } | { ok: false, status: number, detail: string }>}
 */
export async function validateScheduleUpdate(body, env) {
  const fail = (status, detail) => ({ ok: false, status, detail });
  const unknownFields = unknownFieldsDetail(body, ALLOWED_UPDATE_FIELDS);
  if (unknownFields) return fail(400, unknownFields);
  if (Object.keys(body).length === 0) {
    return fail(400, `Provide at least one field to change: ${ALLOWED_UPDATE_FIELDS.join(', ')}`);
  }
  return validateScheduleFields(body, env);
}

// The fields a schedule body has, checked. Those it leaves out are left out here too.
async function validateScheduleFields(body, env, { lookup = true } = {}) {
  const fail = (status, detail) => ({ ok: false, status, detail });
  const fields = {};

  if (has(body, 'name')) {
    if (typeof body.name !== 'string' || !NAME_RE.test(body.name)) {
      return fail(400, "Field 'name' must be 1-128 characters using letters, digits, spaces, and _ . : -");
    }
    fields.name = body.name;
  }

  const urlCheck = await validateScheduleUrls(body, { lookup });
  if (!urlCheck.ok) return urlCheck;
  if (urlCheck.given) {
    fields.url = urlCheck.url;
    fields.urls = urlCheck.urls;
  }

  if (has(body, 'cron')) {
    if (typeof body.cron !== 'string') {
      return fail(400, "Field 'cron' must be a string");
    }
    const cronCheck = validateCron(body.cron);
    if (!cronCheck.ok) {
      return fail(400, cronCheck.detail);
    }
    fields.cron = cronCheck.cron;
  }

  if (has(body, 'paused')) {
    if (typeof body.paused !== 'boolean') {
      return fail(400, "Field 'paused' must be true or false");
    }
    fields.paused = body.paused;
  }

  if (has(body, 'qualifiedTimestamp')) {
    const qualifiedCheck = parseQualifiedTimestamp(body.qualifiedTimestamp, env);
    if (!qualifiedCheck.ok) return qualifiedCheck;
    fields.qualifiedTimestamp = qualifiedCheck.value;
  }

  const crawlCheck = parseScheduleCrawl(body.crawl);
  if (!crawlCheck.ok) return crawlCheck;
  if (crawlCheck.value !== undefined) fields.crawl = crawlCheck.value;

  const changeCheck = parseChangeNotifications(body.changeNotifications);
  if (!changeCheck.ok) return changeCheck;
  if (changeCheck.value !== undefined) fields.changeNotifications = changeCheck.value;

  // Its case is the caller's to check (checkCaptureCase), who knows the account
  if (body.caseId !== undefined) fields.caseId = body.caseId;

  return { ok: true, fields };
}

/**
 * Sets or removes the change notifications of a schedule.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {string} scheduleId
 * @param {object|null|undefined} value  From validateScheduleUpdate; undefined leaves them as they are
 * @returns {Promise<{ ok: true, watch: object|null } | { ok: false, status: number, detail: string }>}
 */
export async function updateChangeNotifications(db, tenantId, scheduleId, value) {
  if (value === undefined) return { ok: true, watch: await getWatch(db, tenantId, 'schedule', scheduleId) };
  if (value === null) {
    await deleteWatch(db, tenantId, 'schedule', scheduleId);
    return { ok: true, watch: null };
  }
  const watch = await saveWatch(db, tenantId, 'schedule', scheduleId, value);
  return watch ? { ok: true, watch } : { ok: false, status: 409, detail: WATCHES_FULL };
}

/**
 * Add the next run time when the update needs one: a changed cron, or
 * resuming a paused schedule. Resuming never fires missed runs at once.
 *
 * @param {object} fields    From validateScheduleUpdate
 * @param {object} existing  The current schedule record
 * @returns {object}         fields, plus nextRunAt when it changes
 */
export function withNextRun(fields, existing) {
  const cronChanged = fields.cron !== undefined && fields.cron !== existing.cron;
  const resuming = existing.paused && fields.paused === false;
  if (!cronChanged && !resuming) return fields;
  return { ...fields, nextRunAt: nextRun(fields.cron ?? existing.cron) };
}

/**
 * checkScheduleCrawl() for an update. A new name must not fail because the account no
 * longer owns a site, so only a change of the crawl or of its start is checked.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {object} existing  The current schedule record
 * @param {object} fields    From validateScheduleUpdate
 */
export async function checkCrawlUpdate(db, tenantId, existing, fields) {
  if (fields.crawl === undefined && !fields.urls) return { ok: true };
  const { crawl, urls } = { ...existing, ...fields };
  return checkScheduleCrawl(db, tenantId, crawl, urls);
}

/**
 * The estimate of a schedule after an update.
 *
 * @param {D1Database} db
 * @param {string} tenantId
 * @param {object} existing  The current schedule record
 * @param {object} [fields]  From validateScheduleUpdate; none for the schedule as it is
 */
export function estimateUpdate(db, tenantId, existing, fields = {}) {
  const { cron, paused, qualifiedTimestamp, crawl } = { ...existing, ...fields };
  return estimateSchedule(db, tenantId, {
    cron, paused, qualifiedTimestamp, crawl, urlCount: fields.urls?.length ?? existing.urlCount, scheduleId: existing.id,
  });
}

// ---------------------------------------------------------------------------
// PATCH /v1/schedules/:scheduleId -- edit or pause a schedule
// ---------------------------------------------------------------------------

/**
 * Change any of name, url, urls, cron, paused, qualifiedTimestamp, crawl, caseId and changeNotifications. A new cron, or resuming a paused
 * schedule, sets the next run to the next cron time from now, so resuming
 * never fires a backlog of missed runs at once. Pausing keeps next_run_at;
 * the scheduler skips paused schedules.
 *
 * @param {Request} request
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {RegExpMatchArray} match  match[1] = scheduleId (validated by route regex)
 */
export async function handleUpdateSchedule(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, { requiredScope: 'capture' });
  if (!auth.ok) return auth.response;

  const scheduleId = match[1];

  const { body, response } = await readScheduleBody(request);
  if (response) return response;
  const check = await validateScheduleUpdate(body, env);
  if (!check.ok) return problemResponse(check.status, check.detail);
  const fields = check.fields;

  const existing = await getSchedule(env.DB, scheduleId, auth.tenantId);
  if (!existing) {
    return problemResponse(404, `Schedule '${scheduleId}' not found.`);
  }

  const crawlCheck = await checkCrawlUpdate(env.DB, auth.tenantId, existing, fields);
  if (!crawlCheck.ok) return problemResponse(crawlCheck.status, crawlCheck.detail);
  const caseCheck = await checkCaptureCase(env, auth.tenantId, fields.caseId);
  if (!caseCheck.ok) return caseRefusalResponse(caseCheck);

  const estimate = await estimateUpdate(env.DB, auth.tenantId, existing, fields);
  // Without a limit there is nothing to compare with
  const before = estimate.monthlyLimit === null ? null : await estimateUpdate(env.DB, auth.tenantId, existing);
  const tooDear = monthlyLimitRefusal(estimate, before);
  if (tooDear) return problemResponse(409, tooDear, {}, { limitType: 'monthly_limit', estimate });
  const change = await updateChangeNotifications(env.DB, auth.tenantId, scheduleId, fields.changeNotifications);
  if (!change.ok) return problemResponse(change.status, change.detail);
  const record = await updateSchedule(env.DB, scheduleId, auth.tenantId, withNextRun(fields, existing));
  if (!record) {
    // Deleted between the read and the write
    return problemResponse(404, `Schedule '${scheduleId}' not found.`);
  }

  ctx.waitUntil(log(env, 3, 'schedule', {
    event: 'schedule.updated',
    scheduleId,
    tenantId: auth.tenantId,
    // Not `changed`: the compare events log that name as true or false, and a
    // field with two types is dropped by the log store.
    fields: Object.keys(fields),
    paused: record.paused,
    keyHashPrefix: auth.keyHashPrefix,
    authMethod: auth.authMethod,
    responseStatus: 200,
  }) ?? Promise.resolve());

  return jsonResponse({ ...publicSchedule(record, change.watch, await emailBlocked(env.DB, auth.tenantId)), estimate });
}

// ---------------------------------------------------------------------------
// DELETE /v1/schedules/:scheduleId -- delete a schedule
// ---------------------------------------------------------------------------

/**
 * @param {Request} request
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {RegExpMatchArray} match  match[1] = scheduleId (validated by route regex)
 */
export async function handleDeleteSchedule(request, env, ctx, match) {
  const auth = await verifyAuth(request, env, { requiredScope: 'capture' });
  if (!auth.ok) return auth.response;

  const scheduleId = match[1];

  const result = await deleteSchedule(env.DB, scheduleId, auth.tenantId);

  if (!result) {
    // Same 404 for nonexistent AND another tenant's schedule -- no information disclosure
    ctx.waitUntil(log(env, 3, 'schedule', {
      event: 'schedule.deleted',
      scheduleId,
      tenantId: auth.tenantId,
      found: false,
      keyHashPrefix: auth.keyHashPrefix,
      authMethod: auth.authMethod,
      responseStatus: 404,
    }) ?? Promise.resolve());
    return problemResponse(404, `Schedule '${scheduleId}' not found.`);
  }

  ctx.waitUntil(log(env, 3, 'schedule', {
    event: 'schedule.deleted',
    scheduleId,
    tenantId: auth.tenantId,
    found: true,
    keyHashPrefix: auth.keyHashPrefix,
    authMethod: auth.authMethod,
    responseStatus: 200,
  }) ?? Promise.resolve());

  return jsonResponse({ id: scheduleId, deleted: true });
}
