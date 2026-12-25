// tva
// Sites, PR 8: GET /v1/sites/{host}/history?url= -- the versions of one page.
// A version is a run of complete captures with the same text: it starts at
// the first complete capture and at each one whose text changed
// (text_changed = 1), so the count matches `versions` in the pages list.
// Captures that aren't complete belong to no version and are listed under
// attempts. `at` answers "what did the page say then".

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, failCapture, createSchedule } from '../src/db.js';
import { cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const id = (n) => 'cap_' + String(n).padStart(32, '0');
const URL_ = 'https://example.com/pricing';

async function seed(n, url, { at, status = 'complete', textChanged = null, textHash = null, source = null, scheduleId = null, tenant = 'default' } = {}) {
  await createCapture(env.DB, id(n), url, '1.2.3.4', tenant);
  if (status === 'complete') {
    await completeCapture(env.DB, id(n), { html: `captures/${id(n)}/rendered.html` }, null, 'full', { httpStatus: 200 });
  } else if (status === 'failed') {
    await failCapture(env.DB, id(n), 'timeout', false);
  }
  await env.DB.prepare('UPDATE captures SET created_at = ?, completed_at = ?, text_changed = ?, text_hash = ?, source = ?, schedule_id = ? WHERE id = ?')
    .bind(at, status === 'complete' ? at : null, textChanged, textHash, source, scheduleId, id(n)).run();
}

function get(path) {
  return SELF.fetch(`https://worker.test${path}`, { headers: { Authorization: AUTH } });
}

function history(query) {
  return get('/v1/sites/example.com/history?' + new URLSearchParams(query));
}

beforeEach(async () => {
  await cleanDb(env.DB);
  // Text A, A, (failed), B, A: three versions.
  await seed(1, URL_, { at: '2026-10-01T06:00:00.000Z', textHash: 'sha256:a', source: 'check' });
  await seed(2, URL_, { at: '2026-10-08T06:00:00.000Z', textHash: 'sha256:a', textChanged: 0, source: 'publish' });
  await seed(3, URL_, { at: '2026-10-09T06:00:00.000Z', status: 'failed' });
  await seed(4, URL_, { at: '2026-10-15T06:00:00.000Z', textHash: 'sha256:b', textChanged: 1 });
  await seed(5, URL_, { at: '2026-10-20T10:00:00.000Z', textHash: 'sha256:a', textChanged: 1 });
  // other pages and accounts stay out
  await seed(6, 'https://example.com/terms', { at: '2026-10-02T00:00:00.000Z' });
  await seed(7, URL_, { at: '2026-10-03T00:00:00.000Z', tenant: 'other-tenant' });
});

describe('GET /v1/sites/{host}/history', () => {
  it('groups complete captures into versions, newest first', async () => {
    const res = await history({ url: URL_ });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ url: URL_, host: 'example.com', captures: 4, truncated: false });
    expect(body.versions.map((v) => v.number)).toEqual([3, 2, 1]);
    expect(body.versions.map((v) => v.captures.map((c) => c.id))).toEqual([[id(5)], [id(4)], [id(2), id(1)]]);
    expect(body.versions[2]).toMatchObject({
      textHash: 'sha256:a', firstSeenAt: '2026-10-01T06:00:00.000Z', lastSeenAt: '2026-10-08T06:00:00.000Z', changeFromPrevious: null,
    });
  });

  it('links each version to the comparison with the one before', async () => {
    const body = await (await history({ url: URL_ })).json();
    expect(body.versions[1].changeFromPrevious).toEqual({
      baseId: id(2), targetId: id(4), diffUrl: `https://worker.test/v1/captures/${id(2)}/diff/${id(4)}`,
    });
  });

  it('gives each capture its source and verification link', async () => {
    const body = await (await history({ url: URL_ })).json();
    const caps = body.versions.flatMap((v) => v.captures);
    expect(caps.find((c) => c.id === id(1))).toMatchObject({ createdAt: '2026-10-01T06:00:00.000Z', source: 'check', renderQuality: 'full', httpStatus: 200, verifyUrl: `https://worker.test/v1/verify/${id(1)}` });
    expect(caps.find((c) => c.id === id(2)).source).toBe('publish');
    expect(caps.find((c) => c.id === id(4)).source).toBe('request');
  });

  it('calls a capture a schedule started a schedule capture', async () => {
    const sch = 'sch_' + 'a'.repeat(32);
    await createSchedule(env.DB, sch, 'default', URL_, 'Pricing', '0 6 * * *', '2026-12-01T06:00:00.000Z');
    await env.DB.prepare('UPDATE captures SET schedule_id = ? WHERE id = ?').bind(sch, id(4)).run();
    const body = await (await history({ url: URL_ })).json();
    expect(body.versions[1].captures[0]).toMatchObject({ source: 'schedule', scheduleId: sch });
    expect(body.versions[0].captures[0]).toMatchObject({ source: 'request', scheduleId: null });
  });

  it('lists captures that are not complete as attempts, in no version', async () => {
    const body = await (await history({ url: URL_ })).json();
    expect(body.attempts).toEqual([{ id: id(3), createdAt: '2026-10-09T06:00:00.000Z', status: 'failed', error: 'timeout', source: 'request' }]);
  });

  describe('at', () => {
    it('between two captures of the same version', async () => {
      const body = await (await history({ url: URL_, at: '2026-10-05T00:00:00Z' })).json();
      expect(body.at).toEqual({
        requested: '2026-10-05T00:00:00.000Z',
        before: { id: id(1), createdAt: '2026-10-01T06:00:00.000Z', completedAt: '2026-10-01T06:00:00.000Z', version: 1, httpStatus: 200, viewport: { width: 1280, height: 720 } },
        after: { id: id(2), createdAt: '2026-10-08T06:00:00.000Z', completedAt: '2026-10-08T06:00:00.000Z', version: 1, httpStatus: 200, viewport: { width: 1280, height: 720 } },
        sameText: true,
      });
    });

    it('between two captures with different text', async () => {
      const body = await (await history({ url: URL_, at: '2026-10-12T00:00:00Z' })).json();
      expect(body.at).toMatchObject({ before: { id: id(2), version: 1 }, after: { id: id(4), version: 2 }, sameText: false });
    });

    it('before the first capture and after the last', async () => {
      const early = await (await history({ url: URL_, at: '2026-09-01T00:00:00Z' })).json();
      expect(early.at).toMatchObject({ before: null, after: { id: id(1) }, sameText: null });
      const late = await (await history({ url: URL_, at: '2026-11-01T00:00:00Z' })).json();
      expect(late.at).toMatchObject({ before: { id: id(5), version: 3 }, after: null, sameText: null });
    });

    it('a date means the end of that day in UTC', async () => {
      const body = await (await history({ url: URL_, at: '2026-10-20' })).json();
      expect(body.at).toMatchObject({ requested: '2026-10-20T23:59:59.999Z', before: { id: id(5) }, after: null });
    });

    it('answers 400 for a time that is not ISO 8601', async () => {
      expect((await history({ url: URL_, at: 'last tuesday' })).status).toBe(400);
    });
  });

  it('answers 400 without url and for a url of another host', async () => {
    expect((await get('/v1/sites/example.com/history')).status).toBe(400);
    expect((await history({ url: 'https://docs.example.com/' })).status).toBe(400);
  });

  it('answers 404 for a page without captures in the account', async () => {
    expect((await history({ url: 'https://example.com/nothing' })).status).toBe(404);
  });

  it('needs authentication', async () => {
    const res = await SELF.fetch('https://worker.test/v1/sites/example.com/history?url=' + encodeURIComponent(URL_));
    expect(res.status).toBe(401);
  });
});
