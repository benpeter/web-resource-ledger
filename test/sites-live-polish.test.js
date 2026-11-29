// tva
// Sites PR 56 (live test on staging, P3 findings 12-22): Settings errors used
// API field names; an emptied wait field was saved as 0; the Add a site error
// lacked a full stop; a failed capture carried a verification link that
// answers 404; MCP check_site with "urls": [] asked for a check where the API
// and the hook start nothing; the row button kept "Capture now: ..." as its
// name after the click; a 413 answer had the title "Error"; the date answer
// said sameText false when there was no capture on one side to compare.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, failCapture, getSiteSettings } from '../src/db.js';
import { problemResponse } from '../src/responses.js';
import { cleanDb } from './fixtures.js';
import { SITES_JS } from '../src/ui/ui-sites.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const id = (n) => 'cap_' + String(9300 + n).padStart(32, '0');

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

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

describe('verification links only for complete captures', () => {
  it('gives a failed latest capture no verifyUrl', async () => {
    const res = await SELF.fetch('https://worker.test/v1/sites/yaml.org/pages', { headers: { Authorization: AUTH } });
    const pages = (await res.json()).data;
    expect(pages.find((p) => p.path === '/about/').last.verifyUrl).toBeNull();
    expect(pages.find((p) => p.path === '/').last.verifyUrl).toBe(`https://worker.test/v1/verify/${id(1)}`);
  });

  it('prints no verification link for it in list_site_pages', async () => {
    const text = (await mcp('list_site_pages', { host: 'yaml.org' })).result.content[0].text;
    expect(text).toContain(`latest: ${id(2)} (failed)`);
    expect(text).not.toContain('null');
  });
});

describe('MCP check_site with an empty list', () => {
  it('starts nothing, as the API and the hook do', async () => {
    const text = (await mcp('check_site', { host: 'yaml.org', urls: [] })).result.content[0].text;
    expect(text).not.toContain('requested');
    expect((await getSiteSettings(env.DB, 'default', 'yaml.org'))?.checkRequestedAt ?? null).toBeNull();
  });
});

describe('date answer without a later capture', () => {
  it('says sameText null when there is nothing to compare', async () => {
    const res = await SELF.fetch('https://worker.test/v1/sites/yaml.org/history?url=' + encodeURIComponent('https://yaml.org/') + '&at=2099-01-01', { headers: { Authorization: AUTH } });
    const body = await res.json();
    expect(body.at.after).toBeNull();
    expect(body.at.sameText).toBeNull();
  });
});

describe('413 title', () => {
  it('names the status', async () => {
    const body = await problemResponse(413, 'Too big').json();
    expect(body.title).toBe('Content Too Large');
  });
});

describe('dashboard texts', () => {
  const settingsError = evalFromSource(SITES_JS, 'sites_settingsError');
  const sentence = evalFromSource(SITES_JS, 'sites_sentence');

  it('names the fields as the page labels them', () => {
    expect(settingsError("'maxCapturesPerCheck' must be an integer from 1 to 1000."))
      .toBe('"Captures per check, at most" must be an integer from 1 to 1000.');
    expect(settingsError("'hookDelaySeconds' must be an integer from 0 to 600."))
      .toBe('"Wait before capturing a published page" must be an integer from 0 to 600.');
    expect(settingsError("'sitemapUrl' must be on yaml.org.")).toBe('"Sitemap address" must be on yaml.org.');
  });

  it('refuses empty number fields instead of saving 0', () => {
    expect(SITES_JS).toContain("if (!cap.value.trim() || !delay.value.trim())");
  });

  it('ends the sitemap error with a full stop', () => {
    expect(sentence('The sitemap answered with HTTP 404')).toBe('The sitemap answered with HTTP 404.');
    expect(sentence('Done.')).toBe('Done.');
    expect(SITES_JS).toContain("sites_sentence(sites_problem(r.res, r.data, 'no sitemap'))");
  });

  it('renames the row button after the click', () => {
    expect(SITES_JS).toContain("b.setAttribute('aria-label', 'Capture started: ' + url);");
  });
});
