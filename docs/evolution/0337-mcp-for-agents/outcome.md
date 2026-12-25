# Outcome

The MCP tools say what they do and what they did, and the API accepts a full batch.

- `src/mcp.js`: `registerTool` for all 29 tools with title, hints and strict input;
  `wait_seconds`; structured answers for five tools; `verify_capture` and `diff_captures` answer
  the question first.
- `src/kv.js`, `src/capture-rate-limit.js`, `src/index.js`: a batch goes on in the next minutes.
- `site/`: `openapi.yaml` is published with the docs, and the retention page has the right
  address of the screenshot.

## Tests

`test/mcp-agents.test.js` calls the tools over HTTP like a client. `test/batch-capture.test.js`
has the batch of 20 with the delays of its queue messages. `test/docs-links-sync.test.js` checks
that each artifact address in the docs is a route.

## Not done

- No run with a real MCP client against staging, because the branch isn't deployed.
- The batch form in the dashboard still sends 10 URLs a minute. It works as before.

## Surprises

- `max_pages` without limits showed a minimum of -9007199254740991 in `tools/list`. Zod writes
  the range of a safe integer when a schema names none.

## Backlog changes

`docs/backlog.md` is frozen; no change there.
