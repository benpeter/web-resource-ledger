// tva
// Sites PR 31 (docs review, code note 7): GET /v1/sites/{host}/changes paged
// by time alone. When two changes had the same time and a page ended between
// them, `before` (strictly earlier) skipped the second one. A page now takes
// every change at the time of its last one.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture } from '../src/db.js';
import { cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const id = (n) => 'cap_' + String(7000 + n).padStart(32, '0');
const SAME = '2026-10-05T07:00:00.000Z';

async function seed(n, url, at, textChanged = null) {
  await createCapture(env.DB, id(n), url, '1.2.3.4', 'default');
  await completeCapture(env.DB, id(n), { html: `captures/${id(n)}/rendered.html` }, null, 'full', { httpStatus: 200 });
  await env.DB.prepare('UPDATE captures SET created_at = ?, completed_at = ?, text_changed = ? WHERE id = ?').bind(at, at, textChanged, id(n)).run();
}

async function changes(query) {
  const res = await SELF.fetch(`https://worker.test/v1/sites/ties.example.com/changes?${new URLSearchParams(query)}`, { headers: { Authorization: AUTH } });
  expect(res.status).toBe(200);
  return res.json();
}

beforeEach(async () => {
  await cleanDb(env.DB);
  // Three pages change at the same time, one page a day earlier.
  for (const [i, p] of ['a', 'b', 'c'].entries()) {
    await seed(10 + i, `https://ties.example.com/${p}`, '2026-10-01T07:00:00.000Z');
    await seed(20 + i, `https://ties.example.com/${p}`, SAME, 1);
  }
  await seed(30, 'https://ties.example.com/d', '2026-10-01T07:00:00.000Z');
  await seed(31, 'https://ties.example.com/d', '2026-10-04T07:00:00.000Z', 1);
});

describe('changes that share a time', () => {
  it('are all listed when a page ends among them', async () => {
    const first = await changes({ limit: 2 });
    const seen = first.changes.map((c) => c.path);
    let before = first.nextBefore;
    while (before) {
      const next = await changes({ limit: 2, before });
      seen.push(...next.changes.map((c) => c.path));
      before = next.nextBefore;
    }
    expect(seen.sort()).toEqual(['/a', '/b', '/c', '/d']);
  });

  it('end the page with the time they share', async () => {
    const first = await changes({ limit: 2 });
    expect(first.changes).toHaveLength(3);
    expect(first.nextBefore).toBe(SAME);
  });

  it('give no next page when nothing is older', async () => {
    await env.DB.prepare("DELETE FROM captures WHERE url = 'https://ties.example.com/d'").run();
    const first = await changes({ limit: 2 });
    expect(first.changes).toHaveLength(3);
    expect(first.nextBefore).toBeNull();
  });
});
