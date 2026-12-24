# Prompt

The capture quality audit (2026-12-24, private backlog item 16) found pages that
failed with "The browser showed an error page instead of the site" although the
site works in every browser. The log said `cross_domain_blocked`: the page's own
script sends the visitor to another host name, and WRL blocks that move.

- Find out which pages are affected and why.
- A server's redirect (301, 302) to another host is followed today, without any
  check of where it ends (private backlog item 111). Decide once for both: follow,
  and check the address like a URL to capture.
- `render.finalUrl` (phase 0291) names the address the page ended at.
- Phase 0291 also found that a page which moves some seconds after loading is
  signed as Chromium's error page, marked complete. That must not happen.
