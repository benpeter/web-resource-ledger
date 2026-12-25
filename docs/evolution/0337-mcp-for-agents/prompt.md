# Prompt

An engineer who builds an agent on WRL tested the MCP server on 2026-12-25. Make it easier
for a model to use (findings 5, 6, 8, 10, 11, 12 and 14 of that report):

- Every tool has a `title` and the right hints. `structuredContent` with an `outputSchema`
  for `capture_url`, `batch_capture`, `get_capture`, `verify_capture` and `list_captures`.
  The texts stay.
- `wait_seconds` on `capture_url` and `get_capture`, 0 to 60 or what the runtime allows.
  Unknown arguments are refused, as `create_file_record` does.
- A batch larger than the limit per minute can never succeed, and the error says "try again".
  Best: accept up to 20 and let the queue work them off at the account's pace, if that is a
  small change. Else say what to do. REST and MCP.
- `verify_capture` tells pending, failed (with the reason) and unknown apart. `diff_captures`
  starts with whether the page's text changed. Look at `changed` in the `capture.complete`
  webhook too: change its meaning only if the docs already say otherwise, else add a field.
- Texts that say nothing to a model go, and so does the schema minimum -9007199254740991 of
  `max_pages`.
- `openapi.yaml` is served at docs.webresourceledger.com/openapi.yaml and linked from the API
  reference and llms.txt. The `curl` example with `artifacts/screenshot.png` answers 404.
