// tva
// Names of schedules, crawls, keys and webhooks take any text on one line
// (phase 0353), as names of cases do. They are shown as text everywhere.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { isName, nameForLog, NAME_ERROR } from '../src/names.js';
import { validateCrawlSettings } from '../src/crawl-settings.js';
import { crawlFinishedEmail } from '../src/email/templates/crawl-finished.js';
import { pageChangesEmail } from '../src/email/templates/page-changes.js';
import { cleanDb, createTestSession, seedSchedule, TEST_SCHEDULE_ID } from './fixtures.js';

const KEY = { Authorization: 'Bearer test-api-key-for-vitest' };
const GOOD = 'Preisübersicht, "AGB" & Impressum (1/2)';

async function send(method, path, body, headers = KEY) {
  const res = await SELF.fetch(`https://worker.test${path}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}

beforeEach(async () => {
  await cleanDb(env.DB);
});

describe('isName', () => {
  it.each(['Impressum, AGB & Datenschutz', 'Preisübersicht (täglich)', 'Regulation 2019/2088, Art. 10', '料金表', "Client's site #7", '<b>', '🛒 shop', 'x'.repeat(128), '😀'.repeat(128)])('takes %s', (name) => {
    expect(isName(name)).toBe(true);
  });

  it.each(['', '   ', 'two\nlines', 'tab\there', 'zero\u0000', 'sep\u2028arator', 'x'.repeat(129), 7, null, ['x']])('refuses %j', (name) => {
    expect(isName(name)).toBe(false);
  });
});

describe('nameForLog', () => {
  it('leaves only the characters the logs take', () => {
    expect(nameForLog('CI key 1.2_a:b')).toBe('CI key 1.2_a:b');
    expect(nameForLog('<b>"Üb\\')).toBe('_b___b_');
    expect(nameForLog(null)).toBeNull();
  });
});

describe('a name with commas, quotes and umlauts', () => {
  it('is kept for a schedule', async () => {
    await seedSchedule(env.DB, TEST_SCHEDULE_ID, {});
    const { status, json } = await send('PATCH', `/v1/schedules/${TEST_SCHEDULE_ID}`, { name: GOOD });
    expect([status, json.name]).toEqual([200, GOOD]);
    expect(await send('PATCH', `/v1/schedules/${TEST_SCHEDULE_ID}`, { name: 'two\nlines' })).toMatchObject({ status: 400, json: { detail: NAME_ERROR } });
  });

  it('is kept for an API key', async () => {
    const { cookie, githubId } = await createTestSession(env.DB, env);
    await env.DB.prepare("UPDATE github_users SET tos_accepted_at = '2026-01-01T00:00:00.000Z', tos_version = '1.0' WHERE github_id = ?").bind(githubId).run();
    const headers = { Cookie: cookie, 'X-WRL-CSRF': '1', 'CF-Connecting-IP': '10.0.9.1' };
    const { status, json } = await send('POST', '/v1/account/keys', { name: GOOD, scopes: ['read'] }, headers);
    expect([status, json.name]).toEqual([201, GOOD]);
    expect((await send('POST', '/v1/account/keys', { name: '\t', scopes: ['read'] }, headers)).status).toBe(400);
  });

  it('is kept for a crawl', async () => {
    const resolvers = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
    const checked = await validateCrawlSettings({ url: 'https://example.com/', name: GOOD }, env, { resolvers });
    expect(checked).toMatchObject({ ok: true, settings: { name: GOOD } });
  });
});

describe('a name with HTML in it', () => {
  const NAME = '<img src=x onerror=alert(1)> & Co';

  it('is text in the email about a crawl', () => {
    const { html, subject } = crawlFinishedEmail({
      crawl: {
        id: 'crl_' + 'a'.repeat(32), name: NAME, startUrls: ['https://example.com/'], scope: 'host', maxPages: 5, status: 'complete', endReason: 'all_pages_done', waitingUntil: null,
        counts: { found: 1, queued: 0, capturing: 0, captured: 1, failed: 0, leftOut: 0 }, leftOutReasons: {}, notListed: 0, hosts: [], createdAt: '2026-12-25T10:00:00.000Z', finishedAt: '2026-12-25T10:10:00.000Z',
      },
      crawlUrl: 'https://x.test/c', unsubscribeUrl: 'https://x.test/u',
    });
    expect(subject).toBeTruthy();
    expect(html).toContain('&lt;img src=x');
    expect(html).not.toContain('<img src=x');
  });

  it('is text in the email about page changes', () => {
    const page = (n) => ({
      url: `https://example.com/${n}`, times: 1, kind: 'text', httpStatus: 200, previousStatus: 200, addedWords: 1, removedWords: 1, places: [{ before: 'a', after: 'b' }], placeCount: 1, isFile: false, window: '',
      changesEachTime: false, capturedAt: '2026-12-25T10:00:00.000Z', comparedAt: '2026-12-24T10:00:00.000Z', compareUrl: 'https://x.test/d', verifyUrl: 'https://x.test/v', settingsUrl: 'https://x.test/s',
    });
    const { html } = pageChangesEmail({
      unsubscribeUrl: 'https://x.test/u', settingsUrl: 'https://x.test/s', summary: { from: '2026-12-24T10:00:00.000Z', to: '2026-12-25T10:00:00.000Z' }, notCompared: { total: 0, pages: [] }, pageCount: 2, more: 0,
      sections: [{ scope: 'schedule', name: NAME, run: null, from: '2026-12-25T10:00:00.000Z', to: '2026-12-25T10:00:00.000Z', pages: [page(1), page(2)], size: 2, added: null, gone: null }],
    });
    expect(html).toContain('&lt;img src=x');
    expect(html).not.toContain('<img src=x');
  });
});
