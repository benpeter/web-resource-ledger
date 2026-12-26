// tva
import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { fetchMock } from './fetch-mock.js';
import { stubTsa } from './tsa-stub.js';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { hashApiKey } from '../src/auth.js';
import { seedApiKey, seedSchedule, seedTenantWithTier, seedUsageCounter, cleanDb, TEST_SCHEDULE_ID, TEST_URL, TEST_IP, partialRenderer, consentNotDetectedRenderer } from './fixtures.js';
import { createCapture, computePeriod, upsertNotificationPreferences } from '../src/db.js';
import { saveWatch, getWatch } from '../src/change-watches.js';
import { createCrawl } from '../src/crawls.js';
import { performCapture } from '../src/capture.js';
import { handleMcp } from '../src/mcp.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LEGACY_KEY = 'test-api-key-for-vitest';
const AUTH = `Bearer ${LEGACY_KEY}`;
const PENDING_ID = 'cap_' + 'b'.repeat(32);
const COMPLETE_ID = 'cap_' + 'c'.repeat(32);

// ---------------------------------------------------------------------------
// Helper: send a JSON-RPC request to /mcp
// ---------------------------------------------------------------------------

function mcpPost(body, authHeader = AUTH, extraHeaders = {}) {
  const headers = {
    'Content-Type': 'application/json',
    // MCP Streamable HTTP requires both content types in Accept
    'Accept': 'application/json, text/event-stream',
    ...extraHeaders,
  };
  if (authHeader !== null) headers['Authorization'] = authHeader;
  return SELF.fetch('http://localhost/mcp', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function initRequest(id = 1) {
  return {
    jsonrpc: '2.0',
    id,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test', version: '1.0.0' },
    },
  };
}

function toolCall(name, args, id = 2) {
  return {
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: { name, arguments: args },
  };
}

// ---------------------------------------------------------------------------
// KV cleanup helpers
// ---------------------------------------------------------------------------

async function cleanupApiKeys() {
  await env.DB.prepare('DELETE FROM api_keys').run();
  await env.DB.prepare('DELETE FROM tenants').run();
}

async function cleanupCaptures() {
  await env.DB.prepare('DELETE FROM captures').run();
  await env.DB.prepare('DELETE FROM tenants').run();
}

async function cleanupSchedules() {
  await env.DB.prepare('DELETE FROM schedules').run();
  await env.DB.prepare('DELETE FROM tenants').run();
}

// ---------------------------------------------------------------------------
// Protocol tests
// ---------------------------------------------------------------------------

describe('MCP protocol -- initialize', () => {
  it('returns server info and capabilities', async () => {
    const res = await mcpPost(initRequest());
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('application/json');

    const body = await res.json();
    expect(body.jsonrpc).toBe('2.0');
    expect(body.id).toBe(1);
    expect(body.result).toBeDefined();
    expect(body.error).toBeUndefined();

    const { result } = body;
    expect(result.serverInfo).toBeDefined();
    expect(result.serverInfo.name).toBe('web-resource-ledger');
    expect(result.serverInfo.version).toBeDefined();
    expect(result.capabilities).toBeDefined();
    expect(result.protocolVersion).toBeDefined();
  });
});

describe('MCP protocol -- tools/list', () => {
  it('lists all 31 WRL tools', async () => {
    const res = await mcpPost({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {},
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result).toBeDefined();
    expect(body.error).toBeUndefined();

    const tools = body.result.tools;
    expect(Array.isArray(tools)).toBe(true);

    const names = tools.map(t => t.name);
    expect(names).toContain('capture_url');
    expect(names).toContain('get_capture');
    expect(names).toContain('list_captures');
    expect(names).toContain('verify_capture');
    expect(names).toContain('batch_capture');
    expect(names).toContain('diff_captures');
    expect(names).toContain('get_usage');
    expect(names).toContain('list_schedules');
    expect(names).toContain('create_schedule');
    expect(names).toContain('delete_schedule');
    expect(names).toContain('get_certificate');
    expect(names).toContain('read_sitemap');
    expect(names).toContain('update_schedule');
    expect(names).toContain('list_sites');
    expect(names).toContain('list_site_pages');
    expect(names).toContain('check_site');
    expect(names).toContain('get_page_history');
    expect(names).toContain('list_site_changes');
    expect(names).toContain('set_change_notifications');
    expect(names).toContain('create_file_record');
    expect(names).toContain('get_file_record');
    expect(names).toContain('create_case');
    expect(names).toContain('list_cases');
    expect(names).toContain('get_case');
    expect(names).toContain('add_to_case');
    expect(names).toContain('start_crawl');
    expect(names).toContain('get_crawl');
    expect(names).toContain('list_crawls');
    expect(names).toContain('cancel_crawl');
    expect(tools).toHaveLength(31);
  });

  it('each tool has a name, description, and inputSchema', async () => {
    const res = await mcpPost({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {},
    });
    const { result } = await res.json();
    for (const tool of result.tools) {
      expect(typeof tool.name).toBe('string');
      expect(typeof tool.description).toBe('string');
      expect(tool.inputSchema).toBeDefined();
    }
  });
});

describe('MCP protocol -- CORS preflight', () => {
  it('OPTIONS /mcp returns correct CORS headers', async () => {
    const res = await SELF.fetch('http://localhost/mcp', { method: 'OPTIONS' });
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
  });
});

// serverInfo said 0.2.0 while the service was at 1.3.0; MCP directories show it.
describe('MCP protocol -- server version', () => {
  afterEach(() => {
    delete globalThis.BUILD_VERSION;
  });

  async function serverVersion() {
    const ctx = createExecutionContext();
    const res = await handleMcp(new Request('http://localhost/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream' },
      body: JSON.stringify(initRequest()),
    }), env, ctx);
    await waitOnExecutionContext(ctx);
    return (await res.json()).result.serverInfo.version;
  }

  it('reports the WRL release the deploy stamped', async () => {
    globalThis.BUILD_VERSION = '1.3.0';
    expect(await serverVersion()).toBe('1.3.0');
  });

  it('reports dev without a stamped release', async () => {
    expect(await serverVersion()).toBe('dev');
  });
});

// What agents read before calling a tool: verify_capture left out the fifth
// check, and delete_schedule promised an HTTP 404 that MCP callers never see.
describe('MCP protocol -- tool descriptions', () => {
  async function description(name) {
    const res = await mcpPost({ jsonrpc: '2.0', id: 5, method: 'tools/list' }, null);
    return (await res.json()).result.tools.find((tool) => tool.name === name).description;
  }

  it('verify_capture names the qualified timestamp check', async () => {
    expect(await description('verify_capture')).toContain('eIDAS-qualified timestamp');
  });

  it('delete_schedule says what a caller gets for an unknown schedule, not an HTTP status', async () => {
    const text = await description('delete_schedule');
    expect(text).not.toMatch(/\b404\b/);
    expect(text).toContain('Schedule not found');
  });

  // Agents poll by these numbers. Production on-demand captures take 36 s at
  // the median, 23 s at p10 and 57 s at p75; 1% finished within 15 s.
  it('capture_url and batch_capture give the measured capture time', async () => {
    expect(await description('capture_url')).toContain('20-60 seconds');
    expect(await description('batch_capture')).toContain('20-60 seconds');
  });
});

describe('MCP protocol -- security headers', () => {
  it('POST /mcp responses include security headers', async () => {
    const res = await mcpPost(initRequest());
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('Strict-Transport-Security')).toBeTruthy();
  });
});

describe('MCP protocol -- non-POST method', () => {
  it('GET /mcp returns 405', async () => {
    const res = await SELF.fetch('http://localhost/mcp', {
      method: 'GET',
      headers: { Authorization: AUTH },
    });
    expect(res.status).toBe(405);
  });
});

describe('MCP protocol -- input limits (GHSA-46jr-4wx8-v453)', () => {
  it('refuses tool arguments with more than 5000 elements before validating them', async () => {
    const urls = Array.from({ length: 5001 }, (_, i) => `https://example.com/${i}`);
    const res = await mcpPost(toolCall('batch_capture', { urls }));
    expect(res.status).toBe(200);
    const body = await res.json();
    const message = body.result?.content?.[0]?.text ?? body.error?.message;
    expect(message).toContain('more than the maximum of 5000 elements');
  });

  it('answers 413 to a request body over 256 KiB', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: 'x'.repeat(300_000) }));
    expect(res.status).toBe(413);
  });
});

// ---------------------------------------------------------------------------
// Keyless discovery: MCP directories list the tools without a key
// ---------------------------------------------------------------------------

describe('keyless discovery', () => {
  const TOOLS_LIST = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

  it('answers initialize without a key', async () => {
    const res = await mcpPost(initRequest(), null);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.serverInfo.name).toBe('web-resource-ledger');
  });

  it('lists the same tools without a key as with one', async () => {
    const keyless = await mcpPost(TOOLS_LIST, null);
    expect(keyless.status).toBe(200);
    const keylessTools = (await keyless.json()).result.tools;
    const keyedTools = (await (await mcpPost(TOOLS_LIST)).json()).result.tools;
    expect(keylessTools.map((tool) => tool.name)).toContain('capture_url');
    expect(keylessTools).toEqual(keyedTools);
  });

  it('accepts notifications/initialized and ping without a key', async () => {
    const notified = await mcpPost({ jsonrpc: '2.0', method: 'notifications/initialized' }, null);
    expect(notified.status).toBe(202);
    const ping = await mcpPost({ jsonrpc: '2.0', id: 3, method: 'ping' }, null);
    expect(ping.status).toBe(200);
  });

  // Directories such as Every MCP send server/discover first and fall back to
  // initialize when the server doesn't know the method; a 401 made them record
  // the endpoint as asking for sign-in instead.
  it('answers server/discover without a key as a method the server does not have', async () => {
    const res = await mcpPost({ jsonrpc: '2.0', id: 4, method: 'server/discover' }, null);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.error.code).toBe(-32601);
  });

  // Directories also ask what else the server offers. WRL has no resources
  // and no prompts; a 401 there reads as "sign in to find out".
  it('answers the resource and prompt lists without a key as methods the server does not have', async () => {
    const resources = await mcpPost({ jsonrpc: '2.0', id: 5, method: 'resources/list' }, null);
    expect(resources.status).toBe(200);
    expect((await resources.json()).error.code).toBe(-32601);
    const templates = await mcpPost({ jsonrpc: '2.0', id: 6, method: 'resources/templates/list' }, null);
    expect(templates.status).toBe(200);
    expect((await templates.json()).error.code).toBe(-32601);
    const prompts = await mcpPost({ jsonrpc: '2.0', id: 7, method: 'prompts/list' }, null);
    expect(prompts.status).toBe(200);
    expect((await prompts.json()).error.code).toBe(-32601);
  });

  it('answers 401 to a batch that mixes tools/list with a tool call', async () => {
    const res = await mcpPost([TOOLS_LIST, toolCall('list_captures', {})], null);
    expect(res.status).toBe(401);
  });

  it('answers 401 to tools/list with an invalid key', async () => {
    const res = await mcpPost(TOOLS_LIST, 'Bearer not-a-real-key-xxxxxxxxxxxxxxx');
    expect(res.status).toBe(401);
  });

  it('answers 401 to a keyless body that is not JSON', async () => {
    const res = await mcpPost('{"jsonrpc":', null);
    expect(res.status).toBe(401);
  });

  it('logs which methods a refused keyless request asked for', async () => {
    const logged = [];
    fetchMock.activate();
    fetchMock.disableNetConnect();
    fetchMock.get('https://ingress.test.coralogix.com')
      .intercept({ path: '/logs/v1/singles', method: 'POST' })
      .reply(200, ({ body }) => {
        logged.push(JSON.parse(JSON.parse(body)[0].text));
        return '';
      })
      .persist();
    try {
      const ctx = createExecutionContext();
      const res = await handleMcp(new Request('http://localhost/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream', 'CF-Connecting-IP': '203.0.113.9' },
        body: JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'tools/call' }, { jsonrpc: '2.0', id: 2, method: 'logging/setLevel' }]),
      }), {
        ...env,
        CORALOGIX_ENDPOINT: 'https://ingress.test.coralogix.com/logs/v1/singles',
        CORALOGIX_SEND_KEY: 'test-send-key',
      }, ctx);
      await waitOnExecutionContext(ctx);
      expect(res.status).toBe(401);
      const event = logged.find((e) => e.event === 'security.auth_fail');
      expect(event).toMatchObject({ reason: 'missing_header', via: 'mcp', methods: ['tools/call', 'logging/setLevel'] });
      expect(event.cip).toEqual(expect.any(String));
    } finally {
      fetchMock.deactivate();
    }
  });

  it('allows 60 keyless requests a minute per IP', async () => {
    const ip = { 'CF-Connecting-IP': '10.0.7.1' };
    // the limiter counts per clock minute: do not start right before one ends
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 5_000) await new Promise((resolve) => setTimeout(resolve, left));
    for (let i = 0; i < 60; i++) {
      expect((await mcpPost(TOOLS_LIST, null, ip)).status).toBe(200);
    }
    const res = await mcpPost(TOOLS_LIST, null, ip);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
  }, 15_000);
});

// ---------------------------------------------------------------------------
// Tool: capture_url
// ---------------------------------------------------------------------------

describe('tool: capture_url -- auth', () => {
  it('returns 401 when Authorization header is missing', async () => {
    const res = await mcpPost(toolCall('capture_url', { url: 'https://example.com' }), null);
    expect(res.status).toBe(401);
  });

  it('returns 401 for wrong API key', async () => {
    const res = await mcpPost(
      toolCall('capture_url', { url: 'https://example.com' }),
      'Bearer not-a-real-key-xxxxxxxxxxxxxxx',
    );
    expect(res.status).toBe(401);
  });
});

describe('tool: capture_url -- insufficient scope', () => {
  const READ_ONLY_KEY = 'wrl_live_' + 'r'.repeat(43);

  beforeEach(async () => {
    await cleanupApiKeys();
    await seedApiKey(env.DB, READ_ONLY_KEY, {
      tenantId: 'test-read-only',
      scopes: ['read'],
      name: 'read-only-key',
    });
  });

  afterEach(cleanupApiKeys);

  it('returns tool error for key without capture scope', async () => {
    const res = await mcpPost(
      toolCall('capture_url', { url: 'https://example.com' }),
      `Bearer ${READ_ONLY_KEY}`,
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result).toBeDefined();
    expect(body.result.isError).toBe(true);
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toContain('scope');
  });
});

describe('tool: capture_url -- happy path', () => {
  it('returns capture ID in response text', async () => {
    const res = await mcpPost(toolCall('capture_url', { url: 'https://example.com' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result).toBeDefined();
    expect(body.result.isError).toBeUndefined();

    const text = body.result.content[0].text;
    expect(text).toMatch(/cap_[a-f0-9]{32}/);
    expect(text).toContain('example.com');
    expect(text).toContain('Captures typically complete in 20-60 seconds.');
  });

  afterEach(cleanupCaptures);
});

// The REST capture endpoints check the monthly quota and the account state
// before accepting a capture; the MCP capture tools have to do the same.
describe('capture tools -- quota and account state', () => {
  const QUOTA_KEY = 'wrl_live_' + 'q'.repeat(43);
  const QUOTA_TENANT = 'mcp-quota';
  // An IP literal, so the URL check needs no DNS
  const URL_OK = 'https://93.184.216.34/';

  beforeEach(async () => {
    await cleanDb(env.DB);
    const { keys } = await env.KV.list({ prefix: 'rl:' });
    for (const k of keys) await env.KV.delete(k.name);
    await seedApiKey(env.DB, QUOTA_KEY, { tenantId: QUOTA_TENANT, scopes: ['capture', 'read'] });
  });

  afterEach(async () => {
    await cleanDb(env.DB);
  });

  async function call(name, args) {
    const body = await (await mcpPost(toolCall(name, args), `Bearer ${QUOTA_KEY}`)).json();
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM captures WHERE tenant_id = ?').bind(QUOTA_TENANT).first();
    return { result: body.result, captures: n };
  }

  it('capture_url refuses when the free captures are used up', async () => {
    await seedUsageCounter(env.DB, { tenantId: QUOTA_TENANT, period: computePeriod(), captureCount: 200 });
    const { result, captures } = await call('capture_url', { url: URL_OK });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/free tier limit reached/i);
    expect(captures).toBe(0);
  });

  it('batch_capture refuses a batch that would go past the free captures', async () => {
    await seedUsageCounter(env.DB, { tenantId: QUOTA_TENANT, period: computePeriod(), captureCount: 199 });
    const { result, captures } = await call('batch_capture', { urls: [URL_OK, 'https://93.184.216.35/'] });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/free tier limit/i);
    expect(captures).toBe(0);
  });

  it('capture_url refuses for an account blocked for non-payment', async () => {
    await env.DB.prepare("UPDATE tenants SET billing_status = 'blocked' WHERE id = ?").bind(QUOTA_TENANT).run();
    const { result, captures } = await call('capture_url', { url: URL_OK });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/blocked/i);
    expect(captures).toBe(0);
  });

  it('capture_url and batch_capture refuse while a deletion is pending', async () => {
    await env.DB.prepare('UPDATE tenants SET deletion_requested_at = ? WHERE id = ?')
      .bind(new Date().toISOString(), QUOTA_TENANT).run();
    const single = await call('capture_url', { url: URL_OK });
    expect(single.result.isError).toBe(true);
    expect(single.result.content[0].text).toMatch(/scheduled for deletion/);
    const batch = await call('batch_capture', { urls: [URL_OK] });
    expect(batch.result.isError).toBe(true);
    expect(batch.captures).toBe(0);
  });
});

describe('capture tools -- threat screening', () => {
  const THREAT_KEY = 'wrl_live_' + 't'.repeat(43);
  const THREAT_TENANT = 'mcp-threat';
  // IP literals, so the URL check needs no DNS
  const FLAGGED = 'https://93.184.216.34/';
  const CLEAN = 'https://93.184.216.35/';
  // Web Risk runs only with an API key; the test config has none
  const threatEnv = { ...env, GOOGLE_WEB_RISK_API_KEY: 'test-web-risk-key' };

  beforeEach(async () => {
    await cleanDb(env.DB);
    const { keys } = await env.KV.list({ prefix: 'rl:' });
    for (const k of keys) await env.KV.delete(k.name);
    await seedApiKey(env.DB, THREAT_KEY, { tenantId: THREAT_TENANT, scopes: ['capture', 'read'] });
    fetchMock.activate();
    fetchMock.disableNetConnect();
    fetchMock.get('https://webrisk.googleapis.com')
      .intercept({ path: (p) => p.includes(encodeURIComponent(FLAGGED)) })
      .reply(200, { threat: { threatTypes: ['MALWARE'] } })
      .persist();
    fetchMock.get('https://webrisk.googleapis.com')
      .intercept({ path: (p) => p.includes(encodeURIComponent(CLEAN)) })
      .reply(200, {})
      .persist();
  });

  afterEach(async () => {
    fetchMock.deactivate();
    await cleanDb(env.DB);
  });

  async function call(name, args) {
    const ctx = createExecutionContext();
    const res = await handleMcp(new Request('http://localhost/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
        'Authorization': `Bearer ${THREAT_KEY}`,
      },
      body: JSON.stringify(toolCall(name, args)),
    }), threatEnv, ctx);
    await waitOnExecutionContext(ctx);
    const body = await res.json();
    const { results } = await env.DB.prepare('SELECT url, threat_check FROM captures WHERE tenant_id = ?')
      .bind(THREAT_TENANT).all();
    return { result: body.result, rows: results };
  }

  it('capture_url refuses a URL flagged by Web Risk', async () => {
    const { result, rows } = await call('capture_url', { url: FLAGGED });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/flagged by content security screening/);
    expect(rows).toHaveLength(0);
  });

  it('capture_url records the passed check on the capture', async () => {
    const { result, rows } = await call('capture_url', { url: CLEAN });
    expect(result.isError).toBeUndefined();
    expect(rows).toEqual([{ url: CLEAN, threat_check: 'pass' }]);
  });

  it('batch_capture rejects the flagged URL and captures the clean one', async () => {
    const { result, rows } = await call('batch_capture', { urls: [FLAGGED, CLEAN] });
    expect(result.content[0].text).toMatch(/flagged by content security screening/);
    expect(rows).toEqual([{ url: CLEAN, threat_check: 'pass' }]);
  });
});

describe('tool: capture_url -- invalid URL', () => {
  it('ftp:// URL returns tool error', async () => {
    const res = await mcpPost(toolCall('capture_url', { url: 'ftp://example.com/file' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(true);
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toMatch(/invalid url|scheme/);
  });

  it('private IP URL returns tool error', async () => {
    const res = await mcpPost(toolCall('capture_url', { url: 'http://192.168.1.1/' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Tool: get_capture
// ---------------------------------------------------------------------------

describe('tool: get_capture -- not found', () => {
  it('returns isError: true with not found text', async () => {
    const unknownId = 'cap_' + '0'.repeat(32);
    const res = await mcpPost(toolCall('get_capture', { capture_id: unknownId }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(true);
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toContain('not found');
  });
});

describe('tool: get_capture -- pending capture', () => {
  beforeEach(async () => {
    await createCapture(env.DB, PENDING_ID, 'https://example.com', '93.184.216.34', 'default');
  });

  afterEach(cleanupCaptures);

  it('returns text saying capture is pending', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: PENDING_ID }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toContain('pending');
  });
});

describe('tool: get_capture -- failed capture', () => {
  const FAILED_ID = 'cap_' + 'f0'.repeat(16);
  const PAGE = 'https://example.com/rates';
  const failedText = async (error, retryable = false) => {
    const { createCapture: create, failCapture } = await import('../src/db.js');
    await create(env.DB, FAILED_ID, PAGE, '93.184.216.34', 'default');
    await failCapture(env.DB, FAILED_ID, error, retryable);
    return (await (await mcpPost(toolCall('get_capture', { capture_id: FAILED_ID }))).json()).result.content[0].text;
  };

  afterEach(cleanupCaptures);

  it('has the address, the reason and the way on when the site refused', async () => {
    const text = await failedText("The site refused WRL's browser (HTTP 403)");
    expect(text).toContain(`URL: ${PAGE}`);
    expect(text).toContain("Error: The site refused WRL's browser (HTTP 403)");
    expect(text).toContain('If the page opens in the browser of the user, they can save it as a screenshot or PDF, and create_file_record signs that file.');
    expect(text).not.toContain('capture_url');
  });

  it('suggests another try when that can help', async () => {
    const text = await failedText('Page did not finish loading within 20 seconds. WRL tried 4 times.');
    expect(text).toContain('The page may load on another attempt: call capture_url again.');
    expect(text).toContain('create_file_record');
  });
});

describe('tool: get_capture -- complete capture', () => {
  beforeEach(async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, {
      screenshot: `captures/${COMPLETE_ID}/screenshot.png`,
      html: `captures/${COMPLETE_ID}/rendered.html`,
      headers: `captures/${COMPLETE_ID}/headers.json`,
    }, { key: 'test-wacz-key', bundleHash: 'sha256:' + 'a'.repeat(64), size: 98765, keyId: null }, 'full');
  });

  afterEach(cleanupCaptures);

  it('returns text with artifact URLs', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toContain('complete');
    expect(text).toContain('screenshot');
    expect(text).toContain('html');
  });

  it('response text includes verify link when WACZ present', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    const body = await res.json();
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toMatch(/verify/);
    expect(text).toContain(COMPLETE_ID);
  });
});

describe('tool: get_capture -- clipped screenshot', () => {
  beforeEach(async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, {
      screenshot: `captures/${COMPLETE_ID}/screenshot.png`,
      html: `captures/${COMPLETE_ID}/rendered.html`,
    }, null, 'full', { waitUntilReached: 'load', timedOut: false, durationMs: 4000, pageHeight: 21860, screenshotHeight: 8000, screenshotClipped: true });
  });

  afterEach(cleanupCaptures);

  it('says the screenshot covers only the top of the page', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('Screenshot covers the top 8000 px of a 21860 px page; the HTML has the whole page.');
  });
});

describe('tool: get_capture -- further screenshots of a long page (phase 0330)', () => {
  afterEach(cleanupCaptures);

  it('links each one with the part of the page it shows', async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, { screenshot: 'a', screenshot2: 'b', screenshot3: 'c', html: 'd' }, null, 'full', {
      durationMs: 4000, pageHeight: 18060, screenshotHeight: 18060, screenshotClipped: false, moreScreenshots: [{ from: 8000, to: 16000 }, { from: 16000, to: 18060 }],
    });
    const { content: [{ text }], structuredContent } = (await (await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }))).json()).result;
    expect(structuredContent.artifacts.screenshot3).toMatch(/\/artifacts\/screenshot-3$/);
    expect(text).toMatch(/Screenshot \(8000 to 16000 px\): https?:\S+\/artifacts\/screenshot-2\n/);
    expect(text).toMatch(/Screenshot \(16000 to 18060 px\): https?:\S+\/artifacts\/screenshot-3\n/);
    expect(text).not.toContain('covers the top');
  });
});

describe('tool: get_capture -- the screenshot without a popup (phase 0331)', () => {
  afterEach(cleanupCaptures);

  it('links it and says what WRL pressed', async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, { screenshot: 'a', screenshotUncovered: 'b', html: 'c' }, null, 'full', {
      durationMs: 4000, overlayCoverage: 1, popup: { pressed: 'Escape', closed: true, screenshotHeight: 8000 },
    });
    const { content: [{ text }], structuredContent } = (await (await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }))).json()).result;
    expect(structuredContent.artifacts.screenshotUncovered).toMatch(/\/artifacts\/screenshot-uncovered$/);
    expect(text).toMatch(/Screenshot \(after Escape\): https?:\S+\/artifacts\/screenshot-uncovered\n/);
    expect(text).toContain('covered 100% of it in the screenshot. WRL then pressed Escape, and another screenshot shows the page without them.');
  });
});

describe('tool: get_capture -- requests held back during the screenshots', () => {
  beforeEach(async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, {
      screenshot: `captures/${COMPLETE_ID}/screenshot.png`,
      html: `captures/${COMPLETE_ID}/rendered.html`,
    }, null, 'full', { waitUntilReached: 'load', timedOut: false, durationMs: 4000, requestsHeldBack: 236 });
  });

  afterEach(cleanupCaptures);

  it('says how many requests WRL held back', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('WRL held back 236 requests the page started during the screenshots, mostly ads; an ad slot that would only have filled then is empty in the screenshot.');
  });
});

describe('tool: get_capture -- resolution of the screenshot (phase 0375)', () => {
  afterEach(cleanupCaptures);

  it('says that it has one pixel per CSS pixel', async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, {
      screenshot: `captures/${COMPLETE_ID}/screenshot.png`,
      html: `captures/${COMPLETE_ID}/rendered.html`,
    }, null, 'full', { waitUntilReached: 'load', timedOut: false, durationMs: 4000, screenshotScale: 1 });
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    expect((await res.json()).result.content[0].text).toContain('The screenshot has one pixel per CSS pixel instead of two. WRL takes it like that when the larger one is too much for its browser, and when it tries a page again.');
  });
});

describe('tool: get_capture -- overlays and paywall signals (#51)', () => {
  beforeEach(async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, {
      screenshot: `captures/${COMPLETE_ID}/screenshot.png`,
      html: `captures/${COMPLETE_ID}/rendered.html`,
    }, null, 'full', { waitUntilReached: 'load', timedOut: false, durationMs: 4000, overlayCoverage: 0.58, paywallSignals: ['isAccessibleForFree', 'paywall-element'] });
  });

  afterEach(cleanupCaptures);

  it('says what covered the window and why the page looks paywalled', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('Elements fixed to the window, such as a popup, covered 58% of it in the screenshot. WRL did not close them.');
    expect(text).toContain('Paywall signs: schema.org isAccessibleForFree false, an element named paywall.');
  });
});

describe('tool: get_capture -- another screenshot in place of the last one (phase 0308)', () => {
  afterEach(cleanupCaptures);

  const textFor = async (render) => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, { screenshot: 'x', html: 'y' }, null, 'partial', { durationMs: 4000, ...render });
    return (await (await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }))).json()).result.content[0].text;
  };

  it('says that only the visible window could be taken', async () => {
    const text = await textFor({ screenshotFallback: 'window', screenshotClipped: true, screenshotHeight: 720 });
    expect(text).toContain('The browser could not take a screenshot of the whole page; this one shows only the part that was in the window.');
    expect(text).toContain('Screenshot covers the top 720 px of the page; the HTML has the whole page.');
  });

  it('says that the screenshot and the HTML are from an earlier moment', async () => {
    const text = await textFor({ screenshotFallback: 'earlier' });
    expect(text).toContain('The page stopped answering before the last screenshot; the screenshot and the HTML are from the moment before the cookie banner was answered or the page changed.');
  });
});

describe('tool: get_capture -- blank part of the screenshot (phase 0329)', () => {
  afterEach(cleanupCaptures);

  it('says where nothing is drawn', async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, { screenshot: 'x', html: 'y' }, null, 'partial', { durationMs: 4000, screenshotBlank: [{ from: 752, to: 6361 }] });
    const text = (await (await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }))).json()).result.content[0].text;
    expect(text).toContain('The screenshot is blank from 752 to 6,361 px, although the page has text there. The HTML has that text.');
  });
});

describe('tool: get_capture -- page that scrolls inside a box (phase 0373)', () => {
  afterEach(cleanupCaptures);

  it('says how much of the box the screenshot shows', async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, { screenshot: 'x', html: 'y' }, null, 'full', { durationMs: 4000, scrollBox: { shown: 612, height: 2575 } });
    const text = (await (await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }))).json()).result.content[0].text;
    expect(text).toContain('The page has a box that scrolls, and the screenshot shows 612 of the 2,575 px in it. The HTML has the rest if the page had loaded it.');
  });
});

describe('tool: get_capture -- page that asks for a login (phase 0307)', () => {
  afterEach(cleanupCaptures);

  it('says so', async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, { screenshot: 'x', html: 'y' }, null, 'full', { durationMs: 4000, loginWall: 'dialog' });
    const text = (await (await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }))).json()).result.content[0].text;
    expect(text).toContain('A login dialog was open over the page; WRL does not sign in and did not close it.');
  });
});

describe('tool: get_capture -- site answered with an error status', () => {
  beforeEach(async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, {
      screenshot: `captures/${COMPLETE_ID}/screenshot.png`,
      html: `captures/${COMPLETE_ID}/rendered.html`,
    }, null, 'full', { waitUntilReached: 'load', timedOut: false, durationMs: 4000, httpStatus: 403 });
  });

  afterEach(cleanupCaptures);

  it('gives the status and says what the capture shows', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('HTTP status: 403');
    expect(text).toContain('The site answered with an error status; the capture shows that answer, which can be an error page or a block page.');
  });
});

describe('tool: get_capture -- final address (phase 0291)', () => {
  afterEach(cleanupCaptures);

  async function textFor(render) {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com/blog', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, { html: `captures/${COMPLETE_ID}/rendered.html` }, null, 'full', render);
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    return (await res.json()).result.content[0].text;
  }

  it('gives the address a redirect ended at', async () => {
    const text = await textFor({ httpStatus: 200, finalUrl: 'https://example.com/blog/' });
    expect(text).toContain('URL: https://example.com/blog\nFinal address: https://example.com/blog/\n');
  });

  it('says nothing when the page stayed at the requested URL', async () => {
    expect(await textFor({ httpStatus: 200 })).not.toContain('Final address');
  });
});

describe('tool: get_capture -- fetch capture (backlog #58)', () => {
  beforeEach(async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com/report.pdf', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, {
      resource: `captures/${COMPLETE_ID}/resource`,
      headers: `captures/${COMPLETE_ID}/headers.json`,
    }, null, 'full', { httpStatus: 200, contentType: 'application/pdf', bytes: 12 },
    { version: 1, method: 'fetch' });
  });

  afterEach(cleanupCaptures);

  it('lists the fetched file and no screenshot or HTML', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain(`File (application/pdf): `);
    expect(text).toContain(`/v1/captures/${COMPLETE_ID}/artifacts/resource`);
    expect(text).not.toContain('Screenshot:');
  });
});

describe('tool: get_capture -- where the capture was made from', () => {
  beforeEach(async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, {
      screenshot: `captures/${COMPLETE_ID}/screenshot.png`,
      html: `captures/${COMPLETE_ID}/rendered.html`,
    }, null, 'full', { waitUntilReached: 'load', timedOut: false, durationMs: 4000 },
    { version: 1, viewport: { width: 390, height: 844 }, browserLocation: { colo: 'DFW', country: 'US' }, browserVersion: '159.0.8154.112', pageLoad: { steps: [{ url: 'http://example.com/', status: 301 }, { url: 'https://example.com/', status: 200 }] } });
  });

  afterEach(cleanupCaptures);

  it('names the Cloudflare data center and country', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('Captured from: DFW, US (Cloudflare data center)');
  });

  it('names the viewport (backlog #66)', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('Viewport: 390 x 844 CSS pixels');
  });

  it('says by which way the browser came and which one it was (phase 0343)', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('Redirects: HTTP 301 from http://example.com/, then HTTP 200 from https://example.com/');
    expect(text).toContain('Browser: Chromium 159.0.8154.112');
  });
});

describe('tool: get_capture -- site answered 200', () => {
  beforeEach(async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, {
      screenshot: `captures/${COMPLETE_ID}/screenshot.png`,
      html: `captures/${COMPLETE_ID}/rendered.html`,
    }, null, 'full', { waitUntilReached: 'load', timedOut: false, durationMs: 4000, httpStatus: 200 });
  });

  afterEach(cleanupCaptures);

  it('gives the status without a warning', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('HTTP status: 200');
    expect(text).not.toContain('error status');
  });
});

describe('tool: get_capture -- page over the subresource cap', () => {
  beforeEach(async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, {
      screenshot: `captures/${COMPLETE_ID}/screenshot.png`,
      html: `captures/${COMPLETE_ID}/rendered.html`,
    }, null, 'partial', { waitUntilReached: 'load', timedOut: false, durationMs: 4000, subresourceLimitReached: true });
  });

  afterEach(cleanupCaptures);

  it('says the page made more requests than WRL lets through', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('Render quality: partial');
    expect(text).toContain('The page made more requests than WRL allows for one capture; WRL blocked the rest.');
    expect(text).not.toMatch(/more than \d+ requests/);
  });
});

describe('tool: get_capture -- page over the size cap', () => {
  beforeEach(async () => {
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, COMPLETE_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, COMPLETE_ID, {
      screenshot: `captures/${COMPLETE_ID}/screenshot.png`,
      html: `captures/${COMPLETE_ID}/rendered.html`,
    }, null, 'partial', { waitUntilReached: 'load', timedOut: false, durationMs: 4000, sizeLimitReached: true });
  });

  afterEach(cleanupCaptures);

  it('says the page loaded more data than WRL lets through', async () => {
    const res = await mcpPost(toolCall('get_capture', { capture_id: COMPLETE_ID }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('Render quality: partial');
    expect(text).toContain('The page loaded more data than WRL allows for one capture; WRL blocked the rest.');
    expect(text).not.toMatch(/more than \d+ ?MB/);
  });
});

// ---------------------------------------------------------------------------
// Tool: list_captures
// ---------------------------------------------------------------------------

describe('tool: list_captures -- empty', () => {
  beforeEach(cleanupCaptures);
  afterEach(cleanupCaptures);

  it('returns "No captures found" when no captures exist', async () => {
    const res = await mcpPost(toolCall('list_captures', {}));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toContain('no captures found');
  });
});

describe('tool: list_captures -- with data', () => {
  const LIST_ID_1 = 'cap_' + 'd'.repeat(32);
  const LIST_ID_2 = 'cap_' + 'e'.repeat(32);

  beforeEach(async () => {
    await cleanupCaptures();
    const { createCapture: create } = await import('../src/db.js');
    await create(env.DB, LIST_ID_1, 'https://example.com/one', '1.2.3.4', 'default');
    await create(env.DB, LIST_ID_2, 'https://example.com/two', '1.2.3.4', 'default');
  });

  afterEach(cleanupCaptures);

  it('lists captures with their IDs', async () => {
    const res = await mcpPost(toolCall('list_captures', {}));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    // At least one of the IDs should appear (tenant-scoped listing)
    const hasId1 = text.includes(LIST_ID_1);
    const hasId2 = text.includes(LIST_ID_2);
    expect(hasId1 || hasId2).toBe(true);
  });

  it('response text contains capture count', async () => {
    const res = await mcpPost(toolCall('list_captures', {}));
    const body = await res.json();
    const text = body.result.content[0].text;
    // Should mention "Found N capture(s)"
    expect(text).toMatch(/found \d+ capture/i);
  });

  it('names the status the site answered with', async () => {
    const { completeCapture: complete } = await import('../src/db.js');
    await complete(env.DB, LIST_ID_1, { screenshot: 'x', html: 'y' }, null, 'full', { httpStatus: 403, durationMs: 1 });
    const text = (await (await mcpPost(toolCall('list_captures', {}))).json()).result.content[0].text;
    expect(text.match(/HTTP status: .*/g)).toEqual(['HTTP status: 403']);
  });
});

describe('tool: list_captures -- status filter', () => {
  const FILTER_PENDING_ID  = 'cap_' + '1'.repeat(32);
  const FILTER_COMPLETE_ID = 'cap_' + '2'.repeat(32);

  beforeEach(async () => {
    await cleanupCaptures();
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, FILTER_PENDING_ID, 'https://pending.example.com', '1.2.3.4', 'default');
    await create(env.DB, FILTER_COMPLETE_ID, 'https://complete.example.com', '1.2.3.4', 'default');
    await complete(env.DB, FILTER_COMPLETE_ID, {
      screenshot: `captures/${FILTER_COMPLETE_ID}/screenshot.png`,
      html: `captures/${FILTER_COMPLETE_ID}/rendered.html`,
    }, null, 'full');
  });

  afterEach(cleanupCaptures);

  it('status=pending filter returns only pending captures', async () => {
    const res = await mcpPost(toolCall('list_captures', { status: 'pending' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    const text = body.result.content[0].text;
    // pending filter response should not mention "No captures found"
    // (there is a pending capture) and should not surface the complete ID
    if (!text.toLowerCase().includes('no captures found')) {
      expect(text).not.toContain(FILTER_COMPLETE_ID);
    }
  });

  it('status=complete filter returns only complete captures', async () => {
    const res = await mcpPost(toolCall('list_captures', { status: 'complete' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    const text = body.result.content[0].text;
    if (!text.toLowerCase().includes('no captures found')) {
      expect(text).not.toContain(FILTER_PENDING_ID);
    }
  });
});

// ---------------------------------------------------------------------------
// Tool: verify_capture
// ---------------------------------------------------------------------------

describe('tool: verify_capture -- not found', () => {
  it('returns isError: true for non-existent capture ID', async () => {
    const unknownId = 'cap_' + '9'.repeat(32);
    const res = await mcpPost(toolCall('verify_capture', { capture_id: unknownId }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(true);
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toContain('not found');
  });
});

describe('tool: verify_capture -- partial capture', () => {
  const PARTIAL_ID = 'cap_' + 'd'.repeat(32);

  beforeEach(async () => {
    await cleanupCaptures();
    fetchMock.activate();
    fetchMock.disableNetConnect();
    // Header fetch runs alongside rendering; answer it so it never hits the network.
    fetchMock.get(new URL(TEST_URL).origin).intercept({ path: () => true, method: () => true }).reply(200, '', { headers: { 'content-type': 'text/html' } }).persist();
    await createCapture(env.DB, PARTIAL_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, PARTIAL_ID, 'default', undefined, partialRenderer);
  });

  afterEach(async () => {
    fetchMock.deactivate();
    await cleanupCaptures();
  });

  it('passes and reports the partial render', async () => {
    const res = await mcpPost(toolCall('verify_capture', { capture_id: PARTIAL_ID }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text).toContain(`Verification PASSED for capture ${PARTIAL_ID}.`);
    expect(text).toContain('Render quality: partial');
  });
});

describe('tool: verify_capture -- site answered with an error status', () => {
  const BLOCKED_ID = 'cap_' + 'e'.repeat(32);
  const blockedRenderer = async (...args) => {
    const result = await consentNotDetectedRenderer(...args);
    return { ...result, render: { ...result.render, httpStatus: 403, finalUrl: 'https://example.com/denied' }, browserLocation: { colo: 'LAX', country: 'US' } };
  };

  beforeEach(async () => {
    await cleanupCaptures();
    fetchMock.activate();
    fetchMock.disableNetConnect();
    // Header fetch runs alongside rendering; answer it so it never hits the network.
    fetchMock.get(new URL(TEST_URL).origin).intercept({ path: () => true, method: () => true }).reply(200, '', { headers: { 'content-type': 'text/html' } }).persist();
    await createCapture(env.DB, BLOCKED_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, BLOCKED_ID, 'default', undefined, blockedRenderer);
  });

  afterEach(async () => {
    fetchMock.deactivate();
    await cleanupCaptures();
  });

  it('passes and says what the capture shows', async () => {
    const res = await mcpPost(toolCall('verify_capture', { capture_id: BLOCKED_ID }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain(`Verification PASSED for capture ${BLOCKED_ID}.`);
    expect(text).toContain('Captured from: LAX, US (Cloudflare data center)');
    expect(text).toContain('Final address: https://example.com/denied');
    expect(text).toContain('HTTP status: 403');
    expect(text).toContain('The site answered with an error status; the capture shows that answer, which can be an error page or a block page.');
  });
});

describe('tool: verify_capture -- two timestamps', () => {
  const STAMPED_ID = 'cap_' + 'a1'.repeat(16);

  beforeEach(async () => {
    await cleanupCaptures();
    fetchMock.activate();
    fetchMock.disableNetConnect();
    // Header fetch runs alongside rendering; answer it so it never hits the network.
    fetchMock.get(new URL(TEST_URL).origin).intercept({ path: () => true, method: () => true }).reply(200, '', { headers: { 'content-type': 'text/html' } }).persist();
    stubTsa(fetchMock, env.TSA_URL, '20261224141957Z');
    stubTsa(fetchMock, env.QUALIFIED_TSA_URL, '20261224141958Z');
    await createCapture(env.DB, STAMPED_ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, STAMPED_ID, 'default', undefined, consentNotDetectedRenderer, 1, true);
  });

  afterEach(async () => {
    fetchMock.deactivate();
    await cleanupCaptures();
  });

  it('names both authorities with their times', async () => {
    const res = await mcpPost(toolCall('verify_capture', { capture_id: STAMPED_ID }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('qualifiedTimestamp: PASS');
    expect(text).toContain(`  Timestamp: 2026-12-24T14:19:57.000Z\n  TSA: ${env.TSA_URL}`);
    expect(text).toContain(`  Qualified timestamp: 2026-12-24T14:19:58.000Z\n  Qualified TSA: ${env.QUALIFIED_TSA_URL}`);
  });
});

// ---------------------------------------------------------------------------
// Tool: batch_capture
// ---------------------------------------------------------------------------

describe('tool: batch_capture -- happy path', () => {
  afterEach(cleanupCaptures);

  it('accepts two URLs and returns capture IDs in response text', async () => {
    const res = await mcpPost(toolCall('batch_capture', {
      urls: ['https://example.com', 'https://example.org'],
    }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result).toBeDefined();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text).toMatch(/cap_[a-f0-9]{32}/);
    expect(text).toMatch(/2\/2.*accepted/i);
  });
});

describe('tool: batch_capture -- insufficient scope', () => {
  const READ_ONLY_KEY = 'wrl_live_' + 's'.repeat(43);

  beforeEach(async () => {
    await cleanupApiKeys();
    await seedApiKey(env.DB, READ_ONLY_KEY, {
      tenantId: 'test-batch-read-only',
      scopes: ['read'],
      name: 'batch-read-only-key',
    });
  });

  afterEach(cleanupApiKeys);

  it('returns scope error for key without capture scope', async () => {
    const res = await mcpPost(
      toolCall('batch_capture', { urls: ['https://example.com'] }),
      `Bearer ${READ_ONLY_KEY}`,
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(true);
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toContain('scope');
  });
});

// ---------------------------------------------------------------------------
// Tool: diff_captures
// ---------------------------------------------------------------------------

describe('tool: diff_captures -- happy path', () => {
  const DIFF_BASE_ID   = 'cap_' + 'f'.repeat(32);
  const DIFF_TARGET_ID = 'cap_' + 'e'.repeat(31) + '0';

  beforeEach(async () => {
    await cleanupCaptures();
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, DIFF_BASE_ID, 'https://example.com/base', '1.2.3.4', 'default');
    await create(env.DB, DIFF_TARGET_ID, 'https://example.com/target', '1.2.3.4', 'default');
    await complete(env.DB, DIFF_BASE_ID, {
      screenshot: `captures/${DIFF_BASE_ID}/screenshot.png`,
      html: `captures/${DIFF_BASE_ID}/rendered.html`,
      headers: `captures/${DIFF_BASE_ID}/headers.json`,
    }, null, 'full');
    await complete(env.DB, DIFF_TARGET_ID, {
      screenshot: `captures/${DIFF_TARGET_ID}/screenshot.png`,
      html: `captures/${DIFF_TARGET_ID}/rendered.html`,
      headers: `captures/${DIFF_TARGET_ID}/headers.json`,
    }, null, 'full');
  });

  afterEach(cleanupCaptures);

  it('returns diff summary for two complete captures', async () => {
    const res = await mcpPost(toolCall('diff_captures', {
      base_id: DIFF_BASE_ID,
      target_id: DIFF_TARGET_ID,
    }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result).toBeDefined();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text).toContain(DIFF_BASE_ID);
    expect(text).toContain(DIFF_TARGET_ID);
    // Neither has a stored page here
    expect(text).toContain('Page text: not compared, because one of the captures has no text.');
  });
});

describe('tool: diff_captures -- text diff', () => {
  const TEXT_BASE_ID   = 'cap_' + 'd'.repeat(32);
  const TEXT_TARGET_ID = 'cap_' + 'c'.repeat(31) + '0';

  beforeEach(async () => {
    await cleanupCaptures();
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, TEXT_BASE_ID, 'https://example.com/pricing', '1.2.3.4', 'default');
    await create(env.DB, TEXT_TARGET_ID, 'https://example.com/pricing', '1.2.3.4', 'default');
    await env.BUCKET.put(`captures/${TEXT_BASE_ID}/rendered.html`, '<html><body><p>The plan costs 29 euros a month.</p></body></html>');
    await env.BUCKET.put(`captures/${TEXT_TARGET_ID}/rendered.html`, '<html><body><p>The plan costs 39 euros a month.</p></body></html>');
    await complete(env.DB, TEXT_BASE_ID, { html: `captures/${TEXT_BASE_ID}/rendered.html` }, null, 'full');
    await complete(env.DB, TEXT_TARGET_ID, { html: `captures/${TEXT_TARGET_ID}/rendered.html` }, null, 'full');
  });

  afterEach(cleanupCaptures);

  it('says which words of the page text changed', async () => {
    const res = await mcpPost(toolCall('diff_captures', {
      base_id: TEXT_BASE_ID,
      target_id: TEXT_TARGET_ID,
    }));
    const body = await res.json();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text).toContain('Text:       changed (+1 word(s) -1 word(s))');
    expect(text).toContain('- 29');
    expect(text).toContain('+ 39');
    expect(text).toContain('The plan costs');
  });
});

describe('tool: diff_captures -- headers from different sources (phase 0342)', () => {
  const OLD_ID = 'cap_' + 'b'.repeat(31) + '1';
  const NEW_ID = 'cap_' + 'b'.repeat(31) + '2';
  afterEach(cleanupCaptures);

  it('says that they are not compared', async () => {
    await cleanupCaptures();
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    for (const [id, headers] of [
      [OLD_ID, { status: 525, headers: { server: 'cloudflare' } }],
      [NEW_ID, { source: 'browser', url: 'https://example.com/', status: 200, headers: { server: 'Apache' } }],
    ]) {
      await create(env.DB, id, 'https://example.com/', '1.2.3.4', 'default');
      await env.BUCKET.put(`captures/${id}/headers.json`, JSON.stringify(headers));
      await complete(env.DB, id, { headers: `captures/${id}/headers.json` }, null, 'full');
    }
    const text = (await (await mcpPost(toolCall('diff_captures', { base_id: OLD_ID, target_id: NEW_ID }))).json()).result.content[0].text;
    expect(text).not.toContain('Status code changed');
    expect(text).toContain('Headers:    not compared');
    expect(text).not.toContain('cloudflare');
  });
});

describe('tool: diff_captures -- not found', () => {
  it('returns isError: true for non-existent base capture ID', async () => {
    const unknownId = 'cap_' + 'a'.repeat(32);
    const res = await mcpPost(toolCall('diff_captures', {
      base_id: unknownId,
      target_id: 'cap_' + 'b'.repeat(32),
    }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(true);
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toContain('not found');
  });
});

// ---------------------------------------------------------------------------
// Tool: get_usage
// ---------------------------------------------------------------------------

describe('tool: get_usage', () => {
  beforeEach(async () => {
    // The legacy CAPTURE_API_KEY auth uses tenantId 'default'.
    // checkQuota requires a tenants row to exist -- ensure it here.
    await env.DB.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind('default').run();
  });

  afterEach(async () => {
    await env.DB.prepare('DELETE FROM usage_counters WHERE tenant_id = ?').bind('default').run();
    await env.DB.prepare('DELETE FROM tenants WHERE id = ?').bind('default').run();
  });

  it('returns usage information for the authenticated tenant', async () => {
    const res = await mcpPost(toolCall('get_usage', {}));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result).toBeDefined();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toMatch(/usage|captures used/i);
  });

  // It said "2560014 KB / 10240 MB" for the founder's account: two units an
  // agent has to convert before it can compare them
  it('gives used and free storage in GB, as the quota messages do', async () => {
    await seedUsageCounter(env.DB, { period: computePeriod(), storageBytes: 2621440000 });
    const body = await (await mcpPost(toolCall('get_usage', {}))).json();
    expect(body.result.content[0].text).toContain('Storage used:    2.4 GB / 10.0 GB');
  });

  it('counts the qualified timestamps with the free ones', async () => {
    await seedUsageCounter(env.DB, { period: computePeriod(), captureCount: 9, eidasCaptureCount: 4 });
    const body = await (await mcpPost(toolCall('get_usage', {}))).json();
    expect(body.result.content[0].text).toContain('Qualified ts:    4 (50 free)');
  });

  // The description promises the reset date; an account at 200/200 needs it most
  it('says when the quota resets', async () => {
    const body = await (await mcpPost(toolCall('get_usage', {}))).json();
    expect(body.result.content[0].text).toMatch(/^Resets: \d{4}-\d{2}-01T00:00:00\.000Z$/m);
  });
});

describe("tool: get_usage -- accounts that can't capture", () => {
  const USAGE_KEY = 'wrl_live_' + 'u'.repeat(43);
  const USAGE_TENANT = 'mcp-usage';

  beforeEach(async () => {
    await cleanDb(env.DB);
    await seedApiKey(env.DB, USAGE_KEY, { tenantId: USAGE_TENANT, scopes: ['read'] });
  });

  afterEach(async () => {
    await cleanDb(env.DB);
  });

  async function usageText() {
    const body = await (await mcpPost(toolCall('get_usage', {}), `Bearer ${USAGE_KEY}`)).json();
    return body.result.content[0].text;
  }

  it('shows the real numbers for an account past the free captures', async () => {
    await seedUsageCounter(env.DB, { tenantId: USAGE_TENANT, period: computePeriod(), captureCount: 250 });
    expect(await usageText()).toMatch(/Captures used: +250 \/ 200/);
  });

  it('shows the numbers and the block for a blocked account', async () => {
    await seedUsageCounter(env.DB, { tenantId: USAGE_TENANT, period: computePeriod(), captureCount: 150 });
    await env.DB.prepare("UPDATE tenants SET billing_status = 'blocked' WHERE id = ?").bind(USAGE_TENANT).run();
    const text = await usageText();
    expect(text).toMatch(/Captures used: +150 \/ 200/);
    expect(text).toContain('Billing status: blocked');
    expect(text).toContain("This account is blocked because a bill isn't paid.");
  });

  it('says when the paid plan ends (phase 0364)', async () => {
    await env.DB.prepare("UPDATE tenants SET payment_method_added_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(USAGE_TENANT).run();
    expect(await usageText()).not.toContain('Paid plan ends');
    await env.DB.prepare("UPDATE tenants SET plan_ends_at = '2027-01-01T13:05:00.000Z' WHERE id = ?").bind(USAGE_TENANT).run();
    expect(await usageText()).toContain('Payment method on file: yes\nPaid plan ends: 2027-01-01T13:05:00.000Z\n');
  });

  it('shows the numbers and the deletion date while a deletion is pending', async () => {
    await seedUsageCounter(env.DB, { tenantId: USAGE_TENANT, period: computePeriod(), captureCount: 20 });
    await env.DB.prepare('UPDATE tenants SET deletion_requested_at = ? WHERE id = ?')
      .bind('2026-11-01T00:00:00.000Z', USAGE_TENANT).run();
    const text = await usageText();
    expect(text).toMatch(/Captures used: +20 \/ 200/);
    expect(text).toContain('scheduled for deletion on 2026-12-01');
  });
});

// ---------------------------------------------------------------------------
// Tool: list_schedules
// ---------------------------------------------------------------------------

describe('tool: list_schedules -- empty', () => {
  beforeEach(cleanupSchedules);
  afterEach(cleanupSchedules);

  it('returns "No schedules" message when none exist', async () => {
    const res = await mcpPost(toolCall('list_schedules', {}));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text).toBe('No schedules found. Use create_schedule to add one.');
  });
});

describe('tool: list_schedules -- with data', () => {
  const LIST_SCHEDULE_ID = 'sch_' + 'a'.repeat(32);

  beforeEach(async () => {
    await cleanupSchedules();
    await seedSchedule(env.DB, LIST_SCHEDULE_ID, {
      tenantId: 'default',
      url: 'https://example.com/scheduled',
      name: 'My Test Schedule',
      cron: '0 * * * *',
    });
  });

  afterEach(cleanupSchedules);

  it('lists the seeded schedule with its ID', async () => {
    const res = await mcpPost(toolCall('list_schedules', {}));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text).toContain(LIST_SCHEDULE_ID);
    expect(text).toContain('My Test Schedule');
    expect(text).toContain('Status:   active');
    expect(text).toMatch(/^1 schedule:/);
    expect(text).not.toContain('Last run:');
  });

  it('shows the limit when the operator set one', async () => {
    await env.DB.prepare(`UPDATE tenants SET config = '{"schedules":{"maxSchedules":5}}' WHERE id = 'default'`).run();
    const res = await mcpPost(toolCall('list_schedules', {}));
    expect((await res.json()).result.content[0].text).toMatch(/^1 of 5 schedules:/);
  });

  it('says how often it emails about changes', async () => {
    const line = async () => {
      const res = await mcpPost(toolCall('list_schedules', {}));
      return (await res.json()).result.content[0].text.split('\n').find((l) => l.includes('Change emails:'));
    };
    expect(await line()).toBe('  Change emails: off');
    await saveWatch(env.DB, 'default', 'schedule', LIST_SCHEDULE_ID, { email: 'daily' });
    expect(await line()).toBe('  Change emails: once a day');
    await env.DB.prepare('DELETE FROM change_watches').run();
  });

  it('says how the last run went', async () => {
    const { id } = await createCrawl(env.DB, {
      tenantId: 'default', scheduleId: LIST_SCHEDULE_ID, scope: 'list', urls: ['https://example.com/a', 'https://example.com/b', 'https://example.com/c'],
      now: new Date('2026-12-26T00:00:00.000Z'),
    });
    const lastRun = async () => {
      const res = await mcpPost(toolCall('list_schedules', {}));
      return (await res.json()).result.content[0].text.split('\n').find((line) => line.includes('Last run:'));
    };
    expect(await lastRun()).toBe('  Last run: 2026-12-26T00:00:00.000Z, running: 0 captured, 0 failed, 3 waiting');
    await env.DB.prepare("UPDATE crawls SET status = 'stopped', end_reason = 'quota', finished_at = ?, counts = ? WHERE id = ?")
      .bind('2026-12-26T00:02:00.000Z', JSON.stringify({ found: 3, queued: 0, capturing: 0, captured: 1, failed: 0, leftOut: 2 }), id).run();
    expect(await lastRun()).toBe('  Last run: 2026-12-26T00:00:00.000Z, stopped (quota): 1 captured, 0 failed, 2 left out');
    await env.DB.batch([env.DB.prepare('DELETE FROM crawl_pages'), env.DB.prepare('DELETE FROM crawls')]);
  });

  it('shows the first 10 pages of a list and the number of the others', async () => {
    await cleanupSchedules();
    await seedSchedule(env.DB, LIST_SCHEDULE_ID, { tenantId: 'default', urls: Array.from({ length: 150 }, (_, i) => `https://example.com/p${i}.html`) });
    const res = await mcpPost(toolCall('list_schedules', {}));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('URLs:     150 (watch list)');
    expect(text).toContain('/p9.html');
    expect(text).not.toContain('/p10.html');
    expect(text).toContain('and 140 more');
  });

  it('shows a paused schedule as paused, without a next run', async () => {
    await cleanupSchedules();
    await seedSchedule(env.DB, LIST_SCHEDULE_ID, { tenantId: 'default', name: 'Paused one', paused: 1 });
    const res = await mcpPost(toolCall('list_schedules', {}));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('Status:   paused');
    expect(text).toContain('Next run: (paused)');
  });
});

// ---------------------------------------------------------------------------
// Tool: create_schedule
// ---------------------------------------------------------------------------

describe('tool: create_schedule -- happy path', () => {
  afterEach(cleanupSchedules);

  it('creates a schedule and returns its ID and next run time', async () => {
    const res = await mcpPost(toolCall('create_schedule', {
      url: 'https://example.com',
      name: 'Hourly Check',
      cron: '0 * * * *',
    }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result).toBeDefined();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text).toMatch(/sch_[a-f0-9]{32}/);
    expect(text).toMatch(/schedule created/i);
  });
});

describe('tool: create_schedule -- the cost', () => {
  const LIST = Array.from({ length: 100 }, (_, i) => `https://93.184.216.34/${i}`);
  const pay = () => seedTenantWithTier(env.DB, 'default', { paymentMethodAddedAt: '2026-11-01T00:00:00.000Z' });
  const count = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM schedules').first()).n;

  beforeEach(() => cleanDb(env.DB));
  afterEach(() => cleanDb(env.DB));

  async function call(args) {
    const res = await mcpPost(toolCall('create_schedule', { name: 'List', cron: '0 0 * * *', ...args }));
    return (await res.json()).result;
  }

  it('with a payment method, asks for max_cost_eur and creates nothing without it', async () => {
    await pay();
    const text = 'This schedule costs about \u20ac140.00 a month (3,000 captures). Ask the user. Then call create_schedule again with max_cost_eur set to at least 140.';
    for (const args of [{ urls: LIST }, { urls: LIST, max_cost_eur: 139.99 }]) {
      const result = await call(args);
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe(text);
    }
    expect(await count()).toBe(0);
  });

  it('creates the schedule when max_cost_eur covers the cost, and repeats the cost', async () => {
    await pay();
    const result = await call({ urls: LIST, max_cost_eur: 140 });
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain('Cost:     about \u20ac140.00 a month (3,000 captures)');
    expect(await count()).toBe(1);
  });

  it('does not ask when the schedule is free', async () => {
    await pay();
    const result = await call({ url: LIST[0] });
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain('Cost:     free (about 30 captures a month)');
  });

  it('does not ask without a payment method, and says that the free captures will not last', async () => {
    const result = await call({ urls: LIST });
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain('Cost:     free, but it needs about 3,000 captures a month and only 200 are free. Without a payment method it captures nothing more once they are used.');
  });

  it('takes a list of more than 1,000 URLs', async () => {
    const urls = Array.from({ length: 2500 }, (_, i) => `https://93.184.216.34/${'p'.repeat(60)}/${i}`);
    const result = await call({ urls, cron: '0 0 1 * *' });
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain('URLs:     2500');
  });
});

describe('tool: create_schedule -- insufficient scope', () => {
  const READ_ONLY_KEY = 'wrl_live_' + 't'.repeat(43);

  beforeEach(async () => {
    await cleanupApiKeys();
    await seedApiKey(env.DB, READ_ONLY_KEY, {
      tenantId: 'test-schedule-read-only',
      scopes: ['read'],
      name: 'schedule-read-only-key',
    });
  });

  afterEach(cleanupApiKeys);

  it('returns scope error for key without capture scope', async () => {
    const res = await mcpPost(
      toolCall('create_schedule', { url: 'https://example.com', name: 'Test', cron: '0 * * * *' }),
      `Bearer ${READ_ONLY_KEY}`,
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(true);
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toContain('scope');
  });
});

// ---------------------------------------------------------------------------
// Tool: delete_schedule
// ---------------------------------------------------------------------------

describe('tool: delete_schedule -- happy path', () => {
  const DEL_SCHEDULE_ID = 'sch_' + 'b'.repeat(32);

  beforeEach(async () => {
    await cleanupSchedules();
    await seedSchedule(env.DB, DEL_SCHEDULE_ID, {
      tenantId: 'default',
      url: 'https://example.com',
      name: 'Schedule To Delete',
      cron: '0 * * * *',
    });
  });

  afterEach(cleanupSchedules);

  it('deletes the schedule and confirms deletion', async () => {
    const res = await mcpPost(toolCall('delete_schedule', { schedule_id: DEL_SCHEDULE_ID }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toContain('deleted');
    expect(text).toContain(DEL_SCHEDULE_ID);
  });
});

describe('tool: delete_schedule -- not found', () => {
  it('returns isError: true for non-existent schedule ID', async () => {
    const unknownId = 'sch_' + '0'.repeat(32);
    const res = await mcpPost(toolCall('delete_schedule', { schedule_id: unknownId }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(true);
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toContain('not found');
  });
});

// ---------------------------------------------------------------------------
// Tool: get_certificate
// ---------------------------------------------------------------------------

describe('tool: get_certificate -- happy path', () => {
  const CERT_ID = 'cap_' + '4'.repeat(32);

  beforeEach(async () => {
    await cleanupCaptures();
    const { createCapture: create, completeCapture: complete } = await import('../src/db.js');
    await create(env.DB, CERT_ID, 'https://example.com', '93.184.216.34', 'default');
    await complete(env.DB, CERT_ID, {
      screenshot: `captures/${CERT_ID}/screenshot.png`,
      html: `captures/${CERT_ID}/rendered.html`,
      headers: `captures/${CERT_ID}/headers.json`,
    }, { key: 'test-wacz-key', bundleHash: 'sha256:' + 'b'.repeat(64), size: 12345, keyId: null }, 'full');
  });

  afterEach(cleanupCaptures);

  it('returns certificate metadata for a complete capture with WACZ', async () => {
    const res = await mcpPost(toolCall('get_certificate', { capture_id: CERT_ID }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result).toBeDefined();
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text).toContain(CERT_ID);
    expect(text).toContain('Manifest hash (SHA-256, `bundleHash` in the API): sha256:' + 'b'.repeat(64));
    expect(text).toContain(`/v1/captures/${CERT_ID}/certificate?form=requester`);
    expect(text).toContain(`/v1/captures/${CERT_ID}/certificate?form=qualified-person`);
    expect(text).toContain('Have a lawyer read');
    // Only one of the two is a certification (phase 0381)
    expect(text).toContain('Declaration of the person who ordered the capture. It says what that person did and saw. By itself it is not a certification under Federal Rule of Evidence 902(13):');
    expect(text).toContain('Certification by a qualified person who has examined how WRL makes a capture, such as a forensic examiner, for Rules 902(13) and 902(14):');
  });
});

describe('tool: get_certificate -- not found', () => {
  it('returns isError: true for non-existent capture ID', async () => {
    const unknownId = 'cap_' + '5'.repeat(32);
    const res = await mcpPost(toolCall('get_certificate', { capture_id: unknownId }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(true);
    const text = body.result.content[0].text;
    expect(text.toLowerCase()).toContain('not found');
  });
});

// ---------------------------------------------------------------------------
// Tool: update_schedule (phase 0132)
// ---------------------------------------------------------------------------

describe('tool: update_schedule', () => {
  const SCHED = 'sch_' + 'd'.repeat(32);

  beforeEach(async () => {
    await cleanDb(env.DB);
    await seedSchedule(env.DB, SCHED, { tenantId: 'default', url: 'https://93.184.216.34/', name: 'Before' });
  });
  afterEach(() => cleanDb(env.DB));

  async function call(args) {
    const res = await mcpPost(toolCall('update_schedule', args));
    expect(res.status).toBe(200);
    return (await res.json()).result;
  }

  it('pauses a schedule', async () => {
    const result = await call({ schedule_id: SCHED, paused: true });
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toMatch(/paused/i);
    const row = await env.DB.prepare('SELECT paused FROM schedules WHERE id = ?').bind(SCHED).first();
    expect(row.paused).toBe(1);
  });

  it('turns the emails about changes on and off', async () => {
    const on = await call({ schedule_id: SCHED, change_emails: 'daily' });
    expect(on.content[0].text).toContain('Change emails: once a day');
    expect(on.content[0].text).toContain('No emails are sent yet: the account has no email address.');
    expect((await getWatch(env.DB, 'default', 'schedule', SCHED)).email).toBe('daily');
    expect((await call({ schedule_id: SCHED, name: 'After' })).content[0].text).toContain('Change emails: once a day');
    expect((await call({ schedule_id: SCHED, change_emails: 'off' })).content[0].text).toContain('Change emails: off');
  });

  it('logs the update under the same event name as the REST API', async () => {
    const logged = [];
    fetchMock.activate();
    fetchMock.disableNetConnect();
    fetchMock.get('https://ingress.test.coralogix.com')
      .intercept({ path: '/logs/v1/singles', method: 'POST' })
      .reply(200, ({ body }) => {
        logged.push(JSON.parse(JSON.parse(body)[0].text));
        return '';
      })
      .persist();
    try {
      const ctx = createExecutionContext();
      const res = await handleMcp(new Request('http://localhost/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream', 'Authorization': AUTH },
        body: JSON.stringify(toolCall('update_schedule', { schedule_id: SCHED, name: 'After' })),
      }), {
        ...env,
        CORALOGIX_ENDPOINT: 'https://ingress.test.coralogix.com/logs/v1/singles',
        CORALOGIX_SEND_KEY: 'test-send-key',
      }, ctx);
      await waitOnExecutionContext(ctx);
      expect(res.status).toBe(200);
      const event = logged.find((e) => e.event === 'schedule.updated');
      expect(event).toMatchObject({ scheduleId: SCHED, fields: ['name'], via: 'mcp' });
    } finally {
      fetchMock.deactivate();
    }
  });

  it('renames a schedule and changes its frequency', async () => {
    const result = await call({ schedule_id: SCHED, name: 'After', cron: '0 0 * * *' });
    expect(result.isError).toBeUndefined();
    const row = await env.DB.prepare('SELECT name, cron FROM schedules WHERE id = ?').bind(SCHED).first();
    expect(row).toEqual({ name: 'After', cron: '0 0 * * *' });
  });

  describe('the cost', () => {
    beforeEach(() => env.DB.prepare("UPDATE tenants SET payment_method_added_at = '2026-11-01T00:00:00.000Z' WHERE id = 'default'").run());
    const cron = async () => (await env.DB.prepare('SELECT cron FROM schedules WHERE id = ?').bind(SCHED).first()).cron;

    it('asks for max_cost_eur when the change raises the cost', async () => {
      const refused = await call({ schedule_id: SCHED, cron: '*/5 * * * *' });
      expect(refused.isError).toBe(true);
      expect(refused.content[0].text).toBe('This schedule costs about \u20ac422.00 a month (8,640 captures). Ask the user. Then call update_schedule again with max_cost_eur set to at least 422.');
      expect(await cron()).toBe('0 * * * *');

      const allowed = await call({ schedule_id: SCHED, cron: '*/5 * * * *', max_cost_eur: 500 });
      expect(allowed.isError).toBeUndefined();
      expect(allowed.content[0].text).toContain('Cost: about \u20ac422.00 a month (8,640 captures)');
      expect(await cron()).toBe('*/5 * * * *');
    });

    it('asks when a paused schedule that costs something is resumed', async () => {
      await env.DB.prepare('UPDATE schedules SET paused = 1').run();
      expect((await call({ schedule_id: SCHED, paused: false })).isError).toBe(true);
    });

    it('does not ask when the change costs nothing more', async () => {
      for (const change of [{ name: 'Other name' }, { cron: '0 */6 * * *' }, { paused: true }]) {
        expect((await call({ schedule_id: SCHED, ...change })).isError).toBeUndefined();
      }
    });
  });

  it('refuses a cron with seconds with the same message as the API', async () => {
    const result = await call({ schedule_id: SCHED, cron: '0 */5 * * * *' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('exactly 5 fields');
    const row = await env.DB.prepare('SELECT cron FROM schedules WHERE id = ?').bind(SCHED).first();
    expect(row.cron).toBe('0 * * * *');
  });

  it('asks for at least one change', async () => {
    const result = await call({ schedule_id: SCHED });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/at least one/i);
  });

  it('returns not found for an unknown schedule', async () => {
    const result = await call({ schedule_id: 'sch_' + '0'.repeat(32), paused: true });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/not found/i);
  });
});

describe('tool: list_captures -- schedule filter (phase 0132)', () => {
  const SCHED = 'sch_' + 'e'.repeat(32);
  const FROM_SCHEDULE = 'cap_' + '5'.repeat(32);
  const ONE_OFF = 'cap_' + '6'.repeat(32);

  beforeEach(async () => {
    await cleanDb(env.DB);
    await seedSchedule(env.DB, SCHED, { tenantId: 'default' });
    await createCapture(env.DB, FROM_SCHEDULE, 'https://scheduled.example.com/', '1.2.3.4', 'default', SCHED);
    await createCapture(env.DB, ONE_OFF, 'https://one-off.example.com/', '1.2.3.4', 'default');
  });
  afterEach(() => cleanDb(env.DB));

  it('schedule_id returns only that schedule\'s captures', async () => {
    const res = await mcpPost(toolCall('list_captures', { schedule_id: SCHED }));
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain(FROM_SCHEDULE);
    expect(text).not.toContain(ONE_OFF);
  });

  it('rejects a malformed schedule_id', async () => {
    const res = await mcpPost(toolCall('list_captures', { schedule_id: 'not-a-schedule' }));
    expect((await res.json()).result.isError).toBe(true);
  });
});

describe('tool: set_change_notifications', () => {
  const PAGE = 'https://example.com/pricing';

  beforeEach(() => cleanDb(env.DB));
  afterEach(() => cleanDb(env.DB));

  async function call(args) {
    const res = await mcpPost(toolCall('set_change_notifications', args));
    return (await res.json()).result;
  }

  it('turns the emails about a page on and says what it saved', async () => {
    await upsertNotificationPreferences(env.DB, 'default', { email: 'owner@example.com', emailVerified: true });
    const result = await call({ scope: 'page', target: PAGE, email: 'daily', min_words: 5, ignore_selectors: ['.clock'] });
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toBe([
      'Change notifications saved.',
      '',
      `Page:            ${PAGE}`,
      'Emails:          once a day',
      'Smallest change: 5 words',
      'Ignore numbers:  no',
      'Hidden text:     counts',
      'Ignored parts:   .clock',
    ].join('\n'));
    expect(await getWatch(env.DB, 'default', 'page', PAGE)).toMatchObject({ email: 'daily', minWords: 5, ignoreSelectors: ['.clock'], muted: false });
  });

  it('leaves out hidden text when asked (phase 0379)', async () => {
    expect((await call({ scope: 'page', target: PAGE, ignore_hidden: true })).content[0].text).toContain('Hidden text:     ignored');
    expect(await getWatch(env.DB, 'default', 'page', PAGE)).toMatchObject({ ignoreHidden: true });
  });

  it('says why no email comes', async () => {
    const text = async (args) => (await call({ scope: 'site', target: 'example.com', ...args })).content[0].text;
    expect(await text({ email: 'immediate' })).toContain('No emails are sent yet: the account has no email address. The user can add one at');
    await upsertNotificationPreferences(env.DB, 'default', { email: 'owner@example.com' });
    expect(await text({})).toContain('No emails are sent yet: the email address of the account is not verified. The user can verify it at');
    await upsertNotificationPreferences(env.DB, 'default', { emailVerified: true, notifications: { page_changes: false } });
    expect(await text({})).toContain('No emails are sent: emails about page changes are turned off for this account. The user can turn them on at');
    expect(await text({ email: 'off' })).not.toContain('No emails are sent');
  });

  it('create_schedule turns them on for a new schedule', async () => {
    const create = async (args) => {
      const res = await mcpPost(toolCall('create_schedule', { url: 'https://93.184.216.34/', name: 'Pricing', cron: '0 0 * * *', ...args }));
      return (await res.json()).result.content[0].text;
    };
    const text = await create({ change_emails: 'daily' });
    expect(text).toContain('Change emails: once a day\n\nNo emails are sent yet: the account has no email address.');
    expect(await getWatch(env.DB, 'default', 'schedule', /sch_[a-f0-9]{32}/.exec(text)[0])).toMatchObject({ email: 'daily' });
    expect(await create({ change_emails: 'weekly' })).toContain('Change emails: once a week, on Monday, also when nothing changed');
    expect(await create({})).toContain('Change emails: off');
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM change_watches').first()).n).toBe(2);
  });

  it('mutes a page, and changes only what it gets', async () => {
    await call({ scope: 'page', target: PAGE, email: 'daily', min_words: 5 });
    expect((await call({ scope: 'page', target: PAGE, muted: true })).content[0].text).toContain('Muted:           yes, no emails and no webhook events about this page');
    expect(await getWatch(env.DB, 'default', 'page', PAGE)).toMatchObject({ email: 'daily', minWords: 5, muted: true });
  });

  it('passes on what is wrong', async () => {
    const error = async (args) => {
      const result = await call(args);
      expect(result.isError).toBe(true);
      return result.content[0].text;
    };
    expect(await error({ scope: 'page', target: PAGE, ignore_selectors: ['p:has(b)'] })).toBe("Field 'ignoreSelectors[0]' is not a CSS selector WRL supports: p:has(b)");
    expect(await error({ scope: 'site', target: 'example.com', muted: true })).toBe("Field 'muted' applies to a page only");
    expect(await error({ scope: 'schedule', target: 'sch_' + 'e'.repeat(32), email: 'daily' })).toBe(`Schedule 'sch_${'e'.repeat(32)}' not found.`);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM change_watches').first()).n).toBe(0);
  });
});
