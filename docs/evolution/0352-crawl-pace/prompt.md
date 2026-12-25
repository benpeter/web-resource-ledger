# Prompt

From the brief for builder K, persona tests, PR 3 (2026-12-25):

- Three testers on staging saw crawls with 0 to 5 pages after 11 to 23 minutes that
  said "About 1 minute left" or "2 minutes left" all the time. Staging has RUN_SLOTS 2
  and 2 capture workers, production 20 and 30, and several testers were active, so
  some of it is the queue. One tester's crawl went on only after two frequent
  schedules of the same account were deleted. Find out from the code (claims, slots,
  fairness between runs and accounts, `src/crawls.js`) whether one run can starve
  another, in production too. Write a test that shows it, and share the slots fairly.
- The time left comes from the pace so far, and there is none while the run waits for
  others ("Waiting for other captures"). An estimate that slides with the clock is
  worse than none.
