# Decisions

- The minute cron hashes up to 20 complete captures without a text hash per
  tick, oldest first, from the stored HTML (or the file bytes for a fetch
  capture), with the function new captures use.
- text_changed is set against the latest earlier complete capture of the same
  page that has a hash, and only where it is still NULL. A capture whose
  artifact is gone is skipped, and the next one compares with the one before
  the gap.
- A KV cursor (`backfill:text-hash`, created_at|id) moves past captures that
  cannot be hashed, so each is tried once and the query stays small.
- `at.sameText` is null when either capture has no hash; the dashboard says
  "WRL has not compared the text" and links the comparison, MCP says so too.
- The date answer links the verification pages of both captures (UX review
  finding 9), for the person without an account.
- Production: 348 complete captures without a hash, 17 URLs with two or more;
  at 20 a minute the backfill finishes within about 20 minutes of deploy.
