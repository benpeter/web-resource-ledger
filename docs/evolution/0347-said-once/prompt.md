# Prompt

From the brief for builder J, persona tests, PR 3 (2026-12-25):

- Opening a running capture: the seconds are outside the live region; "Capturing"
  and "Capture complete" or "Capture failed" are announced once.
- HTML comparison: "added:" and "removed:" as hidden words, as in the text
  comparison.
- Focus goes somewhere sensible after Revoke key, Add to a case, Capture all, Make
  report, Create schedule, Delete schedule ("Save note" shows how it is done here).
- Schedule form: cost and next runs are written only when the text differs.
- The browser title and the h1 of a capture page name the page (its title if
  stored, else the address), not the ID. "Revoke primary" for the key called
  primary. "note:" where the public page says "skip:" for a login form or a similar
  fact; look at what "skip" is used for before you change it.
- "New case" on a capture takes that capture along and says so.
- Emails: one h1, an h2 per page in lists of changes, links named with the address.
- A wrong or unknown verification link opened in a browser gives a small HTML page
  and not raw JSON (JSON for API clients stays).

Findings: persona "accessibility" 5, 7, 8, 11, 12, 13 and 14.
