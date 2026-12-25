// tva
// The report of a case (phase 0301): a ZIP with a PDF, WRL's record of the
// captures, the owner's notes, WRL's signature and a timestamp. The PDF step is
// passed in here; test/integration/case-report.test.js runs the real one.
import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { TEST_TENANT_KEY, TEST_TENANT_KEY_B, cleanDb, seedApiKey, seedCapture } from './fixtures.js';
import { fetchMock } from './fetch-mock.js';
import { stubTsa } from './tsa-stub.js';
import { handleCaseReport } from '../src/cases.js';
import { reportFileName } from '../src/case-report.js';
import { NoBrowserError } from '../src/pdf.js';
import { getSigningKeys } from '../src/signing.js';
import { verifyWacz } from '../src/verify.js';

const TENANT = 'gh-1001';
const READ_KEY = 'wrl_live_' + 'r'.repeat(43);
const LOGS = 'https://logs.test/';
const TSA = 'http://tsa.test/ts';
const PDF = new TextEncoder().encode('%PDF-1.7 made in a test');
const cap = (n) => 'cap_' + String(n).padStart(32, '0');
const hash = (c) => 'sha256:' + c.repeat(64);
const text = (bytes) => new TextDecoder().decode(bytes);

const wacz = (over = {}) => ({
  key: `captures/${hash('d')}.wacz`, bundleHash: hash('b'), size: 205940, keyId: 'ab487612',
  timestampStatus: 'present', qualifiedTimestampStatus: 'skipped', ...over,
});
const complete = (over = {}) => ({
  status: 'complete', createdAt: '2026-12-23T09:01:02.120Z', completedAt: '2026-12-23T09:01:38.544Z',
  renderQuality: 'full', render: { durationMs: 1, httpStatus: 200 }, wacz: wacz(), ...over,
});

let logs = [];
const pages = []; // what the PDF step was asked for

/** Calls the route's handler with a PDF step of the test. */
async function report(caseId, body, { renderPdf, key = TEST_TENANT_KEY, vars = {} } = {}) {
  const request = new Request(`https://api.wrl.test/v1/cases/${caseId}/report`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const ctx = createExecutionContext();
  const res = await handleCaseReport(request, { ...env, TSA_URL: TSA, CORALOGIX_ENDPOINT: LOGS, CORALOGIX_SEND_KEY: 'k', ...vars }, ctx, [null, caseId],
    renderPdf ?? (async (binding, html, footer) => { pages.push({ html, footer }); return PDF; }));
  await waitOnExecutionContext(ctx);
  return res;
}

const filesOf = async (res) => unzipSync(new Uint8Array(await res.arrayBuffer()));

async function makeCase(captures, fields = { name: 'Northwind Ltd' }, notes = {}) {
  const post = (path, body) => SELF.fetch(`https://worker.test${path}`, {
    method: 'POST', headers: { Authorization: `Bearer ${TEST_TENANT_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const { id } = await (await post('/v1/cases', fields)).json();
  for (const [i, over] of captures.entries()) {
    await seedCapture(env.DB, cap(i + 1), { tenantId: TENANT, url: `https://example.com/${i + 1}`, ...over });
    await post(`/v1/cases/${id}/captures`, { captureIds: [cap(i + 1)], ...(notes[i + 1] ? { note: notes[i + 1] } : {}) });
  }
  return id;
}

/** Answers the timestamp authority and the log endpoint, and nothing else. */
function network({ tsaDown = false } = {}) {
  fetchMock.deactivate();
  fetchMock.activate();
  fetchMock.disableNetConnect();
  if (tsaDown) fetchMock.get(new URL(TSA).origin).intercept({ path: '/ts', method: 'POST' }).reply(500, 'down').persist();
  else stubTsa(fetchMock, TSA);
  fetchMock.get(new URL(LOGS).origin).intercept({ path: '/', method: 'POST' })
    .reply(200, ({ body }) => { logs.push(body); return '{}'; }).persist();
}

beforeEach(async () => {
  await cleanDb(env.DB);
  for (const { name } of (await env.KV.list({ prefix: 'rl:' })).keys) await env.KV.delete(name);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: TENANT });
  await seedApiKey(env.DB, READ_KEY, { tenantId: TENANT, scopes: ['read'] });
  await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: 'gh-2002' });
  logs = [];
  pages.length = 0;
  network();
});
afterEach(() => fetchMock.deactivate());

describe('POST /v1/cases/{caseId}/report', () => {
  it('answers with a ZIP that WRL signed, and the check finds a changed note', async () => {
    const id = await makeCase([complete()], { name: 'Northwind Ltd', description: 'Before the relaunch.' }, { 1: 'Lists the Leeds office.' });
    const res = await report(id);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/zip');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment; filename="wrl-case-report-northwind-ltd-\d{8}T\d{6}Z\.zip"$/);

    const bytes = new Uint8Array(await res.arrayBuffer());
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(['report.pdf', 'record.json', 'notes.json', 'README.txt', 'datapackage.json', 'datapackage-digest.json']);
    expect(files['report.pdf']).toEqual(PDF);
    const { publicKeyBytes, keyId } = await getSigningKeys(env);
    const result = await verifyWacz(bytes, publicKeyBytes);
    expect(result.checks.map((c) => [c.name, c.status])).toEqual([
      ['artifactHashes', 'pass'], ['bundleHash', 'pass'], ['signature', 'pass'], ['timestamp', 'pass'],
    ]);

    const list = JSON.parse(text(files['datapackage.json']));
    expect(list).toMatchObject({
      profile: 'data-package', title: 'WRL case report: Northwind Ltd', wrlRecord: { kind: 'case-report' }, created: expect.any(String),
    });
    expect(list.resources.map((r) => r.path)).toEqual(['report.pdf', 'record.json', 'notes.json', 'README.txt']);
    expect(list.resources[0]).toEqual({ name: 'report.pdf', path: 'report.pdf', hash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/), bytes: PDF.length });

    const changed = { ...files, 'notes.json': new TextEncoder().encode(text(files['notes.json']).replace('Leeds', 'Hull')) };
    expect((await verifyWacz(zipSync(changed), publicKeyBytes)).checks[0]).toMatchObject({ name: 'artifactHashes', status: 'fail' });

    // The key is in the published list, where the verifier looks up who signed
    const key = await env.DB.prepare('SELECT public_key FROM signing_keys WHERE id = ?').bind(keyId).first();
    expect(key.public_key).toBe(btoa(String.fromCharCode(...publicKeyBytes)));
  });

  it('lists finished, failed, running and flagged captures apart, with the hashes of their rows', async () => {
    const id = await makeCase([
      complete({
        wacz: wacz({ qualifiedTimestampStatus: 'present' }), renderQuality: 'partial', captureSettings: { browserLocation: { colo: 'DFW', country: 'US' } },
        render: { durationMs: 1, httpStatus: 404, finalUrl: 'https://example.com/moved', title: 'Not <found>' },
      }),
      { status: 'failed', createdAt: '2026-12-23T09:02:00.000Z', failedAt: '2026-12-23T09:02:30.000Z', error: 'The site refused the connection.' },
      { status: 'pending', createdAt: '2026-12-23T09:03:00.000Z' },
      complete(),
      complete({ render: null, wacz: null }),
    ]);
    await env.DB.prepare('UPDATE captures SET quarantined = 1, quarantined_at = ? WHERE id = ?').bind('2026-12-24T00:00:00.000Z', cap(4)).run();
    const files = await filesOf(await report(id));
    const record = JSON.parse(text(files['record.json']));
    expect(record).toEqual({
      recordType: 'wrl-case-report',
      recordVersion: 1,
      generatedAt: JSON.parse(text(files['datapackage.json'])).created,
      issuer: { name: 'Web Resource Ledger', origin: 'https://api.wrl.test' },
      case: { id, name: 'Northwind Ltd', nameWrittenBy: 'case owner', createdAt: expect.any(String) },
      notesIncluded: true,
      counts: { captured: 2, notCaptured: 2, withheld: 1, fileRecords: 0 },
      fileRecords: [],
      captures: [
        {
          itemNo: 1, captureId: cap(1), url: 'https://example.com/1', finalUrl: 'https://example.com/moved', title: 'Not <found>', capturedFrom: 'DFW, US (Cloudflare data center)',
          requestedAt: '2026-12-23T09:01:02.120Z', completedAt: '2026-12-23T09:01:38.544Z', addedToCaseAt: expect.any(String),
          httpStatus: 404, renderQuality: 'partial', warnings: [
            { code: 'http_error', label: 'HTTP 404', text: expect.any(String) }, { code: 'partial', label: 'Partial', text: expect.any(String) },
          ],
          bundleHash: hash('b'), waczSha256: hash('d'), waczBytes: 205940, keyId: 'ab487612',
          timestamps: { standard: 'present', qualified: 'present' }, verifyUrl: `https://api.wrl.test/v1/verify/${cap(1)}`,
        },
        {
          itemNo: 5, captureId: cap(5), url: 'https://example.com/5',
          requestedAt: '2026-12-23T09:01:02.120Z', completedAt: '2026-12-23T09:01:38.544Z', addedToCaseAt: expect.any(String),
          httpStatus: null, renderQuality: 'full', warnings: [], bundleHash: null, waczSha256: null, waczBytes: null, keyId: null,
          timestamps: { standard: 'skipped', qualified: 'skipped' }, verifyUrl: null,
        },
      ],
      notCaptured: [
        { itemNo: 2, captureId: cap(2), url: 'https://example.com/2', requestedAt: '2026-12-23T09:02:00.000Z', failedAt: '2026-12-23T09:02:30.000Z', reason: 'The site refused the connection.' },
        { itemNo: 3, captureId: cap(3), url: 'https://example.com/3', requestedAt: '2026-12-23T09:03:00.000Z', reason: 'Still running when the report was made.' },
      ],
      withheld: [
        { itemNo: 4, captureId: cap(4), url: 'https://example.com/4', requestedAt: '2026-12-23T09:01:02.120Z', withheldAt: '2026-12-24T00:00:00.000Z', reason: 'A security check flagged this page.' },
      ],
    });

    const { html, footer } = pages[0];
    for (const shown of [
      'Captures listed: 2', 'Not captured: 2', 'Withheld: 1', 'With a qualified timestamp (eIDAS): 1 of 2', 'Description and notes: included',
      'Final address: https://example.com/moved', 'Page answer: HTTP 404', 'Captured: 23 December 2026, 09:01:38 UTC',
      'Timestamps: Standard (RFC 3161) and qualified (eIDAS)', `Manifest hash: ${hash('b')}`, `SHA-256 of the file: ${hash('d')}`, `Capture ID: ${cap(1)}`,
      '1. https://example.com/1 Title of the page: Not <found>', 'Captured from: DFW, US (Cloudflare data center)', 'Captures with a warning: 1',
      'HTTP 404. The site answered with HTTP 404, so the capture can show an error page or a block page.',
      'Partial. The page did not finish loading in time, so content that loads late can be missing.',
      'Page answer: Not recorded', 'Timestamps: None', 'Signed file: None. WRL could not make a signed bundle of this capture.',
      'Reason: The site refused the connection.', 'Reason: Still running when the report was made.',
    ]) expect(plain(html)).toContain(shown);
    expect(html).toContain(`href="https://api.wrl.test/v1/verify/${cap(1)}"`);
    // Neither the withheld capture nor the one without a bundle has a page that checks it
    for (const n of [4, 5]) expect(html).not.toContain(`/v1/verify/${cap(n)}`);
    expect(plain(footer)).toMatch(new RegExp(`^Case report ${id}, made \\d+ [A-Z][a-z]+ \\d{4}, [\\d:]{8} UTC\\. Page of$`));
  });

  it('holds the words of the owner in their own file, with a notice', async () => {
    const id = await makeCase([complete(), complete()], { name: 'N', description: 'Line one\nline two' }, { 2: 'A note' });
    const files = await filesOf(await report(id, { notes: true }));
    expect(JSON.parse(text(files['notes.json']))).toEqual({
      writtenBy: 'case owner',
      notice: 'This text was typed by the owner of the case. WRL stores it as typed and has not checked it. The signature shows that it has not been changed since the report was made. It does not show that it is true.',
      description: 'Line one\nline two',
      notes: [{ itemNo: 2, captureId: cap(2), note: 'A note' }],
    });
    expect(text(files['record.json'])).not.toMatch(/A note|Line one/);
    expect(plain(pages[0].html)).toContain('Case owner: note A note');
    expect(plain(pages[0].html)).toContain('Case owner: description Line one');
  });

  it('leaves no word of the owner but the case name when notes are off', async () => {
    const id = await makeCase([complete()], { name: 'Northwind', description: 'SECRET-DESCRIPTION' }, { 1: 'SECRET-NOTE' });
    const res = await report(id, { notes: false });
    const bytes = new Uint8Array(await res.arrayBuffer());
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(['report.pdf', 'record.json', 'README.txt', 'datapackage.json', 'datapackage-digest.json']);
    expect(JSON.parse(text(files['record.json'])).notesIncluded).toBe(false);
    // Stored without compression, so a search over the whole ZIP finds every text
    for (const all of [text(bytes), pages[0].html, pages[0].footer, ...res.headers.values()]) expect(all).not.toMatch(/SECRET|notes\.json/);
    expect(plain(pages[0].html)).toContain('Description and notes: not included');
    expect(pages[0].html).not.toContain('Case owner:');
  });

  it('shows an address in its own letters, and keeps the exact one in the signed list', async () => {
    const url = 'https://ru.example/%D0%9B%D0%B5%D0%B4?x=%2F';
    const id = await makeCase([complete({ url })]);
    const files = await filesOf(await report(id));
    expect(plain(pages[0].html)).toContain('1. https://ru.example/Лед?x=%2F');
    expect(JSON.parse(text(files['record.json'])).captures[0].url).toBe(url);
  });

  it('escapes every text and keeps other scripts', async () => {
    const nasty = '<img src=x onerror=alert(1)>"\'&';
    const id = await makeCase([complete({ url: 'https://example.com/?a=<b>&c="d"', render: { httpStatus: 200, finalUrl: 'https://example.com/<i>' } }), { status: 'failed', error: '<u>bad</u>' }],
      { name: `${nasty} Записка`, description: `${nasty} 日本語` }, { 1: `${nasty} مرحبا` });
    const files = await filesOf(await report(id));
    const { html } = pages[0];
    for (const tag of ['<img', '<b>', '<i>', '<u>']) expect(html).not.toContain(tag);
    expect(html.split('&lt;img src=x onerror=alert(1)&gt;').length).toBeGreaterThanOrEqual(4);
    for (const word of ['Записка', '日本語', 'مرحبا']) expect(html).toContain(word);
    expect(html).toMatch(/dir="auto"[^>]*>[^<]*Записка/);
    expect(JSON.parse(text(files['notes.json'])).notes[0].note).toBe(`${nasty} مرحبا`);
    expect(JSON.parse(text(files['record.json'])).case.name).toBe(`${nasty} Записка`);
  });

  it('claims nothing WRL cannot show', async () => {
    const id = await makeCase([complete({ wacz: wacz({ qualifiedTimestampStatus: 'present' }) })]);
    const files = await filesOf(await report(id));
    const all = plain(pages[0].html) + text(files['README.txt']) + text(files['record.json']);
    expect(all).not.toMatch(/court-ready|certified|admissible|legally binding|guarantee|tamper|report is (eIDAS )?qualified/i);
    expect(all).toContain('That the case is complete.');
    // The signed hash is that of the list of files, not of the file (phase 0326)
    expect(all).not.toMatch(/bundle hash|bundle file with the same hash/i);
    expect(all).toContain('A file with that SHA-256 is the one WRL made, byte for byte.');
    expect(all).toContain('This report is not legal advice and not an expert opinion.');
  });

  it('says how to check it, with the name of its own file', async () => {
    const id = await makeCase([complete()]);
    const res = await report(id);
    const fileName = res.headers.get('Content-Disposition').match(/"(.*)"/)[1];
    const readme = text((await filesOf(res))['README.txt']);
    const command = `npx @w-r-l/verify@latest ${fileName} --origin https://api.wrl.test`;
    expect(readme).toContain(command);
    expect(readme).toContain('It fails when a file in this ZIP was changed or added.');
    expect(readme).toContain(`${command} --captures FOLDER`);
    // Also when WRL is gone (phase 0327)
    expect(readme).toContain('https://api.wrl.test/.well-known/signing-key\n');
    expect(readme).toContain(`The ID of the key is ${(await getSigningKeys(env)).keyId}.`);
    expect(readme).toContain(`wrl-verify ${fileName} --key-file wrl-key.txt`);
    expect(plain(pages[0].html)).toContain('add --captures FOLDER to the command.');
    expect(plain(pages[0].html)).toContain(command);
  });

  it('works without a timestamp authority, and says nothing of a timestamp then', async () => {
    const id = await makeCase([complete()]);
    const res = await report(id, undefined, { vars: { TSA_URL: undefined } });
    expect(res.status).toBe(200);
    const files = await filesOf(res);
    expect(text(files['README.txt'])).toContain("datapackage-digest.json  WRL's signature.\n");
    expect(plain(pages[0].html)).toContain('The ZIP this PDF came in carries a signature by WRL. It covers this PDF and the data files with it.');
    expect(pages[0].html).not.toContain('independent timestamp');
  });
});

describe('a report that is not made', () => {
  it('has nothing to list', async () => {
    const id = await makeCase([{ status: 'failed', error: 'x' }, { status: 'pending' }]);
    const res = await report(id);
    expect([res.status, (await res.json()).detail]).toEqual([409, 'This case has no finished captures.']);
  });

  it('says what did not answer and when to try again, and logs the step without the words of the owner', async () => {
    const id = await makeCase([complete()], { name: 'SECRET-NAME' }, { 1: 'SECRET-NOTE' });
    const noKey = await report(id, undefined, { vars: { SIGNING_KEY: undefined } });
    expect([noKey.status, (await noKey.json()).detail]).toEqual([503, 'Reports are not available: signing key not configured']);
    const busy = await report(id, undefined, { renderPdf: async () => { throw new NoBrowserError('No browser session available'); } });
    expect([busy.status, busy.headers.get('Retry-After'), (await busy.json()).detail])
      .toEqual([503, '60', 'The PDF could not be made because all browsers are busy. Try again in a minute.']);
    const broken = await report(id, undefined, { renderPdf: async () => { throw new Error('Target closed'); } });
    expect([broken.status, broken.headers.get('Retry-After'), (await broken.json()).detail])
      .toEqual([503, '60', 'The PDF could not be made. Try again in a minute.']);

    network({ tsaDown: true });
    const late = await report(id);
    expect([late.status, late.headers.get('Retry-After'), (await late.json()).detail])
      .toEqual([503, '60', 'The timestamp service did not answer, so no report was made. Try again in a minute.']);

    const all = logs.join('\n');
    expect(all).toContain('case.report_fail');
    for (const step of ['signing', 'browser', 'pdf', 'timestamp']) expect(all).toContain(step);
    expect(all).not.toMatch(/SECRET/);
  });

  it('is the eleventh in a minute', async () => {
    const id = await makeCase([complete()]);
    const window = Math.floor(Date.now() / 60000);
    for (const w of [window, window + 1]) await env.KV.put(`rl:${TENANT}:case_report:${w}`, '9');
    expect((await report(id)).status).toBe(200);
    const res = await report(id);
    expect(res.status).toBe(429);
    const wait = res.headers.get('Retry-After');
    expect(Number(wait)).toBeGreaterThan(0);
    expect((await res.json()).detail).toBe(`You can make 10 reports a minute. Try again in ${wait} seconds.`);
    // A capture still has its own budget
    expect(await env.KV.get(`rl:${TENANT}:capture:${window}`)).toBeNull();
  });

  it('belongs to another account, or the key may only read', async () => {
    const id = await makeCase([complete()]);
    const post = async (caseId, key) => {
      const res = await SELF.fetch(`https://worker.test/v1/cases/${caseId}/report`, { method: 'POST', headers: { Authorization: `Bearer ${key}` } });
      return [res.status, await res.text()];
    };
    const foreign = await post(id, TEST_TENANT_KEY_B);
    expect(foreign[0]).toBe(404);
    expect(foreign).toEqual(await post('case_' + 'f'.repeat(32), TEST_TENANT_KEY_B));
    expect((await post(id, READ_KEY))[0]).toBe(403);
    expect((await post(id, 'wrong'))[0]).toBe(401);
    for (const body of [{ notes: 'no' }, { note: false }]) expect((await report(id, body)).status).toBe(400);
    expect(pages).toHaveLength(0);
  });
});

it('logs counts only', async () => {
  const id = await makeCase([complete()], { name: 'SECRET-NAME', description: 'SECRET' }, { 1: 'SECRET' });
  await report(id);
  const line = logs.find((l) => l.includes('case.report_made'));
  expect(line).toContain(id);
  expect(line).not.toMatch(/SECRET|example\.com|sha256/);
});

it('names the file after the case, in letters every system takes', () => {
  const at = '2026-12-24T14:12:38.471Z';
  for (const [name, part] of [
    ['Northwind Ltd', 'northwind-ltd'], ['  Müller & Söhne: "Q4"/2026 ', 'muller-sohne-q4-2026'], ['Дело', 'case'],
    ['a'.repeat(60), 'a'.repeat(40)], [`${'a'.repeat(39)} b`, 'a'.repeat(39)],
  ]) expect(reportFileName(name, at)).toBe(`wrl-case-report-${part}-20261224T141238Z.zip`);
});

/** What a reader sees: no tags, entities resolved, one space between words. */
function plain(html) {
  return html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}
