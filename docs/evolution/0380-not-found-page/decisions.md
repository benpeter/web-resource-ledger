# Decisions

- **`not_found_handling = "404-page"` in both `wrangler.toml` files.** Both Workers run first and pass
  the request to `env.ASSETS.fetch()`. The binding applies this setting, so the Workers need no code. The
  status stays 404, and `isPageView()` counts only 200 and 304, so the visitor numbers don't change.
- **The docs get a page of their own** instead of a redirect to the start page: a redirect hides from
  search engines and link checkers that the address is gone.
- **The test reads the configuration as text**, like the other sync tests. `env.ASSETS` is a stub in the
  unit tests, so they can't show what the real binding answers. That was checked with `wrangler dev`.
