# Decisions

- **`siteNote` is its own field.** The 202 answer already has a `note`, which
  points to `GET /v1/captures`. Clients may show or test that text, so the new one
  gets its own name and is only there when WRL has something to say.
- **One function, also in the dashboard.** `src/site-note.js` is used by the API
  and MCP, and its source text is put into the dashboard page. The rule exists
  once. The price is that the function may use nothing from outside itself, which
  its comment says. Checked in the bundle `wrangler deploy --dry-run` writes.
- **The list has two entries.** For X it covers `x.com` and `twitter.com` with
  `www.`, `mobile.` and `m.`. The brief said all subdomains except the embed host.
  `publish.x.com` answers too, and `help.x.com`, `business.x.com` and
  `about.x.com` refuse for another reason: they answer 403 to curl with and
  without the header that x.com refuses. No capture measured them, so they are
  left out. For Telegram the note names the address that shows the post. Private
  channels (`t.me/c/...`), invitations and embeds get no note.
- **Batches get no note.** `POST /v1/captures/batch` and MCP `batch_capture` say
  per item whether it was accepted. The failure reason says the same one minute
  later, so a second text per item waits until someone misses it.
- **`httpStatus` is always there, not only from 400 on.** `GET /v1/captures/{id}`
  and the site endpoints give it that way, and a client that reads the list can
  tell "answered 200" from "not on record".
- **The status is named only when it belongs to the error page.** A 404 page whose
  script goes on to a server that doesn't answer also ends at Chrome's error page.
  The network error of the last navigation tells the two apart.
- **429 and 5xx with an empty page are tried again**, any other status is not. The
  audit's other question, whether 429 deserves a longer wait, stays in the tracker.
- **A site without https is recognised by three facts**: the network error is
  `ERR_BLOCKED_BY_CLIENT`, the address starts with `http://`, and WRL had not
  begun to block requests itself, which gives the same error.
- **Cloudflare's block page needs its title and its error details.** Its other
  error pages (522, 1020) have the same markup with another title. They say
  something about the site and are captured, like a 404.
- **WRL doesn't wait on a block page.** The eight seconds are for a challenge that
  may finish by itself.
- **The user agent keeps Windows as its platform.** The browser library sets the
  platform in the client hints from the user agent, so both say Windows. The
  machines run Linux, but naming that is another change with its own effect on
  sites, and nothing in the audit asked for it.
