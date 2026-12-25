// tva
// The slots are shared fairly (phase 0352): no run and no account can keep another
// from starting, however few slots are free and whenever they become free.
//
// finish() plays the part of the queue consumer, as in test/crawl-engine.test.js.

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { advanceCrawls, createCrawl } from '../src/crawls.js';
import { seedApiKey, cleanDb, TEST_TENANT_KEY } from './fixtures.js';

const MINUTE = 60 * 1000;
// The minute is a multiple of 60, as at every full hour
const T0 = Date.parse('2026-06-10T10:00:00.000Z');
const at = (minute) => new Date(T0 + minute * MINUTE);

const list = (name, pages, tenantId = 'default', minute = 0) => createCrawl(env.DB, {
  tenantId, scope: 'list', urls: Array.from({ length: pages }, (_, i) => `https://${name}-${i}.example/`), now: at(minute),
});

async function tick(minute, slots) {
  const ctx = createExecutionContext();
  const testEnv = { ...env, RUN_SLOTS: String(slots), CAPTURE_QUEUE: { async sendBatch() {} } };
  await advanceCrawls(testEnv, ctx, at(minute));
  await waitOnExecutionContext(ctx);
}

const finish = (where = '1 = 1') => env.DB.prepare(
  `UPDATE captures SET status = 'complete', completed_at = ?, render = '{"httpStatus":200}' WHERE status = 'pending' AND ${where}`,
).bind(at(0).toISOString()).run();

const started = async ({ id }) => (await env.DB.prepare('SELECT COUNT(*) AS n FROM crawl_pages WHERE crawl_id = ? AND started_at IS NOT NULL').bind(id).first()).n;
const startsOf = (runs) => Promise.all(runs.map(started));

beforeEach(async () => {
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: 'default', scopes: ['capture', 'read'] });
  for (const id of ['other', 'third']) await seedApiKey(env.DB, `wrl_live_${id[0].repeat(43)}`, { tenantId: id, scopes: ['capture', 'read'] });
});

describe('one free slot a minute', () => {
  it('goes to every run in turn, with two runs in each of two accounts', async () => {
    const runs = [await list('a', 20), await list('b', 20), await list('c', 20, 'other'), await list('d', 20, 'other')];
    for (let minute = 1; minute <= 12; minute++) {
      await tick(minute, 1);
      await finish();
    }
    expect(await startsOf(runs)).toEqual([3, 3, 3, 3]);
  });

  it('goes to every account in turn, also when it is free only every second minute', async () => {
    const runs = [await list('a', 20), await list('c', 20, 'other')];
    for (let minute = 1; minute <= 12; minute++) {
      await tick(minute, 1);
      if (minute % 2 === 0) await finish();
    }
    expect(await startsOf(runs)).toEqual([3, 3]);
  });

  it('is shared by a crawl and a schedule of the same account that is due every minute', async () => {
    const crawl = await list('crawl', 30);
    const other = await list('other', 30, 'other');
    const runs = [];
    for (let minute = 1; minute <= 12; minute++) {
      // As src/scheduler.js does: no new run while the one before waits
      if (runs.length === 0 || await started(runs.at(-1))) runs.push(await list(`due-${minute}`, 1, 'default', minute));
      await tick(minute, 1);
      await finish();
    }
    const [ofCrawl, ofOther, ...ofRuns] = await startsOf([crawl, other, ...runs]);
    expect(ofOther).toBe(6);
    expect(ofCrawl).toBe(3);
    expect(ofRuns.filter((n) => n === 1).length).toBe(3);
  });
});

it('a run with slow pages keeps no more slots than its share', async () => {
  const slow = await list('slow', 40);
  await tick(0, 6);
  expect(await started(slow)).toBe(6);
  // Another account comes. Two of the slow captures end, and the free slots are for the newcomer.
  const quick = await list('quick', 40, 'other', 1);
  await finish("id IN (SELECT id FROM captures ORDER BY id LIMIT 2)");
  await tick(1, 6);
  expect(await startsOf([slow, quick])).toEqual([6, 2]);
  // Each has a share of 3
  await finish(`crawl_id = '${quick.id}'`);
  await finish(`id IN (SELECT id FROM captures WHERE status = 'pending' ORDER BY id LIMIT 1)`);
  await tick(2, 6);
  expect(await startsOf([slow, quick])).toEqual([6, 5]);
});

it('the 51st run of an account gets its turn', async () => {
  const runs = [];
  for (let i = 0; i < 51; i++) runs.push(await list(`run-${i}`, 5, 'default', i / 60));
  for (let minute = 1; minute <= 7; minute++) {
    await tick(minute, 20);
    await finish();
  }
  expect(Math.min(...await startsOf(runs))).toBeGreaterThanOrEqual(1);
});
