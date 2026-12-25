# Prompt

From the brief for builder M, persona tests, PR 1 (2026-12-25): the alert shows
the change that matters.

- The email, the webhook and the list of changes show the first place that
  differs. Show up to three places, those with a price (a currency sign or code
  next to a number) first, then in the order of the page. Say how many more there
  are. Webhook: `before` and `after` keep their meaning, the list is a new field.
- Work it out once when the change is found, with a limit on time and size for
  large pages.

The finding (persona "price watcher", number 2): a page went from "8 days" to
"6 days" and from $49 to $59. The alert showed only the countdown, so the new
price went unmentioned.
