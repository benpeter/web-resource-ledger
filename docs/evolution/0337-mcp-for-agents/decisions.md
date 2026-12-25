# Decisions

- **`wait_seconds` goes to 50, not 60.** The official MCP clients give up on a call after 60
  seconds. A wait of 60 would end in an error on their side while the capture went on.
- **The wait asks the database every few seconds.** A capture runs in a queue consumer, which
  can't call back into the request that waits.
- **A batch above the limit is accepted and spread over the next minutes.** The brief asked for
  this if the change was small. The counter in KV is one number per minute, so a batch now takes
  what is left of this minute and books the rest in the minutes after it. The queue message gets
  the matching delay. A batch is refused only when nothing is left of this minute.
- **The refusal names the first minute with room.** After a batch of 20 the next minute is taken
  too, so `Retry-After` can be more than 60.
- **All 29 tools refuse arguments they don't know.** `create_file_record` already did. An agent
  that sent `format: "markdown"` got a normal answer and believed the option worked.
- **Structured answers for five tools.** They are the ones an agent reads fields from. The text
  answers stay as they were, and the names are those of the REST API.
- **`changed` in `capture.complete` keeps its meaning.** The docs already say it covers the HTML,
  the screenshot and the headers, and `summary.textChanged` and the event `capture.changed`
  already say what the tester missed. No new field; the docs now say when to use which.
- **"Overall changed" is gone from `diff_captures`.** It was YES for two captures that differed
  only in the `date` header. The first line is about the page's text now.
- **Four sets of hints.** Tools read, add, capture or replace; `src/mcp.js` names the sets. The
  hint for the open web is set on every tool that makes WRL fetch a page.
