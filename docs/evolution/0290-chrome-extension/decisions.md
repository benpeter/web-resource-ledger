# Decisions

## Use cases

1. **A sitting of 20 to 100 tabs (OSINT).** Someone has researched one subject
   and has the window full of tabs. They want all of them on record before
   anything is deleted, and afterwards one list of addresses and verification
   links for the report. Two hours later there are 15 more tabs, and only those
   should be captured.
2. **One page, now (lawyer).** A page that may change tonight. They want to
   press one button, see that it worked, and paste the verification link into a
   file note. Some want a qualified timestamp for it.
3. **Capturing while reading on.** A link or page that looks relevant, captured
   with a right-click or a shortcut, without leaving the page. The results are
   looked at later.
4. **First time.** Installed five minutes ago, no account, doesn't know what an
   API key is.
5. **A page WRL can't or shouldn't capture.** A mailbox, an intranet page, a
   private share link, a PDF from the disk. The person has to know before
   anything is sent, because WRL's captures can be opened by anyone who has the
   link.
6. **It didn't work.** The site blocked WRL, the free captures are used up, the
   key was revoked. The person needs the reason and what to do next.

## Flow

1. **Install** opens the extension's settings page: what a capture is, that WRL
   opens pages on its own servers without the person's logins, and one button,
   "Sign in to WRL".
2. **Sign in** opens the normal WRL sign-in (GitHub or a link by email) in a new
   tab. When the person is signed in, the extension creates its own API key and
   shows "Connected as ...". Nobody sees or copies a key.
3. **Capture**: toolbar button and "Capture this page", right-click on the page
   or a link, or Alt+Shift+W. An address WRL can't reach is refused with the
   reason, one that looks private asks first, everything else starts at once.
4. **Many tabs**: "Capture tabs..." opens a page with the window's tabs, ticked
   (or only the selected ones, if several are). It leaves out what can't be
   captured, what was captured in the last day and what looks private, and says
   how many pages it will capture, how long sending takes and how many free
   captures are left. "Capture 23 pages" starts; the page can be closed.
5. **Result**: the badge counts what is still running, then shows a check mark
   or an exclamation mark. The popup lists recent captures with "Open", "Copy
   link" and "Dashboard", or the reason and "Try again". The tabs page adds
   "Copy all links".

## Sign-in without a pasted key, and no server change

`POST /v1/account/keys` creates a key for whoever has a WRL session cookie and
sends an `X-WRL-CSRF` header. An extension with host permission for
`https://api.webresourceledger.com/*` may send that cookie. A throwaway
extension in Chromium 1255 (Playwright 1.65.1) against a local HTTPS server
confirmed it for `__Host-wrl_session` (`SameSite=Lax`, `HttpOnly`), from the
service worker and from a page, also with third-party cookies blocked.

So the extension asks `GET /auth/session` who is signed in, and creates a key
named "Chrome extension 2026-12-24" with the `capture` scope. Every other
request sends that key and no cookie (`credentials: 'omit'`): `verifyAuth` in
`src/index.js` prefers a session cookie over a key, so with both the captures
could go to another account than the one shown.

- **Why not use the session for captures too:** sessions end after 7 days, a
  key lasts until it is revoked, and it can be revoked on its own.
- **Why not `chrome.identity`:** it needs a redirect to `chromiumapp.org`, so a
  server change.
- **Pasting a key still works**, behind "Use an API key instead", for people who
  already have one and for accounts at the limit of 5 keys. The key is checked
  with an empty batch request, which answers 400 for a usable key, 403 for a
  read-only one and 401 for a wrong one, and starts nothing.
- **Disconnect** revokes the key if the person is still signed in to WRL, and
  otherwise says that the key is still valid and where to revoke it.
- **The terms of service** are accepted on the WRL page. The account routes
  answer 403 until then, and the extension waits.

A walk through the real Worker (`wrangler dev` with an empty local D1) showed
what the stub had hidden:

- `/auth/*` and `/v1/account/*` share 10 requests a minute per IP address with
  the sign-in itself. The settings page therefore doesn't poll: it looks when a
  WRL page has loaded and when the person comes back to it. After a 429 it tries
  again a minute later.
- WRL answers 409 when the key to revoke is the only one of the account. The
  extension deletes its copy and says so.
- The WRL dashboard is usually open in the window after signing in, so the tabs
  list leaves it out.

## Permissions

| Permission | Why | Chrome's warning |
|---|---|---|
| `activeTab` | Address of the current page after a click, right-click or shortcut | none |
| `contextMenus` | The right-click entries | none |
| `storage` | Key, settings and recent captures on this computer | none |
| `alarms` | Sends the next pages when the rate limit allows it, checks results | none |
| host `https://api.webresourceledger.com/*` | The WRL API; its cookies at sign-in | "Read and change your data on api.webresourceledger.com" |
| `tabs`, optional | Addresses of the other tabs, asked for when "Capture tabs..." is used the first time | "Read your browsing history" |

- No `notifications`: the badge says it. No `scripting`, no content scripts, no
  `<all_urls>`: the extension never looks into a page.
- `highlighted` tabs can be counted without `tabs`, so the popup shows the
  number before asking for anything.
- The settings page can hand `tabs` back.
- The content security policy allows connections to the WRL API only
  (`connect-src`), so "the key goes nowhere else" is enforced by the browser.
- `minimum_chrome_version` 127: `action.openPopup()` for all extensions.

## Queue

- Pages wait in `chrome.storage.local` and the service worker sends them with
  `POST /v1/captures/batch`, one page or many, so there is one code path.
- WRL counts a batch as a whole against a fixed clock minute (10 pages by
  default) and refuses all of it if it doesn't fit. The queue sends 10, reads
  `X-RateLimit-*`, and waits for `X-RateLimit-Reset`. Same for the quota: with 5
  free captures left it sends 5 and says why the others were not sent.
- `setTimeout` for waits up to 25 seconds, a `chrome.alarms` alarm as well
  (30 seconds is the shortest), so a stopped service worker or a restarted
  Chrome continues.
- A request that times out or is cut off by Chrome closing is not repeated on
  its own, because WRL may have accepted it. The item says so and offers "Try
  again". A request that never left (no connection) is repeated.
- Results come from `GET /v1/captures/{id}/status` every 10 seconds, later 30.
- 200 captures are kept in the list on this computer.

## Addresses that look private

Refused before sending: anything but http and https, `localhost`, names without
a dot, `.local`, `.internal` and similar, private and reserved IP ranges (the
list of `src/url-validation.js`, checked against it in a test), addresses with a
user name or password, double-encoded characters or more than 2,048 characters,
which the API refuses as well.

Asked first: parameters named like a token or key (`token`, `sid`, `sig`,
`rlkey` and so on) in the query or after `#`, values that are JSON Web Tokens,
`;jsessionid=`, and links with a long random part under a path such as
`/reset/` or `/invite/`. In the tabs list such a page starts unticked. Unknown
long parameters are not flagged: most are tracking ids, and a warning on every
second page would be clicked away.

"Tick all" leaves these out. Each one is ticked by itself.

## The ZIP

The docs build runs `zipExtension()` and puts the ZIP on the docs site, so the
page links to a file that is always the current version, and git holds no
binary. `npm run build` in `packages/extension` writes the same file for the
store. Files are sorted and dated 2026-01-01, so the bytes depend only on the
content. Node 22 and 24 gave the same SHA-256.

The unit tests run in the `test-docs` CI job, which runs on every change and has
the root packages already (under a second). The end-to-end tests need the full
Chromium and about 80 seconds, so they are run by hand.

## Smaller ones

- **The qualified timestamp is one setting** with three values: the account's
  setting, always, never. It is sent with each capture. A choice per page in the
  popup would need the same three values there for something most people set
  once. The popup says when it is on.
- **Incognito** is left at Chrome's default: off until the person allows it.
  Captures made there also show in the extension's list, which the docs say.
  The tabs page can't open there, so the popup doesn't offer it.
- **No first-run tour.** The settings page before signing in is the first run.
- **Icons**: the favicon on a white rounded tile. The mark is dark blue on
  transparent and disappears on a dark toolbar.
- **English only**, through `_locales`, so a translation is one file.
