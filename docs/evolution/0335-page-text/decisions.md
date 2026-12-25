# Decisions

- **The text is the one WRL already compares.** `pageText()` in `src/change-detection.js` makes it
  from the HTML. So the SHA-256 of the artifact is the text hash of the page history, and anyone
  can check one against the other. Its white space is collapsed, so paragraphs run together, and
  a tag inside a word or before a full stop leaves a space. Nicer text would have needed a second
  rule next to the first.
- **In the bundle it is `text` in `pages/pages.jsonl`, with `hasText` in the first line.** The WACZ
  format names the field, Browsertrix and py-wacz write it, and ReplayWeb.page loads the file for
  its search only when `hasText` is set. The file was already among the signed resources, so the
  verifiers need no change.
- **No limit on its size.** ReplayWeb.page reads the first 1 MiB of the file and searches nothing
  if the line is longer. A page with that much text still has it in the bundle and in the API.
- **The title in the bundle stays "WRL capture".** Not asked for here.
- **Older captures get their text when it is asked for, and it is not stored then.** Working it
  out takes one read of the HTML, as with the HTML artifact itself.
- **Files have no text.** The answer is 404 with the address of the file. Reading the text of a
  PDF would need a parser.
- **`offset` and `limit` only in MCP.** A program can take the whole text; a model has a limited
  context.
- **The MCP answer ends with the text, and the line before says that it is data.** The structured
  answer says it in the description of the field.
