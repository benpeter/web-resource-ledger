# Decisions

- **`page.url()`, read right after the HTML.** Nothing is awaited between the
  HTML and the address, so both belong to the same document, also after a reload
  in the consent step. The address of the main response would miss a page whose
  own script moved it (`history.pushState`, `location.replace`), and relative
  links start from the document's address, not from the response's.
- **Present only when it differs.** The comparison ignores the fragment, because
  the server never sees it and relative links don't depend on it. It also
  ignores percent-encoding: Chromium and workerd don't encode the same
  characters (`^` and `|`, for example), and `/a^b` is not a redirect to
  `/a%5Eb`. `%2F` and `/` are still different.
- **At most 2,048 characters**, the limit for a URL to capture. A script can give
  its page a much longer address, and this one is stored in D1, signed and shown
  on a public page. A longer one is left out, not cut, because a cut address is
  a wrong one. The docs say so.
- **User name and password are removed** from the address. Capture records are
  public.
- **File captures have it too** when the browser was redirected to the file. The
  Worker's own fetch follows no redirects, so there it can't differ.
- **Verification page: a row under "Capture details"**, next to "Captured from"
  and "Viewport". The address is written with `textContent`, like the captured
  URL. The dashboard, the certification PDF and MCP `verify_capture` show it as
  well, because they already show the other facts of this kind.
- **`@w-r-l/verify` is unchanged.** It accepts a bundle with the field and leaves
  the field out of `capture.quality`, as it does with all fields it doesn't know.
  A test now checks both, and that a changed address fails the bundle hash.
  Showing the address in the CLI needs a release of the package.
- **No migration.** The field is part of the `render` JSON.
