/**
 * records-ui.test.js -- the view Your files in a real browser. Every request
 * the browser makes is recorded and answered by the Worker, so the test sees
 * all that leaves the page while a record is created. The timestamp comes from
 * the real DigiCert service.
 */ // tva

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { it, expect } from 'vitest';
import { Buffer } from 'node:buffer';
import { acquire, connect } from '@cloudflare/playwright';
import { unzipSync } from 'fflate';
import worker from '../../src/index.js';
import { getSigningKeys } from '../../src/signing.js';
import { verifyWacz } from '../../src/verify.js';
import { seedApiKey } from '../fixtures.js';

const KEY = 'wrl_live_' + 'u'.repeat(43);
const ORIGIN = 'https://dashboard.test';
const SECRET = 'Anna wrote this at night';
const FILES = [
  { name: 'WhatsApp Chat mit Anna Müller.txt', mimeType: 'text/plain', buffer: Buffer.from(`${SECRET}\n`.repeat(20000)) },
  { name: 'Betriebsrat 😀.zip', mimeType: 'application/zip', buffer: Buffer.from(`PK ${SECRET}`) },
];
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

it('integration: creating a record in the browser sends hashes, sizes and types, and nothing of the files', async () => {
  await seedApiKey(env.DB, KEY, { tenantId: 'records-ui' });
  const session = await acquire(env.BROWSER, { keep_alive: 60000 });
  const browser = await connect(env.BROWSER, session.sessionId);
  try {
    const page = await (await browser.newContext()).newPage();
    const sent = [];
    const sockets = [];
    page.on('websocket', (socket) => sockets.push(socket.url()));
    await page.route('**/*', async (route) => {
      const request = route.request();
      const body = request.postDataBuffer();
      sent.push({ method: request.method(), url: request.url(), headers: await request.allHeaders(), body: body ? body.toString('latin1') : '' });
      if (!request.url().startsWith(ORIGIN)) return route.abort();
      const ctx = createExecutionContext();
      const res = await worker.fetch(new Request(request.url(), { method: request.method(), headers: request.headers(), body }), env, ctx);
      await waitOnExecutionContext(ctx);
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
    });
    // Signed in with an API key. The ZIPs the page saves are kept for the test.
    await page.addInitScript((key) => {
      sessionStorage.setItem('wrl_api_key', key);
      const createObjectURL = URL.createObjectURL.bind(URL);
      window.saved = [];
      URL.createObjectURL = (blob) => { window.saved.push(blob); return createObjectURL(blob); };
    }, KEY);
    const saved = async (i) => new Uint8Array(await page.evaluate(async (n) => [...new Uint8Array(await window.saved[n].arrayBuffer())], i));
    const asksBeforeLeaving = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

    await page.goto(`${ORIGIN}/ui#/records`);
    await page.getByRole('heading', { name: 'Your files' }).waitFor();
    await page.getByText('No records yet.').waitFor();
    expect(await asksBeforeLeaving()).toBe(false);
    sent.length = 0;

    await page.getByLabel('What are the files?').selectOption({ label: 'WhatsApp' });
    await page.getByLabel('Files', { exact: true }).setInputFiles(FILES);
    await page.getByLabel('Note (optional)').fill('Case 7');
    await page.getByLabel('Qualified Timestamps (eIDAS)').selectOption({ label: 'Never' });
    await page.getByRole('button', { name: 'Create record' }).click();
    await page.getByRole('heading', { name: 'Record created' }).waitFor({ timeout: 30000 });
    await page.getByRole('row', { name: /WhatsApp/ }).waitFor();

    // All that left the browser: the record, and the list read again
    expect(sockets).toEqual([]);
    expect(sent.map(({ method, url }) => `${method} ${url}`)).toEqual([`POST ${ORIGIN}/v1/records`, `GET ${ORIGIN}/v1/records`]);
    const digests = await Promise.all(FILES.map((file) => crypto.subtle.digest('SHA-256', file.buffer)));
    expect(JSON.parse(sent[0].body)).toEqual({
      tool: 'whatsapp',
      files: [
        { sha256: hex(digests[0]), bytes: FILES[0].buffer.length, extension: 'txt' },
        { sha256: hex(digests[1]), bytes: FILES[1].buffer.length, extension: 'zip' },
      ],
      note: 'Case 7',
      qualifiedTimestamp: false,
    });
    const everything = JSON.stringify(sent);
    for (const part of ['Anna', 'Betriebsrat', btoa(SECRET).slice(0, 20), hex(new TextEncoder().encode(SECRET))]) {
      expect(everything).not.toContain(part);
    }

    expect(await page.evaluate(() => document.activeElement.textContent)).toBe('Record created');
    expect(await asksBeforeLeaving()).toBe(true);
    // Still there after a look at another view
    await page.getByRole('link', { name: 'Captures' }).click();
    await page.getByRole('link', { name: 'Your files' }).click();
    await page.getByRole('button', { name: 'Download record (ZIP)' }).click();
    expect(await asksBeforeLeaving()).toBe(false);

    const zip = await saved(0);
    expect(hex(await crypto.subtle.digest('SHA-256', unzipSync(zip)['original/file-1.txt']))).toBe(hex(digests[0]));
    const { publicKeyBytes } = await getSigningKeys(env);
    const result = await verifyWacz(zip, publicKeyBytes);
    expect(result.verified).toBe(true);
    expect(result.checks.map((c) => `${c.name} ${c.status}`)).toContain('timestamp pass');

    await page.getByRole('button', { name: /^Signature files/ }).click();
    await page.waitForFunction(() => window.saved.length === 2);
    expect(Object.keys(unzipSync(await saved(1)))).toEqual(['datapackage.json', 'datapackage-digest.json']);

    await page.getByRole('button', { name: /^Delete, / }).click();
    expect(await page.evaluate(() => document.activeElement.textContent)).toBe('Cancel');
    await page.getByRole('button', { name: 'Delete record' }).click();
    await page.getByText('No records yet.').waitFor();
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM file_records').first()).n).toBe(0);
  } finally {
    await browser.close();
  }
}, 120000);
