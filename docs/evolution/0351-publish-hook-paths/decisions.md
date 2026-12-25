# Decisions

## One address makes a text a list

Until now every line had to be an address (sites PR 33), because a deploy message
such as "status: done" must ask for a check. A text without any address still
does. As soon as one line starts with `/`, `http://` or `https://`, the text is a
list, and the other lines are rejected one by one.

A push that changes only `preisübersicht.md`, sent by the old lines of the guide,
is a text without any address. WRL asks for a check then, as before. The new
lines of the guide avoid it.

## 200, 202 and 400

- 202: a capture or a check is queued.
- 400: every address was refused. The body has `rejected`, and `curl
  --fail-with-body` turns the workflow red. The dashboard shows the call too
  ("0 pages to capture, 2 rejected"), so it is recorded like any other.
- 200: nothing was wrong and nothing started (an empty list, pages captured just
  now, a quota that is used up).

Platforms that post a deploy message get 202 as before. Webflow wants 200 and
still can't call the hook directly.

## `url` is an error only when it stands alone

Netlify's deploy message has `url` at the top level (the `deploy` object in
[Netlify's API description](https://github.com/netlify/open-api/blob/master/swagger.yml)).
An error for every body with `url` would break the hook for Netlify. So the error
comes only when the body has no field besides it (and besides `maxCaptures` and
`qualifiedTimestamp`). `urls` and `urlList` are WRL's own fields, so a value that
is no list is always an error.

## Entries that are no text

`{"urls": ["/a", 7]}` lost the 7 without a word. It is in `rejected` now.
