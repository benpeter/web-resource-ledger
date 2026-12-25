// tva
/**
 * page-load.js -- by which way WRL's browser came to the page (phase 0343)
 *
 * Every address the page went through, with the HTTP status of the answer.
 * Stored and signed as captureSettings.pageLoad. Which server answered is not
 * in it: Cloudflare's browser reports no IP address and no certificate, and
 * the protocol it names is that of a proxy.
 *
 * Tests: test/page-load.test.js, test/integration/capture-pipeline.test.js
 */

const MAX_STEPS = 40;
const MAX_URL_CHARS = 2048;

/**
 * Chromium goes from http to https by itself for a host it knows to want that
 * (HSTS), and reports it as an answer with status 307 and this header.
 */
function madeByBrowser(response) {
  return response.url().startsWith('http:') && 'non-authoritative-reason' in response.headers();
}

function stepOf(response) {
  const url = new URL(response.url());
  url.username = '';
  url.password = '';
  url.hash = '';
  return {
    url: url.href.length > MAX_URL_CHARS ? null : url.href,
    status: madeByBrowser(response) ? null : response.status(),
  };
}

/**
 * Watches the main frame of a page that has not loaded anything yet.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @returns {{ record: (response: import('@cloudflare/playwright').Response | null) => { steps: Array<{ url: string | null, status: number | null }> } | null }}
 */
export function watchPageLoad(page) {
  const responses = [];
  page.on('response', (response) => {
    const request = response.request();
    if (!request.isNavigationRequest()) return;
    try {
      if (request.frame() !== page.mainFrame()) return;
    } catch (err) {
      return; // frame() throws for detached frames during lifecycle transitions
    }
    responses.push(response);
  });

  return {
    /** The record for the page that `response` brought, or null without one. */
    record(response) {
      if (!response) return null;
      const steps = responses.slice(0, responses.indexOf(response) + 1).map(stepOf)
        // A page that reloads itself, for example after a cookie banner, is one step
        .filter((step, i, all) => step.url !== all[i + 1]?.url || step.status !== all[i + 1]?.status)
        .slice(-MAX_STEPS);
      return { steps };
    },
  };
}

/**
 * The rows people see for captureSettings.pageLoad and browserVersion, as
 * [label, text]. The addresses come from the server, so the texts go into a
 * page as text only. The verification page and the dashboard run pageLoad_rows
 * below, which has to say the same (the test compares them).
 *
 * @param {object | null | undefined} settings  captureSettings
 * @returns {Array<[string, string]>}
 */
export function pageLoadRows(settings) {
  const rows = [];
  const steps = settings?.pageLoad?.steps ?? [];
  if (steps.length > 1) {
    const text = steps.map(({ url, status }) => {
      const address = url ?? 'a very long address';
      return status === null ? `the browser itself went from ${address} to https` : `HTTP ${status} from ${address}`;
    }).join(', then ');
    rows.push(['Redirects', text[0].toUpperCase() + text.slice(1)]);
  }
  if (settings?.browserVersion) rows.push(['Browser', `Chromium ${settings.browserVersion}`]);
  return rows;
}

export const PAGE_LOAD_ROWS_JS = `
// pageLoadRows of page-load.js, for the browser
function pageLoad_rows(settings) {
  var rows = [];
  var steps = (settings && settings.pageLoad && settings.pageLoad.steps) || [];
  if (steps.length > 1) {
    var text = steps.map(function (step) {
      var address = step.url || 'a very long address';
      return step.status === null ? 'the browser itself went from ' + address + ' to https' : 'HTTP ' + step.status + ' from ' + address;
    }).join(', then ');
    rows.push(['Redirects', text.charAt(0).toUpperCase() + text.slice(1)]);
  }
  if (settings && settings.browserVersion) rows.push(['Browser', 'Chromium ' + settings.browserVersion]);
  return rows;
}
`;
