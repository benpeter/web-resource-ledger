# Decisions

- The text is the same one change detection hashes (`pageText`: no comments,
  scripts or styles, whitespace collapsed), so "text changed" and the text diff
  agree.
- Words and whitespace runs are diffed as tokens. A character diff split "29"
  into "2" plus an inserted "9"; word tokens show "29" removed and "39" added.
- `include=text` is opt-in on the API (the default stays html, screenshot,
  headers) because it fetches both HTML files. The dashboard and MCP always ask
  for it.
- Long unchanged runs become `skip` segments (120 characters of context kept);
  page texts over 500 KB are not diffed, output stops at 100 KB.
- MCP `diff_captures` gained no parameter: the text lines are added to its
  answer, at most 40 pieces.
