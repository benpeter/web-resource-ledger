# Decisions

- **Two kinds, `dialog` and `form`.** They are different facts for the reader: with
  a dialog the page is still behind it, with a form there is no page.
- **A dialog counts when** it is open (`aria-modal="true"` or `dialog[open]`), covers
  a tenth of the window or more, and has a password field or a button or link that
  offers to log in. A dialog that also has a button to accept,
  decline or pay is a cookie or pay wall with a login link for subscribers, so it
  doesn't count.
- **A form counts when** a password field is visible outside a header, a navigation
  and a dialog, and the page shows 1,500 characters of text or fewer. The brief's
  first rule, any visible password field, was wrong for forums: mobileread.com,
  phpfreaks.com and wikidot.com have the field next to their content. The text of
  dialogs isn't counted, because the cookie dialog of facebook.com/login alone has
  1,800 characters.
- **`none` is recorded.** A capture that was checked can be told from one made
  before this phase.
- **`consent.result` has a fifth value, `paywall`.** `failed` would be wrong, because
  the banner was declined. It is set only when the paywall element itself covers half
  of the window. A newsletter popup over a page with a small paywall box stays
  `success`. After an acceptance the result stays `accepted`, which says more.
- **The label words are in `src/login-wall.js`**, not in `src/consent-wall.js`. They
  choose a note, not a click, so a mistake in one list can't change the other.

## Hits and misses

The rule ran over the saved HTML of the audit's 55 page captures, and over 99 live
pages in Chrome (login pages, forums and communities, ordinary pages).

| Audit capture | Result | Right |
|---|---|---|
| social-facebook-page, social-linkedin-company, social-threads, market-booking | `dialog` | yes |
| social-instagram-profile | `form` | yes |
| social-reddit-old, a login page whose saved HTML shows no password field | `none` | no |
| social-tiktok-profile and social-tiktok-video, a login box in the page and below the first screen | `none` | arguable |
| the other 47 | `none` | yes |

Among the live pages no page with its content was marked, except those whose login
dialog was open. Missed were:

- login pages that ask for the email address first and show no password field:
  GitLab, Dropbox, Strava, VK, Trello, Evernote
- login pages with much other text: Stack Overflow (2,351 characters) and
  wordpress.org (2,524)
- Threads and Booking on one visit, where only the cookie dialog showed

The first group would need words in the page's text as the signal, and an ordinary
page with a "Log in" link looks the same. A missing note is what the reader had
before; a wrong one makes the record doubtful.
