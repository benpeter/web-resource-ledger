# Decisions

- **The missing address needed no work here.** Phase 0332, which is in the queue before this
  one, sends the address with the status of a failed capture to its owner. Without a key the
  status still leaves it out: a capture that isn't complete has no public record.
- **The cause of "Capture could not be completed" was one capital letter.** On the last attempt
  Playwright wrote "Page crashed". WRL looked for "page crashed", so a crash it has words for got
  the words for an unknown error. The logs on staging have both captures of the archivist.
- **The size of the page is added to the reason when it is over 50 MB**, whatever the reason. The
  page of the archivist announced 272 MB of files. In the six attempts I found in the log, the tab
  crashed five times and stopped answering once. WRL doesn't say that the size is the cause, because it only knows
  the size. A file that is too large already has its own message.
- **One message for a browser that ended**, where there were four: session closed, session
  expired, internal error, connection refused. For a customer they are the same event. The log
  still has the error of the browser.
- **"The site closed the connection before it sent the page"** for four network errors. In the
  log of staging, a reset connection was the second most common error behind "Could not navigate to the target URL". The most
  common one, a site without https, has its own message since phase 0306.
- **A fault at WRL says so.** When storing or signing failed four times, the capture ended with
  "failed 4 times without a recorded reason". The reason is recorded now, and it says that the
  site isn't at fault.
- **MCP says what to do next**, like the dashboard since 0332. Both ask the same function whether
  another attempt can help (`src/failed-capture.js`).
- **`isRefusal` stays as it is.** A crawl slows down when a site refuses. A closed connection
  often is a refusal too, but that would change how crawls run and needs its own look.

## Left alone

The page of the archivist still can't be captured. It starts 85 images at once, and the limit of
50 MB only stops requests that start later. Ending those that are already running might save such
a page. That changes how every large page is captured, so it needs a run on staging.
