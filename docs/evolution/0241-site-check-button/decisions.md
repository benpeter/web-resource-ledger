# Decisions

- A site without settings shows "Set up this site" in place of the check
  button. It opens the Add a site form (`#/sites?add=<host>`) with the host
  filled in, so the cap and schedule are chosen before anything is captured.
- A site with settings shows "Check the sitemap now" and, under it, "Captures
  new and changed pages, at most N per check." N is the cap of the next check:
  the one-off `maxCaptures` of a pending request, else the site's cap.
- `GET /v1/sites/{host}` settings gain `checkRequestMax` so the dashboard can
  show that number.
- While a check is queued the site page says so and reloads every 15 seconds,
  at most 40 times. An empty tree says captures show up as they complete.
- `.btn[hidden]` joins the CSS rule that keeps hidden elements hidden, since
  `.btn` sets `display` (the same bug as PR 20's older-changes button).
