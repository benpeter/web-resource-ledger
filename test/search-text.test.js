// tva
// Phase 0338: find captures by words on the page, in the API, in a case and over MCP.
import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { seedApiKey, cleanDb } from './fixtures.js';
import { createCapture, completeCapture, deleteTenantRows, getCapture } from '../src/db.js';
import { detectChange } from '../src/change-detection.js';
import { purgeTenantCaptures } from '../src/retention.js';
import { handleMcp } from '../src/mcp.js';
import { backfillSearch, snippetOf } from '../src/search.js';
import { MAX_SEARCH_TEXT } from '../src/search-index.js';

const KEY = 'wrl_live_' + 's'.repeat(43);
const OTHER_KEY = 'wrl_live_' + 'o'.repeat(43);
const TENANT = 'gh-7001';
const OTHER = 'gh-7002';
const id = (n) => 'cap_' + String(n).padStart(32, '0');

/** A finished capture, after the step that compares and indexes it. */
async function captured(n, words, { url = `https://example.com/${n}`, tenant = TENANT, html = `<title>Page</title><p>${words}</p>`, index = true, text } = {}) {
  await createCapture(env.DB, id(n), url, '1.2.3.4', tenant);
  const artifacts = { screenshot: `captures/${id(n)}/screenshot.png`, html: `captures/${id(n)}/rendered.html`, ...(text ? { text: `captures/${id(n)}/text.txt` } : {}) };
  await env.BUCKET.put(artifacts.html, html);
  await completeCapture(env.DB, id(n), artifacts, null, 'full', { httpStatus: 200 });
  if (index) await detectChange(env, id(n));
}

const api = async (path, key = KEY, method = 'GET', body) => SELF.fetch(`https://api.test${path}`, { method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const search = async (q, key, rest = '') => (await api(`/v1/captures?q=${encodeURIComponent(q)}${rest}`, key)).json();
const found = async (q, key, rest) => (await search(q, key, rest)).data.map((c) => Number(c.id.slice(-4))).sort();
const count = async (table) => env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first('n');
const indexed = async (word) => env.DB.prepare('SELECT COUNT(*) AS n FROM search_index WHERE search_index MATCH ?').bind(`"${word}"`).first('n');

async function call(name, args, key = KEY) {
  const ctx = createExecutionContext();
  const res = await handleMcp(new Request('https://api.test/mcp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  }), env, ctx);
  await waitOnExecutionContext(ctx);
  const { result } = await res.json();
  return { error: result.isError === true, text: result.content[0].text, data: result.structuredContent };
}

beforeEach(async () => {
  await cleanDb(env.DB);
  for (const { name } of (await env.KV.list()).keys) await env.KV.delete(name);
  await seedApiKey(env.DB, KEY, { tenantId: TENANT, scopes: ['capture', 'read'] });
  await seedApiKey(env.DB, OTHER_KEY, { tenantId: OTHER, scopes: ['capture', 'read'] });
});

describe('GET /v1/captures?q=', () => {
  it('finds words of the page, in any order, case and accent, and a part of the address', async () => {
    await captured(1, 'The surcharge for Zeppelin freight is €24.');
    await captured(2, 'Liefergebühr für Zeppeline', { url: 'https://freight.example/preise' });
    expect(await found('zeppelin freight')).toEqual([1]);
    expect(await found('FREIGHT surcharge')).toEqual([1]);
    expect(await found('liefergebuhr')).toEqual([2]);
    expect(await found('freight')).toEqual([1, 2]); // on the page of one, in the address of the other
    expect(await found('freight.example/pr')).toEqual([2]);
    expect(await found('submarine')).toEqual([]);
  });

  it('takes the last word as a beginning, and words in quotation marks as they stand', async () => {
    await captured(1, 'general purpose systems');
    await captured(2, 'systems of general use, whatever the purpose');
    expect(await found('syst')).toEqual([1, 2]);
    expect(await found('gener systems')).toEqual([]);
    expect(await found('general purpose')).toEqual([1, 2]);
    expect(await found('"general purpose"')).toEqual([1]);
    expect(await found('“general purpose”')).toEqual([1]);
    expect(await found('general-purpose')).toEqual([1]);
  });

  it('shows the words around the match', async () => {
    await captured(1, 'Before it <b>The surcharge</b> for Zeppelin freight is €24 &amp; up.');
    await captured(2, 'nothing', { url: 'https://zeppelin.example/' });
    const { data } = await search('zeppelin');
    const byId = Object.fromEntries(data.map((c) => [c.id, c]));
    expect(byId[id(1)].snippet).toEqual({ before: 'Page Before it The surcharge for ', match: 'Zeppelin', after: ' freight is €24 & up.' });
    expect(byId[id(2)]).not.toHaveProperty('snippet');
    expect((await (await api('/v1/captures')).json()).data[0]).not.toHaveProperty('snippet');
  });

  it('works with the other filters, and the total fits', async () => {
    await captured(1, 'zeppelin one', { url: 'https://a.example/' });
    await captured(2, 'zeppelin two', { url: 'https://b.example/' });
    expect(await found('zeppelin', KEY, '&host=a.example')).toEqual([1]);
    const page = await search('zeppelin', KEY, '&limit=1');
    expect(page.data).toHaveLength(1);
    expect(page.pagination).toMatchObject({ total: 2, hasMore: true });
  });

  it('takes any characters as words to look for', async () => {
    await captured(1, 'zeppelin');
    for (const q of ['"', '*', 'text:zeppelin', 'zeppelin OR submarine', 'NEAR(zeppelin)', '(zeppelin', '^zeppelin AND', "'; DROP TABLE captures", '&', '%', 'zep\0pelin', '\0', '{tenant} : x', 'a '.repeat(1000)]) {
      expect((await api(`/v1/captures?q=${encodeURIComponent(q)}`)).status, q).toBe(200);
      await env.KV.delete((await env.KV.list({ prefix: 'rl:' })).keys[0].name);
    }
    expect(await found('zeppelin OR submarine')).toEqual([]);
    expect((await api('/v1/captures?q=%20')).status).toBe(400);
    expect((await api(`/v1/captures?q=${'x'.repeat(2049)}`)).status).toBe(400);
  });

  it('finds only captures of the account, also when both have the same page', async () => {
    await captured(1, 'zeppelin');
    await captured(2, 'zeppelin', { url: 'https://example.com/1', tenant: OTHER });
    expect(await found('zeppelin')).toEqual([1]);
    expect(await found('zeppelin', OTHER_KEY)).toEqual([2]);
    // The word that marks the account in the index is no word to search for
    expect(await found('t' + [...new TextEncoder().encode(OTHER)].map((b) => b.toString(16)).join(''))).toEqual([]);
  });

  it('does not find a capture that is withheld', async () => {
    await captured(1, 'zeppelin');
    await env.DB.prepare('UPDATE captures SET quarantined = 1 WHERE id = ?').bind(id(1)).run();
    expect(await found('zeppelin')).toEqual([]);
    expect(await found('example.com/1')).toEqual([]);
  });

  it('reads the index and not every row of the account', async () => {
    const { searchCondition } = await import('../src/search.js');
    const { sql, params } = searchCondition(TENANT, 'zeppelin freight');
    const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN SELECT * FROM captures WHERE tenant_id = ? AND ${sql}`).bind(TENANT, ...params).all();
    const plan = results.map((row) => row.detail).join('\n');
    expect(plan).toContain('search_index VIRTUAL TABLE INDEX');
    expect(plan).toContain('USING COVERING INDEX idx_captures_tenant_text_hash');
    expect(plan).not.toMatch(/SCAN (captures|c|s|search_texts)\b/);
  });
});

describe('the index', () => {
  it('has a page once, however often it was captured, and loses it with the last capture', async () => {
    await captured(1, 'zeppelin', { url: 'https://example.com/same' });
    await captured(2, 'zeppelin', { url: 'https://example.com/same' });
    expect(await count('search_texts')).toBe(1);
    expect(await found('zeppelin')).toEqual([1, 2]);
    await env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(id(1)).run();
    expect(await found('zeppelin')).toEqual([2]);
    await env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(id(2)).run();
    expect(await count('search_texts')).toBe(0);
    expect(await indexed('zeppelin')).toBe(0);
  });

  it('loses the captures of a deleted account', async () => {
    await captured(1, 'zeppelin');
    await captured(2, 'zeppelin', { tenant: OTHER });
    await purgeTenantCaptures(env, TENANT);
    expect(await count('search_texts')).toBe(1);
    expect(await indexed('zeppelin')).toBe(1);
    await deleteTenantRows(env.DB, OTHER);
    expect(await count('search_texts')).toBe(0);
    expect(await indexed('zeppelin')).toBe(0);
  });

  it('has the first 100,000 characters of a page', async () => {
    expect(MAX_SEARCH_TEXT).toBe(100_000);
    await captured(1, `early ${'x '.repeat(60_000)} late`);
    expect(await found('early')).toEqual([1]);
    expect(await found('late')).toEqual([]);
  });

  it('gets captures from before, a few a minute, and stores their text', async () => {
    for (const n of [1, 2, 3]) {
      await captured(n, `old zeppelin ${n}`, { index: false });
      await env.DB.prepare("UPDATE captures SET text_hash = ?, created_at = ? WHERE id = ?").bind(`sha256:${n}`, `2026-01-0${n}T00:00:00.000Z`, id(n)).run();
    }
    expect(await found('zeppelin')).toEqual([]);
    expect(await backfillSearch(env, 2)).toBe(2);
    expect(await found('zeppelin')).toEqual([1, 2]);
    expect(await backfillSearch(env, 2)).toBe(1);
    expect(await backfillSearch(env, 2)).toBe(0);
    expect(await found('zeppelin')).toEqual([1, 2, 3]);
    const { artifacts } = await getCapture(env.DB, id(1));
    expect(await (await env.BUCKET.get(artifacts.text)).text()).toBe('Page old zeppelin 1');
    expect(artifacts.html).toBeTruthy();
  });
});

describe('snippetOf', () => {
  it('cuts between words, and shows the first of the words that is there', () => {
    const text = `${'lorem '.repeat(50)}Größe ${'ipsum '.repeat(50)}`;
    const { before, match, after } = snippetOf(text, 'grosse grö');
    expect(match).toBe('Größe');
    expect(before).toMatch(/^… (lorem )+$/);
    expect(after).toMatch(/^ (ipsum )+…$/);
    expect(before.length + after.length).toBeLessThan(260);
    expect(snippetOf('nothing here', 'else')).toBeNull();
  });
});

describe('inside a case', () => {
  it('finds captures by address, text and note, and no others', async () => {
    await captured(1, 'zeppelin freight');
    await captured(2, 'plain', { url: 'https://zeppelin.example/' });
    await captured(3, 'plain');
    await captured(4, 'zeppelin, in no case');
    await captured(5, 'plain five');
    const { id: caseId } = await (await api('/v1/cases', KEY, 'POST', { name: 'Fleet' })).json();
    for (const n of [1, 2, 5]) await api(`/v1/cases/${caseId}/captures`, KEY, 'POST', { captureIds: [id(n)] });
    await api(`/v1/cases/${caseId}/captures`, KEY, 'POST', { captureIds: [id(3)], note: 'Ask about the Zeppelin.' });

    const body = await (await api(`/v1/cases/${caseId}?q=zeppelin`)).json();
    expect(body.captures.map((c) => c.id)).toEqual([id(1), id(2), id(3)]);
    expect(body.captures[0].snippet).toEqual({ before: 'Page ', match: 'zeppelin', after: ' freight' });
    expect(body.captures[1]).not.toHaveProperty('snippet');
    expect(body.counts.captures).toBe(4);
    expect((await (await api(`/v1/cases/${caseId}`)).json()).captures).toHaveLength(4);
    expect((await api(`/v1/cases/${caseId}?q=`)).status).toBe(400);
    expect((await api(`/v1/cases/${caseId}?q=zeppelin`, OTHER_KEY)).status).toBe(404);

    const { text } = await call('get_case', { case_id: caseId, q: 'zeppelin' });
    expect(text).toContain(id(3));
    expect(text).not.toContain(id(5));
    expect(text).toContain('3 of 4 captures match');
  });
});

describe('list_captures with q', () => {
  it('finds words on the pages and shows them, marked as words of the page', async () => {
    await captured(1, 'The surcharge for Zeppelin freight');
    await captured(2, 'plain');
    const { text, data } = await call('list_captures', { q: 'zeppelin' });
    expect(data.total).toBe(1);
    expect(data.captures[0]).toMatchObject({ id: id(1), snippet: { match: 'Zeppelin' } });
    expect(text).toContain('Page says: "Page The surcharge for Zeppelin freight"');
    expect((await call('list_captures', { q: 'zeppelin' }, OTHER_KEY)).data.total).toBe(0);
  });
});
