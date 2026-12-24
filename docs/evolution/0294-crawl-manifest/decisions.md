# Decisions

**The signed list is a ZIP, not a JSON file.** The spec has a JSON document with the
signature in it, and a script in the docs to check it. A ZIP with `datapackage.json`
and `datapackage-digest.json` is what captures, file records and case reports are, so
`npx @w-r-l/verify` checks it today, without a new version, and so does the
verification page with the code it has. The list itself is `crawl.json` in that ZIP.

**The spec's plan to move the signing steps into a function of their own is dropped.**
`signDatapackage()` came with the file records and does that already.

**`crawl.json` has other names than the spec's manifest.** It follows `record.json` of
the case report: `recordType`, `recordVersion`, `issuer`, then the content. There is no
`manifestHash` in the file, because the hash is in `datapackage-digest.json`. The pages
are in three lists (captured, failed, left out), so that a script that wants the
captures needs no filter.

**The name of the crawl is left out.** The list is public to anyone with the link, and
the name is a note of the account.

**One list a tick.** A list of 10,000 captures takes a part of the 30 seconds of CPU a
tick has. The price is that emails wait when many crawls end in the same minute.

**`list_tries`, a column the spec doesn't have.** The tick picks the next list by itself.
Without a count, a list that kills the tick, for example by its memory, would be picked
again each minute, and no crawl would ever get its email again. The migration has the
number 0037, because 0034 belongs to phase 0312 and 0035 and 0036 are taken.

**No email and no event for a crawl that ended more than two hours ago.** Crawls from
before this phase wait for a list too, and their email has gone out already.

**Ten minutes for the timestamp, then a list without one.** The spec says nothing about a
timestamp service that is down. The captures have timestamps of their own, so a list
without one is worth more than none, and the page says it.

**A qualified timestamp on the list when the captures get one, without billing it.** It is
one more per crawl, next to at least one per capture that is billed.

**Nothing of a list that fails is shown.** The page would else print text that WRL
didn't sign under its own name.

**`partial` is a new status of a check.** A deleted capture is no sign of forgery, and
"pass" would hide it.

**The verification answer of a crawl is cached for 5 minutes, that of a capture for a
day.** Captures of a list can be deleted or quarantined.

**The dashboard has one button, "Signed list", that opens the page.** The spec has a
download button. The page has the download, the checks and a link to pass on.

**A linked CSV file stays in.** The question came up on staging. WRL captures it as a
file, which the integration test shows now, so it is not added to the file types that
are left out.
