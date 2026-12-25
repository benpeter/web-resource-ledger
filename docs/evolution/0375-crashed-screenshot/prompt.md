# Prompt


## What happens
On staging and production (Cloudflare's browser, Chromium 159.0.8154.112), some ordinary pages can't be captured at all. Four tries, each the same:
1. `render.default.screenshot_fail`: "page.screenshot: Protocol error (Page.captureScreenshot): Unable to capture screenshot" (now and then "Timeout 90000ms exceeded")
2. `render.default.window_screenshot_fail`: "page.setViewportSize: Target crashed"
3. the capture fails: "The browser could not take a screenshot of this page. WRL tried 4 times."

Seen in the last 2 days on: https://de.wikipedia.org/wiki/Marburg (also with the old code), https://en.wikipedia.org/wiki/Trademark, https://www.atlassian.com/legal/atlassian-customer-agreement, https://www.merriam-webster.com/, https://www.bbc.com/, https://www.asahi.com/, https://finance.yahoo.com/, https://wordpressfoundation.org/news/, https://www.cnn.com/. An agreement and an encyclopedia article are what people come for, so this costs us users in their first minute. Pages of the same height work (theguardian.com: 8,000 px window, 2,560 x 16,000 picture), so it is not the size of the picture alone. It doesn't happen in a local Chromium.

## What to build
- When the picture of a page crashed the browser, the next try takes a smaller footprint instead of the same again: one device pixel per CSS pixel, window not grown, shorter pieces, whatever your knowledge of the code says is lightest. Best in the same try with a new page if the time allows it, else in the next one (the queue knows the attempt).
- The capture says so honestly: which fields change, and what the reader sees (certificate, verification page, API) if the picture has one pixel per CSS pixel. Reuse fields that exist.
- A page that crashes also in the light mode still fails with the message it has now.
- Decide from the code which knobs exist and write down the order in which you would try them.

I can deploy an experiment to staging for you: make the mode selectable there by a query-free switch (for example a KV key or an env var in wrangler.toml under [env.staging] on an exp/ branch), tell me the branch and the addresses, and I run them and give you the records and logs. Don't deploy yourself.

## Second, small: further pictures that show nothing
https://www.corriere.it/ has a wall to accept cookies or pay. Window 720 px, page 51,945 px. The first picture shows the page, the four further ones are all white, and `screenshotBlank` lists 8000 to 40000 in four parts. Four white pages in an exhibit help nobody. Stop at the first further picture that is blank from top to bottom although the page has text there: don't store it, `screenshotClipped` stays true, and the "top of the page only" warning says the rest. A picture that is blank in part stays as it is.

