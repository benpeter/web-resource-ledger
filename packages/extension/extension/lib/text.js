// tva
// Texts from _locales. count() picks the One or Many form.

export const t = (key, args) => chrome.i18n.getMessage(key, args);
export const count = (key, n) => t(`${key}${n === 1 ? 'One' : 'Many'}`, [String(n)]);

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

// The time for today, otherwise the date and the time.
export function when(time) {
  const date = new Date(time);
  const today = date.toDateString() === new Date().toDateString();
  return today ? timeFormat.format(date) : `${dateFormat.format(date)}, ${timeFormat.format(date)}`;
}

export function reasonText({ key, text, args = [] }) {
  if (text) return text;
  if (key === 'failQuota') return t(key, [args[0], dateFormat.format(new Date(args[1]))]);
  return t(key, args);
}

// The address as people read it. The full one belongs in a title.
export function shortUrl(url) {
  return url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
}
