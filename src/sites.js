// tva
/*
 * sites.js -- sites: an account's captures of one host (phase 0220).
 *
 * A site is not a resource of its own: it is the host of a capture's URL, so
 * captures made by hand, by a schedule or through MCP all belong to it.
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
