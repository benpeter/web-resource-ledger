// tva
// Sites, PR 1: every capture records its host, and GET /v1/captures and MCP
// list_captures filter by it. A site is the account's captures of one host
// (http and https together), so the host has to be a column with an index.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture } from '../src/db.js';
import { hostOf } from '../src/sites.js';
import { cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const TENANT_ID = 'default';

const id = (n) => 'cap_' + String(n).padStart(32, '0');

async function storedHost(captureId) {
  const row = await env.DB.prepare('SELECT host FROM captures WHERE id = ?').bind(captureId).first();
  return row.host;
}

function list(query) {
  return SELF.fetch(`https://worker.test/v1/captures?${new URLSearchParams(query)}`, {
    headers: { Authorization: AUTH },
  });
}

beforeEach(async () => {
  await cleanDb(env.DB);
});

describe('hostOf', () => {
  it('is the lower-case host name', () => {
    expect(hostOf('https://Example.COM/Path')).toBe('example.com');
  });

  it('keeps a port that is not the default and drops a default one', () => {
    expect(hostOf('https://example.com:8443/a')).toBe('example.com:8443');
    expect(hostOf('https://example.com:443/a')).toBe('example.com');
    expect(hostOf('http://example.com:80/a')).toBe('example.com');
  });

  it('gives an internationalised name in punycode', () => {
    expect(hostOf('https://bücher.example/')).toBe('xn--bcher-kva.example');
  });

  it('drops a trailing dot', () => {
    expect(hostOf('https://example.com./a')).toBe('example.com');
  });

  it('is the same for http and https', () => {
    expect(hostOf('http://example.com/')).toBe(hostOf('https://example.com/'));
  });

  it('is null for something that is not a URL', () => {
    expect(hostOf('not a url')).toBeNull();
  });
});

describe('createCapture stores the host', () => {
  it('for a capture made through the API', async () => {
    const res = await SELF.fetch('https://worker.test/v1/captures', {
      method: 'POST',
      headers: { Authorization: AUTH, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://Docs.Example.com/guide' }),
    });
    expect(res.status).toBe(202);
    const { id: captureId } = await res.json();
    expect(await storedHost(captureId)).toBe('docs.example.com');
  });

  it('for a capture made by a schedule or MCP (createCapture itself)', async () => {
    await createCapture(env.DB, id(1), 'https://example.com:8443/x', '1.2.3.4', TENANT_ID);
    expect(await storedHost(id(1))).toBe('example.com:8443');
  });
});

describe('GET /v1/captures?host=', () => {
  beforeEach(async () => {
    await createCapture(env.DB, id(1), 'https://example.com/', '1.2.3.4', TENANT_ID);
    await createCapture(env.DB, id(2), 'http://example.com/about', '1.2.3.4', TENANT_ID);
    await createCapture(env.DB, id(3), 'https://docs.example.com/', '1.2.3.4', TENANT_ID);
    await createCapture(env.DB, id(4), 'https://example.com.evil.test/', '1.2.3.4', TENANT_ID);
    await createCapture(env.DB, id(5), 'https://example.com/other-tenant', '1.2.3.4', 'other-tenant');
  });

  it('lists the captures of that host, http and https, and nothing else', async () => {
    const res = await list({ host: 'example.com' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.map((c) => c.id).sort()).toEqual([id(1), id(2)]);
    expect(body.pagination.total).toBe(2);
  });

  it('takes the host in any case and with a trailing dot', async () => {
    const body = await (await list({ host: 'EXAMPLE.com.' })).json();
    expect(body.data.map((c) => c.id).sort()).toEqual([id(1), id(2)]);
  });

  it('combines with the url prefix filter', async () => {
    const body = await (await list({ host: 'example.com', url: 'http://example.com/ab' })).json();
    expect(body.data.map((c) => c.id)).toEqual([id(2)]);
  });

  it('answers 400 for a host with a path, a scheme or other characters', async () => {
    for (const host of ['example.com/x', 'https://example.com', 'exa mple.com', 'a'.repeat(300)]) {
      const res = await list({ host });
      expect(res.status, host).toBe(400);
      expect((await res.json()).detail).toContain("'host'");
    }
  });
});

describe('migration backfills the host of existing captures', () => {
  it('sets the same host hostOf gives, for the URLs WRL stores', async () => {
    const urls = [
      'https://example.com/',
      'http://example.com/a?b=c',
      'https://docs.example.com:8443/x',
      'https://xn--bcher-kva.example/',
      'https://example.com',
    ];
    for (const [i, url] of urls.entries()) {
      await env.DB.prepare(
        "INSERT INTO captures (id, tenant_id, url, status, created_at) VALUES (?, 'default', ?, 'pending', '2026-01-01T00:00:00.000Z')",
      ).bind(id(i + 10), url).run();
    }
    const migration = env.TEST_MIGRATIONS.find((m) => m.name.includes('capture_host'));
    expect(migration).toBeDefined();
    const updates = migration.queries.filter((q) => /^\s*UPDATE captures/i.test(q));
    expect(updates.length).toBe(1);
    await env.DB.prepare(updates[0]).run();
    for (const [i, url] of urls.entries()) {
      expect(await storedHost(id(i + 10)), url).toBe(hostOf(url));
    }
  });
});

describe('MCP list_captures host filter', () => {
  it('lists only the captures of that host', async () => {
    await createCapture(env.DB, id(1), 'https://example.com/', '1.2.3.4', TENANT_ID);
    await createCapture(env.DB, id(3), 'https://docs.example.com/', '1.2.3.4', TENANT_ID);
    const res = await SELF.fetch('http://localhost/mcp', {
      method: 'POST',
      headers: {
        Authorization: AUTH,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_captures', arguments: { host: 'docs.example.com' } } }),
    });
    expect(res.status).toBe(200);
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain(id(3));
    expect(text).not.toContain(id(1));
  });
});
