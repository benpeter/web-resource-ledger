# Outcome

- A page that is as high as the window and scrolls inside a box is in the screenshot with the whole
  box, up to 8,000 px. Article 50 on artificialintelligenceact.eu shows all of its 2,575 px, before
  it was 612.
- What is still hidden is on the record: `render.scrollBox` in the API and in the signed bundle, the
  warning `inner_scroll` ("Part not shown") in lists, on the page of the capture and in
  `captures.csv`, and a sentence on the verification page, in the certification PDF and in MCP
  `get_capture`.
- The certification PDF no longer says "shows the whole height of the page" for such a page.
- `scrolls-in-box.html` is the test page: a header, a menu that scrolls, a chat button, a closed menu
  over the whole window, and variants of it.

## Real pages, with `takePageScreenshot()` in a local Chromium

| Page | Before | Now |
|---|---|---|
| artificialintelligenceact.eu/article/50/ | 612 of 2,575 px | all |
| docs.stripe.com/api | 664 of 13,669 px | 7,944 of 14,086 px |
| groups.google.com/g/golang-nuts | 453 of 1,463 px | all |
| twitch.tv/directory | 401 of 2,690 px | all it had loaded |
| instagram.com/github | 720 of 2,706 px | all |
| open.spotify.com (an album) | 574 of 2,371 px | all |
| a Google Docs preview | 720 of 1,145 px | all |

Eleven ordinary pages (gov.uk, bbc.com, spiegel.de, github.com and others) got the same window from
the code before this phase and from this one. react.dev, developer.mozilla.org, booking.com and
ai-act-service-desk.ec.europa.eu scroll as a whole and have no note.

## Surprises

- The page in the prompt was the wrong one. The captures of the persona are of another site about
  the same law.
- The first version looked at the box right after the window changed and sent docs.stripe.com back
  to its usual window, because its box takes a quarter of a second to follow.
- Notion pages keep 30% of the window empty below their text. A guess that their cover image grows
  with the window was wrong. The page has a `padding-bottom` and a marker of 1 px after it. The rule
  for that is tested on a page built like it. By then Notion itself asked the local browser for a
  captcha, so it is one of the pages to look at on staging.
- The first version also forgot the rule for long pages: once the window is as high as the page, any
  page "has nothing to scroll". A unit test found it.

## Backlog changes

`docs/backlog.md` is frozen; no change there. Open: further screenshots of a box longer than
8,000 px, and pages with their text in a frame that scrolls.
