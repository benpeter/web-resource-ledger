// tva
// Sites whose captures end the same way every time, as the capture quality
// audit of December 2026 measured it (phases 0306 and 0325). The table in
// site/content/limits.md says the same. The note is shown before or with a
// capture request and stops nothing: the capture still runs.

/**
 * What is known about an address, or null.
 *
 * The dashboard has this function's source in its page (ui-submit.js), so it
 * uses nothing from outside and has no functions of its own.
 *
 * @param {string} url
 * @returns {{ note: string, about: string, hint?: string, instead?: string } | null}
 *   note is the whole text. It is about, and with another address that shows
 *   what the user means also hint and instead.
 */
export function knownSite(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch (err) {
    return null; // still being typed
  }
  // A name may end in a dot (x.com.) and means the same host
  const host = parsed.hostname.replace(/\.$/, '');
  let about = null;
  let hint;
  let instead;

  const post = host === 't.me' && !parsed.searchParams.has('embed') && parsed.pathname.match(/^\/(s\/)?([a-zA-Z]\w{3,})\/(\d+)\/?$/);
  if (post) {
    // t.me/name/1 is the card that opens the app, t.me/s/name/1 the channel around the post
    about = post[1]
      ? 'Telegram shows many posts at this address, and the screenshot can end before the one you mean.'
      : 'Telegram shows only a card of the channel at this address, not the post.';
    hint = post[1] ? 'This address shows only that post:' : 'If the channel is public, this address shows the post:';
    instead = 'https://t.me/' + post[2] + '/' + post[3] + '?embed=1&mode=tme';
  } else if (host === 'old.reddit.com') {
    about = 'Reddit shows WRL a login page at old.reddit.com.';
    hint = 'This address shows the posts:';
    instead = 'https://www.reddit.com' + parsed.pathname + parsed.search;
  } else {
    // X answers HTTP 403 to every request that has the Signature-Agent header,
    // which Cloudflare's browser always sends. The embed host answers.
    const sites = [
      [/^((www|mobile|m)\.)?(x|twitter)\.com$/, "X refuses WRL's browser, so this capture will probably fail. Failed captures are not counted or billed."],
      [/^(www\.)?instagram\.com$/, 'Instagram shows WRL its login page, not the profile or post. The capture still counts.'],
      [/^((www|m|web|mbasic)\.)?(facebook|fb)\.com$/, 'Facebook shows WRL a login dialog and no posts. The capture still counts.'],
      [/^((www|m|vm)\.)?tiktok\.com$/, 'TikTok shows WRL a login dialog over a video, and a profile without its videos. The capture still counts.'],
      [/^((www|m)\.)?youtube\.com$|^youtu\.be$/, 'YouTube shows WRL part of the page, with a sign-in notice over the rest. The capture still counts.'],
      [/^((www|m|[a-z]{2})\.)?linkedin\.com$/, 'LinkedIn shows WRL part of the page, with a sign-in dialog over the rest. The capture still counts.'],
      [/^(www\.)?threads\.(net|com)$/, 'Threads shows WRL part of the page, with a sign-in dialog over the rest. The capture still counts.'],
    ];
    for (const [name, text] of sites) {
      if (name.test(host)) about = text;
    }
  }
  if (!about) return null;
  return instead ? { note: about + ' ' + hint + ' ' + instead, about, hint, instead } : { note: about, about };
}

/** The text about an address for the API and MCP, or null. */
export function siteNote(url) {
  return knownSite(url)?.note ?? null;
}
