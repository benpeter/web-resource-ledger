// tva
/*
 * crawl-urls.js -- which addresses a crawl takes (spec sections 3.2 and 3.4):
 * when two addresses are the same page, what is in scope, and what is left out
 * before capturing.
 *
 * Pure functions over URL strings that were parsed before (links.js,
 * validateUrl). The rules are written out in the docs, so a change here is a
 * change there.
 *
 * Tests: test/crawl-urls.test.js
 */

/** Query strings of one path that a crawl captures. */
export const MAX_QUERIES_PER_PATH = 50;
const MAX_URL_CHARS = 2048;
const MAX_PATH_SEGMENTS = 20;
const MAX_SAME_SEGMENT = 2;

const IGNORED_PARAMETER = /^(utm_[^=]*|gclid|fbclid|msclkid|mc_cid|mc_eid|_ga|_gl|phpsessid|jsessionid|sid)(=|$)/i;
const PATH_SESSION_ID = /;jsessionid=[^/;]*/gi;
const INDEX_FILE = /\/(index\.html?|index\.php|default\.aspx?)$/i;

const FILE_TYPES = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'ico', 'bmp', 'tif', 'tiff', 'heic', 'psd',
  'mp3', 'wav', 'ogg', 'oga', 'm4a', 'flac', 'aac', 'wma', 'mid',
  'mp4', 'm4v', 'mov', 'avi', 'wmv', 'webm', 'mkv', 'flv', 'mpg', 'mpeg', 'ogv',
  'zip', 'gz', 'tgz', 'tar', 'bz2', 'xz', '7z', 'rar',
  'exe', 'msi', 'dmg', 'pkg', 'deb', 'rpm', 'apk', 'iso', 'jar', 'bin',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  'css', 'js', 'mjs', 'map',
  'rss', 'atom', 'rdf', 'xml',
]);

/** The parameters of a query string that name a page, as they were written. */
function pageParameters(search) {
  return search.slice(1).split('&').filter((p) => p !== '' && !IGNORED_PARAMETER.test(p));
}

/** The host of a URL with a port that is not the default, without a leading www. and a trailing dot. */
function siteHost(url) {
  const name = url.hostname.replace(/\.$/, '');
  // www.com is a host of its own, not the www twin of com
  const bare = /^www\.[^.]+\./.test(name) ? name.slice(4) : name;
  return url.port ? `${bare}:${url.port}` : bare;
}

/**
 * Two addresses with the same key are the same page: a crawl captures it once.
 * The scheme, the default port, www., the fragment, one trailing slash, an
 * index file, tracking and session parameters and the order of the other
 * parameters don't count.
 *
 * @param {string} address  an http(s) URL
 * @returns {string}  host and path, and "?" with the parameters when there are any
 */
export function urlKey(address) {
  const url = new URL(address);
  const path = url.pathname.replace(PATH_SESSION_ID, '').replace(INDEX_FILE, '/').replace(/\/$/, '');
  const parameters = pageParameters(url.search).sort();
  return siteHost(url) + path + (parameters.length ? `?${parameters.join('&')}` : '');
}

/**
 * The address a crawl captures: the one it found, without the fragment and
 * without tracking and session parameters.
 *
 * @param {string} address  an http(s) URL
 * @returns {string}
 */
export function captureAddress(address) {
  const url = new URL(address);
  url.hash = '';
  url.pathname = url.pathname.replace(PATH_SESSION_ID, '');
  const parameters = pageParameters(url.search);
  url.search = parameters.length ? `?${parameters.join('&')}` : '';
  return url.href;
}

/**
 * A path prefix as URLs have it: percent-encoded, without `..` segments.
 *
 * @param {string} prefix  starts with /
 * @returns {string}
 */
export function cleanPathPrefix(prefix) {
  const url = new URL('https://example.com/');
  url.pathname = prefix;
  return url.pathname;
}

/**
 * Whether an address belongs to a crawl. `host` covers the host of each start
 * address and its www twin, `subdomains` that host and everything below it,
 * never the domain above. The path prefix applies on all of them.
 *
 * @param {{ scope: 'host'|'subdomains', startUrls: string[], pathPrefix: string|null }} crawl
 * @returns {(address: string) => boolean}
 */
export function crawlScope({ scope, startUrls, pathPrefix }) {
  const hosts = new Set(startUrls.map((u) => siteHost(new URL(u))));
  const covers = scope === 'subdomains'
    ? (host) => hosts.has(host) || [...hosts].some((h) => host.endsWith(`.${h}`))
    : (host) => hosts.has(host);
  return (address) => {
    const url = new URL(address);
    return covers(siteHost(url)) && (!pathPrefix || url.pathname.startsWith(pathPrefix));
  };
}

/**
 * Why a crawl does not capture an address, judged by the address alone, or
 * null when it does.
 *
 * @param {string} address  an http(s) URL
 * @returns {'trap'|'file_type'|'action_link'|null}
 */
export function leftOutReason(address) {
  if (address.length > MAX_URL_CHARS) return 'trap';
  const { pathname, search } = new URL(address);
  if (isActionLink(pathname, search)) return 'action_link';
  const extension = /\.([a-z0-9]+)$/i.exec(pathname)?.[1].toLowerCase();
  if (extension && FILE_TYPES.has(extension)) return 'file_type';
  return isTrap(pathname) ? 'trap' : null;
}

function isActionLink(pathname, search) {
  return /\/(wp-login|xmlrpc)\.php$/i.test(pathname)
    || /\/wp-json(\/|$)/i.test(pathname)
    || pathname.startsWith('/cdn-cgi/')
    || /[?&](replytocom|add-to-cart)=/i.test(search)
    || /[?&]action=logout(&|$)/i.test(search);
}

/** A path that repeats a segment or is very deep: usually a relative link that leads to itself. */
function isTrap(pathname) {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length > MAX_PATH_SEGMENTS) return true;
  const seen = new Map();
  for (const segment of segments) {
    const times = (seen.get(segment) ?? 0) + 1;
    if (times > MAX_SAME_SEGMENT) return true;
    seen.set(segment, times);
  }
  return false;
}
