# Prompt

Record where a redirect ended (2026-12-24, PR 4 of the schedules and crawls
spec, section 3.3 "The final address is missing today").

- A relative link `post-1` on `/blog` means something else than on `/blog/`, and
  WRL does not record where a redirect ended. The crawler (next PR) needs the
  final address of a page to resolve its links and to stay in scope.
- `render.finalUrl` on a capture, from `page.url()`, only when it differs from
  the requested URL. Signed into the bundle as `captureQuality.finalUrl`.
- On the verification page a row "Final address". In `openapi.yaml` and in MCP
  `get_capture`.
- It must be right both when a site redirects to another host (the browser
  follows it) and when a page's script tries to go there (WRL blocks it).
- `@w-r-l/verify` accepts a bundle with the new field.
- Tests first, with an integration test in real Chromium. The change is in the
  capture path, so the coordinator runs the test battery on staging.
