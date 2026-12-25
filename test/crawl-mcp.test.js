// tva
// Crawls in MCP (phase 0312): start_crawl, get_crawl, list_crawls and
// cancel_crawl, the crawl of a schedule, and two filters of list_captures.
import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { computePeriod, getSchedule } from '../src/db.js';
import { TEST_TENANT_KEY, TEST_TENANT_KEY_B, cleanDb, seedApiKey, seedCapture, seedUsageCounter } from './fixtures.js';

const TENANT = 'gh-1001';
const READ_KEY = 'wrl_live_' + 'r'.repeat(43);
const ORIGIN = 'https://worker.test';
const SITE = 'https://93.184.216.34';
const UNKNOWN = 'crl_' + 'f'.repeat(32);
const NO_SCOPE = "Insufficient scope: API key does not grant 'capture' scope.";
const cap = (n) => 'cap_' + String(n).padStart(32, '0');

async function tool(name, args = {}, key = TEST_TENANT_KEY) {
  const res = await SELF.fetch(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  const { result } = await res.json();
  return { error: result.isError === true, text: result.content[0].text };
}
const crawlId = (text) => /crl_[a-f0-9]{32}/.exec(text)[0];
const start = async (args = {}, key) => {
  const { error, text } = await tool('start_crawl', { url: `${SITE}/`, ...args }, key);
  expect([error, text]).toEqual([false, expect.any(String)]);
  return crawlId(text);
};
const pay = () => env.DB.prepare("UPDATE tenants SET payment_method_added_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(TENANT).run();
const crawls = async () => (await env.DB.prepare('SELECT * FROM crawls ORDER BY created_at, id').all()).results;

/** Gives a crawl the pages of a run that has ended. */
async function finish(id, pages, { status = 'complete', endReason = 'all_pages_done', compared = null } = {}) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM crawl_pages WHERE crawl_id = ?').bind(id),
    ...pages.map(([path, state, fields = {}], i) => env.DB.prepare(
      `INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, found_by, state, reason, capture_id, http_status, change, links_read)
       VALUES (?, ?, ?, ?, '93.184.216.34', 'link', ?, ?, ?, ?, ?, 1)`,
    ).bind(id, i + 1, SITE + path, SITE + path, state, fields.reason ?? null, fields.captureId ?? null, fields.httpStatus ?? null, fields.change ?? null)),
    env.DB.prepare('UPDATE crawls SET status = ?, end_reason = ?, compared = ?, finished_at = created_at, counts = ? WHERE id = ?').bind(
      status, endReason, compared && JSON.stringify(compared),
      JSON.stringify({ found: pages.length, queued: 0, capturing: 0, ...Object.fromEntries([['captured', 'captured'], ['failed', 'failed'], ['leftOut', 'left_out']]
        .map(([name, state]) => [name, pages.filter((p) => p[1] === state).length])), reasons: {} }), id,
    ),
  ]);
}

beforeEach(async () => {
  await cleanDb(env.DB);
  for (const { name } of (await env.KV.list({ prefix: 'rl:' })).keys) await env.KV.delete(name);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: TENANT });
  await seedApiKey(env.DB, READ_KEY, { tenantId: TENANT, scopes: ['read'] });
  await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: 'gh-2002' });
});

describe('start_crawl', () => {
  it('starts a crawl and says what it covers, how long it takes and what it costs', async () => {
    const { text } = await tool('start_crawl', { url: `${SITE}/`, max_pages: 150, name: 'Old site' });
    const id = crawlId(text);
    expect(text).toBe([
      'Crawl started.',
      '',
      `ID:      ${id}`,
      `Start:   ${SITE}/`,
      'Scope:   this host, at most 150 pages',
      'Time:    about 15 minutes at most',
      'Cost:    free (at most 150 captures, 200 free captures left this month)',
      '',
      'Use get_crawl to see the progress, or cancel_crawl to stop it.',
    ].join('\n'));
    expect(await crawls()).toMatchObject([{ id, tenant_id: TENANT, name: 'Old site', scope: 'host', max_pages: 150, use_sitemap: 1, ignore_robots: 0, status: 'running' }]);
  });

  it('takes the settings of a crawl, or a list', async () => {
    await tool('start_crawl', { urls: [`${SITE}/blog/`, `${SITE}/news/`], scope: 'subdomains', path_prefix: '/blog/', max_depth: 2, sitemap: false, qualified_timestamp: false });
    const list = await tool('start_crawl', { urls: [`${SITE}/a`, `${SITE}/b`], scope: 'list' });
    expect(list.text).toContain(`Start:   ${SITE}/a and 1 more\nScope:   the 2 pages of the list\nTime:    about 1 minute\nCost:    free (2 captures, 200 free captures left this month)`);
    const rows = await crawls();
    expect(rows.find((row) => row.scope === 'subdomains')).toMatchObject({ path_prefix: '/blog/', max_depth: 2, max_pages: 100, use_sitemap: 0, qualified_timestamp: 0 });
    expect(rows.find((row) => row.scope === 'list')).toMatchObject({ max_pages: 2 });
  });

  it('says when the free captures are not enough', async () => {
    const { text } = await tool('start_crawl', { url: `${SITE}/`, max_pages: 500 });
    expect(text).toContain('Cost:    free, but only 200 free captures are left this month and the crawl can need 500. Without a payment method it waits up to 7 days for new ones, then it ends.');
  });

  it('asks before it costs something', async () => {
    await pay();
    const text = 'This crawl can cost up to \u20ac15.00 (500 pages, 200 of them free). Ask the user. Then call start_crawl again with max_cost_eur set to at least 15.';
    expect(await tool('start_crawl', { url: `${SITE}/`, max_pages: 500 })).toEqual({ error: true, text });
    expect(await tool('start_crawl', { url: `${SITE}/`, max_pages: 500, max_cost_eur: 14.99 })).toEqual({ error: true, text });
    expect(await crawls()).toEqual([]);
    const agreed = await tool('start_crawl', { url: `${SITE}/`, max_pages: 500, max_cost_eur: 15 });
    expect(agreed.text).toContain('Cost:    at most \u20ac15.00 (at most 500 captures, 200 of them free)');
    expect(await tool('start_crawl', { url: `${SITE}/`, max_pages: 200 })).toMatchObject({ error: false });
  });

  it('refuses what the API refuses, and starts nothing then', async () => {
    expect(await tool('start_crawl', { url: 'http://127.0.0.1/' })).toMatchObject({ error: true });
    expect(await tool('start_crawl', {})).toEqual({ error: true, text: "Give 'url' or 'urls'." });
    expect(await tool('start_crawl', { urls: [`${SITE}/`], scope: 'list', max_pages: 5 })).toEqual({ error: true, text: "'max_pages' does not apply when scope is 'list'" });
    expect(await tool('start_crawl', { url: `${SITE}/`, path_prefix: 'blog' })).toEqual({ error: true, text: "'path_prefix' must start with '/'" });
    expect(await tool('start_crawl', { url: `${SITE}/` }, READ_KEY)).toEqual({ error: true, text: NO_SCOPE });
    await seedUsageCounter(env.DB, { tenantId: TENANT, period: computePeriod(), captureCount: 200 });
    expect(await tool('start_crawl', { url: `${SITE}/` })).toMatchObject({ error: true, text: expect.stringContaining('200') });
    expect(await crawls()).toEqual([]);
  });
});

describe('get_crawl', () => {
  it('says how far it is', async () => {
    const id = await start({ name: 'Old site', max_pages: 150 });
    const { text } = await tool('get_crawl', { crawl_id: id }, READ_KEY);
    expect(text).toMatch(new RegExp(`^Crawl: Old site\nID: ${id}\nStatus: running, done at about 20.+\nStart: ${SITE}/\nScope: this host, at most 150 pages\nPages: 0 captured, 1 waiting\nStarted: 20`));
    expect(text).toContain(`Dashboard: https://api.webresourceledger.com/ui#/crawls/${id}`);
  });

  it('says when it waits for other captures, and how many pages are over its limit', async () => {
    const id = await start({ max_pages: 3 });
    await env.DB.prepare("UPDATE crawls SET created_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(id).run();
    for (let n = 2; n <= 6; n++) {
      await env.DB.prepare("INSERT INTO crawl_pages (crawl_id, n, url, url_key, host, found_by) VALUES (?1, ?2, ?3, ?3, 'example.com', 'link')").bind(id, n, `${SITE}/${n}`).run();
    }
    await env.DB.prepare("UPDATE crawl_pages SET state = 'captured', started_at = '2026-01-01T00:01:00.000Z' WHERE crawl_id = ? AND n = 1").bind(id).run();
    const { text } = await tool('get_crawl', { crawl_id: id }, READ_KEY);
    expect(text).toContain('Status: running, waits for other captures\n');
    expect(text).toContain('Pages: 1 captured, 2 waiting, 3 over the page limit\n');
  });

  it('says how it ended, with the reasons and the signed list', async () => {
    const id = await start();
    await finish(id, [['/', 'captured'], ['/map', 'failed'], ['/x', 'left_out', { reason: 'page_limit' }]], { endReason: 'page_limit' });
    await env.DB.prepare("UPDATE crawls SET manifest_state = 'done', counts = json_set(counts, '$.reasons', json('{\"page_limit\":1}')) WHERE id = ?").bind(id).run();
    const { text } = await tool('get_crawl', { crawl_id: id });
    expect(text).toContain('Status: complete (page_limit)\n');
    expect(text).toContain('Pages: 1 captured, 1 failed, 1 left out\n');
    expect(text).toContain('Left out: 1 The page limit was reached\n');
    expect(text).toContain(`Signed list: https://api.webresourceledger.com/v1/verify/${id}`);
  });

  it('lists the pages of a state', async () => {
    const id = await start();
    await finish(id, [
      ['/', 'captured', { captureId: cap(1), httpStatus: 200 }], ['/gone', 'captured', { captureId: cap(2), httpStatus: 404 }], ['/a.png', 'left_out', { reason: 'file_type' }],
    ]);
    const captured = (await tool('get_crawl', { crawl_id: id, state: 'captured' })).text;
    expect(captured).toContain(`\nPages, captured:\n  ${SITE}/ (HTTP 200, ${cap(1)})\n  ${SITE}/gone (HTTP 404, ${cap(2)})`);
    expect((await tool('get_crawl', { crawl_id: id, state: 'left_out' })).text).toContain(`\nPages, left out:\n  ${SITE}/a.png (An image, video, archive or other file)`);
    expect((await tool('get_crawl', { crawl_id: id, state: 'failed' })).text).toContain('\nPages, failed: none');
    const first = (await tool('get_crawl', { crawl_id: id, state: 'captured', limit: 1 })).text;
    expect(first).toContain(`${cap(1)})`);
    expect(first).not.toContain(cap(2));
    expect(first).toContain('More pages: call get_crawl again with after=1.');
    expect((await tool('get_crawl', { crawl_id: id, state: 'captured', limit: 1, after: 1 })).text).toContain(cap(2));
  });

  it('has the comparison of a scheduled run', async () => {
    const id = await start();
    const previous = 'crl_' + '1'.repeat(32);
    await finish(id, [
      ['/', 'captured'], ['/new', 'captured', { change: 'new', httpStatus: 200, captureId: cap(1) }], ['/lost', 'left_out', { reason: 'not_linked', change: 'gone' }],
    ], { compared: { previousCrawlId: previous, previousStartedAt: '2026-12-21T00:00:00.000Z', newPages: 1, changedPages: 0, gonePages: 1, at: 'x' } });
    expect((await tool('get_crawl', { crawl_id: id })).text).toContain(`Compared with ${previous} of 2026-12-21T00:00:00.000Z: 1 new, 0 changed, 1 gone\n`);
    expect((await tool('get_crawl', { crawl_id: id, change: 'gone' })).text).toContain(`\nPages, gone:\n  ${SITE}/lost (No link leads to it any more)`);
    expect((await tool('get_crawl', { crawl_id: id, change: 'new' })).text).toContain(`\nPages, new:\n  ${SITE}/new (HTTP 200, ${cap(1)})`);
  });

  it('does not find the crawl of another account', async () => {
    const id = await start();
    for (const [given, key] of [[id, TEST_TENANT_KEY_B], [UNKNOWN, TEST_TENANT_KEY], ['nope', TEST_TENANT_KEY]]) {
      expect(await tool('get_crawl', { crawl_id: given }, key)).toEqual({ error: true, text: 'Crawl not found.' });
    }
  });
});

describe('list_crawls', () => {
  it('lists crawls newest first, and page by page', async () => {
    const first = await start({ name: 'First' });
    const second = await start({ name: 'Second' });
    await env.DB.prepare("UPDATE crawls SET created_at = '2026-12-01T00:00:00.000Z' WHERE id = ?").bind(first).run();
    const { text } = await tool('list_crawls', {}, READ_KEY);
    expect(text).toMatch(new RegExp(`^2 crawls:\n\n  ID: ${second}\n  Name: Second\n  Start: ${SITE}/\n  Status: running\n  Pages: 0 captured, 1 waiting\n`));
    const page = (await tool('list_crawls', { limit: 1 })).text;
    expect(page).not.toContain(first);
    const before = /with before=(\S+) for older ones\./.exec(page)[1];
    expect((await tool('list_crawls', { limit: 1, before })).text).toContain(first);
    expect(await tool('list_crawls', {}, TEST_TENANT_KEY_B)).toEqual({ error: false, text: 'No crawls found. Use start_crawl to start one.' });
  });

  it('lists the runs of a schedule', async () => {
    const { text } = await tool('create_schedule', { url: `${SITE}/`, name: 'Weekly', cron: '0 0 * * 1', crawl: { max_pages: 40 } });
    const scheduleId = /sch_[a-f0-9]{32}/.exec(text)[0];
    const other = await start();
    const run = await start();
    await env.DB.prepare('UPDATE crawls SET schedule_id = ? WHERE id = ?').bind(scheduleId, run).run();
    const runs = (await tool('list_crawls', { schedule_id: scheduleId })).text;
    expect(runs).toContain(run);
    expect(runs).not.toContain(other);
    expect((await tool('list_crawls', { schedule_id: 'x' })).error).toBe(true);
  });
});

describe('cancel_crawl', () => {
  it('stops a crawl once', async () => {
    const id = await start();
    expect(await tool('cancel_crawl', { crawl_id: id }, READ_KEY)).toEqual({ error: true, text: NO_SCOPE });
    expect(await tool('cancel_crawl', { crawl_id: id }, TEST_TENANT_KEY_B)).toEqual({ error: true, text: 'Crawl not found.' });
    expect(await tool('cancel_crawl', { crawl_id: id })).toEqual({ error: false, text: `Crawl cancelled: ${id}\nCaptures made so far stay. Pages that are being captured finish: 0.` });
    expect(await tool('cancel_crawl', { crawl_id: id })).toEqual({ error: true, text: 'This crawl has already ended (cancelled).' });
  });
});

describe('the crawl of a schedule', () => {
  const create = (args) => tool('create_schedule', { url: `${SITE}/`, name: 'Weekly', cron: '0 0 1 1 *', ...args });
  const scheduleOf = (text) => getSchedule(env.DB, /sch_[a-f0-9]{32}/.exec(text)[0], TENANT);

  it('is set, shown, changed and removed', async () => {
    const { text } = await create({ crawl: { max_pages: 40, path_prefix: '/blog/', max_depth: 3, sitemap: false } });
    expect(text).toContain(`Start:    ${SITE}/`);
    expect(text).toContain('Crawl:    this host, only below /blog/, at most 3 links deep, at most 40 pages');
    expect(text).toContain('Cost:     free (at most 40 captures a month)');
    const { id, crawl } = await scheduleOf(text);
    expect(crawl).toEqual({ scope: 'host', pathPrefix: '/blog/', maxDepth: 3, maxPages: 40, sitemap: false, robots: 'respect' });
    expect((await tool('list_schedules')).text).toContain('Crawl:    this host, only below /blog/, at most 3 links deep, at most 40 pages');
    expect((await tool('update_schedule', { schedule_id: id, crawl: { scope: 'subdomains' } })).text).toContain('Crawl: this host and its subdomains, at most 100 pages');
    expect((await tool('update_schedule', { schedule_id: id, crawl: null })).text).not.toContain('Crawl:');
    expect((await getSchedule(env.DB, id, TENANT)).crawl).toBeNull();
  });

  it('asks before it costs something', async () => {
    await pay();
    const refused = await create({ cron: '0 0 * * *', crawl: { max_pages: 100 } });
    expect(refused).toEqual({ error: true, text: 'This schedule costs at most \u20ac140.00 a month (at most 3,000 captures). Ask the user. Then call create_schedule again with max_cost_eur set to at least 140.' });
    expect((await create({ cron: '0 0 * * *', crawl: { max_pages: 100 }, max_cost_eur: 140 })).text).toContain('Cost:     at most \u20ac140.00 a month (at most 3,000 captures)');
  });

  it('says what is wrong with it', async () => {
    expect(await create({ crawl: { path_prefix: 'blog' } })).toEqual({ error: true, text: "'crawl.path_prefix' must start with '/'" });
    expect((await create({ crawl: { scope: 'list' } })).error).toBe(true);
  });

  it('shows the comparison of the last run', async () => {
    const { text } = await create({ crawl: {} });
    const { id } = await scheduleOf(text);
    const run = await start();
    await finish(run, [['/', 'captured']], { compared: { previousCrawlId: UNKNOWN, previousStartedAt: '2026-12-21T00:00:00.000Z', newPages: 2, changedPages: 3, gonePages: 1, at: 'x' } });
    await env.DB.prepare('UPDATE crawls SET schedule_id = ? WHERE id = ?').bind(id, run).run();
    expect((await tool('list_schedules')).text).toMatch(/Last run: 20.+, complete: 1 captured, 0 failed, 2 new, 3 changed, 1 gone\n/);
  });
});

describe('list_captures', () => {
  it('filters by crawl and by changed text', async () => {
    const id = await start();
    for (const n of [1, 2, 3]) await seedCapture(env.DB, cap(n), { tenantId: TENANT, url: `${SITE}/${n}` });
    await env.DB.batch([
      env.DB.prepare('UPDATE captures SET crawl_id = ? WHERE id IN (?, ?)').bind(id, cap(1), cap(2)),
      env.DB.prepare('UPDATE captures SET text_changed = 1 WHERE id IN (?, ?)').bind(cap(2), cap(3)),
    ]);
    const ids = async (args) => [...(await tool('list_captures', args)).text.matchAll(/ID: (cap_[a-f0-9]+)/g)].map((m) => m[1]).sort();
    expect(await ids({ crawl_id: id })).toEqual([cap(1), cap(2)]);
    expect(await ids({ changed: true })).toEqual([cap(2), cap(3)]);
    expect(await ids({ crawl_id: id, changed: true })).toEqual([cap(2)]);
    expect((await tool('list_captures', { crawl_id: 'x' })).error).toBe(true);
  });
});

describe('a case for a crawl or a schedule', () => {
  const newCase = async (key) => /case_[a-f0-9]{32}/.exec((await tool('create_case', { name: 'Northwind Ltd' }, key)).text)[0];

  it('is named in the answers, and can be taken off a schedule', async () => {
    const id = await newCase();
    const { text } = await tool('start_crawl', { url: `${SITE}/`, case_id: id });
    expect(text).toContain(`\nCase:    ${id}\n`);
    expect((await tool('get_crawl', { crawl_id: crawlId(text) })).text).toContain(`Case: ${id}`);

    const made = await tool('create_schedule', { url: `${SITE}/`, name: 'Watch', cron: '0 0 1 1 *', case_id: id });
    expect(made.text).toContain(`Case: ${id}`);
    expect((await tool('list_schedules')).text).toContain(`Case: ${id}`);
    const changed = await tool('update_schedule', { schedule_id: /sch_[a-f0-9]{32}/.exec(made.text)[0], case_id: null });
    expect([changed.error, changed.text.includes('Case:')]).toEqual([false, false]);
  });

  it('has to be one of the account, with room for the crawl', async () => {
    const foreign = await newCase(TEST_TENANT_KEY_B);
    for (const [name, args] of [['start_crawl', {}], ['create_schedule', { name: 'Watch', cron: '0 0 1 1 *' }]]) {
      expect(await tool(name, { url: `${SITE}/`, case_id: foreign, ...args })).toEqual({ error: true, text: 'Case not found' });
    }
    expect(await tool('start_crawl', { url: `${SITE}/`, max_pages: 501, case_id: await newCase() })).toEqual({
      error: true, text: 'A case can hold 500 captures and file records. This one has 0, so a crawl into it can have 500 pages at most. This crawl can have 501.',
    });
    expect(await crawls()).toEqual([]);
  });
});
