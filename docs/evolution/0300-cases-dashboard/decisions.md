# Decisions

**The page keeps its rows.** While a capture runs, the page asks for the case
every 5 seconds and changes only the state of a row. A row is never built again,
so an open note editor and the focus stay where they are. The alternative was to
draw the list again except while an editor is open, which needs a second rule
for the focus on a button.

**Asking stops after 5 minutes without a change.** A capture that WRL lost
stays pending for a day. A long list keeps going, because each finished capture
starts the 5 minutes again.

**The case of the address is chosen before the names are loaded.** Someone who
comes from "Capture into this case" and captures at once must get the capture
into the case. If the names don't load, the select still has the case.

**No select without a case.** A new user's form has the controls it had before.
A test counts them.

**"Will be deleted after", not "on".** The spec said that the files of a
withheld capture will be deleted on a date. The job runs once a week and takes
captures flagged more than 90 days before, so only "after" is right.

**"Requested" for captures that did not finish.** The spec had "Captured" for
all. A failed page was not captured.

**No promise of what is not there yet.** The spec's intro names the report and
the link. Each of the six parts can go live alone, so those words come with the
parts.

**The focus goes to "Keep it".** In a question before a deletion the harmless
button gets the focus, as in the schedules.

**A failed adding does not make a second case.** New case sends two requests.
When the second one fails, the button says "Try again" and repeats only that one.

**`test/mini-dom.js`.** The views run in unit tests on about 90 lines of DOM.
The other view tests cut single functions out of the source or look for strings,
which can't show that an editor survives a refresh. No new dependency.
