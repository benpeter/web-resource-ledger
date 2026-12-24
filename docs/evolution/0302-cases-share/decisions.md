# Decisions

**The address is the key, and it is stored as it is.** 32 random bytes after
`wrlc_`. A hash in the database would protect the links if the database leaked,
but the owner could then see a link only once and would have to break it to copy
it again. The page shows captures that have public links of their own, so a
stored token gives away little more: the name of the case, which captures belong
together, and the notes if the owner shows them.

**One link per case.** Turning it on twice returns the same link and only
changes whether the notes show. Turning it off drops the token, so the next link
has a new address. Links per recipient can come when someone asks.

**The page shows the case as it is now.** A frozen copy would need a snapshot,
and the report is one already. The dashboard says it next to the link, the page
says it under its title.

**The page is on the verify host.** The dashboard's session cookie doesn't go
there. On the main host a recipient who is signed in to WRL would send the
cookie with each bundle download, and the artifact route answers 404 for a
capture of another account then. The tests cover the link's host.

**The page has no script and links to no captured site.** The policy is
`default-src 'none'` with inline styles only. The captured URL is text, as in the
report. Links go to the verification page and the bundle.

**Finished captures are listed, withheld ones are named, the rest is a number.**
A withheld capture keeps its place in the list, because a gap would raise
questions the owner can't see. Failed and running captures are only counted.
Item numbers stay as they are in the case, so they match the report.

**One 404 for everything that doesn't open.** A link that was turned off, a
deleted case, a wrong token and an address cut short in an email look the same.
Browsers get a page that says what to do next.

**Preview cards don't name the case.** Chat tools read the title, and a chat can
have more people in it than the case is meant for. The card says "Shared case
with 3 captures".

**No link to a verification page that can't verify.** `verifyUrl` was there for
every complete capture. Without a bundle the page behind it answers 404 to JSON
clients and shows an error to people, so the case, the report and the shared
page leave it out then. This changes an answer of phase 0299, which nobody uses
yet.

**The operator turns a link off in the database.** `OPERATIONS.md` has the
statement. An admin route for something that has never been needed would be more
to keep safe.
