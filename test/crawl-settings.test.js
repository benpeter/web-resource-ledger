// tva
// The body of POST /v1/crawls and POST /v1/crawls/estimate: which settings a
// crawl can have, the messages for the wrong ones, and what a crawl costs.

import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { validateCrawlSettings } from '../src/crawl-settings.js';
import { estimateCrawl } from '../src/estimate.js';
import { minutesFor } from '../src/crawl-store.js';
import { seedUsageCounter, seedTenantWithTier, cleanDb } from './fixtures.js';
import { computePeriod } from '../src/db.js';

const PUBLIC = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
const check = (body, resolvers = PUBLIC) => validateCrawlSettings(body, env, { resolvers });
const detail = async (body) => {
  const result = await check(body);
  expect(result.ok).toBe(false);
  return [result.status, result.detail];
};

describe('validateCrawlSettings', () => {
  it('fills in the defaults', async () => {
    expect(await check({ url: 'https://example.com' })).toEqual({
      ok: true,
      settings: {
        name: null,
        scope: 'host',
        startUrls: ['https://example.com/'],
        pathPrefix: null,
        maxDepth: null,
        maxPages: 100,
        sitemap: true,
        robots: 'respect',
        qualifiedTimestamp: null,
        caseId: null,
      },
    });
  });

  it('takes every setting', async () => {
    const { settings } = await check({
      name: 'Blog before the move',
      urls: ['https://example.com/blog/', 'https://www.example.org/'],
      scope: 'subdomains',
      pathPrefix: '/blog/',
      maxDepth: 3,
      maxPages: 10000,
      sitemap: false,
      robots: 'ignore',
      qualifiedTimestamp: false,
      caseId: 'case_1',
    });
    expect(settings).toEqual({
      name: 'Blog before the move',
      scope: 'subdomains',
      startUrls: ['https://example.com/blog/', 'https://www.example.org/'],
      pathPrefix: '/blog/',
      maxDepth: 3,
      maxPages: 10000,
      sitemap: false,
      robots: 'ignore',
      qualifiedTimestamp: false,
      caseId: 'case_1',
    });
  });

  it('counts the pages of a list as its limit and drops exact duplicates only', async () => {
    const { settings } = await check({ urls: ['https://example.com/a', 'https://example.com/a/', 'https://example.com/a'], scope: 'list' });
    expect(settings).toMatchObject({ scope: 'list', startUrls: ['https://example.com/a', 'https://example.com/a/'], maxPages: 2, sitemap: false, robots: 'respect' });
  });

  it('takes start pages that are the same page once', async () => {
    const { settings } = await check({ urls: ['https://example.com/', 'http://www.example.com/index.html', 'https://example.com/#top'] });
    expect(settings.startUrls).toEqual(['https://example.com/']);
  });

  it('takes a list of 10,000 addresses and asks DNS once for each host', async () => {
    let lookups = 0;
    const resolvers = { resolve4: async () => { lookups++; return ['93.184.216.34']; }, resolve6: async () => [] };
    const urls = Array.from({ length: 10_000 }, (_, i) => `https://${i % 2 ? 'a' : 'b'}.example.com/${i}`);
    const { settings } = await check({ urls, scope: 'list' }, resolvers);
    expect(settings.maxPages).toBe(10_000);
    expect(lookups).toBe(2);
  });

  it('looks up at most 100 hosts of a list, and still checks the form of every address', async () => {
    let lookups = 0;
    const resolvers = { resolve4: async () => { lookups++; return ['93.184.216.34']; }, resolve6: async () => [] };
    const urls = Array.from({ length: 1000 }, (_, i) => `https://host${i}.example/`);
    expect((await check({ urls, scope: 'list' }, resolvers)).settings.maxPages).toBe(1000);
    expect(lookups).toBe(100);
    // Nothing is looked up for a list that is refused anyway
    expect(await check({ urls: [...urls, 'http://127.0.0.1/'], scope: 'list' }, resolvers))
      .toEqual({ ok: false, status: 422, detail: 'urls[1000]: Host resolves to a private IP address' });
    expect(lookups).toBe(100);
  });

  it('names what is wrong', async () => {
    expect(await detail(null)).toEqual([400, 'Request body must be a JSON object']);
    expect(await detail([])).toEqual([400, 'Request body must be a JSON object']);
    expect(await detail({})).toEqual([400, "Field 'url' or 'urls' is required"]);
    expect(await detail({ url: 'https://example.com/', urls: [] })).toEqual([400, "Give either 'url' or 'urls', not both"]);
    expect(await detail({ url: 7 })).toEqual([400, "Field 'url' must be a string"]);
    expect(await detail({ urls: 'https://example.com/' })).toEqual([400, "Field 'urls' must be an array of 1 to 100 URLs"]);
    expect(await detail({ urls: [], scope: 'list' })).toEqual([400, "Field 'urls' must be an array of 1 to 10000 URLs"]);
    expect(await detail({ urls: Array(101).fill('https://example.com/') })).toEqual([400, "Field 'urls' must be an array of 1 to 100 URLs"]);
    expect(await detail({ urls: ['https://example.com/', 3] })).toEqual([400, "Field 'urls[1]' must be a string"]);
    expect(await detail({ url: 'https://example.com/', depth: 2 })).toEqual([400,
      "Unknown field(s): 'depth'. Allowed fields: url, urls, scope, pathPrefix, maxDepth, maxPages, sitemap, robots, qualifiedTimestamp, name, caseId"]);
    expect(await detail({ url: 'https://example.com/', scope: 'domain' })).toEqual([400, "Field 'scope' must be 'host', 'subdomains' or 'list'"]);
    for (const maxPages of [0, 10001, 1.5, '100', null]) {
      expect(await detail({ url: 'https://example.com/', maxPages })).toEqual([400, "Field 'maxPages' must be a whole number from 1 to 10000"]);
    }
    for (const maxDepth of [0, -1, 1.5, '2']) {
      expect(await detail({ url: 'https://example.com/', maxDepth })).toEqual([400, "Field 'maxDepth' must be a whole number of 1 or more, or null"]);
    }
    expect(await detail({ url: 'https://example.com/', pathPrefix: 'blog/' })).toEqual([400, "Field 'pathPrefix' must start with '/'"]);
    expect(await detail({ url: 'https://example.com/', pathPrefix: '/' + 'a'.repeat(2048) })).toEqual([400, "Field 'pathPrefix' must have at most 1024 characters"]);
    expect(await detail({ url: 'https://example.com/', sitemap: 'yes' })).toEqual([400, "Field 'sitemap' must be true or false"]);
    expect(await detail({ url: 'https://example.com/', robots: false })).toEqual([400, "Field 'robots' must be 'respect' or 'ignore'"]);
    expect(await detail({ url: 'https://example.com/', qualifiedTimestamp: 'no' })).toEqual([400, "Field 'qualifiedTimestamp' must be true, false or null"]);
    expect(await detail({ url: 'https://example.com/', name: '<b>' })).toEqual([400, "Field 'name' must be 1-128 characters using letters, digits, spaces, and _ . : -"]);
  });

  it('refuses the settings that a list does not have', async () => {
    for (const [field, value] of [['pathPrefix', '/a'], ['maxDepth', 1], ['maxPages', 5], ['sitemap', true], ['robots', 'respect']]) {
      expect(await detail({ urls: ['https://example.com/a'], scope: 'list', [field]: value })).toEqual([400, `Field '${field}' does not apply when scope is 'list'`]);
    }
  });

  it('refuses addresses that WRL does not capture, and says which one', async () => {
    expect(await detail({ url: 'http://127.0.0.1/' })).toEqual([422, 'Host resolves to a private IP address']);
    expect(await detail({ urls: ['https://example.com/', 'ftp://example.com/'], scope: 'list' }))
      .toEqual([400, "urls[1]: URL scheme 'ftp:' is not allowed; use http or https"]);
    const result = await check({ url: 'https://intranet.example/' }, { resolve4: async () => ['10.0.0.8'], resolve6: async () => [] });
    expect(result).toEqual({ ok: false, status: 422, detail: 'Host resolves to a private IP address' });
  });

  it('writes a path prefix as addresses have it', async () => {
    const { settings } = await check({ url: 'https://example.com/', pathPrefix: '/über uns/' });
    expect(settings.pathPrefix).toBe('/%C3%BCber%20uns/');
  });
});

describe('estimateCrawl', () => {
  beforeEach(async () => {
    await cleanDb(env.DB);
    await seedTenantWithTier(env.DB, 'default');
  });
  afterEach(() => cleanDb(env.DB));

  const cost = async (captures, { captureCount = 0, eidasCaptureCount = 0, qualifiedTimestamp = null } = {}) => {
    await env.DB.prepare('DELETE FROM usage_counters').run();
    await seedUsageCounter(env.DB, { period: computePeriod(), captureCount, eidasCaptureCount });
    return (await estimateCrawl(env.DB, 'default', { captures, atMost: true, minutes: 1, qualifiedTimestamp })).cost;
  };

  it('is what the captures add to the bill of this month', async () => {
    expect(await cost(300)).toEqual({ currency: 'EUR', amount: 5, qualifiedTimestamps: 0 });
    expect((await cost(500)).amount).toBe(15);
    expect((await cost(100, { captureCount: 100 })).amount).toBe(0);
    expect((await cost(100, { captureCount: 200 })).amount).toBe(5);
    expect((await cost(10_000, { captureCount: 5_000 })).amount).toBe(425);
  });

  it('adds qualified timestamps after the 50 free ones', async () => {
    expect(await cost(300, { qualifiedTimestamp: true })).toEqual({ currency: 'EUR', amount: 30, qualifiedTimestamps: 25 });
    expect((await cost(20, { qualifiedTimestamp: true, eidasCaptureCount: 40 })).qualifiedTimestamps).toBe(1);
  });

  it('follows the account setting for qualified timestamps when the crawl has no choice of its own', async () => {
    await env.DB.prepare("UPDATE tenants SET eidas_qualified = 1 WHERE id = 'default'").run();
    expect((await cost(300)).qualifiedTimestamps).toBe(25);
    expect((await cost(300, { qualifiedTimestamp: false })).qualifiedTimestamps).toBe(0);
  });
});

describe('minutesFor', () => {
  it('goes by the pace of the account and of the slowest host', () => {
    expect(minutesFor([{ pages: 300, perMinute: 10 }], 10)).toBe(30);
    expect(minutesFor([{ pages: 101, perMinute: 10 }], 60)).toBe(11);
    expect(minutesFor([{ pages: 100, perMinute: 2 }], 10)).toBe(50);
    expect(minutesFor([{ pages: 5, perMinute: 1 / 60 }], 10)).toBe(300);
    expect(minutesFor([{ pages: 50, perMinute: 10 }, { pages: 50, perMinute: 10 }], 10)).toBe(10);
    expect(minutesFor([{ pages: 100, perMinute: Infinity }], 20)).toBe(5);
  });
});
