// tva
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parse } from 'yaml';
import { describe, it, expect } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const specPath = resolve(__dirname, '../openapi.yaml');
const mcpSourcePath = resolve(__dirname, '../src/mcp.js');
const mcpDocsPath = resolve(__dirname, '../site/content/mcp.md');

function extractOperationIds(spec) {
  const ids = [];
  for (const pathItem of Object.values(spec.paths ?? {})) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']) {
      const op = pathItem[method];
      if (op?.operationId) {
        ids.push(op.operationId);
      }
    }
  }
  return ids;
}

// Map of MCP tool name -> OpenAPI operationId it covers
const TOOL_TO_OPERATION = {
  capture_url: 'createCapture',
  batch_capture: 'batchCapture',
  read_sitemap: 'readSitemap',
  get_capture: 'getCapture',
  list_captures: 'listCaptures',
  verify_capture: 'verifyCapture',
  diff_captures: 'diffCaptures',
  get_usage: 'getAccountUsage',
  list_schedules: 'listSchedules',
  create_schedule: 'createSchedule',
  delete_schedule: 'deleteSchedule',
  update_schedule: 'updateSchedule',
  set_change_notifications: 'putChangeNotification',
  get_certificate: 'getCaptureCertificate',
  list_sites: 'listSites',
  list_site_pages: 'listSitePages',
  check_site: 'checkSite',
  get_page_history: 'getPageHistory',
  list_site_changes: 'listSiteChanges',
  create_file_record: 'createFileRecord',
  get_file_record: 'getFileRecord',
  create_case: 'createCase',
  list_cases: 'listCases',
  get_case: 'getCase',
  add_to_case: 'addCaseCaptures',
  start_crawl: 'createCrawl',
  get_crawl: 'getCrawl',
  list_crawls: 'listCrawls',
  cancel_crawl: 'cancelCrawl',
};

// OperationIds intentionally not exposed as MCP tools, with the reason why.
// If you add a new operationId to openapi.yaml and it should not become an MCP
// tool, add it here. If it should become a tool, add it to TOOL_TO_OPERATION
// above and create the tool in src/mcp.js.
const EXCLUDED_OPERATIONS = {
  // Admin auth boundary -- these require an ADMIN_KEY, not a tenant API key,
  // and are not appropriate for AI agent use via MCP.
  adminCreateKey: 'admin auth boundary',
  adminListKeys: 'admin auth boundary',
  adminRevokeKey: 'admin auth boundary',
  adminGetUsage: 'admin auth boundary',
  adminCachePurge: 'admin auth boundary',
  adminListTenants: 'admin auth boundary',
  adminGetTenant: 'admin auth boundary',
  adminGetOverview: 'admin auth boundary',
  adminPurgeTenant: 'admin auth boundary',
  adminPurgeTenantCaptures: 'admin auth boundary',
  adminReleaseQuarantine: 'admin auth boundary',
  adminRequestTenantDeletion: 'admin auth boundary',
  adminCancelTenantDeletion: 'admin auth boundary',
  adminGetTenantConfig: 'admin auth boundary',
  adminPutTenantConfig: 'admin auth boundary',

  // Infrastructure / health -- not meaningful as an MCP tool action
  getHealth: 'infrastructure/health',
  preflightCaptures: 'infrastructure/health (CORS preflight)',

  // Subset / redundant -- getCapture already returns status; a separate
  // status-only endpoint adds no additional MCP surface.
  getCaptureStatus: 'subset/redundant (getCapture returns full object including status)',

  // Binary content -- MCP tool responses are text; returning raw binary
  // artifact bytes over MCP is not practical.
  getCaptureArtifact: 'binary content (not suitable for MCP text response)',

  // Public key infrastructure -- signing key lookup is internal
  // infrastructure, not an AI agent workflow.
  getSigningKey: 'public key infrastructure (internal, not an agent workflow)',
  getSigningKeys: 'public key infrastructure (internal, not an agent workflow)',

  // Deferred -- webhook support is on the roadmap but not yet prioritised.
  createWebhook: 'deferred (webhook support not yet implemented)',
  listWebhooks: 'deferred (webhook support not yet implemented)',
  deleteWebhook: 'deferred (webhook support not yet implemented)',
  pingWebhook: 'deferred (webhook support not yet implemented)',
  updateWebhook: 'deferred (webhook support not yet implemented)',
  redeliverWebhook: 'deferred (webhook support not yet implemented)',

  // File records -- an agent makes one and reads it back (phase 0298)
  listFileRecords: 'dashboard and API only',
  deleteFileRecord: 'dashboard and API only',
  getFileRecordBundle: 'binary content (not suitable for MCP text response)',

  // UI / settings concern -- notification preferences and unsubscribe are
  // user-facing web UI flows, not AI agent actions.
  getNotificationPreferences: 'UI/settings concern (user-facing web flow)',
  updateNotificationPreferences: 'UI/settings concern (user-facing web flow)',
  getUnsubscribePage: 'UI/settings concern (user-facing web flow)',
  processUnsubscribe: 'UI/settings concern (user-facing web flow)',

  // Other -- list_schedules shows the same fields, so a separate
  // single-schedule getter is redundant in the MCP surface.
  getSchedule: 'redundant (list_schedules has the same fields; single getter adds no agent value)',
  estimateSchedule: 'redundant (create_schedule and update_schedule name the cost before they save)',
  listChangeNotifications: 'redundant (list_schedules shows the emails of a schedule, set_change_notifications answers with the setting)',
  deleteChangeNotification: 'redundant (set_change_notifications with email off stops the emails)',
  getSite: 'redundant (list_site_pages starts with the same site totals)',
  // Site settings and the hook URL are set up once by a person (dashboard or
  // API); the hook itself is called by deploy platforms, not agents.
  putSite: 'settings concern (set up once in the dashboard or API)',
  deleteSite: 'settings concern (set up once in the dashboard or API)',
  createSiteHook: 'settings concern (the hook URL is a secret shown once to a person)',
  deleteSiteHook: 'settings concern (set up once in the dashboard or API)',
  createSiteOwnershipToken: 'settings concern (the owner puts the token on the site once)',
  checkSiteOwnership: 'settings concern (run once after the token is online; rechecks are automatic)',
  deleteSiteOwnership: 'settings concern (set up once in the dashboard or API)',
  callSiteHook: 'called by deploy platforms and CMSes with its secret URL; agents use check_site',
  previewSiteSitemap: 'dashboard helper for Add a site; agents use read_sitemap',
  // Cases: agents make, read and fill them. The rest is for a person or no text.
  updateCase: 'editing concern (a person renames a case in the dashboard or API)',
  deleteCase: 'destructive (a person deletes a case in the dashboard or API)',
  updateCaseCapture: 'editing concern (a person edits notes in the dashboard or API)',
  removeCaseCapture: 'destructive (a person takes captures out in the dashboard or API)',
  addCaseRecords: 'covered by add_to_case (record_ids)',
  updateCaseRecord: 'editing concern (a person edits notes in the dashboard or API)',
  removeCaseRecord: 'destructive (a person takes file records out in the dashboard or API)',
  createCaseReport: 'binary file (a ZIP with a PDF)',
  exportCase: 'binary file (a ZIP with bundles)',
  shareCase: 'sharing concern (a person decides to make a case public)',
  unshareCase: 'sharing concern (a person turns the link off)',
  getSharedCase: 'public page behind a link; agents of the owner read the case itself',

  // Crawls
  estimateCrawl: 'redundant (start_crawl names the cost before it starts)',
  listCrawlPages: 'redundant (get_crawl lists the pages of a state or a change)',
  getCrawlManifest: 'binary content (not suitable for MCP text response)',
};

describe('MCP tool surface / OpenAPI spec sync', () => {
  const raw = readFileSync(specPath, 'utf8');
  const spec = parse(raw);
  const specOperationIds = extractOperationIds(spec);
  const mappedOperationIds = new Set(Object.values(TOOL_TO_OPERATION));
  const excludedOperationIds = new Set(Object.keys(EXCLUDED_OPERATIONS));

  it('every operationId in the spec is either mapped to a tool or explicitly excluded', () => {
    const unaccounted = specOperationIds.filter(
      (id) => !mappedOperationIds.has(id) && !excludedOperationIds.has(id),
    );
    expect(unaccounted).toEqual(
      [],
      `New operationId(s) found in openapi.yaml that are not mapped to an MCP tool ` +
        `and not in EXCLUDED_OPERATIONS. Add each to TOOL_TO_OPERATION (and implement ` +
        `the tool in src/mcp.js) or add it to EXCLUDED_OPERATIONS with a reason: ` +
        unaccounted.join(', '),
    );
  });

  it('no operationId is both mapped to a tool and listed as excluded', () => {
    const overlap = [...mappedOperationIds].filter((id) => excludedOperationIds.has(id));
    expect(overlap).toEqual(
      [],
      `These operationIds appear in both TOOL_TO_OPERATION and EXCLUDED_OPERATIONS: ` +
        overlap.join(', '),
    );
  });

  it('no stale exclusions (every excluded operationId still exists in the spec)', () => {
    const specSet = new Set(specOperationIds);
    const stale = Object.keys(EXCLUDED_OPERATIONS).filter((id) => !specSet.has(id));
    expect(stale).toEqual(
      [],
      `These operationIds are listed in EXCLUDED_OPERATIONS but no longer exist in ` +
        `openapi.yaml. Remove them from the exclusion list: ` +
        stale.join(', '),
    );
  });
});

describe('MCP tool surface / docs sync', () => {
  const source = readFileSync(mcpSourcePath, 'utf8');
  const docs = readFileSync(mcpDocsPath, 'utf8');
  const registered = [...source.matchAll(/server\.(?:tool|registerTool)\(\s*'([a-z_]+)'/g)].map((m) => m[1]);

  it('every tool registered in src/mcp.js is in TOOL_TO_OPERATION', () => {
    expect(registered.filter((name) => !(name in TOOL_TO_OPERATION))).toEqual([]);
  });

  it('every tool has a row in the tools table and its own section in site/content/mcp.md', () => {
    const missing = registered.filter((name) =>
      !docs.includes(`| \`${name}\` |`) || !docs.includes(`#### \`${name}\``));
    expect(missing).toEqual([]);
  });
});

// Sites PR 35: check_site said a check starts "within a few minutes" where the
// API, docs and dashboard say "within about a minute".
describe('check_site start time', () => {
  it('matches the API wording in the tool and its docs', () => {
    const source = readFileSync(mcpSourcePath, 'utf8');
    const docs = readFileSync(mcpDocsPath, 'utf8');
    expect(source).not.toContain('within a few minutes');
    expect(docs).not.toContain('within a few minutes');
    expect(source).toContain('WRL reads its sitemap within about a minute');
  });
});
