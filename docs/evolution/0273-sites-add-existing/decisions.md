# Decisions

- Add a site reads `GET /v1/sites/{host}` next to the sitemap preview and
  the usage. With settings, it keeps the sitemap count, adds how the site
  is set up (daily check, hook, cap per check) and shows "Open the site"
  instead of a first run or "Turn on the daily check".
- A first run for a set-up site stays available on its page ("Check the
  sitemap now"), which uses the site's own cap.
