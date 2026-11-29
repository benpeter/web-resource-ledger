// tva
// Sites PR 63 (final staging pass, P3): MCP list_site_pages opened with
// "1 need attention" and no sitemap counts, where the dashboard header says
// "7 pages in the sitemap · 1 captured · 1 not in the sitemap · 1 needs
// attention". GET /v1/sites/{host} gains capturedPages, as /v1/sites has.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, failCapture, upsertSiteSettings, recordSiteCheck } from '../src/db.js';
import { cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const id = (n) => 'cap_' + String(9400 + n).padStart(32, '0');

function mcp(name, args) {
  return SELF.fetch('http://localhost/mcp', {
    method: 'POST',
    headers: { Authorization: AUTH, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } }),
  }).then((r) => r.json());
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await createCapture(env.DB, id(1), 'https://yaml.org/', '1.2.3.4', 'default');
  await completeCapture(env.DB, id(1), { html: `captures/${id(1)}/rendered.html` }, null, 'full', { httpStatus: 200 });
  await createCapture(env.DB, id(2), 'https://yaml.org/about/', '1.2.3.4', 'default');
  await failCapture(env.DB, id(2), 'timeout', false);
});

describe('list_site_pages summary', () => {
  it('says "1 needs attention"', async () => {
    const text = (await mcp('list_site_pages', { host: 'yaml.org' })).result.content[0].text;
    expect(text.split('\n')[0]).toContain('1 needs attention');
  });

  it('adds the sitemap counts of the last check', async () => {
    await upsertSiteSettings(env.DB, 'default', 'yaml.org', {});
    await recordSiteCheck(env.DB, 'default', 'yaml.org', '2026-11-29T10:00:00.000Z', { at: '2026-11-29T10:00:00.000Z', pagesRead: 7, captured: 0, notInSitemapCount: 1 });
    const text = (await mcp('list_site_pages', { host: 'yaml.org' })).result.content[0].text;
    expect(text.split('\n')[1]).toBe('sitemap: 7 pages, 1 captured, 1 not in the sitemap (last check 2026-11-29T10:00:00.000Z)');
  });

  it('adds no sitemap line without a readable check', async () => {
    await upsertSiteSettings(env.DB, 'default', 'yaml.org', {});
    await recordSiteCheck(env.DB, 'default', 'yaml.org', '2026-11-29T10:00:00.000Z', { at: '2026-11-29T10:00:00.000Z', error: 'The sitemap answered with HTTP 404' });
    const text = (await mcp('list_site_pages', { host: 'yaml.org' })).result.content[0].text;
    expect(text).not.toContain('sitemap:');
  });
});

describe('GET /v1/sites/{host}', () => {
  it('counts the pages with a complete capture', async () => {
    const body = await (await SELF.fetch('https://worker.test/v1/sites/yaml.org', { headers: { Authorization: AUTH } })).json();
    expect(body.pages).toBe(2);
    expect(body.capturedPages).toBe(1);
  });
});
