// tva
// Sites whose captures end the same way every time, as the capture quality
// audit of December 2026 measured it (phase 0306). The note is shown before
// or with a capture request and stops nothing: the capture still runs.

/**
 * What to know before capturing an address, or null.
 *
 * The dashboard has this function's source in its page (ui-submit.js), so it
 * uses nothing from outside and has no functions of its own.
 *
 * @param {string} url
 * @returns {string|null}
 */
export function siteNote(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch (err) {
    return null; // still being typed
  }
  // A name may end in a dot (x.com.) and means the same host
  const host = parsed.hostname.replace(/\.$/, '');
  // X answers HTTP 403 to every request that has the Signature-Agent header,
  // which Cloudflare's browser always sends. The embed host answers.
  if (/^((www|mobile|m)\.)?(x|twitter)\.com$/.test(host)) {
    return "X refuses WRL's browser, so this capture will probably fail. Failed captures are not counted or billed.";
  }
  // t.me/name/1 is the card that opens the app; t.me/s/name/1 is the post
  const post = host === 't.me' && !parsed.searchParams.has('embed') && parsed.pathname.match(/^\/([a-zA-Z]\w{3,})\/(\d+)\/?$/);
  if (post) {
    return 'Telegram shows only a card of the channel at this address, not the post. If the channel is public, https://t.me/s/' + post[1] + '/' + post[2] + ' shows the post.';
  }
  return null;
}
