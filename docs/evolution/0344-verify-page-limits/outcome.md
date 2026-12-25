# Outcome

- `statusSection` and `fileCheckSection` in `src/verify-page.js`; `handleVerifyCapture` gives
  the page the time, whether an authority confirmed it, the HTTP status, the hash of the file
  and the key ID.
- Docs page `/what-a-record-cant-show/`, linked from the verification page, Verification, Legal
  Evidence, Screenshots in Court and the menu.
- Without JavaScript the page now has the address too, and no endless "Loading".

## Checked

- In a browser at 390 and 1280 pixels with the capture the landing page links: the file from
  production is recognized, the same file with one bit changed is not, and no request is sent
  while a file is checked. A file of 400 MB (simulated) gets the command. A 404, a record
  without a confirmed time, a failed check and a browser without JavaScript show the right text.
- The page is no wider than the window at both sizes.

## Backlog changes

`docs/backlog.md` is frozen; no change there.
