/**
 * records.test.js -- a file record with a timestamp from the real DigiCert
 * service. The unit tests stub it (test/records.test.js).
 */ // tva

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { it, expect } from 'vitest';
import { zipSync } from 'fflate';
import worker from '../../src/index.js';
import { getSigningKeys } from '../../src/signing.js';
import { verifyWacz } from '../../src/verify.js';
import { seedApiKey } from '../fixtures.js';

const KEY = 'wrl_live_' + 'i'.repeat(43);

it('integration: a file record gets a DigiCert timestamp and passes the check with its file', async () => {
  await seedApiKey(env.DB, KEY, { tenantId: 'records-integration' });
  const content = new TextEncoder().encode('chat export, bytes');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', content));
  const sha256 = [...digest].map(b => b.toString(16).padStart(2, '0')).join('');

  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request('https://worker.test/v1/records', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ tool: 'slack', files: [{ sha256, bytes: content.length, extension: 'zip' }], qualifiedTimestamp: false }),
  }), env, ctx);
  await waitOnExecutionContext(ctx);

  expect(res.status).toBe(201);
  const record = await res.json();
  expect(record.timestamps).toEqual({ standard: true, qualified: false });

  const files = Object.entries(record.signatureFiles).map(([name, text]) => [name, new TextEncoder().encode(text)]);
  const zip = zipSync(Object.fromEntries([...files, ['original/file-1.zip', content]]), { level: 0 });
  const result = await verifyWacz(zip, (await getSigningKeys(env)).publicKeyBytes);
  expect(result.verified).toBe(true);
  // DigiCert's clock and ours agree within five minutes
  expect(Math.abs(Date.parse(result.capture.timestamp.genTime) - Date.parse(record.createdAt))).toBeLessThan(300000);
});
