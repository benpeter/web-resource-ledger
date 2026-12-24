import { env } from 'cloudflare:test';
import { it, expect } from 'vitest';
import { acquire, connect } from '@cloudflare/playwright';
import { performCapture } from '../../src/capture.js';
import { createCapture, getCapture } from '../../src/db.js';
for (const q of ['loops=0&kind=fetch', 'loops=20&kind=fetch', 'loops=200&kind=fetch', 'loops=200&kind=img', 'loops=1000&kind=img']) {
  it(q, async () => {
    const s = await acquire(env.BROWSER, { keep_alive: 120000 }); await (await connect(env.BROWSER, s.sessionId)).close();
    const id = 'cap_0000000000000000000000000000e5ff';
    await env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(id).run();
    const url = `http://127.0.0.1:8977/?${q}`;
    await createCapture(env.DB, id, url, '127.0.0.1', 'default');
    const t = Date.now();
    const r = await performCapture(env, url, '127.0.0.1', id, 'default');
    const rec = await getCapture(env.DB, id);
    console.log(`REFETCH ${q} ${Date.now() - t} ms ok=${r.ok} ${rec.status} ${rec.renderQuality} fallback=${rec.render?.screenshotFallback} err=${rec.error} stages=${JSON.stringify(rec.render?.stages)}`);
    expect(1).toBe(1);
  }, 400000);
}
