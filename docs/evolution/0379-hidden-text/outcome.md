# Outcome

Built 2026-12-26 on `feat/hidden-text`, based on `main`. Tests first, then the feature.
Migration 0048 adds `change_watches.ignore_hidden`, default 0.

- A capture notes what the page hides, in a file next to it that is not signed.
- When only hidden text changed, the change email says so in the subject, the preview and
  the text. The daily and the weekly email, the list of changes, MCP
  `list_site_changes` and the webhook event (`hiddenOnly`) say it too.
- When both changed, the places a visitor sees come first, and the hidden ones are marked.
- "Count text that the page hides until a click" is on by default, for a schedule, a site
  and a page. In the API it is `ignoreHidden`, in MCP `ignore_hidden`.

Two captures of seven pricing pages agree about every word, see
[decisions.md](decisions.md#do-two-captures-agree). The note took 1 to 5 ms.

## Surprises

- mailchimp.com sent another menu within a minute. That is the case this phase is for: six
  places differ, all hidden.
- A visible text that goes, with a hidden copy next to it, was first called a hidden
  change. The word comparison can't tell the copies apart. The word next to the change can.
- `test/change-notifications.test.js` fails on `main` since 2026-12-26: a schedule that is
  created now is later than the captures of the test. The fix is in a commit of its own.

## Not done

- The note says nothing about shadow DOM, because the stored HTML has none.
- The page history doesn't say which versions differ in hidden text only. The list of
  changes does.

## Not checked

- Captures on Cloudflare's browser. Production uses another Chromium than this Mac.
- An email in a real inbox.

## Backlog changes

benpeter/wrl-backlog#145 is done with this phase.
