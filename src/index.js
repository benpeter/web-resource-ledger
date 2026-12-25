import { problemResponse, jsonResponse, batchItemSuccess, batchItemError } from './responses.js';
import { verifyApiKey, verifyAdminKey, hashApiKey } from './auth.js';
import { validateUrl, UNRESOLVED_HOST } from './url-validation.js';
import {
  parseHost, handleListSites, handleGetSite, handleListSitePages, handleSiteHistory, handleSiteChanges, handlePutSite, handleDeleteSite,
  handleCreateSiteHook, handleDeleteSiteHook, handleSiteCheck, handleSiteSitemap, handleSiteHook, handleSiteHookMethodNotAllowed,
  handleCreateSiteOwnership, handleCheckSiteOwnership, handleDeleteSiteOwnership, readBodyCapped,
} from './sites.js';
import { runDueSiteChecks, runSiteRunReports } from './site-check.js';
import { runDueOwnershipRechecks } from './ownership.js';
import { compareNext, detectChange, pageText, storedText, backfillTextHashes } from './change-detection.js';
import { reportChange } from './change-notifications.js';
import { handleListWatches, handlePutWatch, handleDeleteWatch } from './change-watches.js';
import { createCapture, getCapture, getDeletedCapture, failCapture, failCaptureAfterRetries, recordAttemptError, listCaptures, listArchivedSigningKeys, TENANT_ID_RE, SCHEDULE_ID_RE, getTenantConfig, setTenantConfig, incrementUsage, setCaptureThreatCheck, checkNotificationSent } from './db.js';
import { diffHtml, diffHeaders, diffScreenshot, computeChangeSummary, diffText } from './diff.js';
import { checkUrl, checkUrls } from './threat-check.js';
import { parseViewport, moreScreenshots } from './viewport.js';
import { parseReuseWithin, reuseCapture } from './reuse.js';
import { waczFileHash } from './wacz.js';
import { parseQualifiedTimestamp } from './qualified-timestamp.js';
import {
  addWatchedCapture, checkCaptureCase, caseRefusalResponse, handleCreateCase, handleListCases, handleGetCase, handleUpdateCase, handleDeleteCase,
  handleAddCaseCaptures, handleUpdateCaseCapture, handleRemoveCaseCapture,
  handleAddCaseRecords, handleUpdateCaseRecord, handleRemoveCaseRecord,
  handleCaseReport, handleCaseExport, handleShareCase, handleUnshareCase,
} from './cases.js';
import { noRecordResponse, sharedCaseResponse } from './shared-case.js';
import { createFileRecord, handleListFileRecords, handleGetFileRecord, handleGetFileRecordBundle, handleDeleteFileRecord } from './records.js';
import { rateLimitCounter } from './kv.js';
import { checkCaptureRateLimit } from './capture-rate-limit.js';
import { performCapture, categorizeError, CAPTURE_MAX_ATTEMPTS } from './capture.js';
import { performVerification } from './verify.js';
import { getSigningKeys, publishedKeys } from './signing.js';
import { htmlVerifyResponse } from './verify-page.js';
import { MAX_QUOTE, findQuote, isEmptyQuote } from './quote.js';
import { backfillSearch, searchError, snippets } from './search.js';
import { FAVICON_SVG } from './favicon.js';
import { log } from './log.js';
import { runRetentionJobs, purgeExpiredSignIns, purgeExpiredCaptures, deleteOwnCapture } from './retention.js';
import { deletedCaptureResponse } from './deleted-capture.js';
import { failStaleCaptures } from './stale-captures.js';
import { reportFailedCapture } from './capture-failure.js';
import { advanceCrawls } from './crawls.js';
import { sendChangeEmails } from './change-emails.js';
import { readLinks } from './crawl-discovery.js';
import { handleCreateCrawl, handleEstimateCrawl, handleListCrawls, handleGetCrawl, handleListCrawlPages, handleCancelCrawl } from './crawl-routes.js';
import { crawlListResponse, crawlVerifyResponse } from './crawl-public.js';
import { readSitemap } from './sitemap.js';
import { checkLinks, parseLinkCheckRequest, newRunId, saveBatch, batchExists, readRun, countByStatus } from './link-check.js';
import { htmlLinkCheckPage } from './link-check-page.js';
import { siteNote } from './site-note.js';
import { captureWarnings } from './capture-warnings.js';
import { trackEvent } from './pirsch.js';
import { RATE_LIMITS } from './rate-limits.js';
import { checkQuota, FREE_CAPTURE_LIMIT, limitReachedEmailData, batchRefusedEmailData, approachingStorageEmailData, accountRefusalDetail, quotaLimitDetail } from './quotas.js';
import { computeCip } from './ip-hash.js';
import { handleAdminCreateKey, handleAdminListKeys, handleAdminRevokeKey, handleAdminGetUsage, handleAdminCachePurge, handleAdminRequestDeletion, handleAdminCancelDeletion, handleAdminPurgeTenant, handleAdminPurgeTenantCaptures, handleAdminReleaseQuarantine, purgeDeletedCapture } from './admin.js';
import { handleAdminListTenants, handleAdminGetTenant, handleAdminGetOverview } from './admin-dashboard.js';
import { handleMcp } from './mcp.js';
import { buildCacheKey, buildSimpleCacheKey, getCache, wantsHtml } from './cache.js';
import { htmlDashboard } from './ui/ui-shell.js';
import { htmlAdminDashboard } from './admin/admin-shell.js';
import { handleCreateWebhook, handleListWebhooks, handleDeleteWebhook, handlePingWebhook, handleUpdateWebhook, handleRedeliverWebhook } from './webhooks.js';
import { handleCreateSchedule, handleEstimateSchedule, handleListSchedules, handleGetSchedule, handleUpdateSchedule, handleDeleteSchedule } from './schedules.js';
import { handleWebhookMessage, handleWebhookDlqMessage, dispatchWebhooks } from './webhook-dispatch.js';
import { handleEmailMessage, handleEmailDlqMessage, dispatchNotification } from './email-dispatch.js';
import { handleAuthLogin, handleAuthCallback, handleAuthLogout, handleAuthSession, handleFirstKey, handleFirstKeyAck } from './oauth.js';
import { handleEmailLoginRequest, handleEmailLoginPage, handleEmailLoginConfirm } from './email-login.js';
import { handleAccountListKeys, handleAccountCreateKey, handleAccountRevokeKey, handleAccountAcceptTos, handleAccountGetUsage, handleGetSettings, handleUpdateSettings } from './account.js';
import { handleExportPlan, handleExportList, handleExportBundles } from './account-export.js';
import { handleRequestDeletion, handleKeepAccount, purgeDueAccounts } from './account-deletion.js';
import { handleGetNotificationPreferences, handleUpdateNotificationPreferences, handleResendVerification, handleWeeklyDigest } from './notifications.js';
import { handleGetUnsubscribe, handlePostUnsubscribe } from './unsubscribe.js';
import { handleGetVerifyEmail, handlePostVerifyEmail } from './email-verify.js';
import { handleBillingCheckout, handleBillingPortal, handleStripeWebhook } from './billing.js';
import { handleResendWebhook } from './resend-webhook.js';
import { verifySession, readSignedSessionId } from './session.js';
import { handleScheduledTick } from './scheduler.js';
import { reportPendingMeterEvents } from './meter-reporter.js';
import { CERTIFICATE_FORMS, generateCertificate } from './certificate.js';
import { trackCaptureEvent } from './analytics.js';
import { MINUTE_CRON, WEEKLY_CRON } from './crons.js';
import { sendOperatorReport } from './operator-report.js';

// tva

/**
 * Dual auth: try session cookie first, then API key.
 * Allows OAuth-authenticated users to use capture endpoints via the Web UI.
 */
async function verifyAuth(request, env, options) {
  // Try session cookie first (Web UI users)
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
  // Fall back to API key
  return verifyApiKey(request, env, options);
}

// Routes: [method, pattern, handler]
// Order matters: most specific pattern first.
// Add new routes as one-line tuples.
const routes = [
  ['GET',    /^\/favicon\.ico$/, handleFavicon],
  ['GET',    /^\/health$/, handleHealth],
  // UI dashboard -- same-origin only; no CORS needed (browser-only, uses credentials via sessionStorage)
  ['GET',    /^\/ui$/, handleDashboard],
  // Admin dashboard -- HTML shell served unauthenticated; auth happens client-side before API calls
  ['GET',    /^\/admin$/, handleAdminDashboard],
  ['POST',   /^\/v1\/captures\/batch$/, handleBatchCapture],
  ['POST',   /^\/v1\/sitemap$/, handleReadSitemap],
  // Free Link Rot Checker (phase 0211): keyless, per-IP limited; the landing
  // Worker forwards webresourceledger.com/tools/ here
  ['GET',    /^\/tools\/link-rot-checker$/, handleLinkCheckPage],
  ['POST',   /^\/tools\/link-check$/, handleLinkCheck],
  ['GET',    /^\/tools\/link-check\/([a-f0-9]{16})$/, handleLinkCheckRun],
  ['POST',   /^\/v1\/captures$/, handleCreateCapture],
  ['GET',    /^\/v1\/captures$/, handleListCaptures],
  ['GET',    /^\/v1\/captures\/(cap_[a-f0-9]{32})\/status$/, handleCaptureStatus],
  ['GET',    /^\/v1\/captures\/(cap_[a-f0-9]{32})$/, handleGetCapture],
  ['DELETE', /^\/v1\/captures\/(cap_[a-f0-9]{32})$/, handleDeleteCapture],
  ['GET',    /^\/v1\/captures\/(cap_[a-f0-9]{32})\/artifacts\/(screenshot-before|screenshot-uncovered|screenshot-2|screenshot-3|screenshot-4|screenshot-5|screenshot|html|text|headers|wacz|resource)$/, handleGetCaptureArtifact],
  ['GET',    /^\/v1\/captures\/(cap_[a-f0-9]{32})\/certificate$/, handleGetCertificate],
  ['GET',    /^\/v1\/captures\/(cap_[a-f0-9]{32})\/diff\/(cap_[a-f0-9]{32})$/, handleDiffCaptures],
  ['GET',    /^\/v1\/verify\/(cap_[a-f0-9]{32})$/, handleVerifyCapture],
  ['GET',    /^\/v1\/verify\/(crl_[a-f0-9]{32})$/, handleVerifyCrawl],
  // Any other address under it, so a cut off link gets a page that says so
  ['GET',    /^\/v1\/verify(\/|$)/, handleWrongVerifyLink],
  ['GET',    /^\/\.well-known\/signing-key$/, handleGetSigningKey],
  ['GET',    /^\/\.well-known\/signing-keys$/, handleGetSigningKeys],
  ['GET',    /^\/\.well-known\/security\.txt$/, handleSecurityTxt],
  ['POST',   /^\/v1\/admin\/keys$/, handleAdminCreateKey],
  ['GET',    /^\/v1\/admin\/keys$/, handleAdminListKeys],
  ['DELETE', /^\/v1\/admin\/keys\/([a-f0-9]{64})$/, handleAdminRevokeKey],
  ['GET',    /^\/v1\/admin\/usage$/, handleAdminGetUsage],
  ['POST',   /^\/v1\/admin\/cache\/purge$/, handleAdminCachePurge],
  ['GET',    /^\/v1\/admin\/tenants\/([a-z0-9_-]{1,64})\/config$/, handleGetTenantConfig],
  ['PUT',    /^\/v1\/admin\/tenants\/([a-z0-9_-]{1,64})\/config$/, handlePutTenantConfig],
  // Dashboard routes. List-tenants and overview use exact-match ($); tenant detail
  // pattern is less specific but placed after the /config routes above so /config
  // matches first when that path is requested.
  ['GET',    /^\/v1\/admin\/tenants$/, handleAdminListTenants],
  ['GET',    /^\/v1\/admin\/tenants\/([a-z0-9_-]{1,64})$/, handleAdminGetTenant],
  // Account deletion (phase 0152)
  ['DELETE', /^\/v1\/admin\/tenants\/([a-z0-9_-]{1,64})$/, handleAdminPurgeTenant],
  ['POST',   /^\/v1\/admin\/tenants\/([a-z0-9_-]{1,64})\/deletion$/, handleAdminRequestDeletion],
  ['DELETE', /^\/v1\/admin\/tenants\/([a-z0-9_-]{1,64})\/deletion$/, handleAdminCancelDeletion],
  // A tenant's captures without the account (phase 0196)
  ['DELETE', /^\/v1\/admin\/tenants\/([a-z0-9_-]{1,64})\/captures$/, handleAdminPurgeTenantCaptures],
  // Release a Web Risk quarantine (backlog #65)
  ['DELETE', /^\/v1\/admin\/captures\/(cap_[a-f0-9]{32})\/quarantine$/, handleAdminReleaseQuarantine],
  ['GET',    /^\/v1\/admin\/overview$/, handleAdminGetOverview],
  ['POST',   /^\/v1\/webhooks$/, handleCreateWebhook],
  ['GET',    /^\/v1\/webhooks$/, handleListWebhooks],
  ['DELETE', /^\/v1\/webhooks\/(whk_[a-f0-9]{32})$/, handleDeleteWebhook],
  ['POST',   /^\/v1\/webhooks\/(whk_[a-f0-9]{32})\/ping$/, handlePingWebhook],
  ['PATCH',  /^\/v1\/webhooks\/(whk_[a-f0-9]{32})$/, handleUpdateWebhook],
  ['POST',   /^\/v1\/webhooks\/(whk_[a-f0-9]{32})\/redeliver$/, handleRedeliverWebhook],
  // Sites (phase 0222): an account's captures of one host
  ['GET',    /^\/v1\/sites$/, handleListSites],
  ['GET',    /^\/v1\/sites\/([^/]{1,260})$/, handleGetSite],
  ['GET',    /^\/v1\/sites\/([^/]{1,260})\/pages$/, handleListSitePages],
  ['GET',    /^\/v1\/sites\/([^/]{1,260})\/history$/, handleSiteHistory],
  ['GET',    /^\/v1\/sites\/([^/]{1,260})\/changes$/, handleSiteChanges],
  // Site settings, publish hook and checks (phase 0224)
  ['PUT',    /^\/v1\/sites\/([^/]{1,260})$/, handlePutSite],
  ['DELETE', /^\/v1\/sites\/([^/]{1,260})$/, handleDeleteSite],
  ['POST',   /^\/v1\/sites\/([^/]{1,260})\/hook$/, handleCreateSiteHook],
  ['DELETE', /^\/v1\/sites\/([^/]{1,260})\/hook$/, handleDeleteSiteHook],
  ['POST',   /^\/v1\/sites\/([^/]{1,260})\/check$/, handleSiteCheck],
  ['POST',   /^\/v1\/sites\/([^/]{1,260})\/sitemap$/, handleSiteSitemap],
  ['POST',   /^\/v1\/sites\/([^/]{1,260})\/ownership$/, handleCreateSiteOwnership],
  ['DELETE', /^\/v1\/sites\/([^/]{1,260})\/ownership$/, handleDeleteSiteOwnership],
  ['POST',   /^\/v1\/sites\/([^/]{1,260})\/ownership\/check$/, handleCheckSiteOwnership],
  ['POST',   /^\/v1\/hooks\/site\/(wrlh_[A-Za-z0-9_-]{43})$/, handleSiteHook],
  ['GET',    /^\/v1\/hooks\/site\/(wrlh_[A-Za-z0-9_-]{43})$/, handleSiteHookMethodNotAllowed],
  // Cases (phase 0299): named groups of captures with notes
  ['POST',   /^\/v1\/cases$/, handleCreateCase],
  ['GET',    /^\/v1\/cases$/, handleListCases],
  ['GET',    /^\/v1\/cases\/(case_[a-f0-9]{32})$/, handleGetCase],
  ['PATCH',  /^\/v1\/cases\/(case_[a-f0-9]{32})$/, handleUpdateCase],
  ['DELETE', /^\/v1\/cases\/(case_[a-f0-9]{32})$/, handleDeleteCase],
  ['POST',   /^\/v1\/cases\/(case_[a-f0-9]{32})\/captures$/, handleAddCaseCaptures],
  ['PATCH',  /^\/v1\/cases\/(case_[a-f0-9]{32})\/captures\/(cap_[a-f0-9]{32})$/, handleUpdateCaseCapture],
  ['DELETE', /^\/v1\/cases\/(case_[a-f0-9]{32})\/captures\/(cap_[a-f0-9]{32})$/, handleRemoveCaseCapture],
  // The account's own files in a case (phase 0333)
  ['POST',   /^\/v1\/cases\/(case_[a-f0-9]{32})\/records$/, handleAddCaseRecords],
  ['PATCH',  /^\/v1\/cases\/(case_[a-f0-9]{32})\/records\/(rec_[a-f0-9]{32})$/, handleUpdateCaseRecord],
  ['DELETE', /^\/v1\/cases\/(case_[a-f0-9]{32})\/records\/(rec_[a-f0-9]{32})$/, handleRemoveCaseRecord],
  ['POST',   /^\/v1\/cases\/(case_[a-f0-9]{32})\/report$/, handleCaseReport],
  ['GET',    /^\/v1\/cases\/(case_[a-f0-9]{32})\/export$/, handleCaseExport],
  ['PUT',    /^\/v1\/cases\/(case_[a-f0-9]{32})\/share$/, handleShareCase],
  ['DELETE', /^\/v1\/cases\/(case_[a-f0-9]{32})\/share$/, handleUnshareCase],
  // Any address under it, so a cut off link gets a page that says so
  ['GET',    /^\/v1\/shared-cases\/([^/]+)$/, handleSharedCase],
  // File records (phase 0296): hashes of files the account has. No public route.
  ['POST',   /^\/v1\/records$/, handleCreateFileRecord],
  ['GET',    /^\/v1\/records$/, handleListFileRecords],
  ['GET',    /^\/v1\/records\/(rec_[a-f0-9]{32})$/, handleGetFileRecord],
  ['GET',    /^\/v1\/records\/(rec_[a-f0-9]{32})\/bundle$/, handleGetFileRecordBundle],
  ['DELETE', /^\/v1\/records\/(rec_[a-f0-9]{32})$/, handleDeleteFileRecord],
  // Schedule routes
  ['POST',   /^\/v1\/schedules$/, handleCreateSchedule],
  ['GET',    /^\/v1\/schedules$/, handleListSchedules],
  ['POST',   /^\/v1\/schedules\/estimate$/, handleEstimateSchedule],
  ['GET',    /^\/v1\/schedules\/(sch_[a-f0-9]{32})$/, handleGetSchedule],
  ['PATCH',  /^\/v1\/schedules\/(sch_[a-f0-9]{32})$/, handleUpdateSchedule],
  ['DELETE', /^\/v1\/schedules\/(sch_[a-f0-9]{32})$/, handleDeleteSchedule],
  // Change notifications (phase 0310): the target is a schedule ID, a host or a URL-encoded page address
  ['GET',    /^\/v1\/change-notifications$/, handleListWatches],
  ['PUT',    /^\/v1\/change-notifications\/(schedule|site|page)\/(.+)$/, handlePutWatch],
  ['DELETE', /^\/v1\/change-notifications\/(schedule|site|page)\/(.+)$/, handleDeleteWatch],
  ['POST',   /^\/v1\/crawls$/, handleCreateCrawl],
  ['GET',    /^\/v1\/crawls$/, handleListCrawls],
  ['POST',   /^\/v1\/crawls\/estimate$/, handleEstimateCrawl],
  ['GET',    /^\/v1\/crawls\/(crl_[a-f0-9]{32})$/, handleGetCrawl],
  ['GET',    /^\/v1\/crawls\/(crl_[a-f0-9]{32})\/pages$/, handleListCrawlPages],
  ['GET',    /^\/v1\/crawls\/(crl_[a-f0-9]{32})\/manifest$/, handleGetCrawlManifest],
  ['POST',   /^\/v1\/crawls\/(crl_[a-f0-9]{32})\/cancel$/, handleCancelCrawl],
  // OAuth / session routes
  ['GET',    /^\/auth\/login$/, handleAuthLogin],
  ['GET',    /^\/auth\/callback$/, handleAuthCallback],
  ['POST',   /^\/auth\/logout$/, handleAuthLogout],
  ['GET',    /^\/auth\/session$/, handleAuthSession],
  ['POST',   /^\/auth\/email$/, handleEmailLoginRequest],
  ['GET',    /^\/auth\/email\/verify$/, handleEmailLoginPage],
  ['POST',   /^\/auth\/email\/verify$/, handleEmailLoginConfirm],
  // Account self-serve routes (session-gated in fetch handler)
  ['GET',    /^\/v1\/account\/first-key$/, handleFirstKey],
  ['POST',   /^\/v1\/account\/first-key\/ack$/, handleFirstKeyAck],
  ['GET',    /^\/v1\/account\/keys$/, handleAccountListKeys],
  ['POST',   /^\/v1\/account\/keys$/, handleAccountCreateKey],
  ['DELETE', /^\/v1\/account\/keys\/([a-f0-9]{64})$/, handleAccountRevokeKey],
  ['POST',   /^\/v1\/account\/tos$/, handleAccountAcceptTos],
  ['GET',    /^\/v1\/account\/usage$/, handleAccountGetUsage],
  ['GET',    /^\/v1\/account\/settings$/, handleGetSettings],
  ['PATCH',  /^\/v1\/account\/settings$/, handleUpdateSettings],
  // Leaving WRL (phase 0356)
  ['GET',    /^\/v1\/account\/export$/, handleExportPlan],
  ['GET',    /^\/v1\/account\/export\/list\.(csv|json)$/, handleExportList],
  ['GET',    /^\/v1\/account\/export\/bundles$/, handleExportBundles],
  ['POST',   /^\/v1\/account\/deletion$/, handleRequestDeletion],
  ['DELETE', /^\/v1\/account\/deletion$/, handleKeepAccount],
  ['GET',    /^\/v1\/account\/notifications$/, handleGetNotificationPreferences],
  ['PUT',    /^\/v1\/account\/notifications$/, handleUpdateNotificationPreferences],
  ['POST',   /^\/v1\/account\/notifications\/resend-verification$/, handleResendVerification],
  // Unauthenticated notification action routes (rate-limited via AUTH_RATE_LIMITER in fetch handler)
  ['GET',    /^\/v1\/notifications\/unsubscribe$/, handleGetUnsubscribe],
  ['POST',   /^\/v1\/notifications\/unsubscribe$/, handlePostUnsubscribe],
  ['GET',    /^\/v1\/notifications\/verify-email$/, handleGetVerifyEmail],
  ['POST',   /^\/v1\/notifications\/verify-email$/, handlePostVerifyEmail],
  // Billing routes (session-gated in fetch handler via /v1/account/ prefix check)
  ['POST',   /^\/v1\/billing\/checkout$/, handleBillingCheckout],
  ['POST',   /^\/v1\/billing\/portal$/, handleBillingPortal],
  // Stripe webhook (public -- signature-verified internally)
  ['POST',   /^\/v1\/stripe\/webhook$/, handleStripeWebhook],
  // Resend bounces and complaints (public -- Svix signature verified internally)
  ['POST',   /^\/v1\/resend\/webhook$/, handleResendWebhook],
];

// HEAD runs as GET without the body (RFC 9110, section 9.3.2) on the pages and
// files people link to and monitor: link checkers and uptime monitors send HEAD,
// and a 404 marks a verification link as dead. GET routes with side effects,
// such as the one-time first key and the emailed links, are not listed.
const HEAD_PATHS = [
  /^\/health$/,
  /^\/favicon\.ico$/,
  /^\/ui$/,
  /^\/tools\/link-rot-checker$/,
  /^\/v1\/verify\/(cap|crl)_[a-f0-9]{32}$/,
  /^\/v1\/crawls\/crl_[a-f0-9]{32}\/manifest$/,
  /^\/v1\/shared-cases\/[^/]+$/,
  /^\/v1\/captures\/cap_[a-f0-9]{32}(\/status|\/certificate|\/artifacts\/(screenshot-before|screenshot-uncovered|screenshot-2|screenshot-3|screenshot-4|screenshot-5|screenshot|html|text|headers|wacz|resource))?$/,
  /^\/\.well-known\/signing-keys?$/,
  /^\/\.well-known\/security\.txt$/,
];

function getAllowedOrigin(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  const allowed = env.CORS_ORIGINS
    ? env.CORS_ORIGINS.split(',').map(s => s.trim()).filter(Boolean)
    : [];
  if (allowed.includes(origin)) return origin;
  return null;
}

function getRateLimitGroup(method, pathname) {
  if (pathname.startsWith('/v1/admin/')) return 'admin';
  if (method === 'GET' && pathname === '/v1/captures') return 'list';
  if (pathname === '/v1/captures' || pathname === '/v1/captures/batch') return 'capture';
  if (pathname === '/v1/schedules/estimate') return 'estimate';
  if (pathname.startsWith('/v1/schedules')) return 'capture';
  if (pathname === '/v1/records' || pathname.startsWith('/v1/records/')) return 'capture';
  if (/^\/v1\/crawls\/[^/]+\/manifest$/.test(pathname)) return 'verify';
  if (pathname.startsWith('/v1/crawls')) return 'capture';
  if (pathname.startsWith('/v1/verify/') || pathname.startsWith('/v1/shared-cases/') || pathname.startsWith('/.well-known/signing-key')) return 'verify';
  // Account and billing routes share AUTH_RATE_LIMITER with sign-in
  if (pathname.startsWith('/v1/account/') || pathname.startsWith('/v1/billing/')) return 'auth';
  if (pathname.startsWith('/auth/')) return 'auth';
  if (pathname.startsWith('/v1/notifications/unsubscribe')) return 'auth';
  if (pathname.startsWith('/v1/notifications/verify-email')) return 'auth';
  return null;
}

/**
 * The rate limit of the sign-in, account, billing and emailed-link routes.
 *
 * AUTH_RATE_LIMITER is for sign-in attempts, mail and changes: 10 a minute per
 * IP address, so an office shares them. A signed-in browser reads its own
 * session and account with every page of the dashboard. These requests, and
 * signing out, are counted per session instead (phase 0319). Only a cookie with
 * WRL's signature counts as one: it can't be made up, and a new one needs a
 * sign-in, which AUTH_RATE_LIMITER limits.
 *
 * @returns {Promise<{ allowed: boolean, group: 'auth'|'session' }>}
 */
async function checkAuthRateLimit(request, env, pathname) {
  const isOwnSession = !request.headers.has('Authorization') && (request.method === 'GET'
    ? pathname === '/auth/session' || pathname.startsWith('/v1/account/')
    : request.method === 'POST' && pathname === '/auth/logout');
  const signed = isOwnSession ? await readSignedSessionId(request, env) : { ok: false };
  const group = signed.ok ? 'session' : 'auth';
  const limiter = signed.ok ? env.VERIFY_RATE_LIMITER : env.AUTH_RATE_LIMITER;
  if (!limiter) return { allowed: true, group };
  const key = signed.ok ? `session:${await hashApiKey(signed.sessionId)}` : request.headers.get('CF-Connecting-IP') || 'unknown';
  const { success } = await limiter.limit({ key });
  return { allowed: success, group };
}

// ---------------------------------------------------------------------------
// Queue consumer helpers
// ---------------------------------------------------------------------------

async function handleCaptureMessage(msg, env, ctx) {
  const { url, ip, captureId, tenantId, cip, enqueuedAt, scheduleId, crawlId, qualifiedTimestamps, viewport } = msg.body ?? {};

  // Defense-in-depth: validate message structure before trusting it
  const valid =
    typeof tenantId === 'string' && TENANT_ID_RE.test(tenantId) &&
    typeof captureId === 'string' && /^cap_[a-f0-9]{32}$/.test(captureId) &&
    typeof url === 'string' && url.length > 0;

  if (!valid) {
    ctx.waitUntil(log(env, 5, 'capture', {
      event: 'capture.invalid_message',
      captureId: captureId ?? null,
      tenantId: tenantId ?? null,
      reason: 'invalid_message_structure',
    }) ?? Promise.resolve());
    msg.ack();
    return;
  }

  // Idempotency guard: skip if already terminal
  const existing = await getCapture(env.DB, captureId);
  if (existing && (existing.status === 'complete' || existing.status === 'failed' || existing.status === 'quarantined')) {
    msg.ack();
    return;
  }

  // SSRF check on the URL from the queue message
  const urlCheck = await validateUrl(url);
  if (!urlCheck.ok) {
    ctx.waitUntil(log(env, 5, 'capture', {
      event: 'capture.invalid_message',
      captureId,
      tenantId,
      reason: 'url_validation_failed',
      detail: urlCheck.detail,
    }) ?? Promise.resolve());
    // The capture has to end: a pending one holds a slot for runs and counts
    // toward the quota (phase 0287). A failed lookup may pass, so it is retried
    // and ends in the dead-letter queue; a refused address stays refused.
    if (urlCheck.detail === UNRESOLVED_HOST) {
      await recordAttemptError(env.DB, captureId, urlCheck.detail);
      msg.retry({ delaySeconds: Math.min(10 * Math.pow(2, msg.attempts - 1), 300) });
      return;
    }
    await failCapture(env.DB, captureId, urlCheck.detail);
    msg.ack();
    ctx.waitUntil(trackCaptureEvent(env, 'Capture Failed', msg.body) ?? Promise.resolve());
    ctx.waitUntil(reportFailedCapture(env, captureId));
    return;
  }

  const queueTimeMs = Date.now() - msg.timestamp.getTime();

  ctx.waitUntil(log(env, 3, 'capture', {
    event: 'capture.dequeued',
    captureId,
    tenantId,
    url,
    attempt: msg.attempts,
    queueTimeMs,
    scheduleId: scheduleId ?? null,
  }) ?? Promise.resolve());

  let result;
  try {
    result = await performCapture(env, url, ip, captureId, tenantId, cip, undefined, msg.attempts, qualifiedTimestamps, viewport);
  } catch (err) {
    // Catastrophic error (OOM, binding failure, etc.)
    // max_retries=3 in wrangler.toml → up to 4 deliveries (attempts 1-4)
    if (msg.attempts >= CAPTURE_MAX_ATTEMPTS) {
      try {
        await recordAttemptError(env.DB, captureId, categorizeError(err).message);
        await failCaptureAfterRetries(env.DB, captureId, CAPTURE_MAX_ATTEMPTS);
      } catch (dbErr) {
        // Do not block ack, but the capture stays pending, so say so
        ctx.waitUntil(log(env, 5, 'capture', { event: 'capture.fail_record_fail', captureId, tenantId, errorMessage: String(dbErr?.message ?? '').slice(0, 256) }) ?? Promise.resolve());
      }
      ctx.waitUntil(trackCaptureEvent(env, 'Capture Failed', msg.body) ?? Promise.resolve());
      msg.ack();
    } else {
      await recordAttemptError(env.DB, captureId, categorizeError(err).message).catch((dbErr) =>
        log(env, 4, 'capture', { event: 'capture.attempt_error_record_fail', captureId, tenantId, errorMessage: String(dbErr?.message ?? '').slice(0, 256) }));
      const delay = Math.min(10 * Math.pow(2, msg.attempts - 1), 300);
      msg.retry({ delaySeconds: delay });
    }
    return;
  }

  if (result.ok === true) {
    // First-capture detection: query BEFORE incrementing
    try {
      const priorCaptures = await env.DB.prepare(
        'SELECT COALESCE(SUM(capture_count), 0) AS total FROM usage_counters WHERE tenant_id = ?'
      ).bind(tenantId).first('total');

      if (priorCaptures === 0) {
        ctx.waitUntil(trackCaptureEvent(env, 'First Capture', msg.body) ?? Promise.resolve());
      }
    } catch (err) {
      log(env, 4, 'pirsch', { event: 'pirsch.first_capture_check_fail', captureId, tenantId, errorMessage: String(err?.message ?? '').slice(0, 128) });
    }

    const eidasCaptures = result.qualifiedTimestampStatus === 'present' ? 1 : 0;
    ctx.waitUntil(trackCaptureEvent(env, 'Capture Completed', msg.body, {
      qualified: eidasCaptures ? 'yes' : 'no',
    }) ?? Promise.resolve());
    ctx.waitUntil(
      incrementUsage(env.DB, tenantId, {
        captures: 1,
        storageBytes: result.storedBytes || 0,
        eidasCaptures,
      }).then(() =>
        log(env, 3, 'usage', {
          event: 'usage.counter_incremented',
          tenantId,
          captureId,
          captures: 1,
          storageBytes: result.storedBytes || 0,
          eidasCaptures,
        })
      ).catch((err) => {
        return log(env, 4, 'usage', { event: 'usage.increment_fail', captureId, tenantId, errorMessage: String(err?.message ?? '').slice(0, 128) });
      })
    );
    msg.ack();
    // After ack: change detection against the previous capture of the same URL
    // (every capture since phase 0221, not only scheduled ones), then the
    // webhooks, so capture.complete carries the change detection result.
    ctx.waitUntil((async () => {
      try {
        await detectChange(env, captureId);
      } catch (err) {
        // Graceful degradation: change_summary stays NULL, badge just does not show
        log(env, 4, 'diff', { event: 'diff.summary_error', captureId, scheduleId, error: err?.message });
      }
      if (scheduleId) {
        try {
          await addWatchedCapture(env, captureId);
        } catch (err) {
          log(env, 5, 'case', { event: 'case.watched_capture_error', captureId, tenantId, errorMessage: String(err?.message ?? '').slice(0, 256) });
        }
      }
      if (crawlId) {
        try {
          await readLinks(env, captureId);
        } catch (err) {
          // The tick reads them two minutes later (readLateLinks)
          log(env, 4, 'crawl', { event: 'crawl.links_error', crawlId, captureId, errorMessage: String(err?.message ?? '').slice(0, 128) });
        }
      }
      try {
        await reportChange(env, captureId);
      } catch (err) {
        // With a setting for the page, the next capture is compared with the same version and reports it
        log(env, 4, 'change', { event: 'change.report_error', captureId, tenantId, errorMessage: String(err?.message ?? '').slice(0, 256) });
      }
      try {
        const captureRecord = await getCapture(env.DB, captureId);
        if (captureRecord) {
          await dispatchWebhooks(env, tenantId, 'capture.complete', captureRecord);
        }
      } catch (err) {
        log(env, 4, 'webhook', { event: 'webhook.dispatch_error', captureId, tenantId, errorCategory: 'unexpected', error: err.message });
      }
    })());
    // 3b: Approaching free tier limit notification
    ctx.waitUntil((async () => {
      try {
        const quota = await checkQuota(env.DB, tenantId);
        // Only free-tier tenants (no payment method); dispatched when count crosses 80%
        if (quota.allowed && !quota.hasPaymentMethod) {
          const newCount = quota.captureCount;
          const threshold = Math.floor(FREE_CAPTURE_LIMIT * 0.8);
          if (newCount >= threshold) {
            // Short-circuit: skip dispatchNotification entirely if already sent this period.
            // dispatchNotification has its own internal dedup (correctness guard for races),
            // but this avoids 2 D1 queries per capture for counts 161-200 on free tier.
            const now = new Date();
            const period = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
            const alreadySent = await checkNotificationSent(env.DB, tenantId, period, 'approaching_limit');
            if (alreadySent) {
              await log(env, 1, 'email', { event: 'email.dispatch_skipped', tenantId, notificationType: 'approaching_limit', suppressionReason: 'callsite_dedup', period });
            } else {
              const baseUrl = env.VERIFICATION_BASE_URL
                ? env.VERIFICATION_BASE_URL.replace(/\/$/, '')
                : 'https://api.webresourceledger.com';
              await dispatchNotification(env, tenantId, 'approaching_limit', {
                used: newCount,
                limit: FREE_CAPTURE_LIMIT,
                period: new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
                addPaymentUrl: `${baseUrl}/v1/billing/checkout`,
              }).catch(err => log(env, 4, 'email', { event: 'email.dispatch_error', error: err?.message, tenantId }));
            }
          }
        }
        // Storage at 80% of a free tenant's limit (backlog #34), deduplicated
        // apart from the capture warning. Same short-circuit as above.
        const storageEmail = approachingStorageEmailData(env, quota);
        if (storageEmail) {
          const now = new Date();
          const period = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
          const alreadySent = await checkNotificationSent(env.DB, tenantId, period, 'approaching_storage_limit');
          if (!alreadySent) {
            await dispatchNotification(env, tenantId, 'approaching_limit', storageEmail, { dedupKey: 'approaching_storage_limit' })
              .catch(err => log(env, 4, 'email', { event: 'email.dispatch_error', error: err?.message, tenantId }));
          }
        }
      } catch (err) {
        log(env, 4, 'email', { event: 'email.dispatch_error', error: err?.message, tenantId });
      }
    })());
  } else if (!result.retryable) {
    // Already written to D1 as failed by performCapture
    msg.ack();
    ctx.waitUntil(trackCaptureEvent(env, 'Capture Failed', msg.body) ?? Promise.resolve());
    // After ack: must not block capture completion
    ctx.waitUntil(reportFailedCapture(env, captureId));
  } else {
    const delay = Math.min(10 * Math.pow(2, msg.attempts - 1), 300);
    ctx.waitUntil(log(env, 4, 'capture', {
      event: 'capture.retry',
      captureId,
      tenantId,
      attempt: msg.attempts,
      retryDelaySeconds: delay,
      scheduleId: scheduleId ?? null,
      retryReason: result.error,
    }) ?? Promise.resolve());
    msg.retry({ delaySeconds: delay });
  }
}

async function handleDlqMessage(msg, env, ctx) {
  const { captureId, tenantId, url } = msg.body ?? {};

  ctx.waitUntil(log(env, 5, 'capture', {
    event: 'capture.dlq',
    captureId: captureId ?? null,
    tenantId: tenantId ?? null,
    url: url ?? null,
    attempts: msg.attempts,
  }) ?? Promise.resolve());

  if (captureId) {
    try {
      // Names the reason of the last failed attempt when one was recorded.
      await failCaptureAfterRetries(env.DB, captureId, CAPTURE_MAX_ATTEMPTS);
    } catch (err) {
      // Do not block the DLQ ack, but the capture stays pending, so say so
      ctx.waitUntil(log(env, 5, 'capture', { event: 'capture.fail_record_fail', captureId, tenantId: tenantId ?? null, errorMessage: String(err?.message ?? '').slice(0, 256) }) ?? Promise.resolve());
    }
    if (typeof tenantId === 'string') {
      ctx.waitUntil(trackCaptureEvent(env, 'Capture Failed', msg.body) ?? Promise.resolve());
    }
    // Webhooks and email after failCapture -- must not block DLQ ack
    ctx.waitUntil(reportFailedCapture(env, captureId));
  }

  msg.ack();
}

// ---------------------------------------------------------------------------
// Worker default export
// ---------------------------------------------------------------------------

export default {
  async scheduled(controller, env, ctx) {
    if (env.RESCAN_CRON && controller.cron === env.RESCAN_CRON) {
      const { handleRescanTick } = await import('./rescan.js');
      await handleRescanTick(controller, env, ctx);
      return;
    }
    // Weekly jobs: Monday 09:00 UTC. They run on their own; the schedule tick
    // and meter reporting belong to the per-minute cron only (running the tick
    // here too created duplicate scheduled captures).
    if (controller.cron === WEEKLY_CRON) {
      ctx.waitUntil(handleWeeklyDigest(env, new Date(controller.scheduledTime)).catch(err => log(env, 4, 'email', {
        event: 'email.digest_error',
        error: err?.message,
      })));
      ctx.waitUntil(runRetentionJobs(env, new Date(controller.scheduledTime)));
      // The operator's own weekly report; a no-op without OPERATOR_REPORT_EMAIL (phase 0284)
      ctx.waitUntil(sendOperatorReport(env, new Date(controller.scheduledTime)).catch(err => log(env, 4, 'email', {
        event: 'email.operator_report_error',
        reason: 'unexpected',
        error: String(err?.message ?? '').slice(0, 200),
      })));
      return;
    }
    if (controller.cron !== MINUTE_CRON) {
      await log(env, 4, 'cron', { event: 'cron.unknown', cron: controller.cron });
      return;
    }
    await handleScheduledTick(controller, env, ctx);
    // Starts the pages of the runs, also of those the line above just created
    await advanceCrawls(env, ctx, new Date(controller.scheduledTime)).catch((err) => log(env, 5, 'crawl', {
      event: 'crawl.tick_fail',
      errorMessage: String(err?.message ?? '').slice(0, 128),
    }));
    // Emails about page changes, also of the runs that were done a minute ago (phase 0311)
    ctx.waitUntil(sendChangeEmails(env, new Date(controller.scheduledTime)).catch((err) => log(env, 5, 'change', {
      event: 'change.emails_error',
      errorMessage: String(err?.message ?? '').slice(0, 128),
    })));
    // Site checks that are due: requested by a publish hook, or daily (phase 0224)
    ctx.waitUntil(runDueSiteChecks(env, ctx, new Date(controller.scheduledTime)).catch((err) => log(env, 5, 'site', {
      event: 'site.checks_error',
      errorMessage: String(err?.message ?? '').slice(0, 128),
    })));
    // First runs of sites that are done: one email each (sites PR 19)
    ctx.waitUntil(runSiteRunReports(env, ctx, new Date(controller.scheduledTime)).catch((err) => log(env, 5, 'site', {
      event: 'site.run_report_error',
      errorMessage: String(err?.message ?? '').slice(0, 128),
    })));
    // Text hashes of captures made before change detection ran for all (sites PR 22)
    ctx.waitUntil(backfillTextHashes(env, 20).catch((err) => log(env, 5, 'site', {
      event: 'site.text_hash_backfill_error',
      errorMessage: String(err?.message ?? '').slice(0, 128),
    })));
    // Captures from before the search (phase 0338); stops by itself when it is through
    ctx.waitUntil(backfillSearch(env, 20).catch((err) => log(env, 5, 'capture', {
      event: 'search.backfill_error',
      errorMessage: String(err?.message ?? '').slice(0, 128),
    })));
    // Ownership rechecks of verified sites: every 30 days, daily after a miss (sites PR 13)
    ctx.waitUntil(runDueOwnershipRechecks(env, new Date(controller.scheduledTime)).catch((err) => log(env, 5, 'site', {
      event: 'site.ownership_recheck_error',
      errorMessage: String(err?.message ?? '').slice(0, 128),
    })));
    if (new Date(controller.scheduledTime).getUTCMinutes() === 0) {
      ctx.waitUntil(reportPendingMeterEvents(env, ctx));
      ctx.waitUntil(failStaleCaptures(env, new Date(controller.scheduledTime)));
      ctx.waitUntil(purgeExpiredSignIns(env, new Date(controller.scheduledTime)));
      ctx.waitUntil(purgeExpiredCaptures(env, new Date(controller.scheduledTime)));
      // Accounts whose owner asked for the deletion 30 days ago (phase 0356)
      ctx.waitUntil(purgeDueAccounts(env, new Date(controller.scheduledTime)).catch((err) => log(env, 5, 'account', {
        event: 'account.purge_job_fail',
        errorMessage: String(err?.message ?? '').slice(0, 128),
      })));
    }
  },

  async queue(batch, env, ctx) {
    for (const msg of batch.messages) {
      const q = batch.queue;
      if (q.includes('emails')) {
        if (q.endsWith('-dlq')) {
          await handleEmailDlqMessage(msg, env, ctx);
        } else {
          await handleEmailMessage(msg, env, ctx);
        }
      } else if (q.includes('webhooks')) {
        if (q.endsWith('-dlq')) {
          await handleWebhookDlqMessage(msg, env, ctx);
        } else {
          await handleWebhookMessage(msg, env, ctx);
        }
      } else {
        if (q.endsWith('-dlq')) {
          await handleDlqMessage(msg, env, ctx);
        } else {
          await handleCaptureMessage(msg, env, ctx);
        }
      }
    }
  },

  async fetch(request, env, ctx) {
    // Workers pass the same env object to every request of an isolate. The auth
    // gates below attach the caller (env._session, env._captureAuth); a
    // per-request object that inherits the bindings keeps that from leaking
    // into the next or a concurrent request. The two fields are its own
    // properties: assigning a missing one would go to the prototype's setter,
    // and a Proxy env (as in the vitest pool) writes it onto the shared object.
    env = Object.create(env, {
      _session: { value: undefined, writable: true },
      _captureAuth: { value: undefined, writable: true },
    });
    const url = new URL(request.url);
    // Normalize trailing slashes: /health/ matches /health
    const pathname = url.pathname.replace(/\/$/, '') || '/';
    const isHead = request.method === 'HEAD' && HEAD_PATHS.some((p) => p.test(pathname));
    if (isHead) request = new Request(request, { method: 'GET' });

    let response;
    let rateLimitGroup = getRateLimitGroup(request.method, pathname);

    // Host-based route restriction for verify subdomains.
    // verify.webresourceledger.com and verify-staging.webresourceledger.com only
    // serve verification-related paths -- all other paths return 404.
    if (url.hostname.startsWith('verify')) {
      const VERIFY_ALLOWLIST = [
        /^\/v1\/verify(\/|$)/,
        /^\/v1\/crawls\/crl_[a-f0-9]{32}\/manifest$/,
        /^\/v1\/shared-cases\/[^/]+$/,
        // The verification page loads the keyless capture record from its own origin.
        /^\/v1\/captures\/cap_[a-f0-9]{32}$/,
        /^\/\.well-known\/signing-keys?$/,
        /^\/\.well-known\/security\.txt$/,
        /^\/health$/,
        /^\/favicon\.ico$/,
        /^\/v1\/captures\/cap_[a-f0-9]{32}\/artifacts\/(screenshot-before|screenshot-uncovered|screenshot-2|screenshot-3|screenshot-4|screenshot-5|screenshot|html|text|headers|wacz|resource)$/,
      ];
      const allowed = VERIFY_ALLOWLIST.some(p => p.test(pathname));
      if (!allowed) {
        response = problemResponse(404, 'This endpoint is not available on the verification subdomain. Use api.webresourceledger.com.');
      }
    }

    // MCP endpoint -- handle before regex router
    // MCP transport handles POST internally; OPTIONS for CORS preflight
    if (!response && pathname === '/mcp') {
      if (request.method === 'OPTIONS') {
        response = new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
            'Access-Control-Max-Age': '7200',
          },
        });
      } else {
        response = await handleMcp(request, env, ctx);
      }
    }

    // CORS preflight for POST /v1/captures
    if (!response && request.method === 'OPTIONS' && pathname === '/v1/captures') {
      const allowedOrigin = getAllowedOrigin(request, env);
      const headers = {
        'Access-Control-Max-Age': '7200',
        'Cache-Control': 'no-store',
      };
      if (allowedOrigin) {
        headers['Access-Control-Allow-Origin'] = allowedOrigin;
        headers['Access-Control-Allow-Methods'] = 'POST';
        headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
        headers['Vary'] = 'Origin';
      }
      response = new Response(null, { status: 204, headers });
    }

    if (!response) {
      const isAdminRoute = pathname.startsWith('/v1/admin/');

      // Admin rate limit: check BEFORE auth (per spec)
      if (isAdminRoute) {
        const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
        if (env.ADMIN_RATE_LIMITER) {
          const { success } = await env.ADMIN_RATE_LIMITER.limit({ key: clientIp });
          if (!success) {
            const cip = await computeCip(env, clientIp);
            ctx.waitUntil(log(env, 4, 'security', { event: 'security.rate_limit', limiter: 'admin_per_ip', responseStatus: 429, cip }) ?? Promise.resolve());
            response = problemResponse(429, 'Rate limit exceeded. Try again later.', { 'Retry-After': '60' });
          }
        }

        // Admin auth: only if rate limit passed
        if (!response) {
          const auth = await verifyAdminKey(request, env);
          if (!auth.ok) {
            const cip = await computeCip(env, clientIp);
            ctx.waitUntil(log(env, 5, 'security', { event: 'security.auth_fail', reason: auth.reason, responseStatus: auth.response.status, cip }) ?? Promise.resolve());
            response = auth.response;
          }
        }
      }

      // Auth rate limit for /auth/*, /v1/account/*, /v1/billing/*, /v1/notifications/unsubscribe and /v1/notifications/verify-email
      const isAuthRoute = pathname.startsWith('/auth/');
      const isUnsubscribeRoute = pathname.startsWith('/v1/notifications/unsubscribe');
      const isVerifyEmailRoute = pathname.startsWith('/v1/notifications/verify-email');
      const isAccountRoute = pathname.startsWith('/v1/account/') || pathname.startsWith('/v1/billing/');
      if (!response && (isAuthRoute || isUnsubscribeRoute || isVerifyEmailRoute || isAccountRoute)) {
        const { allowed, group } = await checkAuthRateLimit(request, env, pathname);
        rateLimitGroup = group;
        if (!allowed) {
          response = problemResponse(429, 'Rate limit exceeded. Try again later.', { 'Retry-After': '60' });
        }
      }

      // Session auth gate for /v1/account/* and /v1/billing/* routes
      if (!response && isAccountRoute) {
        // GET /v1/account/usage also takes an API key with the read scope, like MCP get_usage
        const isUsageKeyRequest = request.method === 'GET'
          && pathname === '/v1/account/usage'
          && request.headers.has('Authorization');
        if (!response && isUsageKeyRequest) {
          const auth = await verifyApiKey(request, env, { requiredScope: 'read' });
          if (!auth.ok) {
            response = auth.response;
          } else {
            env._session = { tenantId: auth.tenantId, authMethod: auth.authMethod, keyScopes: auth.scopes };
          }
        }

        // Session auth
        if (!response && !isUsageKeyRequest) {
          const session = await verifySession(request, env);
          if (!session.ok) {
            response = session.response;
          } else {
            // ToS enforcement: 403 if ToS not accepted (only the tos endpoint is exempt;
            // the first key is shown after acceptance, so it can't be fetched to skip it)
            if (!session.tosAcceptedAt
                && !pathname.startsWith('/v1/account/tos')) {
              response = problemResponse(403, 'You must accept the Terms of Service before using account endpoints.');
            }
            // CSRF check for mutations
            if (!response && (request.method === 'POST' || request.method === 'DELETE' || request.method === 'PATCH')) {
              if (!request.headers.has('X-WRL-CSRF')) {
                response = problemResponse(403, 'CSRF header X-WRL-CSRF is required for mutations');
              }
            }
            // Attach session to request for handlers
            if (!response) {
              env._session = session;
            }
          }
        }
      }

      // Auth gate for capture GET routes.
      // CRITICAL: /v1/verify/ must NOT be gated -- verify is public by design.
      // /v1/verify/ uses a different path prefix and is naturally excluded here.
      //
      // Access model (#169):
      //   GET /v1/captures            -- list endpoint, requires tenant auth
      //   GET /v1/captures/{id}       -- public (no auth required)
      //   GET /v1/captures/{id}/status -- public (no auth required)
      //   GET /v1/captures/{id}/artifacts/* -- public (no auth required)
      //
      // For individual capture routes: auth is optional. When present, it is
      // resolved and attached as env._captureAuth so handlers can enforce
      // tenant isolation (authenticated tenants only see their own captures).
      // Unauthenticated requests skip isolation and may access any capture.
      const isCaptureGetRoute = (
        request.method === 'GET' && (
          pathname.startsWith('/v1/captures/') || pathname === '/v1/captures'
        )
      );
      if (!response && isCaptureGetRoute) {
        if (pathname === '/v1/captures') {
          // List endpoint: requires tenant auth (API key or session)
          const auth = await verifyAuth(request, env, { requiredScope: 'read' });
          if (!auth.ok) {
            response = auth.response;
          } else {
            env._captureAuth = {
              tenantId: auth.tenantId,
              authMethod: auth.authMethod,
            };
          }
        } else {
          // Individual capture routes: auth is optional.
          // - No credentials: public access (env._captureAuth unset, no isolation).
          // - Valid credentials: tenant-isolated access (env._captureAuth set).
          // - Invalid credentials (bad key, expired session): 401.
          //   Presenting bad credentials is not equivalent to presenting none.
          const hasCredentials = request.headers.has('Authorization')
            || (request.headers.has('Cookie') && request.headers.get('Cookie').includes('__Host-wrl_session'));
          if (hasCredentials) {
            const auth = await verifyAuth(request, env, { requiredScope: 'read' });
            if (auth.ok) {
              env._captureAuth = {
                tenantId: auth.tenantId,
                authMethod: auth.authMethod,
              };
            } else {
              response = auth.response;
            }
          }
          // No credentials: env._captureAuth stays unset, handler allows public access.
        }
      }

      if (!response) {
        let matched = false;
        for (const [method, pattern, handler] of routes) {
          if (request.method !== method) continue;
          const match = pathname.match(pattern);
          if (match) {
            response = await handler(request, env, ctx, match);
            matched = true;
            break;
          }
        }

        if (!matched) {
          // SECURITY: Use static message -- never reflect request.method or url.pathname
          // into error responses (CWE-209 information disclosure)
          response = problemResponse(404, 'The requested resource does not exist.');
        }
      }
    }

    // CORS response headers for POST /v1/captures
    if (request.method === 'POST' && pathname === '/v1/captures') {
      const allowedOrigin = getAllowedOrigin(request, env);
      if (allowedOrigin) {
        response.headers.set('Access-Control-Allow-Origin', allowedOrigin);
        response.headers.set('Vary', 'Origin');
      }
    }

    // CORS response headers for MCP endpoint
    if (pathname === '/mcp' && response && request.method !== 'OPTIONS') {
      response = new Response(response.body, response);
      response.headers.set('Access-Control-Allow-Origin', '*');
    }

    // X-RateLimit headers: authenticated handlers set their own (Limit/Remaining/Reset);
    // fall back to static Limit for unauthenticated endpoints (verify, admin)
    const rateLimitConfig = RATE_LIMITS[rateLimitGroup];
    if (rateLimitConfig && response.status !== 503 && !response.headers.has('X-RateLimit-Limit')) {
      response.headers.set('X-RateLimit-Limit', String(rateLimitConfig.limit));
    }

    // The page of an emailed sign-in link has a policy of its own (email-login.js).
    if (!response.headers.has('Referrer-Policy')) response.headers.set('Referrer-Policy', 'no-referrer');
    // Nothing this Worker serves belongs in search results: verification pages
    // and artifacts show pages tenants captured, often as evidence (backlog #64).
    // Docs and the landing page are separate Workers.
    response.headers.set('X-Robots-Tag', 'noindex');
    response.headers.set('X-Content-Type-Options', 'nosniff');
    response.headers.set('X-Frame-Options', 'DENY');
    response.headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    // URL is coupled to the GitHub repository path -- update if the repo is renamed.
    response.headers.set('Link', '<https://webresourceledger.com/terms>; rel="terms-of-service"');
    if (typeof BUILD_VERSION !== 'undefined') {
      response.headers.set('WRL-API-Version', BUILD_VERSION);
    }
    if (isHead) {
      await response.body?.cancel();
      response = new Response(null, response);
    }
    return response;
  },
};

// security.txt (RFC 9116) lives on the landing site; this host points there.
const SECURITY_TXT_URL = 'https://webresourceledger.com/.well-known/security.txt';

function handleSecurityTxt() {
  return new Response(null, {
    status: 301,
    headers: { Location: SECURITY_TXT_URL, 'Cache-Control': 'public, max-age=86400' },
  });
}

function handleFavicon() {
  // Serve SVG as favicon (modern browsers accept SVG favicons)
  const body = FAVICON_SVG;
  return new Response(body, {
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=604800',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function handleHealth() {
  const body = {
    status: 'ok',
    legal: {
      terms: 'https://webresourceledger.com/terms',
      policy: 'https://webresourceledger.com/content-policy',
    },
  };

  // Build identity -- injected at deploy time via wrangler --define.
  // typeof guard required: these are compile-time text replacements,
  // accessing undeclared identifiers without typeof throws ReferenceError.
  if (typeof BUILD_COMMIT !== 'undefined') {
    body.build = {
      commit: BUILD_COMMIT,
      version: BUILD_VERSION,
      env: BUILD_ENV,
      deployedAt: BUILD_DEPLOYED_AT,
    };
  }

  return jsonResponse(body, 200, { 'Cache-Control': 'no-store' });
}

function handleDashboard() {
  return htmlDashboard();
}

function handleAdminDashboard() {
  return htmlAdminDashboard();
}

// Build X-Quota-* headers for successful capture responses.
// Only called when quotaCheck.allowed is true -- callers must guard.
function buildQuotaHeaders(quotaCheck) {
  if (!quotaCheck?.allowed) return {};
  if (quotaCheck.quota?.capturesPerMonth === Infinity) return {};
  return {
    'X-Quota-Limit': String(quotaCheck.quota.capturesPerMonth),
    'X-Quota-Used': String(quotaCheck.captureCount),
    'X-Quota-Remaining': String(Math.max(0, quotaCheck.quota.capturesPerMonth - quotaCheck.captureCount)),
  };
}

/**
 * Rate limit and monthly quota for one capture or one file record, which
 * counts as one capture.
 *
 * @returns {Promise<{ response: Response } | { rlHeaders: object, quotaCheck: object|null }>}
 *   quotaCheck is null for the legacy key, which has no tenant settings
 */
async function admitCapture(env, ctx, auth, clientIp, cip) {
  const { tenantId, keyName, keyHashPrefix, authMethod } = auth;

  // Per-tenant rate limit (dual-layer for KV auth, IP-only for legacy)
  const rl = await checkCaptureRateLimit(env, auth, clientIp, 'capture');
  if (rl.exceeded) {
    const limiter = rl.type === 'ip_guard' ? 'capture_per_ip_guard' : rl.type === 'ip' ? 'capture_per_ip' : 'capture_per_tenant';
    ctx.waitUntil(log(env, 4, 'security', { event: 'security.rate_limit', limiter, tenantId, keyName, keyHashPrefix, authMethod, responseStatus: 429, cip }) ?? Promise.resolve());
    if (rl.writePromise) ctx.waitUntil(rl.writePromise);
    const retryAfter = String(rl.resetIn || 60);
    const headers = { 'Retry-After': retryAfter };
    if (rl.limit !== undefined) {
      headers['X-RateLimit-Limit'] = String(rl.limit);
      headers['X-RateLimit-Remaining'] = '0';
      headers['X-RateLimit-Reset'] = retryAfter;
    }
    if (rl.type === 'tenant') {
      return { response: problemResponse(429, 'Per-tenant rate limit exceeded.', headers, { limitType: 'tenant' }) };
    }
    return { response: problemResponse(429, 'Rate limit exceeded. Try again later.', headers) };
  }
  if (rl.writePromise) ctx.waitUntil(rl.writePromise);
  const rlHeaders = {};
  if (rl.limit !== undefined) {
    rlHeaders['X-RateLimit-Limit'] = String(rl.limit);
    rlHeaders['X-RateLimit-Remaining'] = String(rl.remaining);
    rlHeaders['X-RateLimit-Reset'] = String(rl.resetIn);
  }

  // Monthly quota check (KV auth only -- legacy auth has no D1 tenant record)
  let quotaCheck = null;
  if (authMethod !== 'legacy') {
    quotaCheck = await checkQuota(env.DB, tenantId);
    const refusal = quotaCheck.allowed ? null : accountRefusalDetail(quotaCheck);
    if (refusal) {
      ctx.waitUntil(log(env, 4, 'security', {
        event: 'security.account_refused', tenantId, keyName, keyHashPrefix, authMethod,
        reason: quotaCheck.reason, responseStatus: 403, cip,
      }) ?? Promise.resolve());
      return { response: problemResponse(403, refusal, rlHeaders) };
    }
    if (!quotaCheck.allowed) {
      ctx.waitUntil(log(env, 4, 'security', {
        event: 'security.quota_exceeded',
        tenantId, keyName, keyHashPrefix, authMethod,
        reason: quotaCheck.reason,
        limit: quotaCheck.limit,
        used: quotaCheck.used,
        responseStatus: 429,
        cip,
      }) ?? Promise.resolve());

      const retryAfterDate = new Date(quotaCheck.resetsAt).toUTCString();
      const quotaHeaders = {
        'Retry-After': retryAfterDate,
        ...rlHeaders,
      };
      const isCaptureLimit = quotaCheck.reason === 'capture_limit' || quotaCheck.reason === 'payment_required';
      const detail = quotaLimitDetail(quotaCheck);

      // Notify tenant when free tier limit is reached
      const limitEmail = limitReachedEmailData(env, quotaCheck);
      if (limitEmail) {
        ctx.waitUntil(dispatchNotification(env, tenantId, 'limit_reached', limitEmail)
          .catch(err => log(env, 4, 'email', { event: 'email.dispatch_error', error: err?.message, tenantId })));
      }

      return { response: problemResponse(429, detail, quotaHeaders, {
        limitType: 'quota',
        quota: {
          limit: quotaCheck.limit,
          used: quotaCheck.used,
          resource: isCaptureLimit ? 'captures' : 'storage',
          resetsAt: quotaCheck.resetsAt,
        },
      }) };
    }
  }

  return { rlHeaders, quotaCheck };
}

async function handleCreateCapture(request, env, ctx) {
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const cip = await computeCip(env, clientIp);

  // Step 1: Content-Type check
  const contentType = request.headers.get('Content-Type') || '';
  if (!contentType.includes('application/json')) {
    return problemResponse(415, 'Content-Type must be application/json');
  }

  // Step 2: Auth check
  const auth = await verifyAuth(request, env, { requiredScope: 'capture' });
  if (!auth.ok) {
    ctx.waitUntil(log(env, 5, 'security', { event: 'security.auth_fail', reason: auth.reason, keyHashPrefix: auth.keyHashPrefix || null, responseStatus: auth.response.status, cip }) ?? Promise.resolve());
    return auth.response;
  }
  const { tenantId, keyName, keyHashPrefix, authMethod } = auth;

  ctx.waitUntil(
    incrementUsage(env.DB, tenantId, { apiCalls: 1 })
      .catch((err) => {
        return log(env, 4, 'usage', { event: 'usage.increment_fail', tenantId, errorMessage: String(err?.message ?? '').slice(0, 128) });
      })
  );

  // Steps 3 and 3b: Per-tenant rate limit and monthly quota
  const admission = await admitCapture(env, ctx, auth, clientIp, cip);
  if (admission.response) return admission.response;
  const { rlHeaders, quotaCheck } = admission;

  // Global rate limit check (service capacity protection)
  if (env.GLOBAL_CAPTURE_LIMITER) {
    const { success } = await env.GLOBAL_CAPTURE_LIMITER.limit({ key: 'global' });
    if (!success) {
      ctx.waitUntil(log(env, 4, 'security', { event: 'security.capacity_limit', tenantId, keyName, keyHashPrefix, authMethod, responseStatus: 503, cip }) ?? Promise.resolve());
      return problemResponse(503, 'Service is at capacity. Retry in 10 seconds.', { 'Retry-After': '10' });
    }
  }

  // Step 4: Parse JSON body
  let body;
  try {
    body = await request.json();
  } catch {
    return problemResponse(400, 'Request body must be valid JSON');
  }

  // Step 5: Validate url field
  if (body === null || body === undefined || !Object.prototype.hasOwnProperty.call(body, 'url')) {
    return problemResponse(400, "Field 'url' is required");
  }
  if (typeof body.url !== 'string') {
    return problemResponse(400, "Field 'url' must be a string");
  }
  // Optional viewport (backlog #66); the default 1280x720 is not sent on
  const viewportCheck = parseViewport(body.viewport);
  if (!viewportCheck.ok) {
    return problemResponse(400, viewportCheck.detail);
  }
  // Optional qualifiedTimestamp (phase 0285); null follows the account setting
  const qualifiedCheck = parseQualifiedTimestamp(body.qualifiedTimestamp, env);
  if (!qualifiedCheck.ok) {
    return problemResponse(qualifiedCheck.status, qualifiedCheck.detail);
  }
  // Optional caseId (phase 0299)
  const caseCheck = await checkCaptureCase(env, tenantId, body.caseId);
  if (!caseCheck.ok) return caseRefusalResponse(caseCheck);
  // Optional reuseWithin (phase 0339): the capture of the last hour instead of a new one
  const reuseCheck = parseReuseWithin(body.reuseWithin);
  if (!reuseCheck.ok) return problemResponse(400, reuseCheck.detail);
  const recent = await reuseCapture(env, tenantId, body.url, {
    seconds: reuseCheck.seconds, viewport: viewportCheck.viewport, qualified: qualifiedCheck.value, caseId: caseCheck.caseId,
  });
  if (recent) {
    ctx.waitUntil(log(env, 3, 'capture', { event: 'capture.reused', captureId: recent.captureId, tenantId, keyName, keyHashPrefix, authMethod, responseStatus: 200, cip }) ?? Promise.resolve());
    return jsonResponse({
      id: recent.captureId,
      statusUrl: new URL(`/v1/captures/${recent.captureId}/status`, request.url).href,
      note: 'This page was captured within the time you gave, so there is no new capture.',
      reused: true,
      createdAt: recent.createdAt,
      ...(caseCheck.caseId ? { caseId: caseCheck.caseId } : {}),
    }, 200, { ...(recent.status === 'pending' ? { 'Retry-After': '10' } : {}), ...rlHeaders, ...buildQuotaHeaders(quotaCheck) });
  }

  // Step 6: URL validation (SSRF prevention)
  const result = await validateUrl(body.url);
  if (!result.ok) {
    ctx.waitUntil(log(env, 5, 'security', { event: 'security.ssrf_block', tenantId, keyName, keyHashPrefix, authMethod, responseStatus: result.status, reason: result.detail.startsWith('URL scheme') ? 'url_scheme_not_allowed' : result.detail, cip }) ?? Promise.resolve());
    return problemResponse(result.status, result.detail);
  }

  // Step 6b: Threat check (content security screening)
  const threat = await checkUrl(result.url, env);
  if (!threat.safe) {
    ctx.waitUntil(log(env, 5, 'security', {
      event: 'threatcheck.block',
      tenantId, keyName, keyHashPrefix, authMethod,
      threatTypes: threat.threatTypes,
      responseStatus: 422,
      cip,
    }) ?? Promise.resolve());
    return problemResponse(422, 'URL flagged by content security screening', rlHeaders, {
      threatTypes: threat.threatTypes,
    });
  }
  if (threat.degraded) {
    ctx.waitUntil(log(env, 4, 'security', {
      event: 'threatcheck.api_fail',
      tenantId, keyName, keyHashPrefix, authMethod,
      context: 'pre_capture',
      reason: threat.reason,
      responseStatus: 202,
      cip,
    }) ?? Promise.resolve());
  }

  // Step 7: Generate capture ID
  const captureId = 'cap_' + crypto.randomUUID().replace(/-/g, '');

  // Step 8: Write pending record to KV (synchronously before returning 202)
  try {
    await createCapture(env.DB, captureId, result.url, result.ip, tenantId, null, null, caseCheck.caseId, body.viewport ? viewportCheck.viewport : null);
  } catch (err) {
    ctx.waitUntil(log(env, 5, 'capture', {
      event: 'capture.kv_create_fail',
      captureId,
      tenantId,
      keyName,
      keyHashPrefix,
      authMethod,
      responseStatus: 500,
      cip,
      errorMessage: String(err?.message ?? '').slice(0, 256),
    }) ?? Promise.resolve());
    return problemResponse(500, 'Could not create capture record');
  }

  // Step 8b: Store pre-capture threat check result
  ctx.waitUntil(
    setCaptureThreatCheck(env.DB, captureId, threat.degraded ? 'unavailable' : 'pass')
      .catch(err => log(env, 4, 'capture', { event: 'capture.threat_check_storage_fail', errorMessage: String(err?.message ?? '').slice(0, 128) }))
  );

  // Step 9: Log capture accepted (bridge event: ties captureId to keyName for correlation)
  ctx.waitUntil(log(env, 3, 'capture', {
    event: 'capture.accepted',
    captureId,
    tenantId,
    keyName,
    keyHashPrefix,
    authMethod,
    responseStatus: 202,
    url: result.url,
    cip,
  }) ?? Promise.resolve());

  // Step 10a: Dispatch to queue
  // The capture's own choice, else the eIDAS setting captured at quota-check time
  // (quotaCheck.eidasQualified) — no extra D1 round-trip. The legacy key has no
  // account setting (no session to change it).
  const eidasQualified = qualifiedCheck.value ?? quotaCheck?.eidasQualified ?? false;
  try {
    await env.CAPTURE_QUEUE.send({
      captureId, url: result.url, ip: result.ip, tenantId, cip,
      enqueuedAt: Date.now(),
      qualifiedTimestamps: eidasQualified,
      // For analytics events in the consumer (src/analytics.js).
      source: authMethod === 'session' ? 'dashboard' : 'api',
      ua: request.headers.get('User-Agent')?.slice(0, 256) || undefined,
      ...(body.viewport !== undefined ? { viewport: viewportCheck.viewport } : {}),
    });
  } catch (err) {
    await failCapture(env.DB, captureId, 'Queue dispatch failed', true);
    ctx.waitUntil(log(env, 5, 'capture', {
      event: 'capture.enqueue_fail', captureId, tenantId, cip,
      errorMessage: String(err?.message ?? '').slice(0, 256),
    }) ?? Promise.resolve());
    return problemResponse(500, 'Could not dispatch capture');
  }

  ctx.waitUntil(log(env, 3, 'capture', {
    event: 'capture.enqueued',
    captureId,
    tenantId,
    url: result.url,
    cip,
  }) ?? Promise.resolve());

  // Step 10b: Build absolute status URL
  const statusUrl = new URL(`/v1/captures/${captureId}/status`, request.url).href;

  // Step 11: Return 202
  const knownOutcome = siteNote(result.url);
  return jsonResponse({
    id: captureId,
    statusUrl,
    note: 'Use GET /v1/captures to list and search your captures.',
    ...(knownOutcome ? { siteNote: knownOutcome } : {}),
    ...(caseCheck.caseId ? { caseId: caseCheck.caseId } : {}),
  }, 202, { 'Retry-After': '10', ...rlHeaders, ...buildQuotaHeaders(quotaCheck) });
}

// POST /v1/sitemap -- read a sitemap and return its page URLs (phase 0130).
// The dashboard uses it to fill the bulk capture list; it captures nothing.
async function handleReadSitemap(request, env, ctx) {
  const contentType = request.headers.get('Content-Type') || '';
  if (!contentType.includes('application/json')) {
    return problemResponse(415, 'Content-Type must be application/json');
  }
  const auth = await verifyAuth(request, env, { requiredScope: 'capture' });
  if (!auth.ok) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch {
    return problemResponse(400, 'Request body must be valid JSON');
  }
  if (!body || typeof body.url !== 'string' || !body.url.trim()) {
    return problemResponse(400, "Field 'url' is required and must be the sitemap's URL");
  }

  const { limit, period } = RATE_LIMITS.sitemap;
  const counter = await rateLimitCounter(env.KV, auth.tenantId, 'sitemap', limit, period, 1);
  if (counter.writePromise) ctx.waitUntil(counter.writePromise);
  if (counter.exceeded) {
    return problemResponse(429, `Sitemap rate limit exceeded (${limit} per minute).`, { 'Retry-After': String(counter.resetIn || period) });
  }

  const result = await readSitemap(body.url.trim());
  if (!result.ok) {
    ctx.waitUntil(log(env, 2, 'sitemap', { event: 'sitemap.read_fail', tenantId: auth.tenantId, status: result.status, detail: result.detail }) ?? Promise.resolve());
    return problemResponse(result.status, result.detail);
  }
  ctx.waitUntil(log(env, 2, 'sitemap', {
    event: 'sitemap.read', tenantId: auth.tenantId, urls: result.urls.length, total: result.total, sitemapsRead: result.sitemapsRead,
  }) ?? Promise.resolve());
  return new Response(JSON.stringify({
    urls: result.urls, total: result.total, truncated: result.truncated, sitemapsRead: result.sitemapsRead,
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

// GET /tools/link-rot-checker -- the free Link Rot Checker page (phase 0211).
async function handleLinkCheckPage(request) {
  return htmlLinkCheckPage({ shared: new URL(request.url).searchParams.has('run') });
}

// POST /tools/link-check -- check one batch of the page's list (phase 0211).
// Keyless, so it is limited per IP on VERIFY_RATE_LIMITER under its own key:
// 60 batches of 10 URLs a minute. The first batch of a run gets a run id; the
// page sends it with every later batch.
async function handleLinkCheck(request, env, ctx) {
  const start = Date.now();
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const cip = await computeCip(env, clientIp);
  if (env.VERIFY_RATE_LIMITER) {
    const { success } = await env.VERIFY_RATE_LIMITER.limit({ key: `link-check:${clientIp}` });
    if (!success) {
      ctx.waitUntil(log(env, 4, 'security', { event: 'security.rate_limit', limiter: 'link_check', cip }) ?? Promise.resolve());
      return problemResponse(429, 'Too many checks from your address. Try again in a minute.', { 'Retry-After': '60' });
    }
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return problemResponse(400, 'Request body must be JSON');
  }
  const parsed = parseLinkCheckRequest(body);
  if (!parsed.ok) return problemResponse(400, parsed.detail);
  const { urls, seq, total } = parsed;

  let run = parsed.run;
  if (seq === 0) {
    run = newRunId();
  } else {
    if (!(await batchExists(env.KV, run, 0))) return problemResponse(404, 'There is no run with that id');
    if (await batchExists(env.KV, run, seq)) return problemResponse(409, 'That batch of the run was already checked');
  }

  const results = await checkLinks(urls);
  await saveBatch(env.KV, run, seq, results);

  ctx.waitUntil(log(env, 3, 'link_check', {
    event: 'link_check.batch',
    run,
    seq,
    urls: urls.length,
    total,
    counts: countByStatus(results),
    durationMs: Date.now() - start,
    cip,
  }) ?? Promise.resolve());
  if (seq === 0) {
    ctx.waitUntil(trackEvent(request, env, 'Link check', { urls: String(total) }) ?? Promise.resolve());
  }

  return jsonResponse({ run, seq, results }, 200, { 'Cache-Control': 'no-store' });
}

// GET /tools/link-check/{run} -- every batch of a run, for its shared link.
async function handleLinkCheckRun(request, env, ctx, match) {
  const run = await readRun(env.KV, match[1]);
  if (!run) return problemResponse(404, 'There is no run with that id');
  return jsonResponse(run, 200, { 'Cache-Control': 'public, max-age=300', 'X-Robots-Tag': 'noindex' });
}

/**
 * POST /v1/records: signs and timestamps the hashes of files the account has
 * (src/records.js). One record counts as one capture, with the same checks. The
 * global capture limiter is left out: a record needs no browser.
 */
async function handleCreateFileRecord(request, env, ctx) {
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const cip = await computeCip(env, clientIp);

  if (!(request.headers.get('Content-Type') || '').includes('application/json')) {
    return problemResponse(415, 'Content-Type must be application/json');
  }
  const auth = await verifyAuth(request, env, { requiredScope: 'capture' });
  if (!auth.ok) {
    ctx.waitUntil(log(env, 5, 'security', { event: 'security.auth_fail', reason: auth.reason, keyHashPrefix: auth.keyHashPrefix || null, responseStatus: auth.response.status, cip }) ?? Promise.resolve());
    return auth.response;
  }
  ctx.waitUntil(
    incrementUsage(env.DB, auth.tenantId, { apiCalls: 1 })
      .catch((err) => log(env, 4, 'usage', { event: 'usage.increment_fail', tenantId: auth.tenantId, errorMessage: String(err?.message ?? '').slice(0, 128) })),
  );
  const admission = await admitCapture(env, ctx, auth, clientIp, cip);
  if (admission.response) return admission.response;
  const { rlHeaders, quotaCheck } = admission;

  const text = await readBodyCapped(request, 16 * 1024);
  if (text === null) return problemResponse(413, 'The body is larger than 16 KB. Send hashes, not files.', rlHeaders);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    // Not logged: the parser's message repeats a part of the body
    return problemResponse(400, 'Request body must be valid JSON', rlHeaders);
  }

  const caseCheck = await checkCaptureCase(env, auth.tenantId, body?.caseId);
  if (!caseCheck.ok) return caseRefusalResponse(caseCheck);

  const result = await createFileRecord(env, ctx, auth, body, quotaCheck?.eidasQualified ?? false, caseCheck.caseId);
  if (result.error) return problemResponse(result.status, result.error, rlHeaders);
  return jsonResponse(result.record, 201, { 'Cache-Control': 'private, no-store', ...rlHeaders, ...buildQuotaHeaders(quotaCheck) });
}

async function handleBatchCapture(request, env, ctx) {
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const cip = await computeCip(env, clientIp);

  // Step 1: Content-Type check
  const contentType = request.headers.get('Content-Type') || '';
  if (!contentType.includes('application/json')) {
    return problemResponse(415, 'Content-Type must be application/json');
  }

  // Step 2: Auth check
  const auth = await verifyAuth(request, env, { requiredScope: 'capture' });
  if (!auth.ok) {
    ctx.waitUntil(log(env, 5, 'security', { event: 'security.auth_fail', reason: auth.reason, keyHashPrefix: auth.keyHashPrefix || null, responseStatus: auth.response.status, cip }) ?? Promise.resolve());
    return auth.response;
  }
  const { tenantId, keyName, keyHashPrefix, authMethod } = auth;

  ctx.waitUntil(
    incrementUsage(env.DB, tenantId, { apiCalls: 1 })
      .catch((err) => {
        return log(env, 4, 'usage', { event: 'usage.increment_fail', tenantId, errorMessage: String(err?.message ?? '').slice(0, 128) });
      })
  );

  // Step 3: Parse JSON body (before rate limit -- need batch size)
  let body;
  try {
    body = await request.json();
  } catch {
    return problemResponse(400, 'Request body must be valid JSON');
  }

  // Step 4: Validate batch structure
  if (!body || !Array.isArray(body.urls)) {
    return problemResponse(400, "Field 'urls' is required and must be an array");
  }
  if (body.urls.length === 0) {
    return problemResponse(400, "Field 'urls' must contain at least one item");
  }
  const ABSOLUTE_MAX_BATCH_SIZE = 100;
  const maxBatchSize = Math.min(parseInt(env.MAX_BATCH_SIZE, 10) || 20, ABSOLUTE_MAX_BATCH_SIZE);
  if (body.urls.length > maxBatchSize) {
    return problemResponse(400, `Batch size exceeds the maximum of ${maxBatchSize} items`);
  }
  // Optional qualifiedTimestamp for the whole batch (phase 0285)
  const qualifiedCheck = parseQualifiedTimestamp(body.qualifiedTimestamp, env);
  if (!qualifiedCheck.ok) {
    return problemResponse(qualifiedCheck.status, qualifiedCheck.detail);
  }
  // Optional caseId for the whole batch (phase 0299)
  const caseCheck = await checkCaptureCase(env, tenantId, body.caseId, body.urls.length);
  if (!caseCheck.ok) return caseRefusalResponse(caseCheck);

  // Step 5: Per-tenant rate limit (KV auth: upfront check for entire batch; legacy: single pre-check)
  const rl = await checkCaptureRateLimit(env, auth, clientIp, 'capture', body.urls.length);
  if (rl.exceeded) {
    const limiter = rl.type === 'ip_guard' ? 'capture_per_ip_guard' : rl.type === 'ip' ? 'capture_per_ip' : 'capture_per_tenant';
    ctx.waitUntil(log(env, 4, 'security', { event: 'security.rate_limit', limiter, tenantId, keyName, keyHashPrefix, authMethod, responseStatus: 429, cip }) ?? Promise.resolve());
    if (rl.writePromise) ctx.waitUntil(rl.writePromise);
    const retryAfter = String(rl.resetIn || 60);
    const headers = { 'Retry-After': retryAfter };
    if (rl.limit !== undefined) {
      headers['X-RateLimit-Limit'] = String(rl.limit);
      headers['X-RateLimit-Remaining'] = '0';
      headers['X-RateLimit-Reset'] = retryAfter;
    }
    if (rl.type === 'tenant') {
      return problemResponse(429, 'Per-tenant rate limit exceeded.', headers, { limitType: 'tenant' });
    }
    return problemResponse(429, 'Rate limit exceeded. Try again later.', headers);
  }
  if (rl.writePromise) ctx.waitUntil(rl.writePromise);
  const rlHeaders = {};
  if (rl.limit !== undefined) {
    rlHeaders['X-RateLimit-Limit'] = String(rl.limit);
    rlHeaders['X-RateLimit-Remaining'] = String(rl.remaining);
    rlHeaders['X-RateLimit-Reset'] = String(rl.resetIn);
  }

  // Step 5b: Monthly quota check -- entire batch (KV auth only -- legacy has no D1 tenant record)
  let quotaCheck = null;
  if (authMethod !== 'legacy') {
    quotaCheck = await checkQuota(env.DB, tenantId, body.urls.length);
    const refusal = quotaCheck.allowed ? null : accountRefusalDetail(quotaCheck);
    if (refusal) {
      ctx.waitUntil(log(env, 4, 'security', {
        event: 'security.account_refused', tenantId, keyName, keyHashPrefix, authMethod,
        reason: quotaCheck.reason, responseStatus: 403, cip,
      }) ?? Promise.resolve());
      return problemResponse(403, refusal, rlHeaders);
    }
    if (!quotaCheck.allowed) {
      ctx.waitUntil(log(env, 4, 'security', {
        event: 'security.quota_exceeded',
        tenantId, keyName, keyHashPrefix, authMethod,
        reason: quotaCheck.reason,
        limit: quotaCheck.limit,
        used: quotaCheck.used,
        requested: body.urls.length,
        responseStatus: 429,
        cip,
      }) ?? Promise.resolve());

      const retryAfterDate = new Date(quotaCheck.resetsAt).toUTCString();
      const quotaHeaders = {
        'Retry-After': retryAfterDate,
        ...rlHeaders,
      };
      const isCaptureLimit = quotaCheck.reason === 'capture_limit' || quotaCheck.reason === 'payment_required';
      const detail = quotaLimitDetail(quotaCheck, body.urls.length);

      const limitEmail = limitReachedEmailData(env, quotaCheck);
      if (limitEmail) {
        ctx.waitUntil(dispatchNotification(env, tenantId, 'limit_reached', limitEmail)
          .catch(err => log(env, 4, 'email', { event: 'email.dispatch_error', error: err?.message, tenantId })));
      }
      // A batch bigger than the free captures left (backlog #35)
      const batchEmail = batchRefusedEmailData(env, quotaCheck);
      if (batchEmail) {
        ctx.waitUntil(dispatchNotification(env, tenantId, 'limit_reached', batchEmail, { dedupKey: 'batch_refused' })
          .catch(err => log(env, 4, 'email', { event: 'email.dispatch_error', error: err?.message, tenantId })));
      }

      return problemResponse(429, detail, quotaHeaders, {
        limitType: 'quota',
        quota: {
          limit: quotaCheck.limit,
          used: quotaCheck.used,
          requested: body.urls.length,
          resource: isCaptureLimit ? 'captures' : 'storage',
          resetsAt: quotaCheck.resetsAt,
        },
      });
    }
  }

  // Step 6: Global capacity pre-check
  if (env.GLOBAL_CAPTURE_LIMITER) {
    const { success } = await env.GLOBAL_CAPTURE_LIMITER.limit({ key: 'global' });
    if (!success) {
      ctx.waitUntil(log(env, 4, 'security', { event: 'security.capacity_limit', tenantId, keyName, keyHashPrefix, authMethod, responseStatus: 503, cip }) ?? Promise.resolve());
      return problemResponse(503, 'Service is at capacity. Retry in 10 seconds.', { 'Retry-After': '10' });
    }
  }

  // Step 7: Validate all URLs (structure + SSRF) and collect valid results for bulk threat check
  // Phase 7a: validate, tracking original index for ordering
  const items = new Array(body.urls.length).fill(null);
  const queueMessages = [];
  let rateLimitedStatus = null; // 429 or 503 if a limiter fires mid-batch (legacy auth only)
  const usePerUrlRateLimits = auth.authMethod === 'legacy';
  // validatedItems holds { i, item, result } for each URL that passed SSRF validation
  const validatedItems = [];

  for (let i = 0; i < body.urls.length; i++) {
    const item = body.urls[i];

    // If a rate limit fired on a prior iteration, mark all remaining URLs the same way
    if (rateLimitedStatus !== null) {
      const url = (item && typeof item === 'object' && typeof item.url === 'string') ? item.url : '';
      if (rateLimitedStatus === 429) {
        items[i] = batchItemError(url, 429, 'Rate limit exceeded. Try again later.');
      } else {
        items[i] = batchItemError(url, 503, 'Service is at capacity. Retry in 10 seconds.');
      }
      continue;
    }

    // Per-URL rate limits (legacy auth only -- KV auth uses upfront batch check)
    if (usePerUrlRateLimits && i > 0) {
      if (env.CAPTURE_RATE_LIMITER) {
        const { success } = await env.CAPTURE_RATE_LIMITER.limit({ key: clientIp });
        if (!success) {
          ctx.waitUntil(log(env, 4, 'security', { event: 'security.rate_limit', limiter: 'capture_per_ip', tenantId, keyName, keyHashPrefix, authMethod, responseStatus: 429, cip }) ?? Promise.resolve());
          rateLimitedStatus = 429;
          const url = (item && typeof item === 'object' && typeof item.url === 'string') ? item.url : '';
          items[i] = batchItemError(url, 429, 'Rate limit exceeded. Try again later.');
          continue;
        }
      }
      if (env.GLOBAL_CAPTURE_LIMITER) {
        const { success } = await env.GLOBAL_CAPTURE_LIMITER.limit({ key: 'global' });
        if (!success) {
          ctx.waitUntil(log(env, 4, 'security', { event: 'security.capacity_limit', tenantId, keyName, keyHashPrefix, authMethod, responseStatus: 503, cip }) ?? Promise.resolve());
          rateLimitedStatus = 503;
          const url = (item && typeof item === 'object' && typeof item.url === 'string') ? item.url : '';
          items[i] = batchItemError(url, 503, 'Service is at capacity. Retry in 10 seconds.');
          continue;
        }
      }
    }

    // Validate per-item structure
    if (!item || typeof item !== 'object' || typeof item.url !== 'string') {
      items[i] = batchItemError('', 400, 'Each item must be an object with a string url field');
      continue;
    }

    // SSRF validation
    const result = await validateUrl(item.url);
    if (!result.ok) {
      ctx.waitUntil(log(env, 5, 'security', { event: 'security.ssrf_block', tenantId, keyName, keyHashPrefix, authMethod, responseStatus: result.status, reason: result.detail.startsWith('URL scheme') ? 'url_scheme_not_allowed' : result.detail, cip }) ?? Promise.resolve());
      items[i] = batchItemError(item.url, result.status, result.detail);
      continue;
    }

    validatedItems.push({ i, item, result });
  }

  // Phase 7b: Bulk threat check for all SSRF-validated URLs (single fan-out)
  const validatedUrls = validatedItems.map(v => v.result.url);
  const threatResults = await checkUrls(validatedUrls, env);

  // Log degraded results for monitoring
  for (const [url, threat] of threatResults) {
    if (threat.degraded) {
      ctx.waitUntil(log(env, 4, 'security', {
        event: 'threatcheck.api_fail',
        tenantId, keyName, keyHashPrefix, authMethod,
        context: 'pre_capture',
        reason: threat.reason,
        cip,
      }) ?? Promise.resolve());
    }
  }

  // Phase 7c: Process validated items -- create captures for those that pass threat check
  for (const { i, item, result } of validatedItems) {
    const threat = threatResults.get(result.url) ?? { safe: true };

    if (!threat.safe) {
      ctx.waitUntil(log(env, 5, 'security', {
        event: 'threatcheck.block',
        tenantId, keyName, keyHashPrefix, authMethod,
        threatTypes: threat.threatTypes,
        responseStatus: 422,
        cip,
      }) ?? Promise.resolve());
      items[i] = batchItemError(item.url, 422, 'URL flagged by content security screening');
      continue;
    }

    // Generate capture ID
    const captureId = 'cap_' + crypto.randomUUID().replace(/-/g, '');

    // Write DB record
    try {
      await createCapture(env.DB, captureId, result.url, result.ip, tenantId, null, null, caseCheck.caseId);
    } catch (err) {
      ctx.waitUntil(log(env, 5, 'capture', {
        event: 'capture.kv_create_fail',
        captureId,
        tenantId,
        keyName,
        keyHashPrefix,
        authMethod,
        responseStatus: 500,
        cip,
        errorMessage: String(err?.message ?? '').slice(0, 256),
      }) ?? Promise.resolve());
      items[i] = batchItemError(item.url, 500, 'Could not create capture record');
      continue;
    }

    // Store pre-capture threat check result
    ctx.waitUntil(
      setCaptureThreatCheck(env.DB, captureId, threat.degraded ? 'unavailable' : 'pass')
        .catch(err => log(env, 4, 'capture', { event: 'capture.threat_check_storage_fail', errorMessage: String(err?.message ?? '').slice(0, 128) }))
    );

    // Log accepted and stage for queue dispatch
    ctx.waitUntil(log(env, 3, 'capture', {
      event: 'capture.accepted',
      captureId,
      tenantId,
      keyName,
      keyHashPrefix,
      authMethod,
      responseStatus: 202,
      url: result.url,
      cip,
    }) ?? Promise.resolve());

    queueMessages.push({
      body: {
        captureId, url: result.url, ip: result.ip, tenantId, cip, enqueuedAt: Date.now(),
        qualifiedTimestamps: qualifiedCheck.value ?? quotaCheck?.eidasQualified ?? false,
        source: authMethod === 'session' ? 'dashboard' : 'api',
        ua: request.headers.get('User-Agent')?.slice(0, 256) || undefined,
      },
      // Above the account's captures of this minute (phase 0337)
      delaySeconds: rl.delays?.[queueMessages.length] ?? 0,
    });

    const statusUrl = new URL(`/v1/captures/${captureId}/status`, request.url).href;
    items[i] = batchItemSuccess(result.url, captureId, statusUrl);
  }

  // Enqueue all accepted captures
  if (queueMessages.length > 0) {
    try {
      await env.CAPTURE_QUEUE.sendBatch(queueMessages);
    } catch (err) {
      for (const qm of queueMessages) {
        await failCapture(env.DB, qm.body.captureId, 'Queue dispatch failed', true);
      }
      ctx.waitUntil(log(env, 5, 'capture', {
        event: 'capture.batch_enqueue_fail', tenantId, cip,
        count: queueMessages.length,
        errorMessage: String(err?.message ?? '').slice(0, 256),
      }) ?? Promise.resolve());
      return problemResponse(500, 'Could not dispatch captures');
    }
  }

  // Step 8: Build summary
  const accepted = items.filter(it => it.status === 202).length;
  const failed = items.length - accepted;

  // Step 9: Log batch event
  ctx.waitUntil(log(env, 3, 'capture', {
    event: 'capture.batch',
    tenantId,
    keyName,
    keyHashPrefix,
    authMethod,
    total: items.length,
    accepted,
    failed,
    cip,
  }) ?? Promise.resolve());

  // Step 10: Return 207
  return jsonResponse({
    items,
    summary: { total: items.length, accepted, failed },
    ...(caseCheck.caseId ? { caseId: caseCheck.caseId } : {}),
  }, 207, { ...rlHeaders, ...buildQuotaHeaders(quotaCheck) });
}

async function handleListCaptures(request, env, ctx) {
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const cip = await computeCip(env, clientIp);

  // Step 1: Auth -- provided by the capture GET auth gate in fetch().
  // List endpoint requires tenant auth; gate sets env._captureAuth before reaching here.
  const captureAuth = env._captureAuth;
  const { tenantId, authMethod } = captureAuth;
  const keyName = null;
  const keyHashPrefix = null;
  // Re-assemble auth-like shape for checkCaptureRateLimit compatibility
  const auth = { ok: true, tenantId, authMethod, keyName, keyHashPrefix, scopes: ['read'] };

  ctx.waitUntil(
    incrementUsage(env.DB, tenantId, { apiCalls: 1 })
      .catch((err) => {
        return log(env, 4, 'usage', { event: 'usage.increment_fail', tenantId, errorMessage: String(err?.message ?? '').slice(0, 128) });
      })
  );

  // Step 2: Per-tenant rate limit (dual-layer for KV auth, IP-only for legacy)
  const rl = await checkCaptureRateLimit(env, auth, clientIp, 'list');
  if (rl.exceeded) {
    const limiter = rl.type === 'ip_guard' ? 'capture_per_ip_guard' : rl.type === 'ip' ? 'capture_per_ip' : 'list_per_tenant';
    ctx.waitUntil(log(env, 4, 'security', { event: 'security.rate_limit', limiter, tenantId: auth.tenantId, keyName, keyHashPrefix, authMethod, responseStatus: 429, cip }) ?? Promise.resolve());
    if (rl.writePromise) ctx.waitUntil(rl.writePromise);
    const retryAfter = String(rl.resetIn || 60);
    const headers = { 'Retry-After': retryAfter };
    if (rl.limit !== undefined) {
      headers['X-RateLimit-Limit'] = String(rl.limit);
      headers['X-RateLimit-Remaining'] = '0';
      headers['X-RateLimit-Reset'] = retryAfter;
    }
    if (rl.type === 'tenant') {
      return problemResponse(429, 'Per-tenant rate limit exceeded.', headers, { limitType: 'tenant' });
    }
    return problemResponse(429, 'Rate limit exceeded. Try again later.', headers);
  }
  if (rl.writePromise) ctx.waitUntil(rl.writePromise);
  const rlHeaders = {};
  if (rl.limit !== undefined) {
    rlHeaders['X-RateLimit-Limit'] = String(rl.limit);
    rlHeaders['X-RateLimit-Remaining'] = String(rl.remaining);
    rlHeaders['X-RateLimit-Reset'] = String(rl.resetIn);
  }
  if (env.GLOBAL_CAPTURE_LIMITER) {
    const { success } = await env.GLOBAL_CAPTURE_LIMITER.limit({ key: 'global' });
    if (!success) {
      ctx.waitUntil(log(env, 4, 'security', { event: 'security.capacity_limit', tenantId: auth.tenantId, keyName, keyHashPrefix, authMethod, responseStatus: 503, cip }) ?? Promise.resolve());
      return problemResponse(503, 'Service is at capacity. Retry in 10 seconds.', { 'Retry-After': '10' });
    }
  }

  // Step 3: Parse query params
  const params = new URL(request.url).searchParams;

  // limit: default 20, clamp >100, reject <1 / NaN / non-integer
  let limit = 20;
  const limitParam = params.get('limit');
  if (limitParam !== null) {
    const parsed = Number(limitParam);
    if (!Number.isInteger(parsed) || parsed < 1) {
      return problemResponse(400, "Query parameter 'limit' must be a positive integer.");
    }
    limit = Math.min(parsed, 100);
  }

  // offset: default 0, reject negative / NaN / non-integer
  let offset = 0;
  const offsetParam = params.get('offset');
  if (offsetParam !== null) {
    const parsed = Number(offsetParam);
    if (!Number.isInteger(parsed) || parsed < 0) {
      return problemResponse(400, "Query parameter 'offset' must be a non-negative integer.");
    }
    offset = parsed;
  }

  const statusParam = params.get('status') || undefined;
  if (statusParam !== undefined && !['pending', 'complete', 'failed'].includes(statusParam)) {
    return problemResponse(400, "Query parameter 'status' must be 'pending', 'complete', or 'failed'.");
  }

  // url: optional prefix filter, min 4 chars, max 2048 like a captured URL
  let urlParam;
  const urlRaw = params.get('url');
  if (urlRaw !== null) {
    if (urlRaw.length < 4) {
      return problemResponse(400, "Query parameter 'url' must be at least 4 characters.");
    }
    if (urlRaw.length > 2048) {
      return problemResponse(400, "Query parameter 'url' must be 2048 characters or fewer.");
    }
    urlParam = urlRaw;
  }

  // url_contains: a part of the host or the path (phase 0317)
  const urlContains = params.get('url_contains') ?? undefined;
  if (urlContains !== undefined && (urlContains.trim() === '' || urlContains.length > 2048)) {
    return problemResponse(400, "Query parameter 'url_contains' must be 1 to 2048 characters.");
  }

  // q: words on the page, or a part of the address (phase 0338)
  const q = params.get('q') ?? undefined;
  if (q !== undefined && searchError(q)) return problemResponse(400, `Query parameter 'q' ${searchError(q)}`);

  // created_after / created_before: ISO 8601 strings
  const createdAfter = params.get('created_after') || undefined;
  const createdBefore = params.get('created_before') || undefined;
  if (createdAfter && isNaN(Date.parse(createdAfter))) {
    return problemResponse(400, "Query parameter 'created_after' must be a valid ISO 8601 date.");
  }
  if (createdBefore && isNaN(Date.parse(createdBefore))) {
    return problemResponse(400, "Query parameter 'created_before' must be a valid ISO 8601 date.");
  }
  if (createdAfter && createdBefore && createdBefore <= createdAfter) {
    return problemResponse(400, "Query parameter 'created_before' must be after 'created_after'.");
  }

  // sort: enum
  const sortRaw = params.get('sort');
  let sort = '-created_at';
  if (sortRaw !== null) {
    if (sortRaw !== 'created_at' && sortRaw !== '-created_at') {
      return problemResponse(400, "Query parameter 'sort' must be 'created_at' or '-created_at'.");
    }
    sort = sortRaw;
  }

  // schedule_id: optional exact filter; validated against SCHEDULE_ID_RE before use
  let scheduleIdParam;
  const scheduleIdRaw = params.get('schedule_id');
  if (scheduleIdRaw !== null) {
    if (!SCHEDULE_ID_RE.test(scheduleIdRaw)) {
      return problemResponse(400, "Query parameter 'schedule_id' must be a valid schedule ID (sch_ followed by 32 hex characters).");
    }
    scheduleIdParam = scheduleIdRaw;
  }

  // crawl_id: optional exact filter (phase 0292)
  const crawlIdParam = params.get('crawl_id') ?? undefined;
  if (crawlIdParam !== undefined && !/^crl_[a-f0-9]{32}$/.test(crawlIdParam)) {
    return problemResponse(400, "Query parameter 'crawl_id' must be a valid crawl ID (crl_ followed by 32 hex characters).");
  }

  // changed: only captures whose text differs from the capture before (phase 0292)
  const changedParam = params.get('changed');
  if (changedParam !== null && changedParam !== 'true') {
    return problemResponse(400, "Query parameter 'changed' must be 'true'. Leave it out to get all captures.");
  }

  // host: optional site filter (phase 0220), any case, optional trailing dot
  let hostParam;
  const hostRaw = params.get('host');
  if (hostRaw !== null) {
    hostParam = parseHost(hostRaw);
    if (!hostParam) {
      return problemResponse(400, "Query parameter 'host' must be a host name with an optional port, such as 'example.com' or 'example.com:8443'.");
    }
  }

  // Step 4: Start timer
  const start = Date.now();

  // Step 5: List captures
  let result;
  let found = new Map();
  try {
    result = await listCaptures(env.DB, auth.tenantId, {
      offset,
      limit,
      status: statusParam,
      url: urlParam,
      url_contains: urlContains,
      q,
      created_after: createdAfter,
      created_before: createdBefore,
      sort,
      schedule_id: scheduleIdParam,
      crawl_id: crawlIdParam,
      changed: changedParam === 'true',
      host: hostParam,
    });
    if (q) found = await snippets(env, result.data, q);
  } catch (err) {
    const durationMs = Date.now() - start;
    ctx.waitUntil(log(env, 5, 'capture', { event: 'capture.list_fail', tenantId: auth.tenantId, keyName, keyHashPrefix, authMethod, responseStatus: 500, errorClass: err.constructor.name, durationMs, cip }) ?? Promise.resolve());
    return problemResponse(500, 'Could not list captures');
  }

  // Step 6: Build CaptureSummary projection (exclude ip, artifacts.*, wacz.key)
  const data = result.data.map(r => {
    const summary = {
      id: r.captureId,
      status: r.status,
      url: r.url,
      createdAt: r.createdAt,
    };
    if (r.status === 'complete') {
      summary.completedAt = r.completedAt;
      summary.renderQuality = r.renderQuality ?? 'full';
      if (r.render?.httpStatus) summary.httpStatus = r.render.httpStatus;
      summary.warnings = captureWarnings(r);
      if (r.scheduleId) summary.scheduleId = r.scheduleId;
      if (r.wacz) {
        summary.timestamps = {
          standard: r.wacz.timestampStatus === 'present',
          qualified: r.wacz.qualifiedTimestampStatus === 'present',
        };
      }
    } else if (r.status === 'failed') {
      summary.failedAt = r.failedAt;
      summary.error = r.error;
      summary.retryable = r.retryable;
    } else if (r.status === 'quarantined') {
      summary.quarantineReason = r.quarantineReason;
      summary.quarantinedAt = r.quarantinedAt;
    }
    if (found.has(r.captureId)) summary.snippet = found.get(r.captureId);
    return summary;
  });

  // Step 7: Log success
  const durationMs = Date.now() - start;
  ctx.waitUntil(log(env, 2, 'capture', {
    event: 'capture.list',
    tenantId: auth.tenantId,
    keyName,
    keyHashPrefix,
    authMethod,
    responseStatus: 200,
    resultCount: data.length,
    status: statusParam || 'all',
    offset,
    durationMs,
    cip,
  }) ?? Promise.resolve());

  // Step 8: Return response
  return jsonResponse({ data, pagination: result.pagination }, 200, {
    'Cache-Control': 'private, no-store',
    ...rlHeaders,
  });
}

// ---------------------------------------------------------------------------
// Admin: tenant config
// ---------------------------------------------------------------------------

async function handleGetTenantConfig(request, env, ctx, match) {
  const tenantId = match[1];
  const config = await getTenantConfig(env.DB, tenantId);
  if (!config) {
    return problemResponse(404, 'Tenant configuration not found.');
  }
  return jsonResponse(config);
}

async function handlePutTenantConfig(request, env, ctx, match) {
  const tenantId = match[1];

  const contentType = request.headers.get('Content-Type') || '';
  if (!contentType.includes('application/json')) {
    return problemResponse(415, 'Content-Type must be application/json');
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return problemResponse(400, 'Request body must be valid JSON');
  }

  if (!body || typeof body !== 'object') {
    return problemResponse(400, 'Request body must be a JSON object');
  }

  let saved;
  try {
    saved = await setTenantConfig(env.DB, tenantId, body, 'admin_key');
  } catch (err) {
    if (err.message && (err.message.startsWith('rateLimit.') || err.message.startsWith('quotas.') || err.message.startsWith('schedules.') || err.message.startsWith('Invalid tenantId'))) {
      return problemResponse(400, err.message);
    }
    throw err;
  }
  ctx.waitUntil(log(env, 3, 'admin', {
    event: 'admin.tenant_config_updated',
    tenantId,
    updatedBy: 'admin_key',
  }) ?? Promise.resolve());
  return jsonResponse(saved);
}

/**
 * The answer when there is no such capture: 404, or 410 when its owner deleted it
 * (phase 0355). An authenticated request of another account gets the 404.
 *
 * @param {object} env
 * @param {string} captureId
 * @param {{ tenantId: string }|null|undefined} auth  Of a request that has a key or a session
 */
async function captureNotFound(env, captureId, auth) {
  const deleted = await getDeletedCapture(env.DB, captureId);
  if (deleted && (!auth || deleted.tenantId === auth.tenantId)) return deletedCaptureResponse(deleted.kept);
  return problemResponse(404, 'Capture not found', { 'Cache-Control': 'no-store' });
}

// DELETE /v1/captures/{id} -- the owner deletes a capture (phase 0355)
async function handleDeleteCapture(request, env, ctx, match) {
  const captureId = match[1];
  const auth = await verifyAuth(request, env, { requiredScope: 'capture' });
  if (!auth.ok) return auth.response;

  const { row, refusal } = await deleteOwnCapture(env, auth.tenantId, captureId);
  if (!row) return captureNotFound(env, captureId, auth);
  if (refusal) return problemResponse(409, refusal);

  ctx.waitUntil(log(env, 3, 'capture', {
    event: 'capture.deleted', captureId, tenantId: auth.tenantId, authMethod: auth.authMethod, keyHashPrefix: auth.keyHashPrefix, responseStatus: 204,
  }) ?? Promise.resolve());
  // The capture is gone already, so an error here is logged and changes no answer
  const afterwards = (event, work) => ctx.waitUntil(work.catch((err) => log(env, 4, 'capture', {
    event, captureId, errorMessage: String(err?.message ?? err).slice(0, 200),
  })));
  afterwards('capture.purge_fail', purgeDeletedCapture(env, request, captureId));
  afterwards('capture.compare_next_fail', compareNext(env, row));
  return new Response(null, { status: 204 });
}

// Public endpoint -- no authentication required for individual captures (#169).
// Response MUST NOT include: ip, raw R2 keys (artifacts.* values, wacz.key).
// Static 404 message for all non-200 cases -- no enumeration of ID existence.
// If env._captureAuth is set (authenticated request), enforce tenant isolation so
// authenticated tenants only see their own captures.
async function handleGetCapture(request, env, ctx, match) {
  const captureId = match[1];
  const captureAuth = env._captureAuth;

  // Rate-limit requests without a key per IP, as for artifacts (backlog #64)
  const limited = await limitPublicCaptureRequest(request, env, ctx, captureAuth, 'capture_public');
  if (limited) return limited;

  const record = await getCapture(env.DB, captureId);

  if (!record) return captureNotFound(env, captureId, captureAuth);

  // Tenant isolation: only enforced when the request is authenticated.
  // Public (unauthenticated) requests can access any capture by ID.
  // SECURITY: Return identical 404 for cross-tenant (not 403) to prevent enumeration.
  if (captureAuth && record.tenantId !== captureAuth.tenantId) {
    return problemResponse(404, 'Capture not found', { 'Cache-Control': 'no-store' });
  }

  if (record.status !== 'complete' && record.status !== 'quarantined') {
    return problemResponse(404, 'Capture not found', { 'Cache-Control': 'no-store' });
  }

  // Quarantined captures: return metadata without artifact URLs
  if (record.status === 'quarantined') {
    const body = {
      id: record.captureId,
      status: 'quarantined',
      url: record.url,
      createdAt: record.createdAt,
      completedAt: record.completedAt,
      quarantineReason: record.quarantineReason,
      quarantinedAt: record.quarantinedAt,
      // threatCheck reflects the pre-capture result; re-scan verdict triggered quarantine
      threatCheck: record.threatCheck,
    };
    if (record.captureSettings) body.captureSettings = record.captureSettings;
    return jsonResponse(body, 200, {
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    });
  }

  const base = new URL(request.url).origin;
  const artifactBase = `${base}/v1/captures/${captureId}/artifacts`;

  // A fetch capture (backlog #58) has the fetched file and no screenshot or HTML
  const artifacts = record.artifacts?.resource
    ? { resource: `${artifactBase}/resource` }
    : { screenshot: `${artifactBase}/screenshot`, html: `${artifactBase}/html`, text: `${artifactBase}/text` };
  if (record.artifacts?.headers) {
    artifacts.headers = `${artifactBase}/headers`;
  }
  if (record.artifacts?.screenshotBefore) {
    artifacts.screenshotBefore = `${artifactBase}/screenshot-before`;
  }
  if (record.artifacts?.screenshotUncovered) {
    artifacts.screenshotUncovered = `${artifactBase}/screenshot-uncovered`;
  }
  const more = moreScreenshots(record);
  if (more.length > 0) {
    artifacts.moreScreenshots = more.map(({ name, from, to }) => ({ url: `${artifactBase}/${name}`, from, to }));
  }

  const body = {
    id: record.captureId,
    status: 'complete',
    url: record.url,
    createdAt: record.createdAt,
    completedAt: record.completedAt,
    renderQuality: record.renderQuality ?? 'full',
    warnings: captureWarnings(record),
    artifacts,
  };

  if (record.threatCheck) {
    body.threatCheck = record.threatCheck;
  }

  if (record.render) {
    body.render = record.render;
  }

  if (record.captureSettings) {
    body.captureSettings = record.captureSettings;
  }

  if (record.changeSummary) body.changeSummary = record.changeSummary;
  if (record.scheduleId) body.scheduleId = record.scheduleId;

  if (record.wacz) {
    body.wacz = {
      url: `${artifactBase}/wacz`,
      size: record.wacz.size,
      bundleHash: record.wacz.bundleHash,
      ...(waczFileHash(record.wacz) ? { sha256: waczFileHash(record.wacz) } : {}),
    };
    body.verifyUrl = `${base}/v1/verify/${captureId}`;
    body.certificateUrl = `${base}/v1/captures/${captureId}/certificate`;
    body.timestamps = {
      standard: record.wacz.timestampStatus === 'present',
      qualified: record.wacz.qualifiedTimestampStatus === 'present',
    };
  }

  return jsonResponse(body, 200, {
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  });
}

// Build a descriptive Content-Disposition filename from capture record data.
// Pattern: capture-{domain}-{date}.{ext} (or capture-{domain}-{date}-before.png)
// Falls back to generic names if URL parsing fails.
// File name extensions for a fetch capture's file, by its content type (backlog #58)
const RESOURCE_EXTENSIONS = {
  'application/pdf': 'pdf',
  'application/json': 'json',
  'application/xml': 'xml',
  'text/xml': 'xml',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

function buildArtifactFilename(record, artifactName, contentType) {
  const extensions = {
    html:       'html',
    text:       'txt',
    headers:    'json',
    wacz:       'wacz',
    resource:   RESOURCE_EXTENSIONS[String(contentType ?? '').split(';')[0].trim().toLowerCase()] ?? 'bin',
  };
  const ext = extensions[artifactName] ?? 'png'; // the screenshots

  try {
    const hostname = new URL(record.url).hostname
      .replace(/^www\./, '')
      .toLowerCase()
      .replace(/[^a-z0-9.-]/g, '-')
      .slice(0, 100);

    // SECURITY: sanitize raw DB value before embedding in HTTP header
    const date = (record.createdAt ?? '').slice(0, 10).replace(/[^0-9-]/g, '');

    const suffix = artifactName.match(/^screenshot(-.+)$/)?.[1] ?? '';
    return `capture-${hostname}-${date}${suffix}.${ext}`;
  } catch (_) {
    // URL parse failure or other unexpected error -- use safe generic names
    const generics = {
      html:       'rendered.html',
      text:       'text.txt',
      headers:    'headers.json',
      wacz:       'bundle.wacz',
    };
    return generics[artifactName] ?? `${artifactName}.${ext}`;
  }
}

/**
 * Per-IP limit for a public capture route called without a key: the verify
 * limiter, 60 a minute. Returns the 429 response, or null to go on.
 */
async function limitPublicCaptureRequest(request, env, ctx, captureAuth, limiter) {
  if (captureAuth || !env.VERIFY_RATE_LIMITER) return null;
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const { success } = await env.VERIFY_RATE_LIMITER.limit({ key: clientIp });
  if (success) return null;
  const cip = await computeCip(env, clientIp);
  ctx.waitUntil(log(env, 4, 'security', { event: 'security.rate_limit', limiter, cip }) ?? Promise.resolve());
  return problemResponse(429, 'Rate limit exceeded. Try again later.', { 'Retry-After': '60' });
}

async function handleGetCaptureArtifact(request, env, ctx, match) {
  const captureId = match[1];
  const artifactName = match[2];
  const captureAuth = env._captureAuth;

  // All artifact types are now public (#169).
  // Rate-limit unauthenticated requests per IP using the verify limiter.
  const limited = await limitPublicCaptureRequest(request, env, ctx, captureAuth, 'artifact_public');
  if (limited) return limited;

  const record = await getCapture(env.DB, captureId);

  if (!record) return captureNotFound(env, captureId, captureAuth);

  // Tenant isolation: only enforce when authenticated.
  // Public requests can access any capture's artifacts by capture ID.
  // SECURITY: Return identical 404 for cross-tenant (not 403) to prevent enumeration.
  if (captureAuth && record.tenantId !== captureAuth.tenantId) {
    return problemResponse(404, 'Capture not found', { 'Cache-Control': 'no-store' });
  }

  // Quarantined captures: return 451 before the generic status check
  if (record.status === 'quarantined') {
    return problemResponse(451, 'Capture artifacts restricted due to content security policy', {
      'Cache-Control': 'no-store',
    }, {
      quarantineReason: record.quarantineReason,
      quarantinedAt: record.quarantinedAt,
    });
  }

  // SECURITY ADVISORY: check status === 'complete' same as metadata endpoint
  if (record.status !== 'complete') {
    return problemResponse(404, 'Capture not found', { 'Cache-Control': 'no-store' });
  }

  // The text of a capture from before phase 0335 is worked out from its HTML
  if (artifactName === 'text') {
    if (record.artifacts?.resource) {
      return problemResponse(404, `This capture is a file, so it has no page text. The file is at /v1/captures/${captureId}/artifacts/resource.`, { 'Cache-Control': 'no-store' });
    }
    const text = await storedText(env, record.artifacts);
    if (text === null) return problemResponse(404, 'Capture not found', { 'Cache-Control': 'no-store' });
    const bytes = new TextEncoder().encode(text);
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${buildArtifactFilename(record, artifactName)}"`,
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  // Map kebab artifact names to camelCase KV keys: screenshotBefore, screenshot2
  const artifactKey = artifactName.replace(/-(\w)/, (_, c) => c.toUpperCase());

  const r2Key = artifactName === 'wacz'
    ? record.wacz?.key
    : record.artifacts?.[artifactKey];

  if (!r2Key) {
    return problemResponse(404, 'Capture not found', { 'Cache-Control': 'no-store' });
  }

  const obj = await env.BUCKET.get(r2Key);

  if (obj === null) {
    return problemResponse(404, 'Capture not found', { 'Cache-Control': 'no-store' });
  }

  const contentTypes = {
    html:       'text/plain',       // CRITICAL: never text/html (XSS)
    headers:    'application/json',
    wacz:       'application/wacz+zip',
    // CRITICAL: a fetched file may be HTML or SVG; never serve its own type
    resource:   'application/octet-stream',
  };

  const filename = buildArtifactFilename(record, artifactName, obj.httpMetadata?.contentType);

  // Passed on as it comes: a bundle can have 80 MB
  return new Response(obj.body, {
    status: 200,
    headers: {
      'Content-Type': contentTypes[artifactName] ?? 'image/png', // the screenshots
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': String(obj.size),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

// GET /v1/shared-cases/{token} -- the page of a shared case, for anyone who has
// the link (phase 0302). Never log the path: it holds the token.
async function handleSharedCase(request, env, ctx, match) {
  return await limitPublicCaptureRequest(request, env, ctx, null, 'shared_case') ?? sharedCaseResponse(request, env, match[1]);
}

// The times and authorities of a capture's timestamps are only in its bundle. A
// form without them says where they are, so a bundle that can't be read stops nothing.
async function bundleTimestamps(env, ctx, captureId) {
  let problem;
  try {
    const check = await performVerification({ DB: env.DB, BUCKET: env.BUCKET, SIGNING_KEY: env.SIGNING_KEY }, captureId);
    if (check.ok && check.result.verified) return check.result.capture;
    problem = check.ok ? 'not_verified' : check.reason;
  } catch (err) {
    problem = String(err?.message ?? '').slice(0, 128);
  }
  ctx.waitUntil(log(env, 4, 'verify', { event: 'certificate.no_timestamps', captureId, problem }) ?? Promise.resolve());
  return {};
}

// Public endpoint -- no authentication required (#169).
// Rate-limited per IP using the verify limiter (same as artifact endpoint).
// Returns a deterministic, signed PDF for a certification under FRE 902(13), in
// the form `form` names (phase 0326).
async function handleGetCertificate(request, env, ctx, match) {
  const captureId  = match[1];
  const captureAuth = env._captureAuth;

  // Rate-limit unauthenticated requests per IP.
  const limited = await limitPublicCaptureRequest(request, env, ctx, captureAuth, 'certificate_public');
  if (limited) return limited;

  const form = new URL(request.url).searchParams.get('form') ?? 'requester';
  if (!CERTIFICATE_FORMS.includes(form)) {
    return problemResponse(400, "Query parameter 'form' must be 'requester' or 'qualified-person'.", { 'Cache-Control': 'no-store' });
  }

  const record = await getCapture(env.DB, captureId);

  if (!record) return captureNotFound(env, captureId, captureAuth);

  // Tenant isolation: only enforced when authenticated.
  if (captureAuth && record.tenantId !== captureAuth.tenantId) {
    return problemResponse(404, 'Capture not found', { 'Cache-Control': 'no-store' });
  }

  // 451 for quarantined (before generic status check)
  if (record.status === 'quarantined') {
    return problemResponse(451, 'Capture artifacts restricted due to content security policy', {
      'Cache-Control': 'no-store',
    }, {
      quarantineReason: record.quarantineReason,
      quarantinedAt: record.quarantinedAt,
    });
  }

  if (record.status !== 'complete') {
    return problemResponse(404, 'Capture not found', { 'Cache-Control': 'no-store' });
  }

  if (!record.wacz) {
    return problemResponse(404, 'Certificate not available for this capture', { 'Cache-Control': 'no-store' });
  }

  const signingKeys = await getSigningKeys(env);
  if (!signingKeys) {
    return problemResponse(503, 'Certificate generation unavailable: signing key not configured', {
      'Cache-Control': 'no-store',
    });
  }

  const origin = new URL(request.url).origin;
  const timestamps = await bundleTimestamps(env, ctx, captureId);
  const { pdfBytes, signature } = await generateCertificate(record, signingKeys, origin, { form, timestamps });

  return new Response(pdfBytes, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="certificate-${captureId}${form === 'requester' ? '' : `-${form}`}.pdf"`,
      'Content-Length': String(pdfBytes.length),
      // Same bytes for the same capture and version of WRL; the text can change with a release
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'X-Signature-Ed25519, X-Signature-Key-Id',
      'X-Signature-Ed25519': signature,
      'X-Signature-Key-Id': signingKeys.keyId,
    },
  });
}

// Authenticated endpoint -- requires read scope.
// Compares two captures owned by the authenticated tenant and returns a
// structured diff across HTML, screenshot, and headers.
// Returns 404 (not 403) for cross-tenant or missing captures (no enumeration).
// Returns 451 if either capture is quarantined.
async function handleDiffCaptures(request, env, ctx, match) {
  const start = Date.now();
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const cip = await computeCip(env, clientIp);

  // Step 1: Auth -- required, read scope.
  // The fetch() gate runs optional auth for all /v1/captures/* GET routes.
  // If credentials were absent, env._captureAuth is unset → enforce 401 here.
  // If credentials were present but invalid, fetch() already returned 401.
  const captureAuth = env._captureAuth;
  if (!captureAuth) {
    ctx.waitUntil(log(env, 5, 'security', { event: 'security.auth_fail', reason: 'missing_credentials', responseStatus: 401, cip }) ?? Promise.resolve());
    return problemResponse(401, 'Authentication required.');
  }
  const { tenantId, authMethod } = captureAuth;
  const keyName = null;
  const keyHashPrefix = null;
  // Re-assemble auth-like shape for checkCaptureRateLimit compatibility
  const auth = { ok: true, tenantId, authMethod, keyName, keyHashPrefix, scopes: ['read'] };

  ctx.waitUntil(
    incrementUsage(env.DB, tenantId, { apiCalls: 1 })
      .catch((err) => {
        return log(env, 4, 'usage', { event: 'usage.increment_fail', tenantId, errorMessage: String(err?.message ?? '').slice(0, 128) });
      })
  );

  // Step 2: Per-tenant rate limit (dual-layer for KV auth, IP-only for legacy)
  const rl = await checkCaptureRateLimit(env, auth, clientIp, 'capture');
  if (rl.exceeded) {
    const limiter = rl.type === 'ip_guard' ? 'capture_per_ip_guard' : rl.type === 'ip' ? 'capture_per_ip' : 'capture_per_tenant';
    ctx.waitUntil(log(env, 4, 'security', { event: 'security.rate_limit', limiter, tenantId, keyName, keyHashPrefix, authMethod, responseStatus: 429, cip }) ?? Promise.resolve());
    if (rl.writePromise) ctx.waitUntil(rl.writePromise);
    const retryAfter = String(rl.resetIn || 60);
    const headers = { 'Retry-After': retryAfter };
    if (rl.limit !== undefined) {
      headers['X-RateLimit-Limit'] = String(rl.limit);
      headers['X-RateLimit-Remaining'] = '0';
      headers['X-RateLimit-Reset'] = retryAfter;
    }
    if (rl.type === 'tenant') {
      return problemResponse(429, 'Per-tenant rate limit exceeded.', headers, { limitType: 'tenant' });
    }
    return problemResponse(429, 'Rate limit exceeded. Try again later.', headers);
  }
  if (rl.writePromise) ctx.waitUntil(rl.writePromise);

  if (env.GLOBAL_CAPTURE_LIMITER) {
    const { success } = await env.GLOBAL_CAPTURE_LIMITER.limit({ key: 'global' });
    if (!success) {
      ctx.waitUntil(log(env, 4, 'security', { event: 'security.capacity_limit', tenantId, keyName, keyHashPrefix, authMethod, responseStatus: 503, cip }) ?? Promise.resolve());
      return problemResponse(503, 'Service is at capacity. Retry in 10 seconds.', { 'Retry-After': '10' });
    }
  }

  // Step 3: Extract and validate capture IDs from route match
  const id1 = match[1]; // base
  const id2 = match[2]; // target

  if (id1 === id2) {
    return problemResponse(400, 'Cannot diff a capture with itself.');
  }

  // Step 4: Parse ?include query param
  const url = new URL(request.url);
  const VALID_SECTIONS = new Set(['summary', 'html', 'screenshot', 'headers', 'text']);
  const rawInclude = url.searchParams.get('include') || 'summary,html,screenshot,headers';
  const include = new Set(rawInclude.split(',').map((s) => s.trim()).filter(Boolean));

  for (const section of include) {
    if (!VALID_SECTIONS.has(section)) {
      return problemResponse(400, `Unknown section: '${section}'. Valid values: summary, html, screenshot, headers, text.`);
    }
  }
  // summary is always included
  include.add('summary');

  // Step 5: Fetch both capture records
  const [base, target] = await Promise.all([
    getCapture(env.DB, id1),
    getCapture(env.DB, id2),
  ]);

  // Tenant isolation + existence + status checks -- identical 404 for all failure cases (no enumeration)
  const notFound = problemResponse(404, 'Capture not found', { 'Cache-Control': 'no-store' });

  if (!base || !target) return captureNotFound(env, base ? id2 : id1, { tenantId });
  if (base.tenantId !== tenantId || target.tenantId !== tenantId) return notFound;

  // Check for quarantine before status check (451 takes precedence over 404)
  if (base.status === 'quarantined' || target.status === 'quarantined') {
    return problemResponse(451, 'Capture artifacts restricted due to content security policy', {
      'Cache-Control': 'no-store',
    });
  }

  if (base.status !== 'complete') return notFound;
  if (target.status !== 'complete') return notFound;

  // Step 6: Fetch artifacts from R2 for requested sections
  let baseHtml = null;
  let targetHtml = null;
  let htmlTruncated = false;
  let baseHeadersRaw = null;
  let targetHeadersRaw = null;
  let baseScreenshotHash = null;
  let targetScreenshotHash = null;

  const SIZE_GUARD = 2 * 1024 * 1024; // 2 MB

  if (include.has('html') || include.has('text')) {
    const baseHtmlKey = base.artifacts?.html;
    const targetHtmlKey = target.artifacts?.html;

    if (baseHtmlKey && targetHtmlKey) {
      // Size guard: use head() to avoid fetching large bodies unnecessarily
      const [baseMeta, targetMeta] = await Promise.all([
        env.BUCKET.head(baseHtmlKey),
        env.BUCKET.head(targetHtmlKey),
      ]);

      if ((baseMeta?.size ?? 0) > SIZE_GUARD || (targetMeta?.size ?? 0) > SIZE_GUARD) {
        htmlTruncated = true;
      } else {
        const [baseObj, targetObj] = await Promise.all([
          env.BUCKET.get(baseHtmlKey),
          env.BUCKET.get(targetHtmlKey),
        ]);
        if (baseObj) baseHtml = await baseObj.text();
        if (targetObj) targetHtml = await targetObj.text();
      }
    }
  }

  if (include.has('headers')) {
    const baseHeadersKey = base.artifacts?.headers;
    const targetHeadersKey = target.artifacts?.headers;

    const [baseHeadersObj, targetHeadersObj] = await Promise.all([
      baseHeadersKey ? env.BUCKET.get(baseHeadersKey) : Promise.resolve(null),
      targetHeadersKey ? env.BUCKET.get(targetHeadersKey) : Promise.resolve(null),
    ]);

    if (baseHeadersObj) {
      try { baseHeadersRaw = JSON.parse(await baseHeadersObj.text()); } catch (err) {
        log(env, 4, 'capture', { event: 'capture.diff_headers_parse_fail', captureId: id1, errorMessage: String(err?.message ?? '').slice(0, 128) });
      }
    }
    if (targetHeadersObj) {
      try { targetHeadersRaw = JSON.parse(await targetHeadersObj.text()); } catch (err) {
        log(env, 4, 'capture', { event: 'capture.diff_headers_parse_fail', captureId: id2, errorMessage: String(err?.message ?? '').slice(0, 128) });
      }
    }
  }

  if (include.has('screenshot')) {
    const baseScreenshotKey = base.artifacts?.screenshot;
    const targetScreenshotKey = target.artifacts?.screenshot;

    // Hash-only comparison via head() -- never fetch full screenshot bodies
    const [baseMeta, targetMeta] = await Promise.all([
      baseScreenshotKey ? env.BUCKET.head(baseScreenshotKey) : Promise.resolve(null),
      targetScreenshotKey ? env.BUCKET.head(targetScreenshotKey) : Promise.resolve(null),
    ]);

    // Use etag as the hash; R2 returns etag for all objects
    baseScreenshotHash = baseMeta?.etag ?? null;
    targetScreenshotHash = targetMeta?.etag ?? null;
  }

  // Step 7: Compute diffs
  const htmlDiff = include.has('html')
    ? (htmlTruncated
        ? { changed: true, truncated: true, stats: { additions: 0, deletions: 0 }, hunks: [] }
        : diffHtml(baseHtml ?? '', targetHtml ?? ''))
    : null;

  const headersDiff = include.has('headers')
    ? diffHeaders(baseHeadersRaw, targetHeadersRaw)
    : null;

  const screenshotDiff = include.has('screenshot')
    ? diffScreenshot(baseScreenshotHash, targetScreenshotHash)
    : null;

  // Text diff (sites PR 12): the text the change detection hashes
  const textDiff = include.has('text')
    ? (htmlTruncated
        ? { changed: true, stats: { addedWords: 0, removedWords: 0 }, segments: [], truncated: true }
        : diffText(pageText(baseHtml ?? ''), pageText(targetHtml ?? '')))
    : null;

  // Step 8: Build summary using effective diffs for all sections (null = not included)
  const summaryHtmlDiff = htmlDiff ?? { changed: false, stats: { additions: 0, deletions: 0 } };
  const summaryHeadersDiff = headersDiff ?? { changed: false, added: [], removed: [], modified: [] };
  const summaryScreenshotDiff = screenshotDiff ?? { changed: false };
  const changeSummary = computeChangeSummary(summaryHtmlDiff, summaryHeadersDiff, summaryScreenshotDiff);

  // Step 9: Assemble response
  const responseBody = {
    base: {
      id: base.captureId,
      url: base.url,
      createdAt: base.createdAt,
      completedAt: base.completedAt,
    },
    target: {
      id: target.captureId,
      url: target.url,
      createdAt: target.createdAt,
      completedAt: target.completedAt,
    },
    summary: {
      changed: changeSummary.changed,
      sections: {
        html: changeSummary.html,
        screenshot: changeSummary.screenshot,
        headers: changeSummary.headers,
      },
    },
  };

  if (include.has('html') && htmlDiff !== null) {
    responseBody.html = htmlDiff;
  }
  if (include.has('screenshot') && screenshotDiff !== null) {
    responseBody.screenshot = screenshotDiff;
  }
  if (include.has('headers') && headersDiff !== null) {
    responseBody.headers = headersDiff;
  }
  if (textDiff !== null) {
    responseBody.text = textDiff;
    responseBody.summary.sections.text = { changed: textDiff.changed };
  }

  ctx.waitUntil(log(env, 3, 'diff', {
    event: 'diff.computed',
    tenantId,
    captureId1: id1,
    captureId2: id2,
    durationMs: Date.now() - start,
    sections: Array.from(include),
    changed: changeSummary.changed,
  }) ?? Promise.resolve());

  return jsonResponse(responseBody, 200, { 'Cache-Control': 'no-store' });
}

/** GET /v1/crawls/{crawlId}/manifest: public, like the bundle of a capture. */
async function handleGetCrawlManifest(request, env, ctx, match) {
  return await limitPublicCaptureRequest(request, env, ctx, null, 'crawl_manifest') ?? crawlListResponse(env, match[1]);
}

async function handleVerifyCrawl(request, env, ctx, match) {
  return await limitPublicCaptureRequest(request, env, ctx, null, 'verify_crawl') ?? crawlVerifyResponse(request, env, ctx, match[1]);
}

function handleWrongVerifyLink(request) {
  return wantsHtml(request) ? noRecordResponse() : problemResponse(404, 'The requested resource does not exist.');
}

// Public endpoint -- no authentication. Rate-limited per IP.
// Caches verified results publicly; non-verified results are not cached.
async function handleVerifyCapture(request, env, ctx, match) {
  const start = Date.now();
  const captureId = match[1];
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const cip = await computeCip(env, clientIp);

  // Determine content type early for logging (Accept negotiation; link-preview
  // clients get the page so a shared link shows a card)
  const contentType = wantsHtml(request) ? 'html' : 'json';

  // Cache status tracking for logging and headers
  let cacheStatus = 'bypass';

  // Helper: build a response with Server-Timing and X-WRL-Cache headers appended
  const withInstrumentHeaders = (response, originDurationMs) => {
    const durationMs = Date.now() - start;
    const headers = new Headers(response.headers);
    const timingParts = [`cache;desc="${cacheStatus.toUpperCase()}"`];
    if (originDurationMs !== undefined) timingParts.push(`origin;dur=${originDurationMs}`);
    timingParts.push(`total;dur=${durationMs}`);
    headers.set('Server-Timing', timingParts.join(', '));
    headers.set('X-WRL-Cache', cacheStatus.toUpperCase());
    return new Response(response.body, { status: response.status, headers });
  };

  // Step 1: Rate limit check
  // CF-Connecting-IP is always present in production Workers; 'unknown' fallback
  // applies only in local dev, where all requests share one bucket.
  if (env.VERIFY_RATE_LIMITER) {
    const { success } = await env.VERIFY_RATE_LIMITER.limit({ key: clientIp });
    if (!success) {
      ctx.waitUntil(log(env, 4, 'security', { event: 'security.rate_limit', limiter: 'verify', cip }) ?? Promise.resolve());
      const durationMs = Date.now() - start;
      ctx.waitUntil(log(env, 4, 'verify', { event: 'verify.request', captureId, responseStatus: 429, durationMs, verified: null, contentType, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
      return withInstrumentHeaders(problemResponse(429, 'Rate limit exceeded. Try again later.', { 'Retry-After': '60' }));
    }
  }

  // Step 1b: Quarantine check -- must happen before cache AND performVerification.
  // A quarantined capture must never be served from cache.
  const qRecord = await getCapture(env.DB, captureId);
  if (qRecord && qRecord.status === 'quarantined') {
    const durationMs = Date.now() - start;
    ctx.waitUntil(log(env, 4, 'verify', { event: 'verify.request', captureId, responseStatus: 451, durationMs, verified: null, contentType, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
    return withInstrumentHeaders(problemResponse(451, 'Capture artifacts restricted due to content security policy', {
      'Cache-Control': 'no-store',
    }, {
      quarantineReason: qRecord.quarantineReason,
      quarantinedAt: qRecord.quarantinedAt,
    }));
  }

  // Before the cache too: a deleted capture's page may still be in it
  const deleted = qRecord ? null : await getDeletedCapture(env.DB, captureId);
  if (deleted) {
    const durationMs = Date.now() - start;
    ctx.waitUntil(log(env, 3, 'verify', { event: 'verify.request', captureId, responseStatus: 410, durationMs, verified: null, contentType, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
    return withInstrumentHeaders(deletedCaptureResponse(deleted.kept, { html: contentType === 'html' }));
  }

  // A quote to look for in the text of the page (phase 0336)
  const quote = (new URL(request.url).searchParams.get('quote') ?? '').trim();
  if (quote.length > MAX_QUOTE || (quote && isEmptyQuote(quote))) {
    const durationMs = Date.now() - start;
    ctx.waitUntil(log(env, 3, 'verify', { event: 'verify.request', captureId, responseStatus: 400, durationMs, verified: null, contentType, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
    return withInstrumentHeaders(problemResponse(400, quote.length > MAX_QUOTE
      ? 'A quote can have up to 1,000 characters. Check a longer one in parts.'
      : 'The quote has nothing but white space and quotation marks.', { 'Cache-Control': 'no-store' }));
  }

  // Step 1c: Cache check -- after quarantine to prevent serving cached verified
  // responses for quarantined captures. Workers Cache API per-colo. An answer
  // with words of the page isn't cached, so it is gone when the capture is.
  const cache = quote ? null : getCache(env);
  const cacheKey = buildCacheKey(request);
  const cached = cache ? await cache.match(cacheKey) : undefined;
  if (cached) {
    cacheStatus = 'hit';
    const durationMs = Date.now() - start;
    ctx.waitUntil(log(env, 3, 'verify', { event: 'verify.request', captureId, responseStatus: cached.status, durationMs, verified: true, contentType, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
    return withInstrumentHeaders(new Response(cached.body, { status: cached.status, headers: new Headers(cached.headers) }));
  }

  // Steps 2-6: Delegate to shared orchestrator (KV lookup, key resolution, R2, verify)
  const originStart = Date.now();
  const verification = await performVerification({ DB: env.DB, BUCKET: env.BUCKET, SIGNING_KEY: env.SIGNING_KEY }, captureId);

  if (!verification.ok) {
    if (verification.reason === 'not_found') {
      const durationMs = Date.now() - start;
      ctx.waitUntil(log(env, 3, 'verify', { event: 'verify.request', captureId, responseStatus: 404, durationMs, verified: null, contentType, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
      return withInstrumentHeaders(contentType === 'html' ? noRecordResponse() : problemResponse(404, 'Capture not found', { 'Cache-Control': 'no-store' }));
    }
    if (verification.reason === 'key_unavailable') {
      ctx.waitUntil(log(env, 5, 'security', {
        event: 'signing.key_unavailable',
        reason: verification.detail,
        captureId,
        cip,
      }) ?? Promise.resolve());
      const durationMs = Date.now() - start;
      ctx.waitUntil(log(env, 5, 'verify', { event: 'verify.request', captureId, responseStatus: 503, durationMs, verified: null, contentType, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
      return withInstrumentHeaders(problemResponse(503, 'Verification service is not configured'));
    }
    if (verification.reason === 'r2_missing') {
      // Data loss: WACZ key recorded in KV but object missing from R2.
      // Return a verification result (not 500) -- this is an observable fact.
      const { record } = verification;
      const durationMs = Date.now() - start;
      ctx.waitUntil(log(env, 3, 'verify', { event: 'verify.request', captureId, responseStatus: 200, durationMs, verified: false, contentType, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
      return withInstrumentHeaders(jsonResponse({
        verified: false,
        capture: { id: record.captureId, url: record.url, createdAt: record.createdAt, completedAt: record.completedAt, renderQuality: record.renderQuality ?? 'full' },
        signing: null,
        checks: [
          { name: 'artifactHashes', status: 'fail', detail: 'WACZ bundle not found in storage' },
          { name: 'bundleHash',     status: 'fail', detail: 'WACZ bundle not found in storage' },
          { name: 'signature',      status: 'fail', detail: 'WACZ bundle not found in storage' },
        ],
      }, 200, { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }));
    }
    if (verification.reason === 'too_large') {
      const durationMs = Date.now() - start;
      ctx.waitUntil(log(env, 4, 'verify', { event: 'verify.request', captureId, responseStatus: 422, durationMs, verified: null, contentType, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
      return withInstrumentHeaders(problemResponse(422, 'WACZ bundle exceeds maximum verifiable size'));
    }
    const durationMs = Date.now() - start;
    ctx.waitUntil(log(env, 5, 'verify', { event: 'verify.request', captureId, responseStatus: 500, durationMs, verified: null, contentType, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
    return withInstrumentHeaders(problemResponse(500, 'Verification error'));
  }

  const { record, result } = verification;

  // Step 7: Build response body
  const body = {
    verified: result.verified,
    capture: {
      id: record.captureId,
      url: record.url,
      createdAt: record.createdAt,
      completedAt: record.completedAt,
      renderQuality: record.renderQuality ?? 'full',
    },
    signing: result.capture || null,
    checks: result.checks,
  };

  if (record.captureSettings) {
    body.captureSettings = record.captureSettings;
  }

  if (quote) {
    const text = await storedText(env, record.artifacts);
    const place = text === null ? null : findQuote(text, quote);
    body.quote = { text: quote, found: text === null ? null : place !== null, ...place };
  }

  // Step 8: Cache-Control -- only cache verified results
  const cacheControl = result.verified && !quote
    ? 'public, max-age=86400, stale-while-revalidate=604800'
    : 'no-store';

  cacheStatus = result.verified && !quote ? 'miss' : 'bypass';
  const originDurationMs = Date.now() - originStart;
  const durationMs = Date.now() - start;
  ctx.waitUntil(log(env, 3, 'verify', { event: 'verify.request', captureId, responseStatus: 200, durationMs, originDurationMs, verified: result.verified, contentType, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());

  // Step 9: Content negotiation -- serve HTML to browsers
  if (contentType === 'html') {
    // An authority's time is there only when its timestamp passed the check
    const { signedAt, timestamp, qualifiedTimestamp } = result.capture ?? {};
    const confirmedTime = (timestamp ?? qualifiedTimestamp)?.genTime;
    const card = {
      url: record.url,
      completedAt: record.completedAt,
      verified: result.verified,
      since: confirmedTime ?? signedAt ?? record.completedAt,
      timeConfirmed: Boolean(confirmedTime),
      httpStatus: record.render?.httpStatus,
      fileHash: waczFileHash(record.wacz),
      keyId: record.wacz.keyId,
    };
    const htmlResp = withInstrumentHeaders(htmlVerifyResponse(captureId, new URL(request.url).origin, cacheControl, card, body.quote), originDurationMs);
    if (result.verified) {
      const toCache = new Response(htmlResp.body, { status: htmlResp.status, headers: new Headers(htmlResp.headers) });
      if (cache) ctx.waitUntil(cache.put(cacheKey, toCache.clone()));
      return toCache;
    }
    return htmlResp;
  }

  const jsonResp = withInstrumentHeaders(jsonResponse(body, 200, {
    'Cache-Control': cacheControl,
    'Access-Control-Allow-Origin': '*',
    'Vary': 'Accept',
  }), originDurationMs);

  // Cache only verified responses (immutable once verified)
  if (result.verified) {
    const toCache = new Response(jsonResp.body, { status: jsonResp.status, headers: new Headers(jsonResp.headers) });
    if (cache) ctx.waitUntil(cache.put(cacheKey, toCache.clone()));
    return toCache;
  }

  return jsonResp;
}

async function handleGetSigningKey(request, env, ctx) {
  const start = Date.now();
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const cip = await computeCip(env, clientIp);
  let cacheStatus = 'bypass';

  const withTimingHeader = (response, originDur) => {
    const durationMs = Date.now() - start;
    const headers = new Headers(response.headers);
    const parts = [`cache;desc="${cacheStatus.toUpperCase()}"`];
    if (originDur !== undefined) parts.push(`origin;dur=${originDur}`);
    parts.push(`total;dur=${durationMs}`);
    headers.set('Server-Timing', parts.join(', '));
    return new Response(response.body, { status: response.status, headers });
  };

  if (env.VERIFY_RATE_LIMITER) {
    const { success } = await env.VERIFY_RATE_LIMITER.limit({ key: clientIp });
    if (!success) {
      ctx.waitUntil(log(env, 4, 'security', { event: 'security.rate_limit', limiter: 'signing_key', cip }) ?? Promise.resolve());
      const durationMs = Date.now() - start;
      ctx.waitUntil(log(env, 4, 'verify', { event: 'signing_key.request', responseStatus: 429, durationMs, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
      return withTimingHeader(problemResponse(429, 'Rate limit exceeded. Try again later.', { 'Retry-After': '60' }));
    }
  }

  // Cache check for signing key
  const cache = getCache(env);
  const cacheKey = buildSimpleCacheKey(request);
  const cached = cache ? await cache.match(cacheKey) : undefined;
  if (cached) {
    cacheStatus = 'hit';
    const durationMs = Date.now() - start;
    ctx.waitUntil(log(env, 3, 'verify', { event: 'signing_key.request', responseStatus: 200, durationMs, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
    return withTimingHeader(new Response(cached.body, { status: cached.status, headers: new Headers(cached.headers) }));
  }

  const keys = await getSigningKeys(env);
  if (!keys) {
    ctx.waitUntil(log(env, 5, 'security', {
      event: 'signing.key_unavailable',
      reason: env.SIGNING_KEY ? 'key_invalid' : 'key_absent',
      cip,
    }) ?? Promise.resolve());
    const durationMs = Date.now() - start;
    ctx.waitUntil(log(env, 5, 'verify', { event: 'signing_key.request', responseStatus: 503, durationMs, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
    return withTimingHeader(problemResponse(503, 'Signing is not configured'));
  }

  // Use Array.from to avoid spread operator RangeError on large arrays
  const publicKeyBase64 = btoa(Array.from(keys.publicKeyBytes.slice()).map(b => String.fromCharCode(b)).join(''));

  cacheStatus = 'miss';
  const durationMs = Date.now() - start;
  ctx.waitUntil(log(env, 3, 'verify', { event: 'signing_key.request', responseStatus: 200, durationMs, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());

  const resp = jsonResponse({ algorithm: 'Ed25519', publicKey: publicKeyBase64, keyId: keys.keyId }, 200, {
    'Cache-Control': 'public, max-age=3600, stale-while-revalidate=300',
    'Access-Control-Allow-Origin': '*',
  });
  const toCache = new Response(resp.body, { status: resp.status, headers: new Headers(resp.headers) });
  if (cache) ctx.waitUntil(cache.put(cacheKey, toCache.clone()));
  return withTimingHeader(toCache);
}

async function handleGetSigningKeys(request, env, ctx) {
  const start = Date.now();
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const cip = await computeCip(env, clientIp);
  let cacheStatus = 'bypass';

  const withTimingHeader = (response, originDur) => {
    const durationMs = Date.now() - start;
    const headers = new Headers(response.headers);
    const parts = [`cache;desc="${cacheStatus.toUpperCase()}"`];
    if (originDur !== undefined) parts.push(`origin;dur=${originDur}`);
    parts.push(`total;dur=${durationMs}`);
    headers.set('Server-Timing', parts.join(', '));
    return new Response(response.body, { status: response.status, headers });
  };

  if (env.VERIFY_RATE_LIMITER) {
    const { success } = await env.VERIFY_RATE_LIMITER.limit({ key: clientIp });
    if (!success) {
      ctx.waitUntil(log(env, 4, 'security', { event: 'security.rate_limit', limiter: 'signing_keys', cip }) ?? Promise.resolve());
      const durationMs = Date.now() - start;
      ctx.waitUntil(log(env, 4, 'verify', { event: 'signing_keys.request', responseStatus: 429, durationMs, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
      return withTimingHeader(problemResponse(429, 'Rate limit exceeded. Try again later.', { 'Retry-After': '60' }));
    }
  }

  // Cache check for signing keys
  const cache = getCache(env);
  const cacheKey = buildSimpleCacheKey(request);
  const cached = cache ? await cache.match(cacheKey) : undefined;
  if (cached) {
    cacheStatus = 'hit';
    const durationMs = Date.now() - start;
    ctx.waitUntil(log(env, 3, 'verify', { event: 'signing_keys.request', responseStatus: 200, durationMs, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
    return withTimingHeader(new Response(cached.body, { status: cached.status, headers: new Headers(cached.headers) }));
  }

  const originStart = Date.now();
  const archived = await listArchivedSigningKeys(env.DB);
  const originDur = Date.now() - originStart;

  let keys;
  try {
    keys = publishedKeys(archived, (await getSigningKeys(env))?.keyId, env.COMPROMISED_KEYS);
  } catch (err) {
    // Rather no list than one that hides a compromised key
    ctx.waitUntil(log(env, 5, 'security', { event: 'signing.compromised_keys_invalid', errorMessage: String(err?.message ?? '').slice(0, 200), cip }) ?? Promise.resolve());
    const durationMs = Date.now() - start;
    ctx.waitUntil(log(env, 5, 'verify', { event: 'signing_keys.request', responseStatus: 503, durationMs, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());
    return withTimingHeader(problemResponse(503, 'The list of signing keys is not configured correctly'));
  }

  cacheStatus = 'miss';
  const durationMs = Date.now() - start;
  ctx.waitUntil(log(env, 3, 'verify', { event: 'signing_keys.request', responseStatus: 200, durationMs, cacheStatus, colo: request.cf?.colo, cip }) ?? Promise.resolve());

  const resp = jsonResponse({ keys }, 200, {
    'Cache-Control': 'public, max-age=3600, stale-while-revalidate=300',
    'Access-Control-Allow-Origin': '*',
  });
  const toCache = new Response(resp.body, { status: resp.status, headers: new Headers(resp.headers) });
  if (cache) ctx.waitUntil(cache.put(cacheKey, toCache.clone()));
  return withTimingHeader(toCache, originDur);
}

async function handleCaptureStatus(request, env, ctx, match) {
  // match[1] is validated by regex: cap_[a-f0-9]{32}
  const captureId = match[1];
  const captureAuth = env._captureAuth;

  // Rate-limit requests without a key per IP, as for artifacts (backlog #64)
  const limited = await limitPublicCaptureRequest(request, env, ctx, captureAuth, 'status_public');
  if (limited) return limited;

  const record = await getCapture(env.DB, captureId);

  // Public endpoint (#169): no auth required for individual captures.
  // If env._captureAuth is set (authenticated request), enforce tenant isolation.
  // SECURITY: Return identical 404 for cross-tenant (not 403) to prevent enumeration.
  if (!record) return captureNotFound(env, captureId, captureAuth);
  if (captureAuth && record.tenantId !== captureAuth.tenantId) {
    return problemResponse(404, 'Capture not found');
  }

  const headers = { 'Cache-Control': 'no-store' };
  // A capture that is not complete has no public record, so only its owner
  // gets the address back (phase 0332)
  const asked = captureAuth ? { url: record.url, createdAt: record.createdAt } : {};

  if (record.status === 'pending') {
    return jsonResponse({ id: captureId, status: 'pending', ...asked }, 200, {
      ...headers,
      'Retry-After': '10',
    });
  }

  if (record.status === 'quarantined') {
    return jsonResponse({
      id: captureId,
      status: 'quarantined',
      quarantineReason: record.quarantineReason,
      quarantinedAt: record.quarantinedAt,
    }, 200, headers);
  }

  if (record.status === 'complete') {
    const captureUrl = new URL(`/v1/captures/${captureId}`, request.url).href;
    const httpStatus = record.render?.httpStatus;
    return jsonResponse({ id: captureId, status: 'complete', captureUrl, ...(httpStatus ? { httpStatus } : {}), warnings: captureWarnings(record) }, 200, headers);
  }

  // failed
  return jsonResponse({
    id: captureId,
    status: 'failed',
    error: record.error,
    retryable: record.retryable,
    ...asked,
    ...(captureAuth ? { failedAt: record.failedAt } : {}),
  }, 200, headers);
}

