# Decisions

**Texts are true on the day they ship.** The spec marks sentences for this PR that name
the signed list of a crawl. That list comes in phase 0294, so the landing card, the FAQ
and `crawls.md` leave it out here and get it there. The same goes for crawls on a
schedule and in MCP (phase 0312).

**The estimate of the schedule form serves both forms.** It waits for a pause in typing,
drops answers that are too old, and keeps the button off until the cost on the screen is
the cost of the settings on the screen. `schedules_estimator` does that for a schedule
and for a crawl. Only the sentences differ. The alternative was a copy of about 80 lines
with the same bugs to fix twice.

**The button needs a second press when the cost was not there yet.** Someone who fills in
the form and presses Start at once would otherwise agree to an amount they have not
seen.

**`cost.amount` of a crawl estimate counts qualified timestamps.** The API of phase 0292
gave the captures alone, and the schedule estimate gave both. One field with two
meanings in two answers would have put a wrong amount on the button. Changed before the
crawl API was released.

**One switch for two emails.** "Done or stopped" and "waits for captures" are both about
a crawl the user started. The waiting email takes the place of "Limit reached" for the
same event, so the user gets one email about it, not two. With the switch off, "Limit
reached" goes out as before.

**No email for a crawl that was done within 5 minutes,** unless it ended early. The user
is most likely still on the page. Runs of schedules and cancelled crawls send none.

**The page list has `capturedAt`, `bundleHash` and `duplicateOf`.** The CSV of the
dashboard and the signed list of phase 0294 need them. A client would have had to ask
for each capture.

**The dashboard asks for new numbers every 15 seconds** while a crawl runs. A page takes
20 to 60 seconds, and 10 start each minute.

**The form asks the API what a key may do.** A key without the `capture` scope can read
crawls and not start them. The form sends an empty estimate and shows a sentence instead
of the fields when the answer is 403, the same way the other views do it.

**What Browsertrix can do was read on its own pages on 2026-12-24.** The spec had "crawls
sites of any size". Its hosted plans have a page limit (2,000 to 10,000 per crawl, more
by agreement), and it can crawl behind a login, which WRL can't. The comparison page
says so.

**The guard is in the listener, not in `route()`.** `renderAppShell()` routes by itself
once the view exists, so an address that changed before that is not lost.
