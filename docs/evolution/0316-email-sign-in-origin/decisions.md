# Decisions

- **Both ends are fixed.** The page is sent with `Referrer-Policy: strict-origin`, so browsers
  name the origin when the form is sent. The server also accepts `Origin: null` when
  `Sec-Fetch-Site` says `same-origin`. The first covers browsers without `Sec-Fetch-Site`
  (Safari before 16.4), the second covers mail apps and extensions that hide the origin.
- **`strict-origin`, not `same-origin`.** `same-origin` would put the whole address with the
  token into the referrer of the form. `strict-origin` sends only `https://<host>/`.
- **A named foreign origin is refused whatever `Sec-Fetch-Site` says.** No browser sends that
  pair, and refusing costs nothing.
- **A page instead of JSON for a refused form.** The person who sees it pressed a button. It
  says what to do now.
- **An end-to-end test with a token that is made up.** The headers in question are written by
  the browser, and the unit test that wrote them by hand is why this went unseen. A made-up
  token gets past the check and ends at "expired or already used", so the test needs no
  mailbox and no access to the database.
