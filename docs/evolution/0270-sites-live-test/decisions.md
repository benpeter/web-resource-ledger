# Decisions

- Refresh: `sites_shouldPoll` keeps the 15-second refresh while a check is
  queued or `states.capturing > 0`, up to 240 rounds (an hour), enough for
  a first run of about 600 pages at 10 a minute.
- The immediate first daily check stays: an owner who turns it on wants the
  site current, and Add a site depends on it. The Save message now says it
  runs within a few minutes and how many pages it may capture, and
  capture-on-publish.md says so.
- Add a site with every page captured: "Turn on the daily check" saves the
  settings with the daily check and starts no check of its own.
- The queued line names lastCheckAt + 5 minutes in UTC when that is later
  than the request.
- "N captures started" in the last check line: the check starts captures,
  their result shows in the header and the tree.
- `_sitesSettingsNow` holds the settings as last saved, so creating or
  turning off the hook rewrites the kept-current line.
- Not in this change: http and https rows that look alike, Add a site for a
  site that already has settings, and the http capture failure (capture
  path, a separate change).
