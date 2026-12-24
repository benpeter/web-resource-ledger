# Decisions

- **The extension is sent only when it is a known file type.** The spec sends
  what follows the last dot. A chat saved as `chat with anna.schmidt` would then
  send "schmidt", and WRL would sign it. So the view has a list of about 40
  types, and any other file goes in as `original/file-1` without an extension.
- **A record that was not downloaded outlives the view.** `beforeunload` asks
  before the page is left, but a click on "Captures" doesn't leave the page. The
  ZIP stays in memory, and "Chat exports" shows it again. It is dropped when
  someone else signs in on the same page.
- **"New record" appears after the download.** It drops the ZIP, and the only
  other way back to the files' signature is "Signature files" plus a ZIP
  program.
- **Leaving is asked about from the first click, not from the answer on.** The
  record can exist at WRL while the page still waits for it.
- **No answer from WRL is an error of its own.** After 60 seconds, or when the
  connection drops, the record may have been made and counted. The text sends
  the user to "Your records" before they try again, and the list is read again.
- **The missing qualified timestamp is said on the page.** A record is made
  without it when that service fails, so "Record created" alone would be wrong
  for someone who chose "Always".
- **The signature files get their own file name**
  (`wrl-record-<id>-signature-files.zip`). The API calls them
  `wrl-record-<id>.zip`, the name of the full record.
- **The ZIP writer is 40 lines here instead of a library.** fflate would need
  the file's bytes in memory and the browser bundle has no library so far. The
  test reads the output with fflate and with WRL's own check.
- **Errors show the API's text as it is**, also for a quota. The capture form
  has its own words for a quota, which speak of capturing.
- **`apiFetch` no longer says "Please wait 60 seconds" for a used-up quota.** The
  API's `Retry-After` is a date then, and the code read it as a number. Captures
  had the same banner. Every view that can get this answer has its own text.
