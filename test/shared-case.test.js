// tva
// Sharing a case (phase 0302): the link, and the public page behind it.
import { env, SELF, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import worker from '../src/index.js';
import { TEST_TENANT_KEY, TEST_TENANT_KEY_B, cleanDb, seedApiKey, seedCapture } from './fixtures.js';
import { fetchMock } from './fetch-mock.js';

const TENANT = 'gh-1001';
const READ_KEY = 'wrl_live_' + 'r'.repeat(43);
const UNKNOWN = 'case_' + 'f'.repeat(32);
const LINK = /^https:\/\/verify\.webresourceledger\.com(\/v1\/shared-cases\/(wrlc_[A-Za-z0-9_-]{43}))$/;
const cap = (n) => 'cap_' + String(n).padStart(32, '0');
const hash = (c) => 'sha256:' + c.repeat(64);

const complete = (over = {}) => ({
  status: 'complete', createdAt: '2026-12-23T09:01:02.120Z', completedAt: '2026-12-23T09:01:38.544Z', renderQuality: 'full', render: { httpStatus: 200 },
  wacz: { key: `captures/${hash('d')}.wacz`, bundleHash: hash('b'), size: 205940, keyId: 'ab487612', timestampStatus: 'present', qualifiedTimestampStatus: 'skipped' }, ...over,
});

function api(method, path, body, key = TEST_TENANT_KEY) {
  return SELF.fetch(`https://api.webresourceledger.com${path}`, {
    method,
    headers: { Host: 'api.webresourceledger.com', Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const share = async (id, body = {}) => (await api('PUT', `/v1/cases/${id}/share`, body)).json();
const pathOf = ({ url }) => url.match(LINK)[1];

/** Opens the shared page as someone without an account. */
const open = (path, headers = { Accept: 'text/html' }, options = {}) => SELF.fetch(`https://verify.webresourceledger.com${path}`, { headers, ...options });
const html = async (path) => (await open(path)).text();
const json = async (path) => (await open(path, {})).json();

async function makeCase(fields = { name: 'Northwind Ltd' }, captures = [complete()], notes = {}) {
  const { id } = await (await api('POST', '/v1/cases', fields)).json();
  for (const [i, over] of captures.entries()) {
    await seedCapture(env.DB, cap(i + 1), { tenantId: TENANT, url: `https://example.com/${i + 1}`, ...over });
    await api('POST', `/v1/cases/${id}/captures`, { captureIds: [cap(i + 1)], ...(notes[i + 1] ? { note: notes[i + 1] } : {}) });
  }
  return id;
}

beforeEach(async () => {
  await cleanDb(env.DB);
  await seedApiKey(env.DB, TEST_TENANT_KEY, { tenantId: TENANT });
  await seedApiKey(env.DB, READ_KEY, { tenantId: TENANT, scopes: ['read'] });
  await seedApiKey(env.DB, TEST_TENANT_KEY_B, { tenantId: 'gh-2002' });
});

describe('the link of a case', () => {
  it('is off at first, can be turned on and off, and never comes back', async () => {
    const id = await makeCase();
    expect((await (await api('GET', `/v1/cases/${id}`)).json()).share).toBeNull();

    const res = await api('PUT', `/v1/cases/${id}/share`, {});
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    const first = await res.json();
    expect(first).toEqual({ url: expect.stringMatching(LINK), notes: false, sharedAt: expect.any(String) });
    expect((await open(pathOf(first))).status).toBe(200);
    for (const record of [await (await api('GET', `/v1/cases/${id}`)).json(), (await (await api('GET', '/v1/cases')).json()).data[0],
      await (await api('PATCH', `/v1/cases/${id}`, { name: 'Other' })).json()]) expect(record.share).toEqual(first);

    // Only the choice about notes changes, the address stays
    expect(await share(id, { notes: true })).toEqual({ ...first, notes: true });
    expect(await share(id)).toEqual(first);

    expect((await api('DELETE', `/v1/cases/${id}/share`)).status).toBe(204);
    expect((await open(pathOf(first))).status).toBe(404);
    expect((await (await api('GET', `/v1/cases/${id}`)).json()).share).toBeNull();
    expect((await api('DELETE', `/v1/cases/${id}/share`)).status).toBe(204);

    const second = await share(id);
    expect(second.url).not.toBe(first.url);
    expect((await open(pathOf(first))).status).toBe(404);
    expect((await open(pathOf(second))).status).toBe(200);
    await api('DELETE', `/v1/cases/${id}`);
    expect((await open(pathOf(second))).status).toBe(404);
  });

  it('is only for the account of the case, with a key that may write', async () => {
    const id = await makeCase();
    const texts = [];
    for (const [method, caseId, key] of [['PUT', id, TEST_TENANT_KEY_B], ['PUT', UNKNOWN, TEST_TENANT_KEY], ['DELETE', id, TEST_TENANT_KEY_B], ['DELETE', UNKNOWN, TEST_TENANT_KEY]]) {
      const res = await api(method, `/v1/cases/${caseId}/share`, method === 'PUT' ? {} : undefined, key);
      expect(res.status).toBe(404);
      texts.push(await res.text());
    }
    expect(new Set(texts).size).toBe(1);
    for (const method of ['PUT', 'DELETE']) {
      expect((await api(method, `/v1/cases/${id}/share`, undefined, READ_KEY)).status).toBe(403);
      expect((await api(method, `/v1/cases/${id}/share`, undefined, 'wrong')).status).toBe(401);
    }
    for (const body of [{ notes: 'yes' }, { public: true }]) expect((await api('PUT', `/v1/cases/${id}/share`, body)).status).toBe(400);
    expect((await (await api('GET', `/v1/cases/${id}`)).json()).share).toBeNull();
  });
});

describe('the shared page', () => {
  const mixed = [
    complete({
      wacz: { ...complete().wacz, qualifiedTimestampStatus: 'present' }, captureSettings: { browserLocation: { colo: 'DFW', country: 'US' } },
      render: { httpStatus: 403, title: 'Pardon <i>our</i> interruption' },
    }),
    { status: 'failed', error: 'SECRET-REASON' },
    { status: 'pending' },
    complete({ url: 'https://flagged.example/' }),
    complete({ wacz: null }),
  ];
  const withFlag = async (...args) => {
    const id = await makeCase(...args);
    await env.DB.prepare('UPDATE captures SET quarantined = 1, quarantined_at = ? WHERE id = ?').bind('2026-12-24T00:00:00.000Z', cap(4)).run();
    return id;
  };

  it('gives programs the finished captures, flagged ones without links, and only the number of the others', async () => {
    const id = await withFlag({ name: 'Northwind Ltd', description: 'SECRET' }, mixed, { 1: 'SECRET' });
    const path = pathOf(await share(id));
    expect(await json(path)).toEqual({
      name: 'Northwind Ltd',
      counts: { captures: 2, withheld: 1, notListed: 2, fileRecords: 0 },
      fileRecords: [],
      captures: [
        {
          itemNo: 1, id: cap(1), url: 'https://example.com/1', completedAt: '2026-12-23T09:01:38.544Z', timestamps: { standard: true, qualified: true },
          title: 'Pardon <i>our</i> interruption', capturedFrom: 'DFW, US (Cloudflare data center)',
          warnings: [{ code: 'http_error', label: 'HTTP 403', text: 'The site answered with HTTP 403, so the capture can show an error page or a block page.' }],
          bundleHash: hash('b'), verifyUrl: `https://verify.webresourceledger.com/v1/verify/${cap(1)}`,
          waczUrl: `https://verify.webresourceledger.com/v1/captures/${cap(1)}/artifacts/wacz`, waczBytes: 205940,
        },
        {
          itemNo: 5, id: cap(5), url: 'https://example.com/5', completedAt: '2026-12-23T09:01:38.544Z', timestamps: { standard: false, qualified: false }, warnings: [],
        },
      ],
      withheld: [{ itemNo: 4, url: 'https://flagged.example/' }],
    });
  });

  it('gives people a page without a script', async () => {
    const id = await withFlag({ name: 'Northwind Ltd' }, mixed);
    const res = await open(pathOf(await share(id)));
    expect(res.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Vary')).toBe('Accept');
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('X-RateLimit-Limit')).toBe('60');
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(res.headers.get('Content-Security-Policy')).not.toMatch(/script-src (?!'none')/);
    const page = await res.text();
    expect(page).not.toContain('<script');
    expect(page).toContain('<meta name="robots" content="noindex">');
    const shown = plain(page);
    for (const words of [
      'Northwind Ltd', '2 captures, 1 with a warning. This page shows the case as it is now.',
      '1 Pardon <i>our</i> interruption https://example.com/1', 'Captured from DFW, US (Cloudflare data center)',
      'HTTP 403. The site answered with HTTP 403, so the capture can show an error page or a block page.', 'Captured 23 Dec 2026, 09:01 UTC · Qualified timestamp (eIDAS)',
      'Download bundle (WACZ, 0.2 MB)', '4 https://flagged.example/', 'Withheld. A security check flagged this page, so its files are closed.',
      '5 https://example.com/5 Captured 23 Dec 2026, 09:01 UTC · No independent timestamp WRL could not make a signed bundle of this capture.',
      '2 captures did not finish and are not listed.', 'Terms · Report Abuse',
    ]) expect(shown).toContain(words);
    expect(shown.match(/Qualified timestamp/g)).toHaveLength(1);
    expect(page).toContain(`href="https://verify.webresourceledger.com/v1/verify/${cap(1)}"`);
    expect(page).toContain(`href="https://verify.webresourceledger.com/v1/captures/${cap(1)}/artifacts/wacz"`);
    for (const hidden of [cap(2), cap(3), cap(4), cap(5), 'SECRET-REASON', 'href="https://example.com', 'href="https://flagged']) expect(page).not.toContain(hidden);
  });

  it('shows an address in its own letters, and gives programs the exact one', async () => {
    const url = 'https://ar.example/%D9%85%D8%B1%D8%AD%D8%A8%D8%A7';
    const id = await makeCase(undefined, [complete({ url })]);
    const path = pathOf(await share(id));
    expect(await html(path)).toContain('<bdi dir="ltr">https://ar.example/مرحبا</bdi>');
    expect((await json(path)).captures[0].url).toBe(url);
  });

  it('has the words of the owner only when the owner shows them', async () => {
    const id = await makeCase({ name: 'N', description: 'SECRET-D\nline two' }, [complete(), complete()], { 2: 'SECRET-N' });
    const path = pathOf(await share(id));
    for (const answer of [await html(path), JSON.stringify(await json(path))]) expect(answer).not.toMatch(/SECRET|"note"|"description"|Case owner/);
    await share(id, { notes: true });
    const shown = plain(await html(path));
    expect(shown).toContain('Case owner: description SECRET-D line two');
    expect(shown).toContain('Case owner: note SECRET-N');
    const data = await json(path);
    expect([data.description, data.captures.map((c) => c.note)]).toEqual(['SECRET-D\nline two', ['', 'SECRET-N']]);
  });

  it('escapes every text and never names the account, the case ID or another case', async () => {
    const nasty = '<img src=x onerror=alert(1)>"\'&';
    const id = await makeCase({ name: `${nasty} Дело`, description: nasty }, [complete({ url: 'https://example.com/?a=<b>&c="d"' })], { 1: nasty });
    const other = await makeCase({ name: 'OTHER-CASE' }, []);
    await api('POST', `/v1/cases/${other}/captures`, { captureIds: [cap(1)] });
    const path = pathOf(await share(id, { notes: true }));
    const page = await html(path);
    for (const tag of ['<img', '<b>']) expect(page).not.toContain(tag);
    expect(page).toContain('Дело');
    for (const answer of [page, JSON.stringify(await json(path))]) expect(answer).not.toMatch(new RegExp(`${TENANT}|OTHER-CASE|${id}|${other}`));
  });

  it('puts no case name into the link card or the title', async () => {
    const id = await makeCase({ name: 'CASE-NAME', description: 'WORDS' });
    const path = pathOf(await share(id, { notes: true }));
    const page = await (await open(path, { Accept: '*/*', 'User-Agent': 'Slackbot-LinkExpanding 1.0' })).text();
    const head = page.slice(0, page.indexOf('</head>'));
    expect(head).toContain('<meta property="og:title" content="Shared case with 1 capture">');
    expect(head).not.toMatch(/CASE-NAME|WORDS|wrlc_/);
  });

  it('says that there is nothing, and that a capture did not finish', async () => {
    const id = await makeCase({ name: 'Empty' }, []);
    const path = pathOf(await share(id));
    expect(plain(await html(path))).toContain('This case has no captures to show.');
    await seedCapture(env.DB, cap(1), { tenantId: TENANT, status: 'pending' });
    await api('POST', `/v1/cases/${id}/captures`, { captureIds: [cap(1)] });
    const shown = plain(await html(path));
    expect(shown).toContain('This case has no captures to show.');
    expect(shown).toContain('1 capture did not finish and is not listed.');
  });

  it('answers a dead, wrong or cut off address with 404 and one text', async () => {
    const live = pathOf(await share(await makeCase()));
    const dead = '/v1/shared-cases/wrlc_' + 'A'.repeat(43);
    for (const path of [dead, live.slice(0, -1), `${live}x`, `${live}).`, '/v1/shared-cases/x', '/v1/shared-cases/%00', '/v1/shared-cases/%E0%A4%A']) {
      const page = await open(path);
      expect([path, page.status, page.headers.get('Cache-Control')]).toEqual([path, 404, 'private, no-store']);
      const text = await page.text();
      expect(plain(text)).toContain('This link does not work The owner may have turned it off, or the address is incomplete. Ask the person who sent it to you.');
      const data = await open(path, {});
      expect([data.status, (await data.json()).detail]).toEqual([404, 'Shared case not found']);
    }
  });

  it('answers HEAD, on the API host too, and is limited per IP address', async () => {
    const path = pathOf(await share(await makeCase()));
    const head = await open(path, {}, { method: 'HEAD' });
    expect([head.status, await head.text()]).toEqual([200, '']);
    expect((await open('/v1/shared-cases/wrlc_' + 'A'.repeat(43), {}, { method: 'HEAD' })).status).toBe(404);
    expect((await SELF.fetch(`https://api.webresourceledger.com${path}`)).status).toBe(200);

    const keys = [];
    const ctx = createExecutionContext();
    const limiter = { limit: async ({ key }) => { keys.push(key); return { success: false }; } };
    const res = await worker.fetch(new Request(`https://verify.webresourceledger.com${path}`, { headers: { 'CF-Connecting-IP': '203.0.113.7' } }), { ...env, VERIFY_RATE_LIMITER: limiter }, ctx);
    await waitOnExecutionContext(ctx);
    expect([res.status, res.headers.get('Retry-After'), keys]).toEqual([429, '60', ['203.0.113.7']]);
  });

  it('gives a signed-in owner of another account the same page', async () => {
    const path = pathOf(await share(await makeCase()));
    expect(await (await open(path, { Authorization: `Bearer ${TEST_TENANT_KEY_B}` })).json()).toEqual(await json(path));
  });
});

describe('the token', () => {
  const lines = [];
  const LOGS = 'https://logs.test/';
  beforeEach(() => {
    lines.length = 0;
    fetchMock.activate();
    fetchMock.disableNetConnect();
    fetchMock.get('https://logs.test').intercept({ path: '/', method: 'POST' }).reply(200, ({ body }) => { lines.push(body); return '{}'; }).persist();
  });
  afterEach(() => fetchMock.deactivate());

  it('is in no log line, whatever happens to the link', async () => {
    const id = await makeCase({ name: 'SECRET-NAME', description: 'SECRET' }, [complete()], { 1: 'SECRET' });
    const send = async (method, url, { body, headers = {}, vars = {} } = {}) => {
      const ctx = createExecutionContext();
      const res = await worker.fetch(new Request(url, { method, headers: { 'CF-Connecting-IP': '203.0.113.7', ...headers }, body }), { ...env, CORALOGIX_ENDPOINT: LOGS, CORALOGIX_SEND_KEY: 'k', ...vars }, ctx);
      await waitOnExecutionContext(ctx);
      return res;
    };
    const auth = { Authorization: `Bearer ${TEST_TENANT_KEY}`, 'Content-Type': 'application/json' };
    const { url } = await (await send('PUT', `https://worker.test/v1/cases/${id}/share`, { headers: auth, body: '{"notes":true}' })).json();
    const token = url.split('/').at(-1);
    expect(token).toMatch(/^wrlc_/);
    const broken = { prepare() { throw new Error('D1 is down'); } };
    await send('GET', url);
    await send('GET', url, { headers: { Accept: 'text/html' } });
    await send('GET', url, { vars: { VERIFY_RATE_LIMITER: { limit: async () => ({ success: false }) } } });
    await send('GET', url, { vars: { DB: broken } }).catch((err) => expect(err.message).not.toContain(token));
    await send('DELETE', `https://worker.test/v1/cases/${id}/share`, { headers: auth });
    await send('GET', url);
    const all = lines.join('\n');
    expect(all).toContain('case.shared');
    expect(all).toContain('case.share_ended');
    expect(all).toContain('security.rate_limit');
    expect(all).toContain(id);
    expect(all).not.toContain(token.slice(5, 20));
    expect(all).not.toMatch(/SECRET|wrlc_|shared-cases/);
  });
});

/** What a reader sees: no head, no tags, entities resolved, one space between words. */
function plain(page) {
  return page.slice(page.indexOf('<body')).replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&middot;/g, '·').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}
