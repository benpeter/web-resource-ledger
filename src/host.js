// tva
/*
 * host.js -- the site key of a URL (phase 0220). Its own module so db.js and
 * sites.js can both import it without an import cycle.
 */

/**
 * The site key of a URL: its host in lower case and punycode, with a port only
 * when it is not the scheme's default, and without a trailing dot. http and
 * https give the same key. Matches the backfill in migrations/0021.
 *
 * @param {string} url
 * @returns {string|null} null when url is not a URL
 */
export function hostOf(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const name = parsed.hostname.replace(/\.$/, '');
  return parsed.port ? `${name}:${parsed.port}` : name;
}

/** The website some addresses are on, for a heading: 'example.com' or 'example.com and other sites'. */
export function siteOf(urls) {
  const hosts = new Set(urls.map(hostOf));
  return `${hosts.values().next().value}${hosts.size > 1 ? ' and other sites' : ''}`;
}

const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/;

/**
 * Normalises a host given in a query or path (any case, optional trailing
 * dot) to a site key, or null when it is not a host name with an optional
 * port.
 *
 * @param {string} raw
 * @returns {string|null}
 */
export function parseHost(raw) {
  if (typeof raw !== 'string' || raw.length > 260) return null;
  const host = raw.toLowerCase().replace(/\.(?=(:\d+)?$)/, '');
  return HOST_RE.test(host) ? host : null;
}
