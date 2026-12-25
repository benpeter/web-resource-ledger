// tva
// Sites PR 40 (UX review P3): the page history CSV had no URL column and no
// bundle hash, so a row could not be tied to its signed WACZ without opening
// each capture. GET /v1/sites/{host}/history now gives each capture its
// bundleHash, and the CSV has url and bundle_hash columns.

import { env, SELF } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { createCapture, completeCapture } from '../src/db.js';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { cleanDb } from './fixtures.js';

const AUTH = 'Bearer test-api-key-for-vitest';
const id = (n) => 'cap_bbb' + String(n).padStart(29, '0');
const URL_ = 'https://example.com/pricing';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await createCapture(env.DB, id(1), URL_, '1.2.3.4', 'default');
  await completeCapture(env.DB, id(1), { html: `captures/${id(1)}/rendered.html` },
    { key: `captures/${id(1)}/capture.wacz`, bundleHash: 'sha256:abc', size: 10 }, 'full', { httpStatus: 200 });
  await env.DB.prepare('UPDATE captures SET created_at = ? WHERE id = ?').bind('2026-10-01T06:00:00.000Z', id(1)).run();
  await createCapture(env.DB, id(2), URL_, '1.2.3.4', 'default');
  await completeCapture(env.DB, id(2), { html: `captures/${id(2)}/rendered.html` }, null, 'full', { httpStatus: 200 });
  await env.DB.prepare('UPDATE captures SET created_at = ? WHERE id = ?').bind('2026-10-02T06:00:00.000Z', id(2)).run();
});

describe('page history: bundle hash', () => {
  it('gives each capture the hash of its bundle, null without one', async () => {
    const res = await SELF.fetch(`https://worker.test/v1/sites/example.com/history?url=${encodeURIComponent(URL_)}`, { headers: { Authorization: AUTH } });
    expect(res.status).toBe(200);
    const body = await res.json();
    const captures = body.versions.flatMap((v) => v.captures);
    expect(Object.fromEntries(captures.map((c) => [c.id, c.bundleHash]))).toEqual({ [id(1)]: 'sha256:abc', [id(2)]: null });
  });

  it('the CSV has url and bundle_hash columns', () => {
    const csv = evalFromSource(SITES_JS, 'sites_historyCsv')({
      url: URL_,
      versions: [{ number: 1, textHash: 'sha256:t', captures: [{ id: 'cap_1', completedAt: 't', source: 'check', bundleHash: 'sha256:abc', verifyUrl: 'v' }] }],
    });
    expect(csv.split('\n')).toEqual([
      'captured_at,capture_id,url,version,source,text_hash,bundle_hash,http_status,render_quality,verify_url,window,title',
      `t,cap_1,${URL_},1,check,sha256:t,sha256:abc,,,v,1280 x 720,`,
    ]);
  });
});
