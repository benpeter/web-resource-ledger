# Prompt

Third of four pull requests for file records (2026-12-24), PR 4 of the spec: the
dashboard. New file `src/ui/ui-records.js`, route `#/records`, nav link "Chat
exports" after "Sites", for sessions and API keys. The spec gives the exact text
of every label, hint and error.

- Hash one file at a time in the browser with `crypto.subtle`, work out the
  CRC-32 a ZIP needs, and repaint every 8 MB.
- Build the ZIP as a `Blob` from parts, so the file is not copied in memory.
- Ask before the page is left while a record is not downloaded.
- Announce progress and result, move the focus to "Record created".

From the briefing: use the same helper and select as captures for qualified
timestamps (`src/ui/ui-qualified.js`) instead of a checkbox. "The browser must
never send file content: prove it in a real browser test by recording all
requests while a record is created."

Tests first: the ZIP opens and passes `verifyWacz`, a file name that isn't ASCII
works, the request body holds no file name, every error text, and an API key
sign-in sees the view.
