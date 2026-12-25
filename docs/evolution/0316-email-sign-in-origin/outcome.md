# Outcome

The button on the page of an emailed link signs in.

- `src/email-login.js`: the policy of the page, the check of the form, a page for a refused
  form.
- `src/index.js`: a response that has its own `Referrer-Policy` keeps it.
- `test/e2e/email-sign-in.spec.js`: presses the button on staging after each deploy.

## Checked

The Worker ran locally with HTTPS, each browser opened a link and pressed the button:

| Browser | Before | After |
|---|---|---|
| Chromium 159 | 403, `Origin: null` | signed in |
| WebKit 27.2 | 403, `Origin: null` | signed in |
| Firefox 159 | 403, `Origin: null` | signed in |

All three sent `Sec-Fetch-Site: same-origin` both times. The referrer is now the origin
without the path, so the token stays out of it.

## Surprises

- It was never seen because the unit test wrote `Origin` by hand, and because nobody looked at
  the count of accounts made by email. It was 0 for two months.
- The page policy in `email-login.js` had no effect of its own: `src/index.js` wrote the same
  one over every response.

## Backlog changes

`docs/backlog.md` is frozen; no change there.
