# Decisions

- One notification type, `site_ownership`, on by default (migration 0027). Its
  label is "Site ownership" for now; it becomes "Ownership and public history"
  when the public history adds its new-version email.
- Sent only after a 30-day check that counted a miss: "check 1 of 3",
  "check 2 of 3", and the end of the verification after the third. A check the
  owner starts never counts a miss and sends nothing; a site that gives no
  answer sends nothing until the 7 days are over and the miss counts.
- No period dedup: the cron counts each miss once, so each sends one email.
- The email lists what WRL saw at each place it looked, in the third person,
  per the copy's reason table. "for 7 days" is added only to the result that
  counted because the site gave no answer.
- The end email names the date of the last check, not all three: WRL keeps
  only the latest check result. The copy's clauses about a public history are
  left out until it exists.
- The button opens the site's Settings page, where the Ownership section is.
