# Decisions

- **The name is "Your files".** It fits chats, screenshots, PDFs and anything else. "Files
  and chats" says the same with more words. The addresses `#/records` and `/chat-exports/`
  stay, because people have links to them. The docs page is now "Record Your Own Files".
- **The address and the time are fields of their own, and they are signed.** The note is
  private and unsigned, and stays that way. Whoever gets the ZIP needs to know which page it
  is about, so the address belongs into the part the signature covers. There it is marked
  `statedBy: account holder`, because WRL checks neither. Both are optional. The own-browser
  report wanted WRL not to learn the address at all. That is possible later, when the
  extension writes the address into a file of its own.
- **No migration.** Both are in the signed `datapackage.json`, which the row has already.
  The API reads them from there.
- **"The account holder states that they saved this page"**, not "saved this page" as the
  report has it. WRL doesn't know that they did. The last sentence says "a file with one of
  these hashes has not changed since" because a signed text can't know what file somebody
  puts next to it later.
- **`webpage` is the first choice in the form.** The people who come from a failed capture
  need it. The chat apps are in a group below it.
- **The verifier's first line.** "Unchanged since <date>" only when all files were in the ZIP
  and match. Without files it says "Signed on <date>, files not checked". The same for all
  file records, not only web pages. `verified` in the JSON output and the exit code stay.
- **The statement is shown only when the signature is good.** Otherwise anyone could write
  one. The legal report showed it always, under "covered by the signature".
- **The offer comes with every note about a site.** It has no list of sites of its own, so it
  follows the table in `src/site-note.js` when that grows.
- **In the list there is no second link.** The whole row is a link, and a link inside a link
  can't be used with a keyboard. The row says "See what you can do" and opens the page that
  has the buttons.
- **"Try again" follows what WRL knows.** WRL tries failures that can pass up to four times and
  then writes "WRL tried 4 times" into the reason. Those get the button. A refusal, a block
  page or a bad certificate doesn't.
- **The status endpoint gives the address to the owner only.** A failed capture has no public
  page, and an address can be private. Without a key the answer is as before.
- **Terms, privacy policy and data processing agreement** name the two new fields. The date of
  the terms stays, because nothing changes for a record without them and nobody has to agree
  again. The owner can decide otherwise.
- **X's embed is not mentioned**, as the prompt says.
