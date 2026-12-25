// tva
// Which pages a check captures (phase 0353): short addresses first, so that a small
// limit covers the home page and the main pages, and the pages whose date in the
// sitemap says nothing only a few a day.

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { upsertSiteSettings, getSiteSettings } from '../src/db.js';
import { runDueSiteChecks, runSiteCheck } from '../src/site-check.js';
import { cleanDb } from './fixtures.js';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.now() - 100 * DAY;
const at = (day) => new Date(T0 + day * DAY).toISOString();
const DNS = { resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
const url = (path) => `https://shop.example${path}`;
const products = (count) => Array.from({ length: count }, (_, i) => url(`/products/p${String(i + 1).padStart(3, '0')}`));

const urlset = (entries) => new Response(
  `<urlset>${entries.map(([loc, lastmod]) => `<url><loc>${loc}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`).join('')}</urlset>`,
);
const sitemap = (entries) => async () => urlset(entries);
// files: [address, entries]
const sitemapIndex = (files) => async (address) => {
  const file = files.find(([loc]) => loc === String(address));
  return file ? urlset(file[1]) : new Response(`<sitemapindex>${files.map(([loc]) => `<sitemap><loc>${loc}</loc></sitemap>`).join('')}</sitemapindex>`);
};

async function check(entries, day, cap = 100, isIndex = false) {
  await upsertSiteSettings(env.DB, 'default', 'shop.example', { maxCapturesPerCheck: cap });
  const ctx = createExecutionContext();
  const before = await captured();
  const result = await runSiteCheck(env, ctx, await getSiteSettings(env.DB, 'default', 'shop.example'), { resolvers: DNS, fetchImpl: (isIndex ? sitemapIndex : sitemap)(entries) }, at(day));
  await waitOnExecutionContext(ctx);
  const added = (await captured()).slice(before.length);
  // The captures are made at the time of the check, and done before the next one
  await env.DB.prepare("UPDATE captures SET created_at = ?, status = 'complete' WHERE created_at > ?").bind(new Date(T0 + day * DAY + 60_000).toISOString(), at(day + 0.5)).run();
  return { result, urls: added };
}
const captured = async () => (await env.DB.prepare("SELECT url FROM captures WHERE tenant_id = 'default' ORDER BY rowid").all()).results.map((r) => r.url);

async function seed(urls, day) {
  await env.DB.batch(urls.map((u, i) => env.DB.prepare(
    "INSERT INTO captures (id, tenant_id, url, host, status, created_at) VALUES (?, 'default', ?, 'shop.example', 'complete', ?)",
  ).bind('cap_' + String(i + 1).padStart(32, '0'), u, new Date(T0 + day * DAY + i * 1000).toISOString())));
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO tenants (id, config) VALUES ('default', '{\"quota\":{\"capturesPerMonth\":100000}}')").run();
});

it('the first check begins with the home page and the short addresses', async () => {
  const { urls } = await check([
    [url('/2026/10/12/a-long-post-about-something')], [url('/2026/11/02/another-post')], [url('/privacy-policy')], [url('/')], [url('/2025/01/09/old-post')], [url('/about')],
  ], 0, 4);
  expect(urls).toEqual([url('/'), url('/about'), url('/privacy-policy'), url('/2025/01/09/old-post')]);
});

describe('pages that have one time in the sitemap', () => {
  const PAGES = products(90);
  const stamped = (day, urls = PAGES) => urls.map((u) => [u, new Date(T0 + day * DAY - 5000).toISOString().replace('.000Z', 'Z')]);

  it('are captured a few a day, those with the oldest capture first', async () => {
    await seed(PAGES, 0);
    const first = await check(stamped(1), 1);
    expect(first.urls).toEqual(PAGES.slice(0, 3));
    expect(first.result).toMatchObject({ newPages: 0, changedPages: 0, stampedPages: 90, allStamped: true, captured: 3, leftOutCount: 0 });
    expect((await check(stamped(2), 2)).urls).toEqual(PAGES.slice(3, 6));
  });

  it('are not captured more often when a hook asks for a check several times a day', async () => {
    await seed(PAGES, 0);
    await check(stamped(1), 1);
    expect((await check(stamped(1.1), 1.1)).urls).toEqual([]);
    expect((await check(stamped(1.2), 1.2)).urls).toEqual([]);
  });

  it('are all captured once in a month', async () => {
    await seed(PAGES, 0);
    const seen = [];
    for (let day = 1; day <= 30; day++) seen.push(...(await check(stamped(day), day)).urls);
    expect(seen).toHaveLength(90);
    expect(new Set(seen).size).toBe(90);
  }, 60_000);

  it('do not hold up new pages and pages with a date of their own', async () => {
    const others = [url('/pages/about'), url('/pages/terms')];
    await seed([...PAGES, ...others], 0);
    const { urls, result } = await check([...stamped(1), [others[0], at(0.5)], [others[1], at(-5)], [url('/products/new'), at(1)]], 1);
    expect(urls).toEqual([url('/products/new'), others[0], ...PAGES.slice(0, 3)]);
    expect(result).toMatchObject({ newPages: 1, changedPages: 1, stampedPages: 90 });
  });

  it('count also when they are most of one sitemap file, as the products of a shop', async () => {
    const pages = products(12);
    const others = Array.from({ length: 30 }, (_, i) => url(`/pages/${i}`));
    await seed([...pages, ...others], 0);
    const dated = others.map((u, i) => [u, at(-i - 1)]);
    const files = [[url('/sitemap_products_1.xml'), [[url('/'), null], ...stamped(1, pages)]], [url('/sitemap_pages_1.xml'), dated]];
    const { result, urls } = await check(files, 1, 100, true);
    expect(result).toMatchObject({ newPages: 1, stampedPages: 12, allStamped: false, changedPages: 0 });
    expect(urls).toEqual([url('/'), pages[0]]);
  });

  it('are not the pages of one commit, which a sitemap with dates from git gives the same second', async () => {
    const pages = products(12);
    const others = Array.from({ length: 30 }, (_, i) => url(`/pages/${i}`));
    await seed([...pages, ...others], 0);
    const { result, urls } = await check([...stamped(1, pages), ...others.map((u, i) => [u, at(-i - 1)])], 1);
    expect(result).toMatchObject({ stampedPages: 0, changedPages: 12 });
    expect(urls).toHaveLength(12);
  });

  it('are not a few pages edited in one go, or pages of one day when most have another', async () => {
    const few = products(4);
    await seed(few, 0);
    expect((await check(stamped(1, few), 1)).result).toMatchObject({ stampedPages: 0, changedPages: 4, captured: 4 });

    const day = (n) => at(n).slice(0, 10);
    const posts = products(30);
    await env.DB.prepare('DELETE FROM captures').run();
    await seed(posts, 0);
    const edited = posts.map((u, i) => [u, i < 10 ? day(1) : day(-i)]);
    expect((await check(edited, 1.5)).result).toMatchObject({ stampedPages: 0, changedPages: 10, captured: 10 });
  });

  it('that keep failing do not take the turn of the others', async () => {
    const pages = products(20);
    await seed(pages, 0);
    expect((await check(stamped(1, pages), 1)).urls).toEqual([pages[0]]);
    await env.DB.prepare("UPDATE captures SET status = 'failed' WHERE created_at > ?").bind(at(1)).run();
    expect((await check(stamped(2, pages), 2)).urls).toEqual([pages[1]]);
  });

  it('are the pages of one day when that is most of them', async () => {
    const pages = products(30);
    await seed(pages, 0);
    expect((await check(pages.map((u) => [u, at(2).slice(0, 10)]), 2.5)).result).toMatchObject({ stampedPages: 30, captured: 1 });
  });
});

it('a tick that takes long leaves the other checks to the next one', async () => {
  for (const host of ['a.example', 'b.example', 'c.example']) await upsertSiteSettings(env.DB, 'default', host, { dailyCheck: true });
  let clock = T0;
  const now = vi.spyOn(Date, 'now').mockImplementation(() => clock);
  const slow = async () => { clock += 20_000; return new Response('<urlset></urlset>'); };
  const ctx = createExecutionContext();
  expect(await runDueSiteChecks(env, ctx, new Date(T0), { resolvers: DNS, fetchImpl: slow })).toEqual(['a.example', 'b.example']);
  expect(await runDueSiteChecks(env, ctx, new Date(T0 + 60_000), { resolvers: DNS, fetchImpl: slow })).toEqual(['c.example']);
  now.mockRestore();
  await waitOnExecutionContext(ctx);
});
