# Prompt

The capture quality audit of 24 December 2026 (private backlog item 16) found
captures that failed without a usable reason, and block pages that were signed as
if they were the page. This phase is the first of four that fix its findings.

1. A site that answers HTTP 400 or higher with an empty page ends at Chrome's own
   error page. Name the status: "The site refused WRL's browser (HTTP 403)." No
   retry for 401, 403 and 451. Applies to every host.
2. A short list of hosts with a known outcome, in one module, used by the
   dashboard form, the answer of `POST /v1/captures` and MCP `capture_url`: X
   refuses WRL's browser, and `t.me/<name>/<number>` shows only a card. The list
   informs, it doesn't block. Keep it to what the audit measured.
3. Cloudflare's "Sorry, you have been blocked" page fails like its bot check.
   404 and 410 pages stay signed.
4. The HTTP status in `GET /v1/captures/{id}/status` and in the capture lists.
5. Sites without https: recognise the error, stop after one attempt, say why.
6. The user agent names the browser's own version, read at run time.
7. Landing page and docs say which social networks work and which don't.
