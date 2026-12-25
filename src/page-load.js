// tva
/**
 * page-load.js -- which server answered WRL's browser (phase 0343)
 *
 * From the browser's own page load, without another request to the site: every
 * address the page went through, the IP address of the server that sent the
 * page, the protocol and the server's certificate. Stored and signed as
 * captureSettings.pageLoad.
 *
 * Tests: test/page-load.test.js, test/integration/capture-pipeline.test.js
 */

import { X509Certificate } from 'node:crypto';
import { answerWithin } from './answer-within.js';
import { isPrivateIP } from './url-validation.js';

const MAX_MS = 2000;
const MAX_STEPS = 40;
const MAX_URL_CHARS = 2048;
const MAX_NAMES = 20;

/** The value of a field such as O in the lines Node writes for a certificate's subject. */
function nameField(lines, field) {
  const line = lines.split('\n').find((l) => l.startsWith(`${field}=`));
  return line ? line.slice(field.length + 1).replace(/\\(.)/g, '$1') : undefined;
}

function covers(name, host) {
  return name === host || (name.startsWith('*.') && host.slice(host.indexOf('.')) === name.slice(1));
}

/**
 * What a server's certificate says. At most MAX_NAMES of its names, those for
 * the host first, because the certificate of a CDN can have a hundred.
 *
 * @param {string} der  base64
 * @param {string} host  the page's host name
 */
export function certificateFacts(der, host) {
  const certificate = new X509Certificate(Buffer.from(der, 'base64'));
  const names = (certificate.subjectAltName ?? '').split(', ')
    .map((entry) => entry.match(/^(?:DNS|IP Address):([^"\s]+)$/)?.[1]).filter(Boolean);
  const listed = names.length > MAX_NAMES
    ? [...names.filter((name) => covers(name, host)), ...names.filter((name) => !covers(name, host))].slice(0, MAX_NAMES)
    : names;
  const facts = {
    subject: nameField(certificate.subject, 'CN'),
    subjectOrganization: nameField(certificate.subject, 'O'),
    issuer: nameField(certificate.issuer, 'CN'),
    issuerOrganization: nameField(certificate.issuer, 'O'),
    validFrom: new Date(certificate.validFrom).toISOString(),
    validTo: new Date(certificate.validTo).toISOString(),
    names: listed,
    namesTotal: names.length > listed.length ? names.length : undefined,
    fingerprint: `sha256:${certificate.fingerprint256.replaceAll(':', '').toLowerCase()}`,
  };
  return withoutUndefined(facts);
}

function withoutUndefined(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
}

function stepOf(response) {
  const url = new URL(response.url());
  url.username = '';
  url.password = '';
  url.hash = '';
  return { url: url.href.length > MAX_URL_CHARS ? null : url.href, status: response.status() };
}

function publicAddress(address) {
  const ip = address?.ipAddress?.replace(/^\[|\]$/g, '');
  // WRL opens public addresses only, so a private one is not the site's server
  return ip && !isPrivateIP(ip) ? { ip, port: address.port } : undefined;
}

/**
 * Watches the main frame of a page that has not loaded anything yet.
 *
 * Chromium hands out the certificate of an answer only to a session that listens
 * to the network, and sends every network message to that session too. A page
 * with 1200 requests took twice as long that way, so WRL listens until the
 * page's first answer and no longer. Listening again while the page goes on
 * comes too late: Chromium does not take the message before that answer.
 *
 * @param {import('@cloudflare/playwright').BrowserContext} context
 * @param {import('@cloudflare/playwright').Page} page
 * @param {(severity: number, data: object) => void} [logLine]
 * @returns {Promise<{ record: (response: import('@cloudflare/playwright').Response | null) => Promise<object | null> }>}
 */
export async function watchPageLoad(context, page, logLine = () => {}) {
  const responses = [];
  let first = null; // the origin of the first page and its certificate
  let session = null;
  const send = (method, params) => session?.send(method, params).catch((err) => {
    logLine(4, { event: 'render.default.page_load_watch_fail', method, errorMessage: String(err?.message ?? '').slice(0, 256) });
    return null;
  });
  const ofMainFrame = (request) => {
    if (!request.isNavigationRequest()) return false;
    try {
      return request.frame() === page.mainFrame();
    } catch (err) {
      return false; // frame() throws for detached frames during lifecycle transitions
    }
  };

  try {
    session = await answerWithin(context.newCDPSession(page), MAX_MS, 'No session to read the certificate with');
  } catch (err) {
    logLine(4, { event: 'render.default.page_load_watch_fail', errorMessage: String(err?.message ?? '').slice(0, 256) });
  }
  send('Network.enable');

  page.on('response', (response) => {
    if (!ofMainFrame(response.request())) return;
    responses.push(response);
    if (first || (response.status() >= 300 && response.status() < 400)) return;
    const { origin, protocol } = new URL(response.url());
    first = { origin, answer: protocol === 'https:' ? send('Network.getCertificate', { origin }) : null };
    send('Network.disable');
  });

  // The first page's certificate also counts for a page that came later from the
  // same address, for example after a cookie banner, when its dates are the same
  async function certificateOf({ origin, hostname }, dates) {
    const der = first?.origin === origin ? (await first.answer)?.tableNames?.[0] : null;
    const facts = der ? certificateFacts(der, hostname) : null;
    return facts?.validFrom === dates.validFrom && facts.validTo === dates.validTo ? facts : null;
  }

  async function details(response) {
    const [address, protocol, tls] = await Promise.all([response.serverAddr(), response.httpVersion(), response.securityDetails()]);
    const day = (seconds) => new Date(seconds * 1000).toISOString();
    const dates = tls?.issuer ? { validFrom: day(tls.validFrom), validTo: day(tls.validTo) } : null;
    return withoutUndefined({
      server: publicAddress(address),
      protocol: protocol ?? undefined,
      tls: dates ? {
        version: tls.protocol,
        ...(await certificateOf(new URL(response.url()), dates) ?? withoutUndefined({ subject: tls.subjectName || undefined, issuer: tls.issuer, ...dates })),
      } : undefined,
    });
  }

  return {
    /** The record for the page that `response` brought, or null without one. */
    async record(response) {
      if (!response) return null;
      const steps = responses.slice(0, responses.indexOf(response) + 1).map(stepOf)
        // A page that reloads itself, for example after a cookie banner, is one step
        .filter((step, i, all) => step.url !== all[i + 1]?.url || step.status !== all[i + 1]?.status)
        .slice(-MAX_STEPS);
      try {
        return { steps, ...await answerWithin(details(response), MAX_MS, 'The browser did not say which server answered') };
      } catch (err) {
        logLine(4, { event: 'render.default.page_load_fail', errorMessage: String(err?.message ?? '').slice(0, 256) });
        return { steps };
      }
    },
  };
}

/**
 * The rows people see for captureSettings.pageLoad and browserVersion, as
 * [label, text]. All of it comes from the server, so it goes into a page as
 * text only. The verification page and the dashboard run pageLoad_rows below,
 * which has to say the same (the test compares them).
 *
 * @param {object | null | undefined} settings  captureSettings
 * @returns {Array<[string, string]>}
 */
export function pageLoadRows(settings) {
  const rows = [];
  const load = settings?.pageLoad;
  const steps = load?.steps ?? [];
  const last = steps[steps.length - 1];
  const tls = load?.tls;
  if (last?.url) {
    const { protocol, hostname } = new URL(last.url);
    const ip = load.server ? ` Its IP address was ${load.server.ip}.` : '';
    if (protocol === 'http:') {
      rows.push(['Server', `The connection to ${hostname} was not encrypted (http), so the server did not prove who it is.${ip}`]);
    } else if (tls) {
      const from = `${tls.issuerOrganization ?? tls.issuer}${tls.subjectOrganization ? `, issued to ${tls.subjectOrganization}` : ''}`;
      rows.push(['Server', `The server identified itself as ${hostname} with a certificate from ${from.replace(/\.$/, '')}.${ip} A service that delivers websites, such as a CDN, can answer in place of the site's own server.`]);
    }
  }
  if (tls) {
    const names = tls.names ?? (tls.subject ? [tls.subject] : []);
    const total = tls.namesTotal ?? names.length;
    const shown = names.slice(0, 3);
    rows.push(['Certificate', `Valid from ${tls.validFrom.slice(0, 10)} to ${tls.validTo.slice(0, 10)}${shown.length > 0 ? ` for ${shown.join(', ')}` : ''}${total > shown.length ? ` and ${total - shown.length} more` : ''}.${tls.fingerprint ? ` Fingerprint ${tls.fingerprint}` : ''}`]);
  }
  if (steps.length > 1) {
    rows.push(['Redirects', steps.map((step) => `HTTP ${step.status} from ${step.url ?? 'a very long address'}`).join(', then ')]);
  }
  if (settings?.browserVersion) rows.push(['Browser', `Chromium ${settings.browserVersion}`]);
  return rows;
}

export const PAGE_LOAD_ROWS_JS = `
// pageLoadRows of page-load.js, for the browser
function pageLoad_rows(settings) {
  var rows = [];
  var load = settings && settings.pageLoad;
  var steps = (load && load.steps) || [];
  var last = steps[steps.length - 1];
  var tls = load && load.tls;
  if (last && last.url) {
    var address = new URL(last.url);
    var ip = load.server ? ' Its IP address was ' + load.server.ip + '.' : '';
    if (address.protocol === 'http:') {
      rows.push(['Server', 'The connection to ' + address.hostname + ' was not encrypted (http), so the server did not prove who it is.' + ip]);
    } else if (tls) {
      var from = (tls.issuerOrganization || tls.issuer) + (tls.subjectOrganization ? ', issued to ' + tls.subjectOrganization : '');
      rows.push(['Server', 'The server identified itself as ' + address.hostname + ' with a certificate from ' + from.replace(/[.]$/, '') + '.' + ip +
        ' A service that delivers websites, such as a CDN, can answer in place of the site\\'s own server.']);
    }
  }
  if (tls) {
    var names = tls.names || (tls.subject ? [tls.subject] : []);
    var total = tls.namesTotal || names.length;
    var shown = names.slice(0, 3);
    rows.push(['Certificate', 'Valid from ' + tls.validFrom.slice(0, 10) + ' to ' + tls.validTo.slice(0, 10) + (shown.length > 0 ? ' for ' + shown.join(', ') : '') +
      (total > shown.length ? ' and ' + (total - shown.length) + ' more' : '') + '.' + (tls.fingerprint ? ' Fingerprint ' + tls.fingerprint : '')]);
  }
  if (steps.length > 1) {
    rows.push(['Redirects', steps.map(function (step) { return 'HTTP ' + step.status + ' from ' + (step.url || 'a very long address'); }).join(', then ')]);
  }
  if (settings && settings.browserVersion) rows.push(['Browser', 'Chromium ' + settings.browserVersion]);
  return rows;
}
`;
