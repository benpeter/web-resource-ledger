# Outcome

- The page of a failed capture has the address (since 0332) and **What happened** with the whole
  reason. It was cut at 200 characters.
- New words for a crash, a closed connection, a browser that ended, a capture that took more than
  10 minutes, a fault at WRL and an unknown error. The size of the page is there when it is over
  50 MB. API, MCP, webhooks and emails have the same text.
- MCP `get_capture` on a failed capture says whether to try again and how to sign a file the user
  saved.
- The table on the limits page has every message.

## Surprises

- The address was already back, so most of this phase is about words.
- Two texts were wrong, not only vague: a page whose HTML couldn't be read "did not finish
  loading", and a tab that crashed was an unknown error.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private backlog: end the requests that are
already running once a page is over 50 MB, with a run on staging; and look at whether a closed
connection should slow down a crawl like a refusal.
