// tva
/**
 * qualified-timestamp.js -- the choice of a qualified (eIDAS) timestamp for a
 * capture, a schedule or a site (phase 0285).
 *
 * The account setting (tenants.eidas_qualified) is the default. A choice that
 * is set wins in both directions, and the more specific one wins: the
 * capture's, then its schedule's or site's, then the account's. Price and free
 * timestamps are the same whichever one decides.
 */

/**
 * Checks an optional qualifiedTimestamp value from a request. `true` on an
 * instance without a qualified timestamp authority is refused: the capture
 * would come without one and nothing would say so.
 *
 * @param {unknown} value  As sent
 * @param {{ QUALIFIED_TSA_URL?: string }} env
 * @returns {{ ok: true, value: boolean|null } | { ok: false, status: number, detail: string }}
 *   value null means the next less specific choice
 */
export function parseQualifiedTimestamp(value, env) {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== 'boolean') {
    return { ok: false, status: 400, detail: "Field 'qualifiedTimestamp' must be true, false or null" };
  }
  if (value && !env.QUALIFIED_TSA_URL) {
    return { ok: false, status: 503, detail: 'Qualified timestamps are not configured' };
  }
  return { ok: true, value };
}
