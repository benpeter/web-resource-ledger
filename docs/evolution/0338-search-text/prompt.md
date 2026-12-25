# Prompt

- Search for words on saved pages: address, title and text of an account's captures, in the API (`GET /v1/captures?q=`), in MCP list_captures, and in the dashboard's search box. Builder A is building the box and filters in the worktree WRL-cases-435536, branch feat/find-captures; if it is ready, build on it. Inside a case: the same search limited to the case, notes included.
- D1 has SQLite FTS5: check in Cloudflare's docs, in the local D1 and on staging's version how far that goes (staging: only read, the coordinator applies migrations). Tenant in every query; quarantined and deleted captures aren't found; a deleted account or capture leaves the index. Text per capture has a limit (say which). Work out what 100,000 captures cost in D1 storage and write it down.
- Older captures: a slow, limited backfill in the existing cron, or only new ones with a sentence that says so. Decide by effort.
- A result shows the words around the match.
