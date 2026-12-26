// tva
// Sites, PR 18: GET /v1/sites/{host}/changes -- what changed on a site lately.
// One row per capture whose text differs from the capture of the same page
// before it, newest first, across all pages of the site: the page, when,
// its version number (as in the page history) and the comparison with the
// last capture of the version before. `since` limits it to a time, `limit`
// (1 to 200, 50 by default) to a number, `before` pages back.
// MCP list_site_changes gives the same.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture, failCapture } from '../src/db.js';
import { detectChange } from '../src/change-detection.js';
import { cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const id = (n) => 'cap_' + String(n).padStart(32, '0');

async function seed(n, url, { at, status = 'complete', textChanged = null, tenant = 'default' } = {}) {
  await createCapture(env.DB, id(n), url, '1.2.3.4', tenant);
  if (status === 'complete') {
    await completeCapture(env.DB, id(n), { html: `captures/${id(n)}/rendered.html` }, null, 'full', { httpStatus: 200 });
  } else {
    await failCapture(env.DB, id(n), 'timeout', false);
  }
  await env.DB.prepare('UPDATE captures SET created_at = ?, completed_at = ?, text_changed = ? WHERE id = ?').bind(at, status === 'complete' ? at : null, textChanged, id(n)).run();
}

function changes(query = {}) {
  return SELF.fetch(`https://worker.test/v1/sites/example.com/changes?${new URLSearchParams(query)}`, { headers: { Authorization: AUTH } });
}

beforeEach(async () => {
  await cleanDb(env.DB);
  // /pricing: A, A, B, (failed), A -> changes at 4 (v2) and 6 (v3)
  await seed(1, 'https://example.com/pricing', { at: '2026-10-01T06:00:00.000Z' });
  await seed(2, 'https://example.com/pricing', { at: '2026-10-02T06:00:00.000Z', textChanged: 0 });
  await seed(4, 'https://example.com/pricing', { at: '2026-10-04T06:00:00.000Z', textChanged: 1 });
  await seed(5, 'https://example.com/pricing', { at: '2026-10-05T06:00:00.000Z', status: 'failed' });
  await seed(6, 'https://example.com/pricing', { at: '2026-10-06T06:00:00.000Z', textChanged: 1 });
  // /terms: A, B -> change at 8 (v2)
  await seed(7, 'https://example.com/terms', { at: '2026-10-01T07:00:00.000Z' });
  await seed(8, 'https://example.com/terms', { at: '2026-10-05T07:00:00.000Z', textChanged: 1 });
  // a first capture flagged as changed is no change; other hosts and accounts stay out
  await seed(9, 'https://example.com/new', { at: '2026-10-07T07:00:00.000Z', textChanged: 1 });
  await seed(10, 'https://other.example/x', { at: '2026-10-01T07:00:00.000Z' });
  await seed(11, 'https://other.example/x', { at: '2026-10-08T07:00:00.000Z', textChanged: 1 });
  await env.DB.prepare("INSERT OR IGNORE INTO tenants (id) VALUES ('t2')").run();
  await seed(12, 'https://example.com/pricing', { at: '2026-10-01T08:00:00.000Z', tenant: 't2' });
  await seed(13, 'https://example.com/pricing', { at: '2026-10-09T08:00:00.000Z', textChanged: 1, tenant: 't2' });
});

describe('GET /v1/sites/{host}/changes', () => {
  it('lists the text changes of all pages, newest first, with version and comparison', async () => {
    const res = await changes();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.host).toBe('example.com');
    expect(body.changes.map((c) => c.captureId)).toEqual([id(6), id(8), id(4)]);
    expect(body.changes[0]).toEqual({
      url: 'https://example.com/pricing',
      path: '/pricing',
      at: '2026-10-06T06:00:00.000Z',
      captureId: id(6),
      version: 3,
      previousCaptureId: id(4),
      places: [],
      placeCount: null,
      hiddenOnly: null,
      diffUrl: `https://worker.test/v1/captures/${id(4)}/diff/${id(6)}`,
      verifyUrl: `https://worker.test/v1/verify/${id(6)}`,
      httpStatus: 200,
      viewport: { width: 1280, height: 720 },
    });
    expect(body.changes[2]).toMatchObject({ version: 2, previousCaptureId: id(2) });
    expect(body.nextBefore).toBeNull();
  });

  it('since keeps the changes from that time on', async () => {
    const body = await (await changes({ since: '2026-10-05' })).json();
    expect(body.changes.map((c) => c.captureId)).toEqual([id(6), id(8)]);
  });

  it('limit and before page through them', async () => {
    const first = await (await changes({ limit: 2 })).json();
    expect(first.changes.map((c) => c.captureId)).toEqual([id(6), id(8)]);
    expect(first.nextBefore).toBe('2026-10-05T07:00:00.000Z');
    const next = await (await changes({ limit: 2, before: first.nextBefore })).json();
    expect(next.changes.map((c) => c.captureId)).toEqual([id(4)]);
    expect(next.nextBefore).toBeNull();
  });

  it('answers 400 for bad parameters and an empty list for a site without changes', async () => {
    for (const q of [{ limit: '0' }, { limit: '201' }, { since: 'yesterday' }, { before: 'x' }]) {
      expect((await changes(q)).status).toBe(400);
    }
    const res = await SELF.fetch('https://worker.test/v1/sites/nothing.example/changes', { headers: { Authorization: AUTH } });
    expect(res.status).toBe(200);
    expect((await res.json()).changes).toEqual([]);
  });

  it('needs authentication', async () => {
    expect((await SELF.fetch('https://worker.test/v1/sites/example.com/changes')).status).toBe(401);
  });
});

describe('the places that differ (phase 0360)', () => {
  const gap = 'one two three four five six seven eight nine ten';
  const sale = (days, price) => `Sale ends in ${days} days ${gap} Team plan ${price} per month`;

  /** Capture n with its HTML, compared as the queue consumer does. */
  async function shows(n, body, at, status = 200) {
    const url = 'https://example.com/plans';
    await seed(n, url, { at });
    await env.DB.prepare("UPDATE captures SET render = json_set(render, '$.httpStatus', ?) WHERE id = ?").bind(status, id(n)).run();
    await env.BUCKET.put(`captures/${id(n)}/rendered.html`, `<html><body>${body}</body></html>`);
    await detectChange(env, id(n));
  }

  it('are in the list, those with a price first, and none for older changes', async () => {
    await shows(21, sale(8, '$49'), '2026-10-08T06:00:00.000Z');
    await shows(22, sale(6, '$59'), '2026-10-09T06:00:00.000Z');
    const body = await (await changes({ since: '2026-10-05' })).json();
    expect(body.changes[0]).toMatchObject({ captureId: id(22), placeCount: 2 });
    expect(body.changes[0].places).toEqual([
      { before: expect.stringContaining('Team plan $49 per month'), after: expect.stringContaining('Team plan $59 per month') },
      { before: expect.stringContaining('Sale ends in 8 days'), after: expect.stringContaining('Sale ends in 6 days') },
    ]);
    expect(body.changes[1]).toMatchObject({ captureId: id(6), places: [], placeCount: null });
  });

  it('are not worked out for an error answer, nor for the page after it', async () => {
    await shows(21, sale(8, '$49'), '2026-10-08T06:00:00.000Z');
    await shows(22, 'Not here', '2026-10-09T06:00:00.000Z', 404);
    await shows(23, sale(8, '$49'), '2026-10-10T06:00:00.000Z');
    const body = await (await changes({ since: '2026-10-07' })).json();
    expect(body.changes.map((c) => [c.captureId, c.places, c.placeCount])).toEqual([[id(23), [], null], [id(22), [], null]]);
  });

  it('are in the answer of MCP list_site_changes', async () => {
    await shows(21, sale(8, '$49'), '2026-10-08T06:00:00.000Z');
    await shows(22, `${sale(6, '$59')} ${gap} more ${gap} and ${gap} end`, '2026-10-09T06:00:00.000Z');
    const res = await SELF.fetch('http://localhost/mcp', {
      method: 'POST',
      headers: { Authorization: AUTH, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_site_changes', arguments: { host: 'example.com', since: '2026-10-09' } } }),
    });
    const [, row, before, now] = (await res.json()).result.content[0].text.split('\n');
    expect(row).toContain('/plans  version 2');
    expect(before).toMatch(/^ {2}Before: .*Team plan \$49 per month/);
    expect(now).toMatch(/^ {2}Now: .*Team plan \$59 per month/);
  });

  it('stay out of the public record of the capture', async () => {
    await shows(21, sale(8, '$49'), '2026-10-08T06:00:00.000Z');
    await shows(22, sale(6, '$59'), '2026-10-09T06:00:00.000Z');
    const res = await SELF.fetch(`https://worker.test/v1/captures/${id(22)}`);
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain('$49');
  });
});

describe('MCP list_site_changes', () => {
  it('lists the changes with their comparison links', async () => {
    const res = await SELF.fetch('http://localhost/mcp', {
      method: 'POST',
      headers: { Authorization: AUTH, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_site_changes', arguments: { host: 'example.com', since: '2026-10-05' } } }),
    });
    const text = (await res.json()).result.content[0].text;
    expect(text).toContain('2 text change(s) on example.com');
    expect(text).toContain(`/pricing  version 3  ${id(6)}`);
    expect(text).toContain(`https://localhost/v1/captures/${id(4)}/diff/${id(6)}`.replace('https://', 'http://'));
  });
});
