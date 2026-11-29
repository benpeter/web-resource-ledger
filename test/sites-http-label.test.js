// tva
// Live test on staging (2026-11-29, P2-6): the http and the https version of
// a page looked the same in the tree, the page history and MCP
// list_site_pages ("/about/ [failed]" next to "/about/ [on_record]"). An
// http page now carries "(http)".

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, failCapture } from '../src/db.js';
import { cleanDb } from './fixtures.js';
import { SITES_JS } from '../src/ui/ui-sites.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const id = (n) => 'cap_' + String(9200 + n).padStart(32, '0');

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const pageLabel = evalFromSource(SITES_JS, 'sites_pageLabel');
const displayUrl = evalFromSource(SITES_JS, 'sites_displayUrl');

beforeEach(async () => {
  await cleanDb(env.DB);
  await createCapture(env.DB, id(1), 'https://yaml.org/about/', '1.2.3.4', 'default');
  await completeCapture(env.DB, id(1), { html: `captures/${id(1)}/rendered.html` }, null, 'full', { httpStatus: 200 });
  await createCapture(env.DB, id(2), 'http://yaml.org/about/', '1.2.3.4', 'default');
  await failCapture(env.DB, id(2), 'timeout', false);
});

describe('http pages are told apart', () => {
  it('labels an http page in the tree', () => {
    expect(pageLabel({ url: 'http://yaml.org/about/', path: '/about/' }, true)).toBe('/about/ (http)');
    expect(pageLabel({ url: 'https://yaml.org/about/', path: '/about/' }, true)).toBe('/about/');
    expect(pageLabel({ url: 'https://yaml.org/', path: '/' }, false)).toBe('/ (home page)');
    expect(SITES_JS).toContain('a.textContent = sites_pageLabel(p, showFullPath);');
  });

  it('keeps http:// in the history heading', () => {
    expect(displayUrl('http://yaml.org/about/')).toBe('http://yaml.org/about/');
    expect(displayUrl('https://yaml.org/about/')).toBe('yaml.org/about/');
    expect(SITES_JS).toContain('h1.textContent = sites_displayUrl(url);');
  });

  it('marks the http page in MCP list_site_pages', async () => {
    const res = await SELF.fetch('http://localhost/mcp', {
      method: 'POST',
      headers: { Authorization: AUTH, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_site_pages', arguments: { host: 'yaml.org' } } }),
    }).then((r) => r.json());
    const text = res.result.content[0].text;
    expect(text).toContain('/about/ (http)  [failed]');
    expect(text).toContain('/about/  [on_record]');
  });
});
