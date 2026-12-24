# Outcome

The docs have a page "Record a Chat Export" at `/chat-exports/`, the comparison
pages say what WRL can do with a chat, and agents can make and read file records
over MCP. This is the last part of slice 1.

## What was built

- `site/content/chat-exports.md`, linked from the menu, `verification.md`,
  `legal-evidence.md`, `limits.md`, `mcp.md`, `authentication.md` and the docs
  `llms.txt`.
- Comparison: the WRL cell of "Collaboration Tools" is "Your export files, hash
  only". PageFreezer no longer has Workplace.
- `src/mcp.js`: `create_file_record` and `get_file_record`, and one rate limit
  check for the capture tools.
- `test/chat-exports-sync.test.js`: the wording of the page, a heading for each
  app, and the phrases that no public text may have.

## Checks

- 14 new tests for the tools, in `test/records.test.js`. The log test also makes
  and reads records over MCP: no note, hash, file name or app in any log line.
- The shell commands of the page were taken from the file and run against a local
  Worker with the real DigiCert service. The verifier passes the ZIP, and passes
  the signature files with `--without-files`.
- The commands that `create_file_record` prints were run the same way, with two
  files. The verifier passes that ZIP too.
- All vendor links were opened in a browser. WhatsApp, Discord and Meta answer
  scripts with 400 or 403.
- Page and comparison table looked at, at 390 and 1280 pixels.
- Full unit suite: 2836 tests, the 19 failures that main has here without DNS,
  and no new one.

## Surprises

- The browser test of phase 0297 didn't notice an image request to an outside
  host. The page's security policy blocks it before it is sent. The test does
  notice an image request to WRL or to Stripe, the only hosts the policy allows.
- `wrangler dev` tells the Worker that its host is `api.webresourceledger.com`,
  so the commands that the tool prints locally point to production.

## Not tested

- The published `npx @w-r-l/verify@latest`. The checks used the code of phase
  0295 from this repository. 0.7.0 has to be on npm before the page goes live.

## Backlog changes

None in `docs/backlog.md`, which is frozen. For the private tracker, from spec
section 5: 90 days after the page is live, count the accounts with file records
in D1, without the owner's. Under 10 accounts and under 3 people asking for more:
leave it as it is. 10 or more: build the email check with DKIM or the check page
in the browser. 3 or more people asking WRL to store or fetch messages, or one
with a budget: talk to a lawyer first.
