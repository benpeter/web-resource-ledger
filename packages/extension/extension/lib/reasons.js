// tva
// Why something didn't work: a key of _locales/*/messages.json with its
// arguments, or the API's own sentence where that is already plain.

const DETAILS = {
  'Host resolves to a private IP address': 'urlPrivate',
  'Could not resolve hostname': 'failUnresolved',
  'URL flagged by content security screening': 'failUnsafe',
  'URL contains double-encoded characters': 'urlEncoding',
  'URL exceeds 2048 character limit': 'urlTooLong',
  'URL is not valid': 'urlInvalid',
};

export const REASON_KEYS = [
  ...Object.values(DETAILS),
  'urlHidden', 'urlBrowserPage', 'urlFile', 'urlLocal', 'urlCredentials',
  'failServer', 'failReadOnly', 'failQuota', 'failStorage', 'failOffline', 'failNoAnswer',
  'failSlow', 'failGone', 'failQuarantined', 'failStopped', 'failUnknown',
];

export function reasonFor(status, body) {
  const detail = body?.detail;
  if (status === 403 && /scope/.test(detail)) return { key: 'failReadOnly' };
  if (DETAILS[detail]) return { key: DETAILS[detail] };
  if (detail && status < 500) return { text: detail };
  return { key: 'failServer', args: [String(status)] };
}

export function quotaReason({ resource, limit, resetsAt }) {
  return resource === 'storage' ? { key: 'failStorage' } : { key: 'failQuota', args: [String(limit), resetsAt] };
}
