# Decisions

- Add a site is a fold-out form on the sites list. It reads the sitemap with
  `POST /v1/sitemap` and the month's usage with `GET /v1/account/usage`, and
  says what capturing costs by the graduated tiers (`sites_costLine`): free
  captures first, then the price with a payment method.
- The first run is a site check on WRL's side: `PUT /v1/sites/{host}` with
  `dailyCheck: true` and `maxCapturesPerCheck` set to the pages to capture
  (the free captures left on the free tier, at most 1,000), then
  `POST /v1/sites/{host}/check`. The owner doesn't have to keep the page open,
  as the bulk form needs. The cap stays as the site's setting and can be
  changed under Settings.
- `#/sites/{host}/settings` holds the settings form, the hook and the stop
  button. The hook URL is shown once, right after it is created, with a copy
  button; WRL never returns it again, so a reload shows only its dates and
  last call.
- Not captured pages come from the last check's `leftOut` list (up to 100
  URLs), so they show only after a check. A stored sitemap read for all
  pages is left for the lastmod PR.
- No new endpoints.
