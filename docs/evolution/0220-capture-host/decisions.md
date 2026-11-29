# Decisions

- The host is a column on `captures` with an index
  `(tenant_id, host, url, created_at)`, not computed at query time: the site
  overview groups by URL within one host, and `url LIKE 'https://example.com%'`
  misses `http` and matches `example.com.evil.test`.
- The site key is the URL's host as the WHATWG URL parser gives it (lower case,
  punycode, port only when it isn't the default) without a trailing dot, so
  `http` and `https` captures are one site. `www.example.com` and
  `example.com` stay two sites.
- `createCapture` sets it, so every route (API, batch, MCP, schedules) does.
  Existing rows are backfilled in the migration with a SQL expression on the
  stored URL, which is always WHATWG-serialised; a test runs the migration's
  UPDATE on sample URLs and compares with `hostOf`.
- `host` isn't added to the capture record in API answers yet; nothing needs
  it until the sites endpoints.
