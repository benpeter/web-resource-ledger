# Prompt

Last of four pull requests for file records (2026-12-24). It joins PR 5 and PR 6
of the spec: a docs page "Record a Chat Export" at `/chat-exports/`, the changes
to the comparison pages, and two MCP tools.

- The page says what a record shows and doesn't show, how to export from each
  app with a link to the vendor's own instructions, how to create and check a
  record in the dashboard and from the command line, and asks readers what else
  they need.
- Comparison: the WRL cell of "Collaboration Tools" becomes the yellow "Your
  export files, hash only". Check whether PageFreezer still names Workplace,
  which Meta has closed.
- MCP: `create_file_record` and `get_file_record`. Listing and deleting stay out.
  The server can't see files on the user's machine, so the tool takes hashes and
  explains how to build the ZIP.

From the briefing: "check every vendor's export instructions on the vendor's own
help page (link them), and state only what you saw there. Never write any of the
phrases in the spec's 'Never write' list." No vendor logos, no feature card on
the landing page.
