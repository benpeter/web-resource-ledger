// tva
// What can be said about an address before it is sent to WRL.
//
// checkUrl(address) -> { ok: false, reason }        WRL can't capture it
//                   -> { ok: true, url, suspect }   suspect: the part that looks
//                      like a sign-in token or private link, or null
//
// The refusals mirror src/url-validation.js in the WRL API, which checks again
// and also resolves names, so a public name for a private address is refused there.

const MAX_LENGTH = 2048;
const LOCAL_NAME = /(^|\.)(localhost|local|localdomain|internal|intranet|lan|corp|home|private|home\.arpa)$/;

// [first address, prefix length], the ranges of IPV4_BLOCKED_RANGES
const PRIVATE_IPV4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['240.0.0.0', 4],
].map(([address, bits]) => [ipv4Number(address), 2 ** (32 - bits)]);

const SECRET_PARAM = new RegExp(`^(${[
  '(access|refresh|id|auth|csrf|xsrf|session|login|reset|invite|share|security|bearer|user|api)?[_-]?token',
  '(php|j|asp\\.net_)?_?sess(ion)?(_?id)?', 'sid', 'api_?key', 'key', 'secret', 'client_secret', 'password', 'passwd', 'pwd', 'passcode',
  'sig', 'signature', 'x-amz-(signature|security-token|credential)', 'x-goog-(signature|credential)',
  'jwt', 'auth', 'authkey', 'otp', 'ticket', 'saml(response|request)', 'rlkey', 'resourcekey', 'magic',
].join('|')})$`, 'i');
const JSON_WEB_TOKEN = /^eyJ[\w-]{10,}\.eyJ[\w-]+\.[\w-]*$/;
const PERSONAL_PATH = /^(reset|reset-password|password-reset|password_reset|invite|invitation|invites|join|magic|magic-link|activate|activation|confirm|confirmation|verify-email|unsubscribe|share)$/i;

export function checkUrl(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return refuse('urlInvalid');
  }
  if (url.protocol === 'file:') return refuse('urlFile');
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return refuse('urlBrowserPage');
  if (url.username || url.password) return refuse('urlCredentials');

  const host = url.hostname.replace(/\.$/, '');
  if (host.startsWith('[')) {
    if (isPrivateIpv6(host.slice(1, -1))) return refuse('urlPrivate');
  } else if (/^[\d.]+$/.test(host)) {
    if (isPrivateIpv4(ipv4Number(host))) return refuse('urlPrivate');
  } else if (!host.includes('.') || LOCAL_NAME.test(host)) {
    return refuse('urlLocal');
  }

  if (url.href.length > MAX_LENGTH) return refuse('urlTooLong');
  if (/%25[\da-f]{2}/i.test(url.pathname + url.search)) return refuse('urlEncoding');
  return { ok: true, url: url.href, suspect: findSecret(url) };
}

function refuse(reason) {
  return { ok: false, reason };
}

function findSecret(url) {
  const session = /;(jsessionid|sid)=/i.exec(url.pathname);
  if (session) return session[1];

  // A fragment may be a query itself (#access_token=...) or end in one (#/inbox?sid=...)
  const fragment = url.hash.slice(1);
  const params = [...url.searchParams, ...new URLSearchParams(fragment.slice(fragment.indexOf('?') + 1))];
  const names = new Set(params.map(([name]) => name.toLowerCase()));
  for (const [name, value] of params) {
    if (!value) continue;
    if (SECRET_PARAM.test(name) || JSON_WEB_TOKEN.test(value)) return name;
    if (name.toLowerCase() === 'code' && names.has('state')) return name; // an OAuth answer
  }

  const parts = url.pathname.split('/');
  const personal = parts.findIndex((part, i) => PERSONAL_PATH.test(part) && isRandom(parts[i + 1] ?? ''));
  return personal === -1 ? null : parts[personal];
}

function isRandom(text) {
  return /^[\w.~-]{16,}$/.test(text) && /\d/.test(text) && /[a-z]/i.test(text) && !/^\d{4}-\d\d/.test(text);
}

function ipv4Number(address) {
  return address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);
}

function isPrivateIpv4(number) {
  return PRIVATE_IPV4.some(([first, size]) => number >= first && number < first + size);
}

function isPrivateIpv6(address) {
  const [left, right] = address.split('::');
  const groups = (text) => (text ? text.split(':').map((group) => parseInt(group, 16)) : []);
  const head = groups(left);
  const tail = groups(right);
  const g = [...head, ...Array(8 - head.length - tail.length).fill(0), ...tail];
  if (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) return isPrivateIpv4(g[6] * 65536 + g[7]);
  if (g.slice(0, 7).every((n) => n === 0) && g[7] <= 1) return true; // :: and ::1
  return (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xff00) === 0xff00
    || (g[0] === 0x2001 && g[1] === 0x0db8) || (g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0);
}
