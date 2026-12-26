# Prompt: hidden text in change alerts is the customer's choice

Ben decided on 2026-12-26 about benpeter/wrl-backlog#145: "can we make that configurable for the customer and default to yes and add a note to the notification to say that only hidden text has changed if that is the case?"

So: text a page hides goes on counting as a change (the default), a customer can turn that off, and an alert says so when nothing else changed.

Rules: briefs/common.md in this folder, unchanged (one.sh for every heavy command, red tests in their own commit, no push). Base: origin/main (2134d660 or newer; all your PRs are merged). Evolution number 0379. Migration 0048 is yours. One PR, branch feat/hidden-text.

Wanted:

1. **WRL has to know what the page hid.** You measured it: marking hidden elements takes 5 ms on asana.com/pricing. Today a stored capture doesn't say it.
   - The signed files stay as they are: no attribute added to the HTML, no new file in the WACZ unless you have a reason that convinces you. What is hidden is a private note next to the capture (R2 or D1, as small as possible).
   - It must describe the same moment and the same HTML that is stored.
   - Hidden means: a visitor who opens the page and presses nothing can't see it (display:none, visibility:hidden, a closed details, and what checkVisibility() covers). Being below the fold or behind a scroll box is not hidden.
   - notion.com was hidden as a whole at the moment of your measurement, because it sets its theme late. A page that is hidden as a whole, or without any visible words, counts as "not known".
   - Not known (captures from before this, files, pages people saved themselves): as today, everything counts and the note is not shown. After the deploy each page has one comparison like that. No wave of alerts: hold it with a test.
   - If the marking fails or takes long, the capture goes on without it, and the log says so (`logLine` in defaultRenderer).
2. **The setting**, where the other ones are (schedule, site, page; API, MCP, dashboard): count text the page hides, yes by default. In the API pick the name that fits the neighbours (`ignoreNumbers`, `ignoreSelectors`), so probably `ignoreHidden`, default false. In the dashboard one checkbox with one sentence that says what is hidden and why it is on: yearly prices behind a switch, answers of an FAQ.
3. **The note.** When the visible text is the same and only hidden text changed: "Only text that the page hides has changed. A visitor sees it after a click, or not at all." (your wording, in plain words) in the emails (immediate, daily, weekly), the list of changes, MCP, and as a field in the webhook (additive). For emails also visible without reading the whole mail, if the layout allows it.
   - When visible and hidden text changed: the places a visitor sees come first, prices before others as today. A place that is hidden says so if that costs little; otherwise leave it.
4. The case a schedule adds captures to and the "sameText" check: decide whether the setting applies, keep it simple, and write down why.
5. Docs: change-notifications, webhooks, sites or schedules where the settings are listed, openapi.yaml, MCP docs, changelog. The docs page of phase 0361 says hidden text counts: it now says how to change that.

Check with real pages, as last time: asana.com/pricing, slack.com/pricing, zendesk.de pricing, and a test page where first only a hidden price changes, then a visible one. Two captures of the same page right after each other must agree about what is hidden, or the note is worth nothing: measure that on the six pricing pages.

src/capture.js changes, so the coordinator runs the staging battery (72 pages) before the merge. Say in the ready note what to look for in it, and how many ms the marking took on your pages.

Announce it with `briefs/r-pr1-ready.md` as before (sha, base, PR text path, migration, what ran, what to look at on staging). Your report: what a customer can do now, what you checked and how, what is not certain.
