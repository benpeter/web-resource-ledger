# Prompt

The first of the persona tests of 2026-12-25 couldn't sign in. The "Sign in" button on the
page of an emailed link answers 403 "Sign in from the page the email link opens", in Chromium
and WebKit, on staging and in production. Production has no row in `email_users` and no used
token since the feature went live on 2026-10-23.

The page is sent with `Referrer-Policy: no-referrer`. The browser then sends the form with
`Origin: null`, and `handleEmailLoginConfirm` looks at `Sec-Fetch-Site` only when there is no
`Origin` at all.

Fix it, with a red test first that has the headers a browser sends. The protection against
login CSRF stays.
