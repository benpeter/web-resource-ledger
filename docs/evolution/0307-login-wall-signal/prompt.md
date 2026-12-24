# Prompt

Second of four phases that fix findings of the capture quality audit of 24
December 2026 (private backlog item 16). Many social networks show a visitor
without an account a login instead of the page. WRL signed such captures as
complete and said nothing.

1. A `loginWall` signal in `render`, next to the paywall signals: a visible
   password field, or a visible modal dialog that offers to log in. In many
   languages, like the consent words. Few false positives matter more than
   catching all of them: a login field in the header of a page that also has the
   wanted content is no wall. Decide the rule against the audit's captures and
   list hits and misses.
2. `overlayCoverage` was 0 on Facebook, Threads and algemeiner.com although a
   dialog covered them. Find out why and fix it.
3. A pay-or-consent wall that still covers the window after declining is not
   consent `success` (corriere.it).
4. Show it where the overlay note is shown: dashboard, verification page, MCP
   `get_capture`, REST, the signed record. Say what the visitor sees, no
   judgement.

WRL doesn't press "Close" or "Skip" on login dialogs. The record shows what a
visitor sees first, and WRL says so.
