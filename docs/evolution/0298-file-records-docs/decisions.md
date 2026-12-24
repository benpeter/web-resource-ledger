# Decisions

- **The tools are registered with `registerTool` and strict objects.** The other
  tools use `server.tool`, which drops a field it doesn't know. A file name sent
  by mistake would then be ignored without a word, and the REST API refuses it.
  `test/mcp-sync.test.js` now finds both kinds of registration.
- **One rate limit check for the capture tools.** `capture_url` and
  `batch_capture` each had their own copy. A record shares their limit, so the
  copies became `mcpCaptureRateLimit`, in a commit of its own.
- **`create_file_record` returns the commands as text**, one `cp` line per file.
  The spec asked for "how to build the ZIP". An agent with a shell can run them,
  and a person can paste them.
- **"File record not found." doesn't repeat the ID**, unlike the capture tools.
  An agent can pass anything as an ID, also a file name.
- **The page only has what the vendors' pages say**, read on 2026-12-24. Left
  out because no page said it: threads in a Slack export, edits and reactions in
  Zoom, Google and WhatsApp exports, and SMS on an iPhone. Spec section 2.11 has
  "Threads: Yes" for Slack; the export page doesn't say it for JSON files.
- **Teams has two parts.** The spec knows only Purview. Microsoft also has a page
  on exporting chats from Teams for personal use, which is what a person with a
  private dispute has.
- **A warning about programs that use your Discord login.** Discord's package has
  only one side of a chat, so people will look for such programs. Discord can
  close the account for it.
- **The app names are the headings.** The dashboard links to `#microsoft-teams`
  and so on. A test compares the headings with the dashboard's list.
- **The "Never write" list is a test**, over the docs, the landing pages, the
  dashboard, the API description and the MCP server.
- **PageFreezer: Workplace is out, Teams and Slack stay.** Its
  [Workplace page](https://www.pagefreezer.com/pagefreezer-for-workplace-from-meta/)
  says that Meta deleted all data on May 31, 2026. Its menu no longer lists Teams
  and Slack, but its
  [Teams guide](https://www.pagefreezer.com/the-complete-microsoft-teams-field-guide-for-legal-compliance-teams/)
  (updated in May 2026) offers the product, and so does its
  [Slack Marketplace page](https://slack.com/marketplace/A01M7MVFVPV-pagefreezer).
- **The sentence "A file record settles that one question" went out again.** It
  was in the first draft of the page. A record says nothing about edits made
  before it.
