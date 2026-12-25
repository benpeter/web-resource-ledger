// tva
// Phase 0337: what a model that uses the MCP server gets. The findings come from
// an agent that was built on it.
import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { seedApiKey, cleanDb } from './fixtures.js';
import { createCapture, completeCapture, failCapture } from '../src/db.js';
import { handleMcp } from '../src/mcp.js';

const KEY = 'wrl_live_' + 'm'.repeat(43);
const TENANT = 'mcp-agents';
const URL_OK = 'https://93.184.216.34/'; // an IP literal, so the URL check needs no DNS
const id = (n) => 'cap_' + String(n).padStart(32, '0');

function request(body) {
  return new Request('https://api.test/mcp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...body }),
  });
}

/** Calls a tool. sent has the queue messages with their options. */
async function call(name, args) {
  const sent = [];
  const ctx = createExecutionContext();
  const CAPTURE_QUEUE = { send: async (body, options) => { sent.push({ body, ...options }); } };
  const res = await handleMcp(request({ method: 'tools/call', params: { name, arguments: args } }), { ...env, CAPTURE_QUEUE }, ctx);
  await waitOnExecutionContext(ctx);
  const { result } = await res.json();
  return { error: result.isError === true, text: result.content[0].text, data: result.structuredContent, sent };
}

const listTools = async () => (await (await SELF.fetch(request({ method: 'tools/list' }))).json()).result.tools;

const ARTIFACTS = (n) => ({ screenshot: `captures/${id(n)}/screenshot.png`, html: `captures/${id(n)}/rendered.html`, headers: `captures/${id(n)}/headers.json` });
const WACZ = { key: 'captures/x.wacz', bundleHash: 'sha256:' + 'a'.repeat(64), size: 1234 };

async function complete(n, { url = 'https://example.com/', html, headers, wacz = null, render = { httpStatus: 200 } } = {}) {
  await createCapture(env.DB, id(n), url, '1.2.3.4', TENANT);
  if (html) await env.BUCKET.put(ARTIFACTS(n).html, html);
  if (headers) await env.BUCKET.put(ARTIFACTS(n).headers, JSON.stringify(headers));
  await completeCapture(env.DB, id(n), ARTIFACTS(n), wacz, 'full', render);
}

beforeEach(async () => {
  await cleanDb(env.DB);
  for (const { name } of (await env.KV.list({ prefix: 'rl:' })).keys) await env.KV.delete(name);
  await seedApiKey(env.DB, KEY, { tenantId: TENANT, scopes: ['capture', 'read'] });
});

describe('tools/list', () => {
  it('gives every tool a title and all four hints', async () => {
    const tools = await listTools();
    expect(tools.filter((tool) => !tool.title).map((tool) => tool.name)).toEqual([]);
    const hints = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'];
    expect(tools.filter((tool) => !hints.every((hint) => typeof tool.annotations?.[hint] === 'boolean')).map((tool) => tool.name)).toEqual([]);
  });

  it('says which tools only read, and which take something away', async () => {
    const tools = await listTools();
    const names = (test) => tools.filter(test).map((tool) => tool.name).sort();
    expect(names((tool) => tool.annotations.readOnlyHint)).toEqual([
      'check_quote', 'diff_captures', 'get_capture', 'get_capture_text', 'get_case', 'get_certificate', 'get_crawl', 'get_file_record', 'get_page_history', 'get_usage',
      'list_captures', 'list_cases', 'list_crawls', 'list_schedules', 'list_site_changes', 'list_site_pages', 'list_sites', 'read_sitemap', 'verify_capture',
    ]);
    expect(names((tool) => tool.annotations.destructiveHint)).toEqual(['add_to_case', 'cancel_crawl', 'delete_schedule', 'set_change_notifications', 'update_schedule']);
    expect(names((tool) => tool.annotations.openWorldHint)).toEqual(['batch_capture', 'capture_url', 'check_site', 'create_schedule', 'read_sitemap', 'start_crawl', 'update_schedule']);
  });

  it('describes the structured answers of the capture tools', async () => {
    const tools = await listTools();
    expect(tools.filter((tool) => tool.outputSchema).map((tool) => tool.name).sort())
      .toEqual(['batch_capture', 'capture_url', 'check_quote', 'get_capture', 'get_capture_text', 'list_captures', 'verify_capture']);
  });

  it('takes no unknown arguments, and has no minimum below 0', async () => {
    const tools = await listTools();
    expect(tools.filter((tool) => tool.inputSchema.additionalProperties !== false).map((tool) => tool.name)).toEqual([]);
    expect(JSON.stringify(tools)).not.toContain('"minimum":-');
  });

  it('has no texts about scopes that say nothing to a model', async () => {
    expect(JSON.stringify(await listTools())).not.toMatch(/No additional (auth )?scope/);
  });
});

describe('unknown arguments', () => {
  it('are refused by name, and nothing is captured', async () => {
    const { error, text, sent } = await call('capture_url', { url: URL_OK, wait: true, format: 'markdown' });
    expect(error).toBe(true);
    expect(text).toContain('Unrecognized keys: "wait", "format"');
    expect(sent).toEqual([]);
  });
});

describe('structured answers', () => {
  it('capture_url: the ID and where to look', async () => {
    const { data, text } = await call('capture_url', { url: URL_OK });
    expect(data).toEqual({ id: expect.stringMatching(/^cap_[a-f0-9]{32}$/), url: URL_OK, status: 'pending', createdAt: expect.any(String), statusUrl: `https://api.test/v1/captures/${data.id}/status` });
    expect(text).toContain(`Capture ID: ${data.id}`);
  });

  it('get_capture: what a capture is, with the names of the API', async () => {
    await complete(1, { wacz: WACZ, render: { httpStatus: 200, finalUrl: 'https://example.com/en' } });
    const { data } = await call('get_capture', { capture_id: id(1) });
    const base = `https://api.test/v1/captures/${id(1)}`;
    expect(data).toEqual({
      id: id(1), url: 'https://example.com/', status: 'complete', createdAt: expect.any(String), completedAt: expect.any(String),
      finalUrl: 'https://example.com/en', httpStatus: 200, renderQuality: 'full', statusUrl: `${base}/status`,
      artifacts: { screenshot: `${base}/artifacts/screenshot`, html: `${base}/artifacts/html`, text: `${base}/artifacts/text`, headers: `${base}/artifacts/headers`, wacz: `${base}/artifacts/wacz` },
      verifyUrl: `https://api.test/v1/verify/${id(1)}`,
    });
  });

  it('get_capture: why a capture failed', async () => {
    await createCapture(env.DB, id(2), 'https://example.com/', '1.2.3.4', TENANT);
    await failCapture(env.DB, id(2), 'The site refused the connection.', false);
    const { data } = await call('get_capture', { capture_id: id(2) });
    expect(data).toMatchObject({ status: 'failed', error: 'The site refused the connection.', retryable: false, failedAt: expect.any(String) });
  });

  it('batch_capture: one entry for each address, in its place', async () => {
    const { data } = await call('batch_capture', { urls: [URL_OK, 'http://127.0.0.1/', 'https://93.184.216.35/'] });
    expect(data).toEqual({
      accepted: 2, rejected: 1,
      items: [
        { status: 'accepted', url: URL_OK, id: expect.stringMatching(/^cap_/) },
        { status: 'rejected', url: 'http://127.0.0.1/', reason: expect.any(String) },
        { status: 'accepted', url: 'https://93.184.216.35/', id: expect.stringMatching(/^cap_/) },
      ],
    });
  });

  it('list_captures: the rows and where the next page starts', async () => {
    for (const n of [1, 2, 3]) await complete(n, { url: `https://example.com/${n}` });
    const { data } = await call('list_captures', { limit: 2 });
    expect(data).toMatchObject({ total: 3, nextOffset: 2 });
    expect(data.captures).toHaveLength(2);
    expect(data.captures[0]).toMatchObject({ id: expect.any(String), url: expect.any(String), status: 'complete', httpStatus: 200 });
    expect((await call('list_captures', { status: 'failed' })).data).toEqual({ captures: [], total: 0 });
  });
});

describe('wait_seconds', () => {
  it('get_capture answers when the capture has ended', async () => {
    await createCapture(env.DB, id(1), 'https://example.com/', '1.2.3.4', TENANT);
    const started = Date.now();
    const answer = call('get_capture', { capture_id: id(1), wait_seconds: 30 });
    await new Promise((resolve) => { setTimeout(resolve, 300); });
    await completeCapture(env.DB, id(1), ARTIFACTS(1), null, 'full', { httpStatus: 200 });
    expect((await answer).data.status).toBe('complete');
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('get_capture answers pending when the time is up', async () => {
    await createCapture(env.DB, id(1), 'https://example.com/', '1.2.3.4', TENANT);
    const started = Date.now();
    expect((await call('get_capture', { capture_id: id(1), wait_seconds: 1 })).data.status).toBe('pending');
    expect(Date.now() - started).toBeGreaterThanOrEqual(1000);
  });

  it('capture_url waits for its own capture', async () => {
    const answer = call('capture_url', { url: URL_OK, wait_seconds: 30 });
    let row = null;
    while (!row) {
      await new Promise((resolve) => { setTimeout(resolve, 100); });
      row = await env.DB.prepare('SELECT id FROM captures WHERE tenant_id = ?').bind(TENANT).first();
    }
    await completeCapture(env.DB, row.id, ARTIFACTS(1), null, 'full', { httpStatus: 200 });
    const { data, text } = await answer;
    expect(data).toMatchObject({ id: row.id, status: 'complete' });
    expect(text).toContain(`Capture ID: ${row.id}`);
    expect(text).toContain(`Capture ${row.id} is complete.`);
  });

  it('takes 0 to 50 seconds', async () => {
    expect((await call('get_capture', { capture_id: id(1), wait_seconds: 51 })).text).toContain('wait_seconds');
    expect((await call('get_capture', { capture_id: id(1), wait_seconds: -1 })).text).toContain('wait_seconds');
  });
});

describe('batch_capture above the limit of a minute', () => {
  const urls = (n) => Array.from({ length: n }, (_, i) => `https://93.184.216.${i + 1}/`);

  it('accepts 20 pages and starts the ones above the limit in the next minute', async () => {
    const { error, text, data, sent } = await call('batch_capture', { urls: urls(20) });
    expect(error).toBe(false);
    expect(data.accepted).toBe(20);
    const delays = sent.map((message) => message.delaySeconds ?? 0);
    expect(delays.slice(0, 10)).toEqual(Array(10).fill(0));
    expect(delays.slice(10).every((delay) => delay >= 1 && delay <= 60)).toBe(true);
    expect(text).toMatch(/Your account starts 10 captures a minute, so 10 of them start within \d+ seconds?\./);
  });

  it('counts the pages of the next minute, and names the time from which there is room again', async () => {
    await call('batch_capture', { urls: urls(20) });
    const { error, text, sent } = await call('capture_url', { url: URL_OK });
    expect(error).toBe(true);
    expect(sent).toEqual([]);
    expect(Number(text.match(/Try again in (\d+) seconds/)[1])).toBeGreaterThan(60);
  });
});

describe('verify_capture when there is nothing to verify', () => {
  it('says that a capture is still running', async () => {
    await createCapture(env.DB, id(1), 'https://example.com/', '1.2.3.4', TENANT);
    const { error, text } = await call('verify_capture', { capture_id: id(1) });
    expect(error).toBe(true);
    expect(text).toBe(`Capture ${id(1)} is still running, so there is nothing to verify yet. Call get_capture with wait_seconds, then verify it.`);
  });

  it('says why a capture failed', async () => {
    await createCapture(env.DB, id(1), 'https://example.com/', '1.2.3.4', TENANT);
    await failCapture(env.DB, id(1), "The site refused WRL's browser (HTTP 403).", false);
    const { error, text } = await call('verify_capture', { capture_id: id(1) });
    expect(error).toBe(true);
    expect(text).toBe(`Capture ${id(1)} failed, so there is nothing to verify: The site refused WRL's browser (HTTP 403).`);
  });

  it('says that a capture has no signed bundle', async () => {
    await complete(1);
    expect((await call('verify_capture', { capture_id: id(1) })).text).toBe(`Capture ${id(1)} has no signed bundle, so it can't be verified.`);
  });

  it('says that an ID is unknown, also for the capture of another account', async () => {
    await createCapture(env.DB, id(9), 'https://example.com/', '1.2.3.4', 'somebody-else');
    expect((await call('verify_capture', { capture_id: id(8) })).text).toBe(`Capture not found: ${id(8)}`);
    expect((await call('verify_capture', { capture_id: id(9) })).text).toBe(`Capture not found: ${id(9)}`);
  });
});

describe('diff_captures', () => {
  const diff = async () => (await call('diff_captures', { base_id: id(1), target_id: id(2) })).text.split('\n');
  const PAGE = '<html><body><p>Same words.</p></body></html>';

  it('starts with the text of the page: unchanged when only a header differs', async () => {
    await complete(1, { html: PAGE, headers: { status: 200, headers: { date: 'Mon' } } });
    await complete(2, { html: PAGE, headers: { status: 200, headers: { date: 'Tue' } } });
    const lines = await diff();
    expect(lines[0]).toBe('Page text: unchanged');
    expect(lines.join('\n')).not.toContain('Overall changed');
    expect(lines.join('\n')).toContain('  Headers:    changed (1 field(s))');
  });

  it('counts the words when the text changed', async () => {
    await complete(1, { html: PAGE });
    await complete(2, { html: PAGE.replace('Same', 'Other') });
    expect((await diff())[0]).toBe('Page text: changed (+1 word(s) -1 word(s))');
  });

  it('says so when the text could not be compared', async () => {
    await complete(1, { html: PAGE });
    await complete(2, { html: PAGE });
    await env.DB.prepare('UPDATE captures SET artifacts = ? WHERE id = ?').bind(JSON.stringify({ resource: 'captures/x/resource' }), id(2)).run();
    expect((await diff())[0]).toBe('Page text: not compared, because one of the captures has no text. The two are not the same.');
  });
});
