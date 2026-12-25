// tva
/**
 * page-response.js -- what the server answered, as WRL's browser got it
 *
 * The response headers of a capture are those of the browser's own page load
 * (phase 0342). Until then the Worker fetched them in a second request, and
 * what it got was not always the site's answer: for three German court pages
 * Cloudflare answered that request itself with a 525.
 *
 * Tests: test/page-response.test.js
 */

const ALL_HEADERS_MAX_MS = 2000;

/**
 * The response headers as stored, without the values of cookies.
 *
 * @param {Iterable<[string, string]>} entries
 * @returns {Record<string, string>}
 */
export function withoutCookieValues(entries) {
  const headers = {};
  for (const [name, value] of entries) {
    // SECURITY: Strip Set-Cookie values (privacy)
    headers[name] = name.toLowerCase() === 'set-cookie' ? '[redacted]' : value;
  }
  return headers;
}

/**
 * The browser's response for a page as stored in headers.json and signed into
 * the WARC. The list with the cookie headers reaches the library in a message
 * of its own; when it doesn't come, the headers without them are taken.
 *
 * @param {import('@cloudflare/playwright').Response | null} response
 * @param {(severity: number, data: object) => void} [logLine]
 * @returns {Promise<{ source: 'browser', url: string, status: number, statusText: string, headers: Record<string, string> } | null>}
 */
export async function responseRecord(response, logLine = () => {}) {
  if (!response) return null;
  let timer;
  let all;
  try {
    all = await Promise.race([
      response.allHeaders(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The full list of headers did not come')), ALL_HEADERS_MAX_MS); }),
    ]);
  } catch (err) {
    logLine(4, { event: 'render.default.all_headers_fail', errorMessage: String(err?.message ?? '').slice(0, 256) });
    all = response.headers();
  } finally {
    clearTimeout(timer);
  }
  const url = new URL(response.url());
  url.username = '';
  url.password = '';
  return { source: 'browser', url: url.href, status: response.status(), statusText: response.statusText(), headers: withoutCookieValues(Object.entries(all)) };
}

/**
 * Whether the path ends like a file and not like a page. Only then does WRL
 * ask what the address is before it starts a browser. Any other file is
 * noticed when the browser gets it.
 *
 * @param {string} url
 * @returns {boolean}
 */
export function mayBeFile(url) {
  const extension = new URL(url).pathname.match(/\.([a-z0-9]{1,8})$/i)?.[1].toLowerCase();
  return extension !== undefined && /[a-z]/.test(extension)
    && !/^(x?html?|shtml|php\d?|aspx?|jspx?|jsf|cfm|cgi|do)$/.test(extension);
}

/**
 * Whether the headers of a capture come from a request apart from the page
 * load: a page (not a file) whose record doesn't say that the browser got
 * them, which holds for all captures before phase 0342.
 *
 * @param {{ artifacts?: { headers?: string } | null, captureSettings?: { method?: string, headersSource?: string } | null }} capture
 * @returns {boolean}
 */
export function headersFetchedSeparately({ artifacts, captureSettings }) {
  return Boolean(artifacts?.headers) && captureSettings?.method !== 'fetch' && captureSettings?.headersSource !== 'browser';
}
