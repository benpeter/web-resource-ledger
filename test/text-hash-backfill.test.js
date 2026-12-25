// tva
// Sites, PR 22: captures made before change detection ran for every capture
// have no text hash, so the page history counted them as one version and the
// date answer called two of them "the same text". A minute-cron backfill
// hashes them from the stored HTML, oldest first, and sets text_changed
// against the complete capture of the same page before. Until a capture is
// compared, the date answer says so (sameText: null) instead of "same".

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture } from '../src/db.js';
import { backfillTextHashes, textHash } from '../src/change-detection.js';
import { cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const URL_A = 'https://example.com/pricing';
const id = (n) => 'cap_' + String(n).padStart(32, '0');

/** A complete capture without text hash, as before sites PR 2; html null leaves no artifact. */
async function seedOld(n, html, at, { url = URL_A } = {}) {
  await createCapture(env.DB, id(n), url, '1.2.3.4', 'default');
  const prefix = `captures/${id(n)}`;
  if (html !== null) await env.BUCKET.put(`${prefix}/rendered.html`, html);
  await completeCapture(env.DB, id(n), { html: `${prefix}/rendered.html` });
  await env.DB.prepare('UPDATE captures SET created_at = ?, completed_at = ?, text_hash = NULL, text_changed = NULL WHERE id = ?').bind(at, at, id(n)).run();
}

async function row(n) {
  return env.DB.prepare('SELECT text_hash, text_changed FROM captures WHERE id = ?').bind(id(n)).first();
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await env.KV.delete('backfill:text-hash');
});

describe('backfillTextHashes', () => {
  it('hashes old captures oldest first and marks which ones changed', async () => {
    await seedOld(1, '<p>Basic: 10</p>', '2026-10-01T06:00:00.000Z');
    await seedOld(2, '<p>Basic: 10</p>', '2026-10-02T06:00:00.000Z');
    await seedOld(3, '<p>Basic: 12</p>', '2026-10-03T06:00:00.000Z');
    await seedOld(4, '<p>About</p>', '2026-10-02T07:00:00.000Z', { url: 'https://example.com/about' });
    expect(await backfillTextHashes(env, 10)).toBe(4);
    expect(await row(1)).toEqual({ text_hash: await textHash('<p>Basic: 10</p>'), text_changed: null });
    expect((await row(2)).text_changed).toBe(0);
    expect((await row(3)).text_changed).toBe(1);
    expect((await row(4)).text_changed).toBeNull();
    expect(await backfillTextHashes(env, 10)).toBe(0);
  });

  it('takes a batch at a time and skips a capture whose HTML is gone', async () => {
    await seedOld(11, '<p>A</p>', '2026-10-01T06:00:00.000Z');
    await seedOld(12, null, '2026-10-02T06:00:00.000Z');
    await seedOld(13, '<p>B</p>', '2026-10-03T06:00:00.000Z');
    expect(await backfillTextHashes(env, 2)).toBe(2);
    expect((await row(12)).text_hash).toBeNull();
    expect((await row(13)).text_hash).toBeNull();
    expect(await backfillTextHashes(env, 2)).toBe(1);
    // compared with the capture before that has a hash (11), since 12 has none
    expect(await row(13)).toEqual({ text_hash: await textHash('<p>B</p>'), text_changed: 1 });
  });

  it('the page history then shows the versions', async () => {
    await seedOld(1, '<p>A</p>', '2026-10-01T06:00:00.000Z');
    await seedOld(2, '<p>B</p>', '2026-10-05T06:00:00.000Z');
    await backfillTextHashes(env, 10);
    const res = await SELF.fetch(`https://worker.test/v1/sites/example.com/history?url=${encodeURIComponent(URL_A)}`, { headers: { Authorization: AUTH } });
    expect((await res.json()).versions).toHaveLength(2);
  });
});

describe('the date answer before a capture is compared', () => {
  it('says the text was not compared instead of "same"', async () => {
    await seedOld(1, '<p>A</p>', '2026-10-01T06:00:00.000Z');
    await seedOld(2, '<p>B</p>', '2026-10-05T06:00:00.000Z');
    const res = await SELF.fetch(`https://worker.test/v1/sites/example.com/history?url=${encodeURIComponent(URL_A)}&at=2026-10-03`, { headers: { Authorization: AUTH } });
    const body = await res.json();
    expect(body.at.before.id).toBe(id(1));
    expect(body.at.after.id).toBe(id(2));
    expect(body.at.sameText).toBeNull();
  });
});
