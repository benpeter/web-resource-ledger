// tva
// Phase 0343: which server answered. The record had no IP address, no
// certificate, no redirects and no browser version, so a court expert could
// not answer "was this really that site's server?" from the file.
import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { unzipSync } from 'fflate';
import { certificateFacts, watchPageLoad, pageLoadRows, PAGE_LOAD_ROWS_JS } from '../src/page-load.js';
import { performCapture } from '../src/capture.js';
import { createCapture, getCapture } from '../src/db.js';
import { stubRenderer } from './fixtures.js';

// A certificate made for this test: Example Trust, Inc. for www.court.example
const DER = 'MIIDRDCCAiygAwIBAgIUD8iKe6suumb6GgGc5XvzfN4+5AAwDQYJKoZIhvcNAQELBQAwRDELMAkGA1UEBhMCVVMxHDAaBgNVBAoME0V4YW1wbGUgVHJ1c3QsIEluYy4xFzAVBgNVBAMMDkV4YW1wbGUgUm9vdCAxMB4XDTI2MTIyNTEzNDUzNFoXDTI3MTIyNTEzNDUzNFowPTELMAkGA1UEBhMCREUxEjAQBgNVBAoMCUNvdXJ0ICJBIjEaMBgGA1UEAwwRd3d3LmNvdXJ0LmV4YW1wbGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCaJus9fZagY7j6cSIAN7wLmUG5dbNnV8/UteG7r6IJinDPAbmuuzhKuzLEHBaRwpZy2XpLiwyWr3AD+9kvreq1zmS9o7Qbopd8HLKueeNVOv7ysZKzXHMpkXkD0QOjY1DBDnqOZoOmScbw7cwCSkKhvXrsLYSEZ1RHCHmyUBxE1ckFsKaEj+A9D3KzCKjONfvsD8GevCAs4WybV7vvSFsMaHC4hHMZKnthHLGThZrnCLfMXk+lsi5SoOzzP2RF//CyAYtOp+P3I7QyhFhh4iIKtyIO23Pxiv7Fv1Bli3aIitZYlOZO3P/rYiryjzQYlI4DkxYqe/d2XbQunA484L+VAgMBAAGjNTAzMDEGA1UdEQQqMCiCEXd3dy5jb3VydC5leGFtcGxlgg1jb3VydC5leGFtcGxlhwTAAAIHMA0GCSqGSIb3DQEBCwUAA4IBAQC2l+mO8kWWfR/RJA9QLEJjZAvt7/rehfEcphlIeqHTTWmt4gH/jDZb69BZjPQohbQAyrFrl5tzCSRKJMLM5/SQ3MwRxYaSpNqhX9ND0xlvbEeoT/7CRISM/O0/4VR0f+WbBFncwD26/SkhCgAB1gFQn2D5HN03xj3kWqCOL7uE7puxmdwG8Zq4cEt3jp0G2IggavTDwTuYlL/qSYV6cAJcfUSW7AA+Wpq2Emw7jhK+xMm/dpKwBDbZn3eLePhbnzZfkq0/HS9HwnT7YjCYEUdEnO8QLo51IV0cObOk4tpj2qDvaAu8Spaav0UmWPOBd/ELq3SPJ97r9NXjocrKGEvg';
const FINGERPRINT = 'sha256:9ba52f4892f4a42532b0b34ca6862f9c4857f7442a1159a5d0c407896e239ef7';
const HOST = 'www.court.example';

describe('certificateFacts', () => {
  it('reads who issued it to whom, how long it is valid, its names and its fingerprint', () => {
    expect(certificateFacts(DER, HOST)).toEqual({
      subject: HOST, subjectOrganization: 'Court "A"',
      issuer: 'Example Root 1', issuerOrganization: 'Example Trust, Inc.',
      validFrom: '2026-12-25T13:45:34.000Z', validTo: '2027-12-25T13:45:34.000Z',
      names: [HOST, 'court.example', '192.0.2.7'],
      fingerprint: FINGERPRINT,
    });
  });
});

/** A browser as the watcher uses it: events, CDP commands, responses. */
function fakeBrowser({ certificate = DER, attach = async () => {} } = {}) {
  const listeners = { request: [], response: [] };
  const sent = [];
  const mainFrame = {};
  const page = {
    mainFrame: () => mainFrame,
    on: (event, listener) => listeners[event].push(listener),
  };
  const context = {
    newCDPSession: async () => {
      await attach();
      return { send: async (method, params) => {
        sent.push(params ? `${method} ${params.origin}` : method);
        return method === 'Network.getCertificate' ? { tableNames: certificate ? [certificate] : [] } : {};
      } };
    },
  };
  const answer = (url, status, over = {}) => {
    const request = { isNavigationRequest: () => true, frame: () => over.frame ?? mainFrame };
    const response = {
      url: () => url, status: () => status, request: () => request, frame: request.frame,
      serverAddr: async () => ({ ipAddress: '93.184.216.34', port: 443 }),
      securityDetails: async () => ({ protocol: 'TLS 1.3', subjectName: HOST, issuer: 'Example Root 1', validFrom: 1798206334, validTo: 1829742334 }),
      httpVersion: async () => 'HTTP/2.0',
      ...over,
    };
    listeners.request.forEach((listener) => listener(request));
    listeners.response.forEach((listener) => listener(response));
    return response;
  };
  return { context, page, answer, sent };
}

describe('watchPageLoad', () => {
  it('records each step, the address of the last server, the protocol and the certificate', async () => {
    const browser = fakeBrowser();
    const load = await watchPageLoad(browser.context, browser.page);
    browser.answer('http://court.example/#top', 301);
    const last = browser.answer(`https://${HOST}/`, 200);
    expect(await load.record(last)).toEqual({
      steps: [{ url: 'http://court.example/', status: 301 }, { url: `https://${HOST}/`, status: 200 }],
      server: { ip: '93.184.216.34', port: 443 },
      protocol: 'HTTP/2.0',
      tls: { version: 'TLS 1.3', ...certificateFacts(DER, HOST) },
    });
    expect(browser.sent.filter((line) => line.includes('getCertificate'))).toEqual([`Network.getCertificate https://${HOST}`]);
  });

  it('listens to the network only until the page has answered', async () => {
    const browser = fakeBrowser();
    await watchPageLoad(browser.context, browser.page);
    expect(browser.sent).toEqual(['Network.enable']);
    browser.answer(`https://${HOST}/`, 200);
    expect(browser.sent.slice(-2)).toEqual([`Network.getCertificate https://${HOST}`, 'Network.disable']);
  });

  it('ends at the page the capture has, and counts a reload with the same answer once', async () => {
    const browser = fakeBrowser();
    const load = await watchPageLoad(browser.context, browser.page);
    browser.answer(`https://${HOST}/`, 200);
    const kept = browser.answer(`https://${HOST}/`, 200);
    browser.answer(`https://${HOST}/later`, 200);
    browser.answer(`https://${HOST}/frame`, 200, { frame: () => ({}) });
    expect((await load.record(kept)).steps).toEqual([{ url: `https://${HOST}/`, status: 200 }]);
  });

  it('takes what the library says about the certificate when the browser does not hand it over', async () => {
    const browser = fakeBrowser({ certificate: null });
    const load = await watchPageLoad(browser.context, browser.page);
    const record = await load.record(browser.answer(`https://${HOST}/`, 200));
    expect(record.tls).toEqual({ version: 'TLS 1.3', subject: HOST, issuer: 'Example Root 1', validFrom: '2026-12-25T13:45:34.000Z', validTo: '2027-12-25T13:45:34.000Z' });
  });

  it('uses the certificate of the first answer for a reload, unless the dates say it is another one', async () => {
    const browser = fakeBrowser();
    const load = await watchPageLoad(browser.context, browser.page);
    browser.answer(`https://${HOST}/`, 200);
    const { tls } = await load.record(browser.answer(`https://${HOST}/again`, 200));
    expect(tls.fingerprint).toBe(FINGERPRINT);
    const renewed = { protocol: 'TLS 1.3', subjectName: HOST, issuer: 'Example Root 1', validFrom: 1798206334, validTo: 1861278334 };
    const other = await load.record(browser.answer(`https://${HOST}/again`, 200, { securityDetails: async () => renewed }));
    expect(other.tls).toMatchObject({ subject: HOST, validTo: '2028-12-24T13:45:34.000Z' });
    expect(other.tls).not.toHaveProperty('fingerprint');
  });

  it('has no certificate for http, and no address when it is not a public one', async () => {
    const browser = fakeBrowser();
    const load = await watchPageLoad(browser.context, browser.page);
    const record = await load.record(browser.answer('http://court.example/', 200, {
      serverAddr: async () => ({ ipAddress: '10.0.0.3', port: 80 }), securityDetails: async () => ({}),
    }));
    expect(record).toEqual({ steps: [{ url: 'http://court.example/', status: 200 }], protocol: 'HTTP/2.0' });
    expect(browser.sent.some((line) => line.includes('getCertificate'))).toBe(false);
  });

  it('writes an IPv6 address without brackets', async () => {
    const browser = fakeBrowser();
    const load = await watchPageLoad(browser.context, browser.page);
    const record = await load.record(browser.answer(`https://${HOST}/`, 200, { serverAddr: async () => ({ ipAddress: '[2606:4700::6810:84e5]', port: 443 }) }));
    expect(record.server.ip).toBe('2606:4700::6810:84e5');
  });

  it('goes on without the certificate when the browser refuses the session, and says so in the log', async () => {
    const lines = [];
    const browser = fakeBrowser({ attach: async () => { throw new Error('not here'); } });
    const load = await watchPageLoad(browser.context, browser.page, (severity, data) => lines.push(data.event));
    const record = await load.record(browser.answer(`https://${HOST}/`, 200));
    expect(record.steps).toHaveLength(1);
    expect(record.tls.issuer).toBe('Example Root 1');
    expect(lines).toEqual(['render.default.page_load_watch_fail']);
  });

  it('keeps the steps when the details fail, and is null without an answer', async () => {
    const lines = [];
    const browser = fakeBrowser();
    const load = await watchPageLoad(browser.context, browser.page, (severity, data) => lines.push(data.event));
    const record = await load.record(browser.answer(`https://${HOST}/`, 200, { serverAddr: async () => { throw new Error('closed'); } }));
    expect(record).toEqual({ steps: [{ url: `https://${HOST}/`, status: 200 }] });
    expect(lines).toEqual(['render.default.page_load_fail']);
    expect(await load.record(null)).toBeNull();
  });

  it('drops passwords from addresses and leaves out one that is too long', async () => {
    const browser = fakeBrowser();
    const load = await watchPageLoad(browser.context, browser.page);
    browser.answer('https://me:pw@court.example/', 302);
    browser.answer(`https://court.example/${'a'.repeat(3000)}`, 302);
    const { steps } = await load.record(browser.answer(`https://${HOST}/`, 200));
    expect(steps).toEqual([{ url: 'https://court.example/', status: 302 }, { url: null, status: 302 }, { url: `https://${HOST}/`, status: 200 }]);
  });
});

const PAGE_LOAD = {
  steps: [{ url: 'http://court.example/', status: 301 }, { url: `https://${HOST}/`, status: 200 }],
  server: { ip: '93.184.216.34', port: 443 },
  protocol: 'HTTP/2.0',
  tls: { version: 'TLS 1.3', ...certificateFactsOrNull() },
};
function certificateFactsOrNull() {
  try { return certificateFacts(DER, HOST); } catch { return {}; }
}

describe('performCapture -- which server answered', () => {
  const ID = 'cap_0343001234567890abcdef1234560001';
  beforeEach(() => env.DB.prepare('DELETE FROM captures WHERE id = ?').bind(ID).run());

  async function capture(extra) {
    const url = 'http://court.example/';
    await createCapture(env.DB, ID, url, '93.184.216.34', 'default');
    await performCapture(env, url, '93.184.216.34', ID, 'default', undefined, async () => ({ ...await stubRenderer(), ...extra }));
    const record = await getCapture(env.DB, ID);
    const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer()));
    return { record, signed: JSON.parse(new TextDecoder().decode(files['datapackage.json'])).captureSettings };
  }

  it('stores it and signs it into the bundle', async () => {
    const { record, signed } = await capture({ pageLoad: PAGE_LOAD, browserVersion: '159.0.8154.112' });
    for (const settings of [record.captureSettings, signed]) {
      expect(settings.pageLoad).toEqual(PAGE_LOAD);
      expect(settings.browserVersion).toBe('159.0.8154.112');
    }
  });

  it('does the same for a file the browser received', async () => {
    const file = { status: 200, statusText: 'OK', headers: {}, contentType: 'application/pdf', bytes: new Uint8Array([1]) };
    const { signed } = await capture({ file, pageLoad: PAGE_LOAD, browserVersion: '159.0.8154.112' });
    expect(signed).toMatchObject({ method: 'fetch', fetchedBy: 'browser', pageLoad: PAGE_LOAD, browserVersion: '159.0.8154.112' });
  });

  it('leaves the fields out when the browser said nothing', async () => {
    const { record } = await capture({});
    expect(record.captureSettings).not.toHaveProperty('pageLoad');
    expect(record.captureSettings).not.toHaveProperty('browserVersion');
  });
});

describe('pageLoadRows', () => {
  // The verification page and the dashboard run the same rows as a script
  const inPage = new Function(`${PAGE_LOAD_ROWS_JS}\nreturn pageLoad_rows;`)();
  const both = (settings) => {
    const rows = pageLoadRows(settings);
    expect(inPage(settings)).toEqual(rows);
    return Object.fromEntries(rows);
  };

  it('says in plain words who answered, by which way and in which browser', () => {
    expect(both({ pageLoad: PAGE_LOAD, browserVersion: '159.0.8154.112' })).toEqual({
      Server: 'The server identified itself as www.court.example with a certificate from Example Trust, Inc., issued to Court "A". Its IP address was 93.184.216.34. A service that delivers websites, such as a CDN, can answer in place of the site\'s own server.',
      Certificate: `Valid from 2026-12-25 to 2027-12-25 for www.court.example, court.example, 192.0.2.7. Fingerprint ${FINGERPRINT}`,
      Redirects: 'HTTP 301 from http://court.example/, then HTTP 200 from https://www.court.example/',
      Browser: 'Chromium 159.0.8154.112',
    });
  });

  it('says that a server without https proved nothing', () => {
    const rows = both({ pageLoad: { steps: [{ url: 'http://court.example/', status: 200 }], server: { ip: '93.184.216.34', port: 80 } } });
    expect(rows).toEqual({ Server: 'The connection to court.example was not encrypted (http), so the server did not prove who it is. Its IP address was 93.184.216.34.' });
  });

  it('counts the names it does not list', () => {
    const names = Array.from({ length: 5 }, (_, i) => `a${i}.example`);
    expect(both({ pageLoad: { ...PAGE_LOAD, tls: { ...PAGE_LOAD.tls, names, namesTotal: 120 } } }).Certificate).toContain('for a0.example, a1.example, a2.example and 117 more.');
  });

  it('ends a sentence with one period when the name of the organization has one', () => {
    const tls = { ...PAGE_LOAD.tls, subjectOrganization: undefined };
    expect(both({ pageLoad: { ...PAGE_LOAD, tls } }).Server).toContain('with a certificate from Example Trust, Inc. Its IP address');
  });

  it('names no host when the certificate gave none', async () => {
    const browser = fakeBrowser({ certificate: null });
    const load = await watchPageLoad(browser.context, browser.page);
    const pageLoad = await load.record(browser.answer(`https://${HOST}/`, 200, {
      securityDetails: async () => ({ protocol: 'TLS 1.3', subjectName: '', issuer: 'YE1', validFrom: 1798206334, validTo: 1829742334 }),
    }));
    expect(pageLoad.tls).not.toHaveProperty('subject');
    expect(both({ pageLoad }).Certificate).toBe('Valid from 2026-12-25 to 2027-12-25.');
  });

  it('leaves out what is missing', () => {
    expect(both({ pageLoad: { steps: [{ url: 'https://a.example/', status: 200 }] } })).toEqual({});
    expect(both({ version: 1 })).toEqual({});
    expect(both(null)).toEqual({});
  });
});
