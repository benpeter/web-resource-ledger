# Decisions

- `sites_markOutOfDate` skips a page whose `lastCaptureAt` is later than
  `lastCheck.at`: the capture since the check replaced what the check left
  out. Without either time it keeps the old rule.
- The other findings of the final pass (MCP `get_page_history` without the
  HTTP status of an error answer, a gone page that keeps a site at "needs
  attention", no www hint when the bare host redirects, and the P3 list)
  are left for the next session; see the pass report.
