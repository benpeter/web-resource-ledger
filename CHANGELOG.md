# Changelog

All notable changes to the WRL API are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Versions before 1.0.0 were pre-release. Breaking changes were shipped as minor
versions per [SemVer convention](https://semver.org/spec/v2.0.0.html#spec-item-4).

## [Unreleased]

### Added

- When only text that a page hides has changed, such as an answer of an FAQ or a yearly price behind a switch, WRL says so: in the subject and the text of the change email, in **Recent changes** and MCP `list_site_changes`, and as `hiddenOnly` in the webhook event `capture.changed` and in `GET /v1/sites/{host}/changes`. Such text counts as before. To leave it out, clear **Count text that the page hides** in the change notifications of a schedule, a site or a page, or send `ignoreHidden` in the API or `ignore_hidden` in MCP. Places a visitor sees come before hidden ones. The first comparison of each page after this release doesn't know what was hidden and counts everything. Self-hosters apply migration 0048 first.
- Emails about page changes can come **once a week, on Monday**: `weekly` in the API and in MCP. One email at 07:00 UTC has all changes since the last one. It also comes when nothing changed and says how many pages were checked, and which schedules, sites and pages had no capture. The weekly and the daily email now list the pages that could not be compared, with the reason, for example "larger than 50 MB". After a capture, the dashboard offers to capture the page every Monday and email you what changed. Self-hosters apply migration 0046 first.
- When a page changed, WRL shows up to three places that differ, before and after, and says how many more there are. Places with a price come first, so a new price is no longer hidden behind a countdown above it. The emails, `places` and `placeCount` in the webhook event `capture.changed` and in `GET /v1/sites/{host}/changes`, **Recent changes** in the dashboard and MCP `list_site_changes` have them. `before` and `after` in the event still show the first place on the page. Self-hosters apply migration 0046 first.
- When a popup covers the page, WRL presses Escape after the screenshot and takes another one without the popup. The first one stays, and so does the HTML with the popup in it. `artifacts.screenshotUncovered` has the address, `render.popup` says what was pressed and whether it helped, signed into the bundle. The verification page, the dashboard and MCP `get_capture` show both.
- A page of more than 8,000 pixels has further screenshots, up to five in all, which is 40,000 pixels. They are signed into the bundle and shown below the first on the verification page and in the dashboard. `artifacts.moreScreenshots` in the API lists them with the part of the page each one shows, and MCP `get_capture` links them. `render.screenshotHeight` now says how far down all of them reach, and `render.screenshotClipped` is true only when the page goes on below the last one.
- `GET /.well-known/signing-keys` says for each key when it signed for the first time and when the next one took over: `validFrom` and `validUntil`. If others may have a key, it gets `compromisedSince`, and `npx @w-r-l/verify` 0.10.0 then accepts a file signed with it only with a timestamp from before. No key has it today.
- Captures have the redirects and the browser: `captureSettings.pageLoad.steps` lists each address WRL's browser went through with the HTTP status of its answer, and `captureSettings.browserVersion` is the version of Chromium. Both are signed into the bundle. The verification page, the dashboard and MCP `get_capture` and `verify_capture` show them. See [Redirects and the browser version](https://docs.webresourceledger.com/verification/#redirects-and-the-browser-version).
- You can cap the bill: set an amount under **Monthly Limit** on the Billing page, and WRL stops before a month costs more. A capture or a batch past it answers `429` with the amount, a crawl waits, a schedule goes on next month, and emails go out at 80% and when the first capture is refused. `POST` and `PATCH /v1/schedules` answer `409` when all your schedules together would cost more than that. `GET /v1/account/usage` has the amount and what is used of it in `billing.monthlyLimit`, schedule estimates have `monthlyLimit`, and MCP `get_usage` shows both. Without an amount nothing changes. See [Monthly Limit](https://docs.webresourceledger.com/limits/#monthly-limit). Self-hosters apply migration 0047 first.
- New docs page [Billing](https://docs.webresourceledger.com/billing/): when the bill comes, what happens in the 7 days after a failed payment and after them, how to cancel and what stays. After a cancelled plan has ended, the Billing page still has a button for your invoices, and `GET /v1/account/usage` says in `hasBillingPortal` whether there is one.
- A company gets a bill it can use: **Set up billing** asks for the billing address and, for a business, the company name and its VAT ID, and all of it is on the bills. You can add or change it later under **Manage billing**. Each bill says that no VAT is charged and why. Self-hosters set their own note in `INVOICE_FOOTER` or leave it out, and let customers edit the tax ID in the settings of Stripe's customer portal.
- Before qualified timestamps are turned on for the whole account, the dashboard names the price and what they would cost at this month's pace.
- After you cancel the paid plan, the Billing page says when it ends and that you have 200 free captures a month after that. `GET /v1/account/usage` has the time in `planEndsAt`, and MCP `get_usage` shows it. Self-hosters apply migration 0047 first and let Stripe send `customer.subscription.updated` to the webhook.
- **Delete account** in Settings: WRL makes no new captures from then on, and deletes the account with everything in it after 30 days. Until then you can sign in, download everything, and choose **Keep account**. WRL sends you the date by email, and a second email when it is done.
- **Download everything** in Settings: the list of all captures as CSV, the same with your cases, notes and file records as JSON, and all signed files in ZIP files of up to 500 captures and 500 MB.
- You can delete a capture: **Delete** on its page in the dashboard, or `DELETE /v1/captures/{captureId}`. The dashboard first says what goes, which cases lose the capture, and what a link to it shows then. WRL keeps the ID, the times and the hashes. Each address of the capture answers HTTP 410 with them, and the verification page says that its owner deleted it. The address of the page is not kept. A crawl gets a new signed list that names the deleted capture without its address. In the history of the page, the next capture is compared with the one before the deleted one. Self-hosters apply migration 0045 first.
- The Captures page of the dashboard has a search box for a part of the address, the buttons **All**, **Captured**, **Failed** and **Changed**, and two dates. The choice is in the page's address, so Back, reload and a bookmark keep it. When you open a capture and go back, the list has the same rows and is where you left it.
- After a break of more than four hours, a line above your captures says what is new: "Since December 1 at 14:05 UTC: 528 new captures, 71 failed, 12 changed". Each number shows these captures. Your browser keeps the time of your last visit.
- `GET /v1/captures` takes `url_contains`, a part of the host or the path in any case. MCP `list_captures` has it too.
- The Sites page has a box to find a website once there are more than ten, and says first that it lists every website you captured.
- A schedule can crawl a website: send `crawl` with `POST` or `PATCH /v1/schedules`, or choose **A website, by following its links** in the dashboard form. Each run captures all pages again and ends with its own signed list. The estimate says "at most", because nobody knows before a run how many pages it finds. **Put on a schedule** on the page of a crawl fills in the form. Self-hosters apply migration 0034 first.
- After each of these runs WRL says which pages are new, changed or gone since the run before: `compared` in crawls, in `lastRun` and in the webhook event `crawl.complete`, `change` for each page with a filter in `GET /v1/crawls/{crawlId}/pages`, filters on the page of the run, and a link from each schedule to its runs. The emails about page changes list new and gone pages too.
- MCP tools `start_crawl`, `get_crawl`, `list_crawls` and `cancel_crawl`, `crawl` in `create_schedule` and `update_schedule`, and `crawl_id` and `changed` in `list_captures`. A crawl or schedule that can cost something starts only after the user has agreed to the highest cost.
- `reuseWithin` in `POST /v1/captures`, and `reuse_within` in the MCP tool `capture_url`: when you captured the page within that many seconds, up to an hour, you get that capture and no new one. A repeated request doesn't make a second capture then. Without it, nothing changes.
- You can find captures by words on the page. The search box on the Captures page takes words or a part of the address, `GET /v1/captures` has `q`, and so does MCP `list_captures`. All words have to be there, words in quotation marks have to stand together, and the result shows the text around the match. **Find in this case**, `q` in `GET /v1/cases/{caseId}` and in MCP `get_case` search a case and its notes. Captures made before become findable in the hours after the deploy. Self-hosters apply migration 0041 first.
- A link that shows a quote in a captured page: add `?quote=` and the words to a verification link. The page says whether they are in the captured page and shows the text around them, without an account and without JavaScript. The JSON has it as `quote`. **Check a quote** on the page makes the link, the MCP tool `check_quote` gives it to an agent, and a quote in the note of a case gets the link **Check the quote**. New docs page [Cite a Web Page](https://docs.webresourceledger.com/cite-a-web-page/).
- **Cite** on the verification page and on the page of a capture in the dashboard: the title of the page, its address, the time in UTC, the link to check it and the SHA-256 of the signed file, to copy as text or to download for BibTeX and RIS.
- The CSV files of a page's history, of a site's pages and of a crawl have the title of each page in a new last column. The API has it as `title` in `GET /v1/sites/{host}/history` and `GET /v1/crawls/{crawlId}/pages`, and as `last.title` in `GET /v1/sites/{host}/pages`.
- The text of a captured page: `GET /v1/captures/{id}/artifacts/text`, **Page text** among the files of a capture in the dashboard, and the MCP tool `get_capture_text`. It is in the signed bundle too, so you can search it in ReplayWeb.page. For captures made before, WRL works the text out when you ask for it.
- **Text of this page** on the verification page and on the page of a capture in the dashboard: the title and the words of the captured page, for everybody who can't make out the screenshot. A long text is cut after 2,000 characters, and a button shows the rest. The screenshot's text alternative has the page's title and says where the words are.
- MCP tools that agents can work with more easily: `wait_seconds` in `capture_url` and `get_capture` waits up to 50 seconds for the result, five tools also answer with `structuredContent`, and each tool has a title and hints that say whether it only reads. An argument a tool doesn't know is refused now, where it was ignored before. `verify_capture` says whether a capture is still running, failed (with the reason) or unknown, and `diff_captures` starts with whether the page's text changed.
- A batch with more URLs than your limit a minute is accepted. WRL starts what is above the limit in the next minutes. Before, a batch of 20 was refused at the default limit of 10 a minute.
- The OpenAPI file is at [docs.webresourceledger.com/openapi.yaml](https://docs.webresourceledger.com/openapi.yaml).
- `allSchedules.atMost` in the estimate of a schedule says when the numbers of all schedules are upper limits.
- Each crawl ends with a signed list: every capture with its hash, how the pages were chosen, and what failed or was left out. `GET /v1/verify/{crawlId}` checks the list and all its captures on a page anyone can open, and `GET /v1/crawls/{crawlId}/manifest` has it as a ZIP for `npx @w-r-l/verify`. Crawls have `manifestUrl` and `verifyUrl`, and the email and the dashboard link the page. Self-hosters apply migration 0037 first.
- Webhook event `crawl.complete`, once when a crawl has ended and its list is signed.
- **Crawls** in the dashboard: enter an address, see how long the crawl takes and what it costs at most, and start it. The page of a crawl shows its progress and lists each page with its result, names why pages were left out, captures the pages beyond the page limit and saves the list as CSV. Captures and Sites link to it, for example when a site has no sitemap.
- An email when a crawl is done or stopped, if it took longer than 5 minutes or ended early, and one when it has to wait because the free captures are used up. **Finished crawls** on the Notifications page turns both off. Self-hosters apply migration 0033 first.
- Crawls in the API have `dashboardUrl`. Their pages have `capturedAt`, `bundleHash` and, for a page that another one redirected to, `duplicateOf`.
- The verification page can compare a WACZ file somebody gave you with the one WRL made. Open **Check the file you were given** and choose the file; your browser works out its hash and nothing is uploaded. Without JavaScript, and for files over 300 MB, the page shows the hash and the commands to work out yours.
- Docs page [What a Record Can't Show](https://docs.webresourceledger.com/what-a-record-cant-show/): what a verified capture leaves open, how it can mislead, and how to back it up.
- Docs page [Accessibility](https://docs.webresourceledger.com/accessibility/), linked in the footers of the docs, the landing page and the dashboard: what works with a keyboard, a screen reader or large text, what doesn't yet, how it was tested, and whom to write to.
- Docs page [If an Online Shop Took Your Money](https://docs.webresourceledger.com/use-cases/online-shop/), for private people: what to save first, how to save the shop's pages, and what the police upload in Germany takes. The guide for [sellers and listings](https://docs.webresourceledger.com/use-cases/marketplace-evidence/) has a table of what WRL got from each marketplace on 25 December 2026, what to do when a site refuses WRL, and what platforms and the police ask for. Both are first in the docs menu under Use Cases.
- Landing page: a picture of a real record with its address, time and link, and the block "What do you need to prove?" with links to five guides.
- Docs page [Crawl a Website](https://docs.webresourceledger.com/crawls/): what a crawl captures and leaves out, robots.txt and the pace, and how site owners keep WRL out.
- Crawls, over the API: `POST /v1/crawls` captures a website by following its links from an address you give, or a list of up to 10,000 pages. You set the page limit (100 by default, at most 10,000), the hosts, a path and a depth. A crawl reads the sitemap, keeps to robots.txt, and starts at most 10 pages a minute on a host. `POST /v1/crawls/estimate` says before the start what it costs at most and how long it takes. `GET /v1/crawls/{crawlId}/pages` lists each page that was found, with its capture or the reason why there is none. When the free captures run out, the crawl waits up to 7 days for new ones. `POST /v1/crawls/{crawlId}/cancel` ends it. The dashboard doesn't show crawls yet.
- `GET /v1/captures` can be filtered by `crawl_id`, and with `changed=true` returns only captures whose page text differs from the capture before.
- WRL can email you when a page changed. It is off until you turn it on for a schedule, a site or one page, in the dashboard or with the API: once a day in one email, or as it happens with at most one email an hour. The email shows the words before and after and links to the comparison. The switch **Page changes** on the Notifications page and the unsubscribe link in each email stop all of them.
- MCP tool `set_change_notifications`, and `change_emails` in `create_schedule` and `update_schedule`. `list_schedules` shows the setting.
- `GET /v1/sites/{host}/history` gives each capture its `scheduleId`.
- The webhook event `capture.changed` tells you that a page changed: its text differs, it answers with an error now, or it is back. It has the number of words added and removed and the first place that differs. Subscribe a webhook to it; no other setting is needed.
- `/v1/change-notifications` says which changes are reported for a schedule, a site or a page: the smallest change in words, whether numbers count, parts of the page to leave out by CSS selector, and pages to mute. Schedules have the same setting as `changeNotifications`.
- `POST /v1/schedules/estimate` says how many captures a schedule makes in the next 30 days and what it adds to the price of a month, without saving it. `POST` and `PATCH` of a schedule return the same `estimate`. The dashboard form shows it while you fill it in, and with a payment method the button names the amount.
- MCP `create_schedule` and `update_schedule` have `max_cost_eur`. If a schedule costs something, the tool names the cost and saves nothing until the user has agreed to it.
- `urlCount` in schedules, and `lastRun.endReason`, which says why a run ended. The dashboard and MCP `list_schedules` show the last run of each schedule.
- A capture says when the page asked the visitor to log in. `render.loginWall` is `dialog` when a login dialog was open over the page and `form` when the page is a login form. The verification page and the dashboard show a "Login" row, MCP `get_capture` has a line, and the value is signed into the bundle as `captureQuality.loginWall`. WRL doesn't sign in and doesn't close login dialogs.
- WRL says before a capture what it knows about the site. X refuses WRL's browser, and the address of a single Telegram post shows only a card. The dashboard shows this under the URL field, `POST /v1/captures` in `siteNote`, and MCP `capture_url` in a `Note:` line. The capture still runs.
- The dashboard says what WRL knows about a site for a list too, before the list is sent, and it knows more sites: Instagram, Facebook, TikTok, YouTube, LinkedIn, Threads and `old.reddit.com` show WRL a login. For a single Telegram post it names the address that shows only that post, and one click takes it. `siteNote` in the API and the `Note:` line in MCP say the same.
- Fill a case with many captures at once: tick them in the captures list, or use **Add all captures to a case** on the page of a site or a crawl. You can start a new case there.
- **Capture all again** on a case captures its pages once more into the same case, after you have seen the cost. Items say when they are the second or third capture of an address.
- A schedule and a crawl can put their captures into a case: choose it in the form, use **Watch these pages** on the case, or send `caseId` with `POST /v1/crawls`, `POST /v1/schedules` or `PATCH /v1/schedules/{scheduleId}` (MCP `case_id`). A schedule adds the first capture of each page and then those whose text has changed. It leaves out block pages and login forms. A case that has 500 captures gets no more. `GET /v1/cases/{caseId}` lists its `schedules` and running `crawls`. Self-hosters apply migration 0038 first.
- **Download list** on a case saves its captures as CSV or copies them for a spreadsheet, without the bundles. Your notes are in it only if you tick the box.
- **Make exhibits** on a case, and **Make an exhibit (PDF)** on a capture, give you the screenshots as a PDF on US letter or A4 pages. Each page has the address, the time in UTC, the capture ID, its page number and, if you type one, an exhibit label with the item number. The first page of each capture says what the pictures show and what they don't. Your browser makes the PDF. A small size keeps files under 5 MB for upload forms.
- WRL says what is wrong with a complete capture: an error status such as HTTP 403, a login that was asked for, a popup over the page, a screenshot that shows only the top of the page, a page that did not load completely. The labels are next to **Complete** in the captures list and in a case, which counts them at the top. They are also on the page of a capture, on the shared page of a case, in the case report and its `record.json`, in `captures.csv`, in the API as `warnings`, and in MCP `list_captures` and `get_case`.
- Cases, their shared page and their report show the title of each page and where it was captured from. New captures keep the title as `render.title`.
- `httpStatus`, the status the site answered with, is in `GET /v1/captures`, in `GET /v1/captures/{id}/status` and in MCP `list_captures`. The dashboard's list shows an error status as a badge, so a "not found" or a block page is easy to spot.
- A capture of an address that redirects says where the redirect ended: `render.finalUrl` is the address of the page the capture shows, when it is not the requested URL. It is signed into the bundle as `captureQuality.finalUrl`. The verification page and the dashboard show it as "Final address", and so do the certification PDF and MCP `get_capture` and `verify_capture`.
- Schedules in the API have `lastRun`: the newest run with its pages by state (waiting, being captured, captured, failed, left out), how many changed, and how many starts were skipped because the run was still going.
- Cases: named groups of your captures about one subject, with a description and a note per capture. `POST /v1/cases` makes one, `POST /v1/cases/{caseId}/captures` adds captures you have, by ID or by time, and `caseId` on `POST /v1/captures` and `POST /v1/captures/batch` (MCP `case_id` on `capture_url` and `batch_capture`) puts new captures into it. A capture can be in several cases and has a number of its own in each. Deleting a case keeps its captures. Cases are free: 200 per account, 500 captures per case.
- The dashboard has **Cases** between Captures and Sites. A case shows its captures with their numbers, states and notes, and updates while captures run. **New case** can take over the captures of the last 24 hours. When the account has a case, the capture form and the list form have a **Case** select, and a capture's page shows its cases and can add it to one.
- MCP tools `create_file_record` and `get_file_record`: an agent sends the hashes and sizes of files you have, such as a chat export, and gets the record and the commands that build the ZIP. File names and content are refused.
- [What you can do](https://docs.webresourceledger.com/limits/#what-you-can-do-instead) when a site refuses WRL: how to save the page on a computer, an iPhone or an Android phone and have WRL sign the file, and what that shows and doesn't. The pages about listings, social media posts and the extension link to it.
- Docs page [Record a Chat Export](https://docs.webresourceledger.com/chat-exports/): what a record shows and what it doesn't, how to export from Slack, Teams, Google Chat, Zoom, Discord, WhatsApp, Telegram, SMS and email, and how to check a record.
- A case can hold files of your own: a saved page of a site that refuses WRL, or a chat export. Click **Add your own file** on the page of the case, **Add to case** in the row of a record, or use `POST /v1/cases/{caseId}/records`, `caseId` on `POST /v1/records`, and the MCP tools `create_file_record` (`case_id`) and `add_to_case` (`record_ids`). The file gets an item number and a note, and the case, the shared page, the report and the download say that the owner of the case supplied it and WRL has not seen its content. A case holds 500 captures and file records together. Deleting a record takes it out of its cases, and the dashboard asks first. Self-hosters apply migration 0040 first.
- Save a page yourself when a site refuses WRL, and WRL signs the file. **Your files** in the dashboard (it was called Chat exports) takes a web page as a screenshot, PDF or HTML, with its address and when you saw it. The signed record says that WRL did not open the page and that it could have been changed before it was saved. In the API it is `tool: webpage` with `pageUrl` and `seenAt` on `POST /v1/records`, in MCP `page_url` and `seen_at` on `create_file_record`.
- The dashboard shows the way there: under the URL field for sites that refuse WRL, in the list and on the page of a failed capture. That page now has the address, and **Try again** when another attempt can help. `GET /v1/captures/{id}/status` has `url`, `createdAt` and `failedAt` for the account that made the capture.
- `@w-r-l/verify` 0.10.0 starts a file record with "Unchanged since" and the date, not with "Verified", and shows the signed statement first.
- **Chat exports** in the dashboard: choose the files of a chat export, and your browser works out their hashes, has WRL sign and timestamp them, and gives you one ZIP with your files and the signature. The files and their names are not sent to WRL.
- File records: `POST /v1/records` signs and timestamps the SHA-256 hashes of files you already have, such as a chat export. The files stay with you, and only your account can read the record (`GET /v1/records`, `GET /v1/records/{id}`, `GET /v1/records/{id}/bundle`, `DELETE /v1/records/{id}`). A record counts as one capture. The terms, the privacy policy and the data processing agreement say what WRL stores for it.
- **Make report** on a case, or `POST /v1/cases/{caseId}/report`, gives you one ZIP for the whole case: a PDF that lists every capture with its time, bundle hash and verification link, the same list as JSON, and your notes, marked as yours. WRL signs and timestamps the ZIP, and `npx @w-r-l/verify` checks it. You can leave your description and notes out. WRL keeps no copy.
- **Share** on a case, or `PUT /v1/cases/{caseId}/share`, gives you a link to a read-only page of the case: its name, its finished captures with their times, and for each the verification page and the bundle. No account is needed to open it. Your description and notes are on it only if you choose so. It shows the case as it is now, and `DELETE /v1/cases/{caseId}/share` closes it at once. Search engines are told not to list it. Cases have a `share` field in the API.
- **Download bundles** on a case, or `GET /v1/cases/{caseId}/export`, gives you the original signed bundles of the whole case in ZIP files of up to 500 MB, with a CSV list. `GET /v1/cases/{caseId}` lists the files under `export` with their exact sizes and links.
- MCP tools `create_case`, `list_cases`, `get_case` and `add_to_case`: an agent can make a case before it captures, put captures into it and write a note for each. Sharing and deleting a case stay with you.
- `@w-r-l/verify` 0.8.0 checks case reports. With `--captures <folder>` it also checks the bundles a report lists and names the ones that fail or are missing. A file that WRL did not sign now fails the check in captures and case reports, and `--origin` finds a signing key that is not in the list of keys yet.
- Docs page [Cases](https://docs.webresourceledger.com/cases/): making a case, notes, the report and what it does and doesn't show, sharing, the download and the API.
- `@w-r-l/verify` 0.7.0 checks file records, WRL's signature and timestamp over the hashes of files that stay with you, such as a chat export. `--without-files` checks a record that is passed on without its files, and large ZIPs without compression are no longer refused.
- A Chrome extension captures the page you are on, a link or all tabs of a window, and copies the verification links. Signing in to WRL is enough, no API key needed. It isn't in the Chrome Web Store yet: [the docs](https://docs.webresourceledger.com/chrome-extension/) have the ZIP and how to load it.
- Qualified (eIDAS) timestamps can be chosen per capture, schedule and site, not only for the whole account: `qualifiedTimestamp` on `POST /v1/captures`, `POST /v1/captures/batch`, `POST /v1/schedules`, `PATCH /v1/schedules/{id}`, `PUT /v1/sites/{host}` and `POST /v1/sites/{host}/check`, and `qualified_timestamp` on the MCP tools `capture_url`, `batch_capture`, `create_schedule`, `update_schedule` and `check_site`. `true` and `false` win over the account setting, `null` follows it. Schedules and site settings return the stored value. The dashboard has the choice on the capture form, the list import, the schedule forms and the site settings. The price is the same.
- `GET /v1/account/usage` gives `qualifiedTimestamps`: how many this period, how many are free and the charge. The Billing page and MCP `get_usage` show them, also when only a capture, schedule or site turned them on.
- The pages CSV of a site has a `latest_http_status` column, so error answers show in the file.
- `GET /v1/sites/{host}` gives `capturedPages`, the pages with a complete capture. MCP `list_site_pages` adds a sitemap line with the counts of the last check and says "1 needs attention".
- `GET /v1/sites` gives each site `capturedPages` (pages with a complete capture) and `sitemapPages` (the pages the last check read in the sitemap, or null). The dashboard's Sites list and MCP `list_sites` show them, so a site reads "36 pages in the sitemap · 2 captured" as on its own page.
- `POST /v1/sites/{host}/sitemap` returns `topOtherHost`, the host most of the left-out URLs are on.
- "What did this page say on" in a page history takes an optional time in UTC besides the day.
- `GET /v1/sites/{host}/history` gives each capture its `bundleHash`, and the page history CSV has `url` and `bundle_hash` columns.
- A site check records the pages on record that the sitemap doesn't list (`lastCheck.notInSitemap`, up to 100, and `notInSitemapCount`); the dashboard notes them on their rows and offers a **Not in the sitemap** filter. Pages whose captures all failed count too.
- An account with a payment method can set up 100 sites, before it was 10. The Sites page says how many are in use ("7 of 10 sites are set up"), refuses the next one before it reads the sitemap and says what to do, as the `409` of the API does. `GET /v1/sites` has `used` and `limit`.
- `stampedPages` and `stampedAt` in the last check of a site, for the pages a sitemap gives one date.
- `keyScopes` in `GET /v1/account/usage`, the scopes of the API key that asks. With a key that can only read, the dashboard shows "You can look at this account, but not capture" in the place of the forms.
- Guides for shops: [Capture a Shopify Shop](https://docs.webresourceledger.com/shopify/), and in [Capture WordPress Pages on Publish](https://docs.webresourceledger.com/wordpress/) a file that has a WooCommerce product captured when its price changes.

### Changed

- An amount of less than EUR 5 really moves to the next bill now, with a line on both bills that says so. The Billing page shows how much of the amount is from earlier bills, and `billing.currentCharges` in `GET /v1/account/usage` has `usage`, the part of this month. A bill of EUR 0.00 sends no email any more. Self-hosters with `OPERATOR_REPORT_EMAIL` get an email every day at 06:00 UTC that lists the bills to send.
- A failed capture says in plain words why, in the dashboard, the API, webhooks, emails and MCP. "The browser tab crashed on this page" replaces "Capture could not be completed" where that is what happened. When a page's files add up to more than 50 MB, the message says how large it is. A site that closes the connection and a fault at WRL have a message of their own. [All messages](https://docs.webresourceledger.com/limits/#why-captures-fail). If your code compares `error` with a text, check it.
- MCP `get_capture` says what to do after a failed capture: try again when that can help, or sign a file the user saved.
- The bundle of a new capture names the page by its title, or by its address when it has none, so ReplayWeb.page lists the pages by name. It said "WRL capture" for each. Bundles made before stay as they are.
- All times on the verification page are in UTC. They were in the time zone of the reader.
- The CSV files you save in the dashboard start with the mark that makes Excel read other alphabets. A script that reads them may have to skip it (`utf-8-sig` in Python).
- The verification page starts with "Verified: unchanged since" and the time in UTC, says when the site answered with an error or no independent authority confirmed the time, what the record can't show, who runs WRL, and that you should save the file. These lines are there without JavaScript. The page also names the ID of the signing key.
- `POST /v1/cases/{caseId}/captures` takes `host` without `createdAfter` and then adds every capture of the website. `createdBefore` alone is still refused.
- **Include my description and notes** in **Make report** is off until you tick it, as on the shared page. `POST /v1/cases/{caseId}/report` still includes them unless you send `notes` as `false`.
- The dashboard, the shared page and the case report show an address in its own letters, for example `/wiki/Ледокол` for `/wiki/%D0%9B%D0%B5...`. Links, CSV files and signed data keep the exact address.
- WRL sends a site one request for a page and no longer two. Only an address that ends like a file, for example in `.pdf`, is still asked first what it is. A file whose address doesn't show that comes from the browser, with `captureSettings.fetchedBy` set to `browser`.
- A comparison of a capture made before this change with a newer one leaves out the response headers and says so (`compared: false`), because WRL recorded them in different ways.
- `GET /v1/captures` has its own rate limit, 30 requests a minute per account. It counted against the 10 a minute for captures before.
- The certification PDF is now a form for the person who signs it, and there are two: `GET /v1/captures/{id}/certificate` for the person who ordered the capture, and `?form=qualified-person` for another qualified person, such as an examiner. Before, it made the signer an officer of Web Resource Ledger. Both have the wording of 28 U.S.C. 1746 for signing inside and outside the United States, and WRL's description of its process is an attachment marked as WRL's. The PDF is cached for one hour instead of a year.
- The two PDF forms for US federal courts say what they are. The one for the person who ordered the capture is a declaration under 28 U.S.C. 1746 and no longer calls itself a certification under Federal Rule of Evidence 902(13). The one for a qualified person is written for Rules 902(13) and 902(14) and asks for training, tests, reasons and known errors. Both take the time from the signed file instead of a time a few seconds later, begin with a page to read first that isn't filed, and describe what WRL does to a page before the screenshot. The addresses and the `form` values stay the same.
- The hash that WRL signs is called "Manifest hash" on the verification page, in the certification forms and in the case report, because it is the hash of the list inside the bundle, not of the WACZ file. The SHA-256 of the WACZ file stands next to it, and is `wacz.sha256` in `GET /v1/captures/{id}`. `bundleHash` keeps its name in the API.
- Files such as PDFs can be up to 25 MB. The limit was 10 MB. WRL holds the file in memory once while it signs and packs it, and no longer several times over.
- Landing page: crawls, schedules with change emails, the Chrome extension, cases and chat exports have their own feature row, and a new question covers chat exports. Two sentences said more than WRL does (a capture has no stylesheets and images, and the process is not "deterministic"). On a phone the header menu no longer runs into the page, and links in texts have the site's color.
- The content policy says who starts a crawl and what limits it.
- A schedule can run every minute (it was once an hour) and have up to 10,000 URLs (it was 100), and there is no limit to the number of schedules (it was 10). `limit` in `GET /v1/schedules` is `null` unless the operator has set a limit for the account.
- `GET /v1/schedules` returns the first 100 URLs of each schedule. `GET /v1/schedules/{id}` returns all of them.
- A schedule with a list of URLs on one host needs one DNS lookup when it is saved, not one per URL.
- A run of a schedule starts up to 10 captures a minute, and at most 10 a minute on one host, so a long list is spread over some minutes. The next run starts only when all pages of the run before have been started.
- A run that doesn't fit into the monthly quota captures the first URLs of its list and leaves out the rest. It used to be skipped as a whole. Captures in progress count as used, also for site checks.
- Pausing or deleting a schedule stops the pages of its current run that haven't been started.
- When the first run of Add a site can't take every page, the form says that the daily check captures the other pages, up to 100 per check.
- The site tree shows a folder with only one page under it as that page, and sorts numbers in paths by value (`/page2` before `/page10`).
- The dashboard's list and sitemap import under Captures points site owners to Sites, which keeps a site's record current.
- When most pages of a sitemap file have the same date, as the products of a Shopify shop or all pages after a build, a site check captures them in turn, each about once a month. Before, it captured up to 100 of them a day without a change on the page. New pages and pages with a date of their own are captured at once, as before.
- A site check takes new pages by the length of their address: the home page, then `/about` and `/pricing`, long blog addresses last. With a limit of 25 you no longer get 19 blog posts and no home page.
- The page of a site says how many pages of the sitemap are not captured, such as "36 pages in the sitemap, 2 captured, 34 not captured".
- Names of schedules, crawls, API keys and webhooks can have any characters, also commas, quotes and umlauts, up to 128 on one line.

### Fixed

- Bills count every capture and every qualified timestamp of the month, from the 1st at midnight UTC. Before, Stripe counted WRL's hourly reports, qualified timestamps were not on the bill, and captures of the last hour of a month were on the next one. `billing.currentCharges` in `GET /v1/account/usage` also has what else is on the next bill. Self-hosters need meters with the formula `sum`, new prices on them, and `STRIPE_EIDAS_PRICE_ID`.
- The code examples in `openapi.yaml` keep their line breaks. Commands of several lines were joined into one, for every tool that reads the file and in the [API reference](https://docs.webresourceledger.com/api-reference/).
- The API reference shows its descriptions as text with code and lists instead of Markdown source, and uses the full width for its tables. Wide tables in the docs and in the privacy policy scroll on a phone instead of making the page wider.
- Accounts with a payment method get `X-Quota-Used` in the answer to a capture, a batch and a file record. The docs promised it, and the header was missing. `X-Quota-Limit` and `X-Quota-Remaining` are only there for accounts with a limit, and the docs say so.
- The refund policy said that there is no subscription and nothing to cancel. It says now what you start when you add a payment method, and how to cancel it.
- Pages that crashed the browser at the screenshot, such as long Wikipedia articles, can be captured. WRL takes the picture of its window now and no longer asks the browser to draw beyond it, which was the cause. If a page crashes the browser anyway, WRL loads it again at once and lets the browser draw it with one pixel per CSS pixel, and after another crash it takes screenshots of 4,000 px instead of 8,000. `render.screenshotScale` says that the screenshot has one pixel per CSS pixel, signed into the bundle, and so do the verification page, the certification PDF and MCP `get_capture`.
- WRL takes no further screenshots of a long page once one of them would show nothing, for example behind a cookie wall. The capture says how far down the screenshots reach.
- After you cancel the paid plan you are on the free plan again, with 200 free captures a month, and you can add a payment method again whenever you like. The account was blocked until now, and **Set up billing** refused it. An unpaid bill still stops captures until it is paid. WRL now says that this is the reason, and the Billing page has a button to pay it.
- Captures in the seven days after a failed payment answer as usual. They were made, but the answer was HTTP 500. The Billing page names the day by which to pay.
- Someone who adds a payment method no longer pays for the free captures of the month before. WRL reported them to Stripe, which counted them in the new month.
- The button in the emails about the free limit, invoices and failed payments opens the Billing page. It led to an error or to the list of captures.
- A change in the cookie or privacy notice of a well-known consent tool, such as OneTrust, Cookiebot or Usercentrics, no longer counts as a change of the page. These notices depend on the city WRL opens the page from, so pages were reported as changed that nobody had edited. They start no new version, send no email or webhook event, and don't put a capture into a case. The capture, its text and its text hash still have the notice. The page history now has a `textHash` for each capture. See [Cookie and privacy notices](https://docs.webresourceledger.com/sites/#cookie-and-privacy-notices).
- The comparison of two captures compares the text also when the HTML is larger than 2 MB. Before, two versions of a large product page said "0 words removed, 0 added" and "No HTML changes".
- What WRL did not compare says "not compared" with the reason, in the dashboard and in MCP `diff_captures`, and has `compared: false` in the API: HTML over 2 MB, a text over 500 KB, and what one of the captures doesn't have. Two different PDF files are no longer "unchanged".
- A page that is as high as the window and scrolls inside a box, such as docs.stripe.com, has everything in the box in its screenshot, up to 8,000 pixels. Before, the screenshot ended with the window, and the record said that it showed the whole page.
- When a part of such a box is still hidden, the capture says so: "Part not shown" in the dashboard and in lists, a sentence on the verification page, in the certification PDF and in MCP `get_capture`, and `render.scrollBox` and the warning `inner_scroll` in the API.
- A popup over a page no longer leaves the rest of the screenshot blank. On some shops everything below the first screen was missing, and the capture still said "full". The screenshot now shows the popup where a visitor sees it and the whole page below it.
- A capture says when a part of its screenshot is blank although the page has text there: it is partial, and `render.screenshotBlank` has the stretches, signed into the bundle. The verification page, the dashboard, the certification PDF, MCP `get_capture` and `npx @w-r-l/verify` 0.10.0 say so. The text of such a capture is complete, so WRL compares it and reports changes as usual.
- The screenshot after a cookie banner was declined no longer shows a banner that stays open for some seconds to confirm the choice. WRL waits up to 4 seconds more until it is gone.
- On a phone and at 400% zoom the dashboard's header fits, also with a long email address: the name is cut with "..." where "Sign out" covered **Captures** and **Crawls** before. Long capture IDs and addresses wrap on the page of a capture and in a comparison.
- Going back with Shift+Tab no longer hides the button or link you are on behind the header. The borders of fields and buttons and three small texts in the dashboard have enough contrast.
- Crawls and schedules get their turn when WRL is busy. When fewer pages could start than accounts were waiting, a run could stand still for as long as the others ran, for example a schedule next to a long crawl. The next page is now one of the account with the fewest pages in progress, then of the one that has waited longest, and the runs of an account take turns in the same way.
- The time left of a crawl comes from the pages it has started so far. Before, it was counted from now at the best possible pace, so a crawl that stood still said "About 1 minute left" all the time. When none of its pages can start, the crawl says "Waiting for other captures", in the API `waitingForOthers`. The numbers name the pages over the page limit on their own: a crawl of at most 25 pages no longer says "100 waiting".
- A screen reader is told once that a capture runs and once that it is complete or failed. Until now it was told each second, and nothing at the end. In a comparison of the HTML the added and removed lines are named.
- After you revoke a key, add a capture to a case, capture a list, make a report, or create or delete a schedule, the keyboard focus stays on the button or goes to the list. It used to be lost.
- The page of a capture has the captured page's title, or its address, as its heading and in the browser tab. It was the capture ID before.
- **New case** on the page of a capture puts that capture into the new case. The case used to be empty.
- WRL's emails have headings, one for each page in a list of changes, and the **Compare** links name the page.
- A verification link that is wrong or cut off opens a page that says so in a browser. It used to show JSON. Programs still get JSON.
- An address that doesn't exist on the website or in the docs shows a page with links to where you may want to go. It used to show an empty page.
- A capture in a phone's window no longer makes a new version of a page nobody edited. WRL compares a capture only with the last one in a window of the same size, and each size has its own versions. The page history, **Recent changes**, the CSV and MCP name the window when it isn't 1,280 by 720 (`viewport`). A capture on which the site refused WRL (HTTP 401, 403, 429 or 503) or showed only a login form is no version either. The history lists it under **Captures without the page** (`withoutPage`). The same goes for change emails and `capture.changed`.
- One line that is no address no longer costs a publish hook call all its pages. WRL captures the pages it can read and lists the others under `rejected` with the reason. Before, a name like `"preis\303\274bersicht.md"` from `git diff` turned the whole call into a check of the sitemap. When WRL can't use any address, and for `url` instead of `urls`, the answer is `400` and says what is wrong. The answer is `202` only when something was started, otherwise `200`. The GitHub Actions guide has a line that keeps umlauts in file names.
- The whitepaper, the Data Processing Agreement, the subprocessor list and the privacy policy say the same about where your data is stored: in Cloudflare's region Eastern Europe, without a guarantee from Cloudflare. They gave four different answers before.
- The whitepaper and the privacy policy say who is responsible for which data: WRL for your account data, you for the personal data in what you capture. The terms list what WRL stores about your account. They said it stores no identity beyond the API key.
- The privacy policy, and **Share** on a case, say that each capture has a public link of its own, which keeps working after you turn off the link of the case.
- The [retention page](https://docs.webresourceledger.com/security/data-retention/#download-everything) has a way to export your captures that works, from the dashboard and with the API. It no longer mentions prepaid captures, which don't exist. The footer of the docs links the Data Processing Agreement and the subprocessors.
- A capture has the same time everywhere: when WRL made it, as on the verification page. The site pages, the page history, the list to compare a capture with, both CSV files and the change emails gave the time the capture was requested, up to six minutes earlier, and called it the capture time. A capture's page now has "Captured" and "Requested". In the API, page histories and comparisons have `completedAt` next to `createdAt`, and `firstSeenAt`, `lastSeenAt`, `firstCaptureAt`, `lastCaptureAt`, `lastChangeAt`, the `at` of a change, and the `at`, `since` and `before` parameters go by it. `createdAt` is still the time of the request.
- The page of a site says what WRL does for it instead of "Kept current: on publish and by a daily check". The daily check captures new pages and those the sitemap dates later than their last capture, so a page whose date in the sitemap never changes was not captured again, and nothing said so. It says now what the check misses, when the publish hook was last called, and offers **Capture all pages on a schedule**, which shows its cost before you save it. MCP `list_sites` has the same facts.
- Settings says what the storage number is: the new storage of this month. "Storage 9.8 GB of 32.2 GB. Resets Jan 1, 2027" read as if captures were deleted then.
- A comparison of two captures whose text is mostly different shows the old and new passages whole, next to each other, and the screenshots first. Old and new words alternated one by one. Small changes still have their words marked.
- Rows copied from Excel or Google Sheets can be pasted into the box for a list of URLs, and into the forms for crawls and schedules. WRL takes the cell that is an address. It used to glue the cells together and capture addresses that don't exist. When the list goes into a case, the other cells become the note of the capture. WRL asks before it captures an address with a space in it.
- "I agree to the Terms of Service and Content Policy" in the dashboard leads to the terms and the policy. The links answered 404. There is one text at one address now, https://webresourceledger.com/terms and https://webresourceledger.com/content-policy, and the verification pages, `GET /health` and the `Link` header name it.
- The docs and the landing page no longer say what isn't so: that no trust in WRL is needed, that the bundle has the page's images, style sheets and network traffic, that all captures are made in the United States, that WRL fulfills section 8.1.1 of the SWGDE guide, that two captures can have the same bundle hash, and that a list of 25 URLs is done after three minutes. They name FRE 902(13) next to 902(14) with the written notice both need, and people next to software.
- The website, the docs and MCP call the two PDF forms for US federal courts what they are, a declaration of the person who ordered the capture and a certification by a qualified person. They no longer say that a capture proves what a site showed, that the same page always gives the same capture, or that WRL covers the whole chain of custody. The rule that every EU member state recognizes a qualified timestamp is cited as Article 24a(6) of the eIDAS Regulation, where it is since 2024. The report of `npx @w-r-l/verify --legal` (0.10.1) says that it describes the check and not how the page was captured.
- The READMEs in the downloads of a case and of a crawl's list say how to check them without a network and without WRL: which key to save, where it is, its ID and the command. The docs have the same under [Check without WRL](https://docs.webresourceledger.com/verification/#check-without-wrl).
- The certification PDF says what the capture shows and what it doesn't, as the verification page does: how much of the page the screenshot shows, what WRL did with a cookie banner, what covered the page, and whether the site answered with an error. It names the time and the authority of each timestamp, and no longer says that keys are kept in hardware or that records can't be deleted. It no longer calls every screenshot "full-page", and long addresses are printed in full, inside the margins. The terms, the content policy and the API description say how far down a screenshot goes, too.
- `npx @w-r-l/verify` 0.10.0 notices a time that somebody changed inside a timestamp, and calls a timestamp qualified only when the authority on the EU Trusted List signed it. Versions up to 0.9.0 passed both. WRL's own timestamps are genuine and no file has to be made again. Check important files again with 0.10.0. A file without a timestamp still passes, and the first line says that the date is stated by WRL only; `--require-timestamp` makes that an error.
- The verification page of a capture with a qualified timestamp names both authorities, each with its time. Until now it named only DigiCert, which didn't make the qualified one. `verify_capture` in MCP names both too.
- WRL stores a timestamp only when it has the number WRL sent with the request and was not changed since the authority signed it.
- The response headers of a capture are the ones WRL's browser received with the page. WRL used to fetch them in a separate request, and when Cloudflare couldn't reach the site with it, WRL signed Cloudflare's error answer (status 525) as the site's. The file also says which address the headers belong to (`url`), and `captureSettings.headersSource` is `browser`. The verification page and the certification PDF of older captures say that their headers are from a separate request, and the PDF of a capture without headers says that they were not recorded.
- A text file that WRL's browser received, for example JSON behind a redirect, keeps the bytes the server sent. Characters outside ASCII could be stored in another encoding.
- Signing in with an emailed link works. The button on the page the link opens answered 403 in every browser, since the feature came out in October: the page told browsers to keep its origin to themselves, and the server then refused the form.
- `GET /v1/captures?url=` and MCP `list_captures` find addresses of any length. From 50 characters on the answer was 500, and **Compare with another capture** said "Could not load captures." The filter takes `%`, `_` and up to 2048 characters now, as they are in captured addresses.
- **Load more** on the Captures page stopped for good when a request failed, and the reason was at the top of the page. It now brings 100 rows at once, comes back after an error and says next to the button what went wrong. When there were too many requests in a minute, it waits and goes on by itself.
- Opening several captures in a row no longer shows the sign-in form. The dashboard asks for your session on every page, and these requests used up the limit of 10 sign-in attempts a minute that everybody behind one IP address shares. They have a limit of their own now, 60 a minute for each signed-in browser.
- The dashboard shows the sign-in form only when WRL says that nobody is signed in. If WRL is busy, has a problem or can't be reached, the page says so and tries again by itself. If signing out fails, it says that you are still signed in.
- The welcome page has a **Try again** button when your first API key could not be loaded.
- **Compare with another capture** lists every capture of the page, up to 5,000. It stopped at 20, and could not load the list when the address has a `%` or a `_`.
- The page list of a site could show more versions than captures, such as "55 captures · 56 versions". It happened when older captures of the page had been deleted. The number is now the same as in the page's history, in the dashboard, in `GET /v1/sites/{host}/pages` and in MCP `list_site_pages`.
- Cookie settings whose "Save" button is in a bar at the edge of the dialog are saved. On tradingview.com WRL opened the settings, didn't see the button and left the dialog open over half the page. Settings that WRL opened and can't save are closed again.
- WRL reads "Nicht erlauben" as a refusal and "Verwalten" as the way to the settings. On de.tradingview.com it accepted all cookies.
- The HTML of a capture no longer has WRL's own `data-wrl-wall` attributes on buttons that stayed on screen after a cookie wall was answered.
- A PDF that only the browser gets, because the site turns WRL's own request away, reaches WRL in slices. It came as one long text that took many times the size of the file in memory.
- Sections that a page draws only while they are in the window are in the screenshot. WRL makes the window as high as the page, up to 8,000 px, before it takes the screenshot. On aljazeera.net everything below the first screen was blank. `render.windowHeight` says how high the window was.
- A page that is too heavy for a screenshot of the whole page is captured as partial with a screenshot of the part in the window. A page that stops answering after its cookie banner was answered keeps the screenshot and the HTML from before that. Both failed after four attempts until now. `render.screenshotFallback` says which one it is, on the verification page, in the dashboard, in the certification PDF, in MCP `get_capture` and in the signed bundle.
- A second or later attempt at a page takes the screenshot at one pixel per CSS pixel. At two, a page with many ads could crash the browser's tab on every attempt, and the capture failed. On merriam-webster.com that happened in 4 of 5 captures.
- A page that asks again at once for each request WRL blocks no longer keeps the browser busy for minutes.
- `render.overlayCoverage` counts open dialogs that lie over the page without being fixed to the window themselves. It was 0 on Facebook, on Threads and on news sites whose popup covers everything.
- A cookie banner that was declined and then gave way to an offer to subscribe is no longer reported as `success`. `captureSettings.consent.result` is `paywall`, and the verification page and MCP `get_capture` say what happened.
- A site that refuses WRL's browser is named as the reason: "The site refused WRL's browser (HTTP 403)" instead of "The browser showed an error page instead of the site".
- An address with `http://` whose site has no working https fails once, with that reason. Chrome no longer opens such sites by itself, and WRL tried four times and said "Could not navigate to the target URL".
- Cloudflare's block page ("Sorry, you have been blocked") fails the capture, as its bot check does. It was signed as a complete capture.
- WRL's browser names its own version in the user agent. It named Chrome 119, a version from 2023, whatever browser ran.
- The dashboard no longer breaks when its address changes while the sign-in check, the terms or the welcome page is on screen.
- A sitemap that is written to be slow to read can no longer hold up a site check or `POST /v1/sitemap`. A file of 5 MB takes less than a tenth of a second.
- A page whose own script or meta refresh goes on to another host is followed there and captured, with that address in `render.finalUrl`. Until now WRL blocked the move, and the capture failed with "The browser showed an error page instead of the site". When the page moved some seconds after it had loaded, WRL signed the browser's error page as a complete capture; a page that ends at an error page now always fails.
- A redirect to another host ends only where a URL to capture may point: a private address, or one on Google's list of dangerous sites, fails with "The URL redirects to an address WRL does not capture".
- When a page moves on while WRL works on it, the screenshot is taken again, so it shows the page the HTML is from.
- WRL no longer takes a link such as "User Agreement" for the accept button of a cookie banner. On reddit.com the capture said that WRL had accepted cookies when it had only opened that link and come back.
- The emails from WRL show their type and their buttons as designed. The label of a button was dark blue on dark grey, and the text fell back to another typeface.
- `@w-r-l/verify` shows the signing time from the signed manifest. It used to show a field that the signature does not cover, so a changed date went unnoticed unless you compared it with the timestamp. A ZIP with two entries of the same name now fails, and files that the manifest of a capture does not list are mentioned.
- A capture ends as failed, with the reason, when its host no longer resolves or resolves to a private address. It used to stay pending for a day.
- The dashboard no longer says "Please wait 60 seconds and try again" when the monthly quota is used up. The message with the reset date stays.
- The page of a site the account has no captures of no longer shows Settings, the pages CSV, the filters and the search, and offers **Set up this site**.
- Add a site offers the www name (**Use www.example.com**) when the sitemap of a bare host such as `example.com` can't be read.
- The page history's answer for a date gives both captures their `httpStatus`, and MCP `get_page_history` names a capture of an error answer (`error answer HTTP 429`), as the dashboard does.
- A page that the last check left for later and that was captured since no longer shows "Out of date".
- Settings of a site without settings shows **Check the sitemap now** and the stop section right after the first save, not only after a reload.
- Docs: a long address in the text no longer makes a page wider than a phone, as on the page about sellers and listings.
- Sites docs match the code again after the changes since 1.7.0: 24-hour times and current counts in the deploy article, the history's Capture again button, the first daily check in the WordPress guide, the third case of a partial capture, the HTML hunk shape in `diffCaptures`, and how Compare treats large pages.
- MCP `list_site_changes` names the HTTP status of a change to an error answer (`HTTP 429`), as the dashboard does.
- Sites and MCP details from the live test: Settings errors name the fields as the page does, emptied number fields are refused instead of saved as 0, `last.verifyUrl` in `GET /v1/sites/{host}/pages` is `null` for a capture that is not complete (it answered 404), MCP `check_site` with an empty `urls` list starts nothing as the API does, the history `sameText` is `null` when there is no capture on one side, a 413 answer has the title "Content Too Large", and the row button is renamed after a click.
- An `http://` page and its `https://` twin no longer look the same: the site tree and MCP `list_site_pages` mark the http page "(http)", and its history heading keeps `http://`.
- Add a site no longer treats a site that is set up already like a new one (it offered a first run with a cap of 100 and turned the daily check on): it says how the site is set up and links to its page.
- The site page keeps refreshing until a check's captures have completed (it stopped once the sitemap was read). Saving Settings with the daily check turned on says that the first check runs within a few minutes and how many pages it may capture. Add a site offers **Turn on the daily check** when every page is captured already. The queued line names the time of the next check when the last one is under 5 minutes old, the last check line says "2 captures started", Add a site forgets a sitemap address typed for another host, and Settings updates "Kept current" after the hook changes.
- Captures of `http://` pages no longer fail with "Could not navigate to the target URL": the browser's move from `http://` to `https://` on the same host name is allowed, so a sitemap with `http://` addresses can be captured. Moves to other host names, downgrades and other ports stay blocked.
- **Add a site** reads "Close the form" while the form is open, and its intro no longer touches the first field.
- Sites polish: an ended verification says "Ownership verification ended.", the Sites list writes "1 page needs attention.", times use a 24-hour clock, a version with one capture shows it in place, the date answer's second link is "Verification page of the later capture", back links and the unknown-site hint use the theme colour, text links get the dashboard's focus ring, and Add a site no longer repeats the page count before anything is captured.
- The **Changed** filter shows its number, and after **Show older changes** focus moves to the first new change.
- A site's header counts as captured only pages with a complete capture and says how many are not in the sitemap; the capture page shows times in UTC like the Sites pages, and the page history's date answer writes the day as "Nov 20, 2026 (UTC)".
- A capture of an error answer (HTTP 400 or above) is named as such in the page history, Recent changes and the answer to "What did this page say on"; `GET /v1/sites/{host}/changes` gives each change its `httpStatus`, and the history CSV has an `http_status` column.
- The history of a page whose captures failed offers "Capture again", as the site tree does, lists each attempt's reason with a "Why?" link and tells screen readers "No capture yet."; "Why?" for Partial and HTTP errors leads to the verification docs, and docs links from the Sites views open in a new tab.
- Add a site no longer answers "The sitemap lists 0 pages" when the sitemap's pages are on another host name: it says so and offers that name. It also says that it turns on the daily check, and the last check line gives the reason pages were left out.
- Compare no longer times out on large pages: the HTML comparison of two captures over 200 KB goes line by line (milliseconds instead of over a minute for two 1.5 MB pages) and cuts lines at 2,000 characters, and the dashboard shows the text, screenshots and headers first and loads the HTML on its own.
- The Sites views name the home page "/ (home page)" instead of a 4 px "/" link, say only what will happen after a capture or a check starts, and wrap long addresses in the headings of a page history and of Compare.
- A plain-text publish hook body such as `status: done` now asks for a check instead of being rejected; only lines that start with `/`, `http://` or `https://` count as page addresses.
- On a site page, screen readers now hear the same counts as the header (pages in the sitemap, captured, needing attention) instead of the number of captured pages alone.
- The `check_site` MCP tool says a check starts within about a minute, as the API and dashboard do, instead of within a few minutes.
- An empty address in a call to the publish hook, such as `{"urls": [""]}`, is listed under `rejected`. Before, WRL captured the home page.

## [1.7.0] - 2026-11-29

### Added

- `GET /v1/sites` lists sites with settings first, with `keptCurrent` (`onPublish`, `dailyCheck`), `attention` and `ownership`, and includes sites with settings and no capture yet. The dashboard shows them under Your sites with a second line, the rest under Other websites you captured; MCP `list_sites` adds the same line.
- `POST /v1/sites/{host}/sitemap` counts the pages of a site's sitemap as a check reads it (50 child sitemaps, 5,000 URLs, only the site's host): `pages`, `newPages`, `withLastmod`, `otherHosts`, `truncated`. Captures nothing, creates no settings. Add a site uses it, so a large sitemap index is no longer quoted from 10 child sitemaps and 200 URLs, and the first run is quoted for the pages without a capture.
- Dashboard: Download pages (CSV) on a site's page, one row per page with state, counts, dates and the latest verification link.
- Captures made before change detection ran for every capture get their text hash in the background, oldest first, so their page histories show real versions. Until a capture is compared, `at.sameText` in the page history is `null` instead of `true`. The date answer in the dashboard links the verification pages of both captures.
- Dashboard: a site without settings offers Set up this site (Add a site with the address filled in) in place of a check that set it up with a cap of 100 and captured without showing a number; a site with settings has Check the sitemap now with its cap. While a check is queued the site page says so and updates every 15 seconds. `settings.checkRequestMax` shows the cap of a queued check.
- First-run email: when the first run of a site (Add a site, or `POST /v1/sites/{host}/check` with `maxCaptures`) is done, one email says how many pages were captured and how many failed. Switch `site_first_run` (migration 0029).
- Recent changes across a site: `GET /v1/sites/{host}/changes` lists the captures whose text differs from the capture of the same page before, newest first, with version and comparison link; `since`, `limit` and `before` narrow it. MCP `list_site_changes` and a Recent changes list on the site's page in the dashboard show the same.
- `POST /v1/sites/{host}/check` takes `{"maxCaptures": n}` (1 to 1,000) for the next check only. Add a site in the dashboard uses it for the first run, which used to save its page count as the site's `maxCapturesPerCheck`, so every later check could capture that many pages (migration 0028).
- Site ownership emails: a 30-day check that doesn't find the token tells the owner what WRL saw at the file and the DNS record and when it looks again (check 1 or 2 of 3), and the third miss sends a last email that the verification ended. A check the owner starts sends nothing. The switch is `site_ownership` in the notification preferences (migration 0027).
- Dashboard: the site's Settings page has an Ownership section to get the token, put it in a file or a DNS record, check it and remove the verification. `ownership.unreachableSince` in `GET /v1/sites/{host}` says since when the 30-day checks got no answer from the site.
- Site ownership: `POST /v1/sites/{host}/ownership` gives a token (`wrlv_...`) to put on a line of `/.well-known/wrl-site-verification.txt` or in a TXT record at `_wrl.{host}`, `POST /v1/sites/{host}/ownership/check` looks for it and says what it saw at each place, and `GET /v1/sites/{host}` shows `ownership` with its status (`pending`, `confirmed`, `failing`, `ended`). A confirmed host is checked again every 30 days; a host that can't be reached is tried daily and counts after 7 days; three counted misses end the verification. Ownership has its own table, so `DELETE /v1/sites/{host}` leaves it alone.
- Emails for sites: the weekly digest has a part per site with settings (captures, pages whose text changed with the first five named, new pages, pages that need attention), and the new "Site check problems" email says when a check left pages out or could not read the sitemap on three checks in a row, at most once a month per site, with its own switch (`site_check_problems`).
- Text diff: `GET /v1/captures/{baseId}/diff/{targetId}?include=text` compares the page text without markup, scripts and styles, word by word, so a changed price shows as one removed and one added word. The dashboard comparison has a Text Changes section, and MCP `diff_captures` lists the changed words.
- Webhook event `site.check_complete`: after each site check, what it read from the sitemap, how many pages were new or changed, how many captures it started and how many it left for the next check, or why the sitemap could not be read.
- Site checks find edited pages: a page whose `<lastmod>` in the sitemap is later than its latest capture is captured again, after the pages with no capture and most recently changed first, within the cap. A date without a time counts from the start of that day in UTC. `lastCheck` gains `changedPages`, `withLastmod` and `allStamped` (the sitemap may stamp every page with the build time). The dashboard says when the sitemap has no last-modified dates and shows pages left for a later check as Out of date.
- Page history: `GET /v1/sites/{host}/history?url=` lists a page's versions (runs of captures with the same text) newest first, with first and last seen, each capture's source (`publish`, `check`, `schedule`, `request`) and verification link, and a comparison with the version before; `at` says what the page showed on a date. The dashboard's site tree opens a page's history, with the date question and a CSV download, and the capture page links to it. MCP `get_page_history`.
- Dashboard: Add a site reads a site's sitemap, says how many pages it lists and what capturing them costs, and captures them in the background with a daily check turned on. A site's Settings page sets the sitemap, daily check, captures per check and delay, creates, copies, replaces and turns off the publish hook, and shows its last call; the site view says how the site is kept current with the last check's result, has Check for changes now, and lists pages a check left for later as Not captured.
- Capture on publish: `PUT /v1/sites/{host}` stores a site's settings (sitemap, daily check, captures per check, delay), `POST /v1/sites/{host}/hook` gives a hook URL a CMS or deploy pipeline calls after each publish (`POST /v1/hooks/site/{token}` with the changed URLs, or with no URLs for a check), and `POST /v1/sites/{host}/check` reads the sitemap and captures pages that have no capture yet. MCP `check_site` does both. See /capture-on-publish/.
- Dashboard: a Sites view lists the websites you have captures of and shows each one as a tree of pages, with captures, versions, last text change and the state of the latest capture per page, folder totals, filters for pages that need attention or changed, and a search by path.
- Sites: `GET /v1/sites` lists the websites (hosts) you have captures of, `GET /v1/sites/{host}` gives a site's totals and pages per state, and `GET /v1/sites/{host}/pages` lists its pages with captures, versions of the page text, last change and the state of the latest capture. MCP has `list_sites` and `list_site_pages`. New docs page: [Sites and Page History](https://docs.webresourceledger.com/sites/).
- Change detection for every capture, not only scheduled ones: each capture is compared with the previous complete capture of the same URL in the account. `changeSummary` gains `text.changed` (did the page's text change, ignoring markup, scripts and comments), the `capture.complete` webhook gains `changeDetection.summary.textChanged`, and the dashboard's Changed and Unchanged badges now follow the text. Captures with only a new script or a different response header now show Unchanged.
- `GET /v1/captures` takes `host` to list the captures of one host, `http` and `https` together (`example.com`, or `example.com:8443` with a port that isn't the default). Unlike the `url` prefix filter, `example.com` doesn't match `example.com.evil.test`. MCP `list_captures` takes `host` too.
- `render.overlayCoverage` records how much of the browser window elements fixed to it (popups, backdrops, fixed headers) covered when the screenshot was taken, and `render.paywallSignals` what on the page says it is behind a paywall (`isAccessibleForFree`, `piano`, `paywall-element`). Both are signed into `captureQuality`; nothing is closed. The verification page captions a screenshot covered 30% or more and lists paywall signals under the checks, and MCP `get_capture` mentions both. A failed consent step now says why in `captureSettings.consent.failureReason` (`timeout`, `optOutFailed`, `error`).
- Watch lists: a schedule can capture up to 100 URLs per run. `POST /v1/schedules` and `PATCH /v1/schedules/{id}` take `urls` instead of `url`, every schedule now returns `urls` (one entry for a single-URL schedule), and each URL gets its own capture with the schedule's ID, compared only with earlier captures of the same URL. Each URL counts against the monthly quota; when the quota left can't cover every URL due, the run is skipped. The dashboard takes one URL per line, and MCP `create_schedule` and `update_schedule` take `urls`.
- Images a lazy-load library fills in once they scroll into view (an empty placeholder in `src`, the image in `data-src` or `data-srcset`, as lazysizes does on spiegel.de) are filled in by WRL when they are inside the screenshot, so the screenshot shows them instead of empty boxes. `render.lazyLoad` records `imagesFilled` and `scrollCutShort` (the scroll stopped at its 10-second limit).
- Free Link Rot Checker at webresourceledger.com/tools/link-rot-checker: paste up to 100 URLs and see which work, redirect, are gone, are unclear (401, 403, 429, 5xx) or time out, with every redirect hop, a CSV download and a link to share the run. No account; `POST /tools/link-check` takes 10 URLs per call, checks every hop with the capture URL safety checks, and is limited to 60 calls a minute per IP. It is not part of the versioned API.
- A consent wall autoconsent has no rule for (lemonde.fr, corriere.it, nu.nl, kleinanzeigen.de) is answered by WRL itself: its decline button, else its settings with every choice unticked, else, when it offers no way to decline, its accept button. `captureSettings.consent` then has `library: "wrl-consent-wall"`, the `route` and the `button` clicked; an accept is recorded as `result: "accepted"` and the verification page says the capture accepted cookies. A button that declines by taking out a subscription is never clicked.
- A URL that answers with a file instead of a web page (2xx, content type not HTML: PDF, JSON, images, plain text) is fetched and signed byte for byte without a browser, up to 10 MB: the `resource` artifact (served as `application/octet-stream`), `captureSettings.method: "fetch"`, `render.contentType` and `render.bytes`. A PDF used to fail as a blank page.
- `POST /v1/captures` takes an optional `viewport` (`{"width": 390, "height": 844}`, width 320-1920, height 320-1440 CSS pixels; default 1280 by 720). Past 1280 px wide the screenshot covers less height, so it never holds more pixels than a 1280 by 8000 one.
- `captureSettings.viewport` records the window size of every new capture, signed into the WACZ bundle, and the verification page, dashboard, certification PDF and MCP `get_capture` show it. `captureSettings` is now present on every new capture.
- `PATCH /v1/webhooks/{id}` pauses (`active: false`), resumes or changes a webhook's URL, events or name without a new secret.
- `POST /v1/webhooks/{id}/redeliver` with a `captureId` sends that capture's event to the webhook again, built from the capture's current state, for events whose retries ran out or that came while the webhook was paused.
- `DELETE /v1/admin/captures/{id}/quarantine` releases a capture the nightly Web Risk re-scan quarantined, and with `scope=url` every quarantined capture of the same URL. The nightly re-scan doesn't quarantine a released capture again.
- WRL acts on bounces and spam complaints that Resend reports through `POST /v1/resend/webhook`: after a permanent bounce the notification address no longer counts as verified (notification emails and email sign-in to it stop until it is verified again); after a complaint every notification type is turned off and sign-in keeps working. A temporary bounce changes nothing.
- The verification page captions a screenshot taken while WRL held requests back ("WRL held back 236 requests the page started while the screenshot was taken, mostly ads"), and MCP `get_capture` says the same. `@w-r-l/verify` 0.6.0 shows it as a note and as `capture.quality.requestsHeldBack`, and names the size limit when a partial capture stopped there (`sizeLimitReached`).
- `render.requestsHeldBack`, also signed into `captureQuality`: how many requests the page started while WRL took its screenshots. WRL now holds those back, after the page has loaded, settled and been scrolled, so a screenshot no longer waits for them; on ad-heavy pages that was hundreds of ad requests and up to 90 seconds. An ad slot that would only have filled then is empty in the screenshot.
- An account without a payment method gets an email when its captures have used 8 of its 10 GB of free storage, once a month, under the "Approaching limit" preference.
- An account without a payment method gets an email when a batch is refused for asking for more captures than are left, with how many are left, once a month, under the "Limit reached" preference. Before, only the `429` said so.
- A capture records where WRL's browser went out to the web, as `captureSettings.browserLocation` with the Cloudflare data center (`colo`, for example `LAX`) and the country (`country`, `US`), read from Cloudflare's trace page inside the browser and signed into the WACZ. Cloudflare picks the place, so far always in the United States, and it can change what a site shows: in November 2026 three sites showed WRL a cookie banner in Los Angeles and none in Dallas. The verification page ("Captured from" under Capture details), the dashboard, the certification PDF and MCP `get_capture` and `verify_capture` show it. Captures made before have none.
- Self-hosted deployments can delete old captures: with `CAPTURE_RETENTION_DAYS` set, the per-minute cron deletes up to 100 captures an hour that were created more than that many days ago, each with its R2 objects and threat checks. Unset, captures are kept, as before. The hosted service leaves it unset; its staging environment sets 30.
- `DELETE /v1/admin/tenants/{tenantId}/captures?confirm={tenantId}` deletes up to 100 of a tenant's captures per call, oldest first, and keeps the account; the answer says how many are left.

### Changed

- "Set up billing" in the dashboard shows Stripe's payment form in the billing section (Stripe Embedded Checkout) instead of sending you to checkout.stripe.com; Stripe sends you away only when a payment method needs its own page. The dashboard's `POST /v1/billing/checkout` takes `"uiMode": "embedded"` and then answers with `clientSecret` and `publishableKey` instead of `url`. Without `uiMode`, or without a configured publishable key, it answers with the hosted page's `url` as before. The billing portal ("Manage billing") still opens on Stripe's site.
- A page whose responses add up to more than 50 MB is captured as partial, with `render.sizeLimitReached` set to `true` (also signed into `captureQuality`, and shown on the verification page and in MCP `get_capture`), instead of failing with "Page exceeded 50MB size limit". WRL blocks the requests after that point for the whole capture; before, a page that passed 50 MB while WRL scrolled it was captured as full.
- A page whose rendered HTML is longer than 15 million characters fails with "The page's HTML is larger than 15 MB, more than WRL can sign in one capture", checked before the HTML is read into the Worker.
- `GET /v1/captures/{id}` and `GET /v1/captures/{id}/status` called without an API key share the per-IP limit of 60 a minute with verification, artifact and certificate downloads, and answer `429` with `Retry-After: 60` past it. With a key they are not limited there.
- Every API response carries `X-Robots-Tag: noindex`, so search engines don't list verification pages, artifacts or capture records.

### Fixed

- Dashboard site header: once a check has read the sitemap it counts "36 pages in the sitemap · 2 captured" instead of "2 pages" above a tree of 36; a site that is not kept current says "34 not captured" instead of "left for the next check"; Not captured shows 100+ when the left-out list was cut at 100.
- Dashboard Sites polish: links in Recent changes, page histories, the date answer and settings use the theme colour; a Recent changes line has its time and separators; "1 needs attention" in the live region; a page history's tab title names the page; an empty Changed filter says no page has changed yet; capture rows say "complete render" and "partial render"; the hook section says the URL cannot be shown again; an unknown host points to its www or bare twin; the text comparison box is focusable; the date field stops at today.
- `GET /v1/sites/{host}/changes` and MCP `list_site_changes` skipped a change when a page ended between two changes with the same time, because `before` is strictly earlier. A page now takes every change at the time of its last one.
- A publish-hook call or check request that arrived while a check of the site was running was lost: the check stored its own start time, which was later than the kept request, so no further check was due, and a `maxCaptures` sent with it was cleared. The newest request time is stored now, and a cap that came in during the check stays for the next one.
- Docs for site owners checked against the code: WordPress and GitHub Actions pages no longer say a check skips updated pages (it captures pages whose `<lastmod>` is later than their latest capture), first runs use `maxCaptures`, `limits.md` has a Site Limits section, `leftOut` reasons, `changeDetection` for site captures, the hook's 404 and 405 answers, the MCP site tools in scope troubleshooting, missing 400 and 403 answers in the OpenAPI spec, and smaller corrections across 13 pages.
- Dashboard dates on the Sites pages and in Compare are in UTC, like the page history and the capture records. The site tree showed the local day, so a capture late on Nov 25 (UTC) read Nov 26 there and Nov 25 in its history; Compare showed local time with no zone.
- Dashboard Compare for two captures of one page links back to that page's history and marks Sites, has a heading with the URL, leads the summary with the text result, shows Text Changes above the screenshots, and names the columns Earlier capture and Later capture instead of Base and Target.
- Dashboard Sites views for keyboard, screen reader and phone: main actions are filled buttons, the pressed filter shows in the primary colour, the navigation and filters wrap at phone width, focus moves to the heading of each Sites view, "Show N captures" opens and closes, capture links are named by their visible date, links that open a new tab say so, Sites links reach 4.5:1, and the text comparison labels removed and added words for screen readers.
- Dashboard Sites: pages that failed, answered with an HTTP error or rendered in part have Capture again and a Why? link, pages in the sitemap without a capture have Capture now (also on the page history, which hides its CSV and date question until a capture completes); the site page links Set up when it is not kept current and notes a confirmed or failing ownership; Find a page takes a full URL; the empty list points to Add a site; the ownership section says what verification is for and links the docs, and a pending verification is cancelled with Cancel verification.
- A verification page opened on `verify.webresourceledger.com` showed no screenshot or render details: the verify host refused the keyless capture record (`GET /v1/captures/{id}`) the page loads from its own origin. It serves it now.
- WACZ bundles open in ReplayWeb.page again: it showed "Archived Page Not Found" because `indexes/index.cdxj` named the WARC `archive/data.warc` instead of `data.warc` (WACZ names files relative to `archive/`), and because the record with the page's response headers, indexed under the page's URL and timestamp, took the page's place in the replay lookup. The headers record stays in the WARC and is no longer indexed. ReplayWeb.page shows the captured HTML without the page's stylesheets and images, which WRL doesn't store. Bundles made before this fix are signed as they are and still don't replay.
- A file the browser receives as a download (a zip, for example) is fetched directly and signed, or fails at once with "The file is larger than 10 MB, more than WRL fetches in one capture", instead of being tried 4 times and failing with "Capture could not be completed". This happened when WRL's header check of the URL took more than 3 seconds.
- A PDF that the browser opens in its viewer is recorded as a file even when the browser's navigation returns no response for it; a 24 MB PDF failed as "The page loaded but showed nothing (blank page)" instead of "larger than 10 MB". A file over 10 MB now fails before its bytes are read.
- New failure messages: "The browser tab crashed on this page, often because the page needs too much memory" (retried) and "The site answered HTTP 403 when WRL asked for the file" (retried for 429 and 5xx), both formerly "Capture could not be completed".

- A capture of a page behind DataDome's captcha (nytimes.com and etsy.com show it to WRL's browser, with HTTP 403) failed as "The site answered HTTP 403 and the page showed nothing (blank page)". It now fails with "The site showed a DataDome bot check instead of the page", like a Cloudflare bot check: not retried and not counted.

## [1.6.0] - 2026-11-16

### Changed

- Captures are about 2 seconds faster. WRL writes ten log lines while it renders a page and waited about 200 ms for each to be delivered, with the browser held. It now sends them as before and waits for all of them once, after the browser is released. The times in `render.stages` no longer include those waits
- WRL declines many more cookie banners. It used to know only the 11 consent tools that autoconsent detects in code (OneTrust, Cookiebot, Sourcepoint, TrustArc and others), so in production since September one of 76 captured sites had its banner declined. It now also uses autoconsent's hand-written rules, about 1,000 of them, for further consent tools (CookieHub, CookieYes, Axeptio, Cookie-Script, Didomi) and for single sites. `captureSettings.consent.cmpDetected` names the rule that matched. The rules autoconsent generates from a crawl (`auto_*`) and its rules that only hide a banner stay off
- A page that has not finished loading after 20 seconds gets the same steps as one that has, before WRL captures it as `partial`: the wait for open requests, the scroll that loads lazy images, and the cookie banner step, so `captureSettings.consent` is there and `render.stages` has `settleMs`, `scrollMs` and `consentMs`. Before, WRL took one screenshot the moment the 20 seconds were up, so such captures could show a cookie banner and unloaded images

### Fixed

- Two more small calls to the browser had no limit on a page that keeps it busy: the read of the page's height before each screenshot, and after a navigation timeout the read of how far the page has loaded. In one attempt on dictionary.com 148 seconds passed between the end of the scroll and the failure of the screenshot, which has 90. Both reads have 30 seconds now, twice the longest answer seen (the load state was read after up to 15 seconds on that page). A height that isn't read in that time fails the attempt with "The browser could not take a screenshot of this page". A load state that isn't read counts as not loaded, as a failed read already did, and the attempt fails with "Page did not finish loading within 20 seconds". Both are retried
- On a page that keeps the browser busy (dictionary.com makes 520 to 1,050 requests before it has loaded) four small calls to the browser could wait without limit for an answer: the two checks before the scroll, for a browser error page and for a bot check, and the two calls after it, which make lazy images load and scroll back to the top. An attempt then sat there for two minutes, until the browser session was closed for being idle, and failed with "Browser session was unexpectedly closed". Each call now has 15 seconds. After that the attempt fails with "The page stopped answering while WRL checked it" or "The page stopped answering while WRL scrolled it" and is retried
- On a page with hundreds of ad frames (merriam-webster.com had 340) the cookie banner step could wait without limit for the browser to answer while it was being set up. A capture then sat there until its attempt was ended after 10 minutes and tried again. Setting the step up now has 15 seconds; after that the capture goes on with `captureSettings.consent.result: failed` and the one screenshot
- A site that reloads itself after its cookie banner was declined was still captured a second or two into that reload, with most images missing in the screenshot and lazy in the HTML, when the reload began while WRL waited for the page's open requests or in the moment between that wait and the second screenshot (theguardian.com, 3 of 6 captures on staging). WRL now notices a reload at any point between the declined banner and the second screenshot, waits for the new page to load and scrolls it
- On a page that makes many ad requests while it is scrolled (merriam-webster.com makes about 1,400), the scroll that loads lazy content took 39 to 74 seconds, and a capture of the page 67 to 109 seconds. WRL asked the browser twice for each of up to 17 scroll steps, and each question waited behind the page's traffic. The scroll now runs inside the page in one call and stops after 10 seconds if it hasn't reached the bottom: in six captures of that page since, the step took 10 to 24 seconds. Captures of it are still slow, 43 to 115 seconds, because the screenshot and the cookie banner step wait behind the same traffic
- A screenshot that wasn't done after 90 seconds failed the attempt with "Page did not finish loading within 20 seconds", though the page had loaded. The reason is now "The browser could not take a screenshot of this page". A page that doesn't answer the browser for 30 seconds while WRL scrolls it fails the attempt with "The page stopped answering while WRL scrolled it". Both are retried
- A cookie banner that takes longer than 2 seconds to decline, which is common for Sourcepoint banners (spiegel.de, bbc.com), was reported as `failed` and stayed in the screenshot. Once a consent tool is detected, its banner now has until 5 seconds after the step began to show and until 10 seconds to be declined. A page without a consent tool still spends 2 seconds on the step, unless it keeps the browser so busy that autoconsent has not been through its rules once by then (ikea.com): the step then waits for that, up to 6 seconds, where it used to give up and leave the banner in
- A page that carries a consent tool which showed no banner, as many do for visitors from outside the EU, had `captureSettings.consent.result: failed`, as if a banner had been there and could not be declined. It is `notDetected` now, and `cmpDetected` still names the tool
- A site that reloads itself more than 2 seconds after its cookie banner was declined, which theguardian.com does when it loads slowly, was captured halfway through that reload, with most images missing, or the attempt failed with "Capture could not be completed" when the reload came while WRL read the HTML. WRL now notices a reload that starts while it takes the second screenshot or reads the HTML, and does both over on the reloaded page
- On a site that reloads itself once its cookie banner is declined (theguardian.com), the capture's screenshot and HTML showed the page halfway through reloading, with most images missing, while the screenshot from before the banner had them all. WRL now waits for the page to come to rest after a banner is dismissed, and after a reload scrolls it again, before the second screenshot. `render.stages.postConsentMs` has the time that took
- The SWGDE alignment page said partial captures skip the cookie banner step, which is no longer so, and named that step as the only thing WRL does to a page. It now lists all three (the scroll, loading lazy images at once, which shows as `loading="eager"` in the stored HTML, and declining cookies) and what WRL blocks (service workers, navigation to another site, requests past 2000)
- A page that timed out and was blank, or showed a Cloudflare bot check, was stored as a partial capture and counted. It now fails with the same reason as a page that finished loading ("The page loaded but showed nothing (blank page)")

## [1.5.0] - 2026-11-15

### Added

- A capture records the HTTP status the site answered WRL's browser with, as `render.httpStatus` (signed into the WACZ `captureQuality`). When it is 400 or higher, the verification page, the dashboard and MCP `get_capture` and `verify_capture` say that the capture shows an error answer, which can be an error page or a block page. Before, a block page such as "Access Denied" was stored as a full capture with nothing to tell it from the real page. A blank page that came with an error status fails with "The site answered HTTP 403 and the page showed nothing (blank page)"
- A verification link pasted into Slack, Teams, LinkedIn, X, WhatsApp, Discord, Telegram, Mastodon or Bluesky shows a preview card that names the captured page and the capture time ("Verified capture of example.com/pricing"). The verification page has Open Graph and Twitter tags for it, and those services get the page instead of JSON although they ask for `*/*`. The card image is the Web Resource Ledger card, never the screenshot
- `openapi.yaml` describes webhook deliveries in an OpenAPI 3.1 `webhooks` section: the request WRL sends to your endpoint, its five headers and the `WebhookEventPayload` body, and what WRL does with your answer. The API reference shows it as "Event delivery to your endpoint" under Webhooks
- `/.well-known/security.txt` (RFC 9116) on webresourceledger.com names the reporting channel and points to `SECURITY.md`; `api.`, `verify.` and `docs.webresourceledger.com` redirect to it

### Changed

- A page can make 2000 requests instead of 500 while WRL loads it, so front pages of large news sites (around 1000 requests) are captured whole. A page past the cap is captured as `partial` with what loaded before it, and `render.subresourceLimitReached` says so (also signed into the WACZ `captureQuality`, shown on the verification page and in MCP `get_capture`). Before, such a page failed with "Page exceeded 500 subresource limit" when it finished loading within 20 seconds and was captured as partial when it didn't, so pages like nytimes.com failed on some runs and not on others. A page over 50 MB now fails either way; before, it was captured as partial when it also timed out
- Captures use `@cloudflare/playwright` 1.4.0 (Playwright 1.62), which talks plain CDP to Cloudflare Browser Run instead of its own chunked protocol. The Worker loads it only when a capture opens a browser, so requests that never capture (the API, verify pages, `/health`) start faster than before

### Fixed

- The MCP endpoint answers `resources/list`, `resources/templates/list` and `prompts/list` without a key with "method not found" instead of 401. WRL offers tools only, and MCP directories that ask for all three lists read the 401 as a server that needs sign-in before it says what it has
- webresourceledger.com printed typed double hyphens in every page title ("Privacy Policy -- Web Resource Ledger"), in the homepage text, in the FAQ structured data that search engines show, and in `llms.txt`. Titles now use " — Web Resource Ledger", like the docs titles; the homepage sentences use a comma, colon, semicolon, parentheses or a new sentence
- The API reference printed 45 typed double hyphens from `openapi.yaml` descriptions, such as "Store this value now -- it cannot be retrieved after this response". Response descriptions now use the "Service Unavailable — service is at capacity" form the rest of the spec uses, and other descriptions a comma, colon, semicolon or parentheses
- Docs pages printed a typed double hyphen wherever a dash was meant, on 123 lines such as "the brief window where both keys are valid is safe -- old captures remain accessible"; they now use a comma, colon, semicolon, parentheses or a new sentence. Limits & Quotas also says plainly that each URL of a batch counts against the rate limit
- The webhooks guide linked the captures list endpoint with an anchor (`#tag/captures/GET/v1/captures`) that the API reference page doesn't have, so the link opened the top of the page instead of `GET /v1/captures`
- The API reference didn't describe the extra fields of problem responses (`limitType` and `quota` on a 429, `threatTypes` on a 422 from threat screening, `quarantineReason` and `quarantinedAt` on a 451), so clients generated from `openapi.yaml` dropped them. It also left out the 451 that `GET /v1/verify/{captureId}` and the diff route answer for a quarantined capture, and its 451 examples gave a `detail` WRL doesn't send
- Broken links: Data Retention linked to Authentication and Security pages under `/security/` that don't exist, and the subprocessors page linked to DigiCert's and Coralogix's privacy policies at addresses that now answer 404
- The Security and Compliance overview left the emailed sign-in link out of the authentication methods the whitepaper covers, and referred to "Section on Operational Model" of the incident response policy without a link
- The subprocessors page put Coralogix's EU2 region in Frankfurt; it is AWS eu-north-1 in Stockholm, also in the EU
- Why Captures Fail left out "Queue dispatch failed", the error of a capture WRL accepted but couldn't put in its capture queue, and the form "<last attempt's reason>. WRL then lost track of the capture." of a capture still pending after 24 hours; the API reference and the MCP guide quoted only the shorter form
- The privacy policy said usage counters are kept for the current and previous billing periods; WRL keeps the current period and the 12 before it, as the Data Retention page says. It also said sign-in link hashes are deleted after use; they are deleted a day after the link expires
- The security whitepaper left out Pirsch, which receives the raw IP of page views and sign-ups and doesn't store it, and said IPs are pseudonymized before they reach any analytics system. It also said `VERIFY_RATE_LIMITER` is per tenant (it is per IP, except for MCP `verify_capture`) and `AUTH_RATE_LIMITER` counts failed sign-ins (it counts every request), that quarantined artifacts stay intact (they answer 451 and are purged 90 days after quarantine), that email addresses are stored only for notification opt-ins, and that there are 9 alert rules (there are 11); the dashboard sign-in heading named a browser extension that doesn't exist
- Capture events sent to Pirsch (First Capture, Capture Completed, Capture Failed) gave the captured site's resolved address as the visitor's ip; they now send none. No such event was sent yet: every capture since the events started came from a tenant excluded from analytics
- Data Retention's details for infosec reviewers said expired sessions are never deleted from D1; an hourly job deletes them, as the table on the same page says. They also left the emailed sign-in identities out of the deletion order and of the personal fields
- How WRL Was Built said the evolution log documents 60+ development phases, and the README said more than 140; it has more than 170. The 60+ stays for the first 10 days, when WRL went from first commit to production
- The security whitepaper said the Worker has no npm runtime dependencies besides `@cloudflare/playwright` and `@duckduckgo/autoconsent`; it also bundles `@modelcontextprotocol/sdk`, `zod`, `croner`, `diff-match-patch-es`, `pdf-lib` and `fflate`, and the section now lists them. `fflate`, which zips and unzips WACZ bundles in the Worker, was declared as a development dependency and is now a runtime dependency
- `SECURITY.md` said WRL publishes no versioned releases; releases are tagged since 1.0.0, and only the deployed service is supported. Private vulnerability reporting on GitHub, which `SECURITY.md` and the Support page point to, was turned off and is now on
- The diagrams on the Architecture page and in the security whitepaper never rendered: the pages loaded Mermaid from a CDN in an inline script, which the docs Content-Security-Policy (`script-src 'self'`) blocks, so readers saw the diagram source as code, and every docs page logged a CSP error. The diagrams are now SVG images rendered from `site/diagrams/*.mmd` with `npm run docs:diagrams`. The whitepaper diagrams also said sessions live in Workers KV (they are in D1), showed a browser extension that doesn't exist, and left out the emailed sign-in link; one had a syntax error that kept it from rendering at all
- The nightly re-scan against Google Web Risk checked most captured URLs only every second night: a check from the previous run was a few seconds short of 24 hours old when the next run started, so the run skipped it. URLs not checked in the last 12 hours are now checked, so each one is checked every night, as the security whitepaper says. The whitepaper also gave DigiCert's timestamp address as `https://`; WRL uses `http://timestamp.digicert.com`
- The MCP `get_usage` tool gave storage in two units ("2560014 KB / 10240 MB"); it now gives both in GB, as the quota messages do. Its description promised the date the quota resets, which the output left out; it now has a `Resets:` line
- The example output of the `@w-r-l/verify` CLI on Getting Started and Verification matched no released version ("Verification PASSED", a "Captured URL" line, a TSA name); it now shows what `npx @w-r-l/verify` prints. The MCP `get_certificate` example gave the timestamp states as `ok` and `none`, which it never prints (`present`, `skipped` or `error`), and the `verify_capture` example padded its check lines
- The authentication guide said keys issued by the admin API start with `wrl_live_`; every key does, including the first key and keys created in Settings
- A capture still pending 24 hours after it was submitted is marked failed, but it sent neither the `capture.failed` webhook nor the failure email; it now sends both. The webhook guide and the API reference showed `retryable: true` for a capture that failed after all its attempts, where it is `false`, and gave `content_policy` as a quarantine reason, which WRL never sets: `quarantineReason` names the Google Web Risk threat lists (`MALWARE`, `SOCIAL_ENGINEERING`, `UNWANTED_SOFTWARE`)
- Two use-case guides said a capture takes a few seconds; captures usually take 20-60 seconds, as the other guides say
- The architecture page showed two ways to authenticate, GitHub and API keys; its sequence diagram now has the emailed sign-in link too
- The authentication guide gave the diff route as `/v1/captures/{id}/diff/{baseId}`, the wrong way round: the first ID is the base (`/v1/captures/{baseId}/diff/{targetId}`), as in the API reference. Data Retention said rate limit counters live 60-120 seconds; each one expires 2 minutes after the last request it counted
- The MCP `get_capture` example padded its artifact lines, and the `diff_captures` example left out the `HTML hunks` section the tool prints whenever the HTML changed. `list_captures` now has an example output too

### Security

- The docs site build used Eleventy, liquidjs, markdown-it, js-yaml, fast-uri and other packages with 38 open Dependabot alerts (1 critical, 20 high); they are updated and the built pages are unchanged. These packages run only when the docs site is built, not in a Worker

## [1.4.1] - 2026-11-14

### Added

- A docs page, Email Notifications, lists the emails WRL sends (capture failures, approaching limit, limit reached, invoice, payment failure, weekly digest), when each goes out, where they go and how to turn them off; the docs didn't mention them

### Changed

- The comparison page compares ProofSnap, which now has an API, an MCP server and optional eIDAS-qualified timestamps, describes DEPT and its evidx capture tool, explains with the archive.today removal from Wikipedia why a signature made at capture time matters, and points to ProofSnap and evidx for pages behind a login

### Fixed

- Expired sessions and sign-in links were deleted only when someone next signed in, so with few sign-ins their rows stayed for weeks, while the data retention page says a sign-in link's row goes a day after it expires. An hourly job now deletes both; the session query also kept sessions that had expired earlier the same day, because it compared ISO timestamps with SQLite's `datetime('now')`
- Limits & Quotas said WRL retries a failed capture a few minutes apart; it waits 10, 20 and then 40 seconds after a failed attempt
- The MCP `capture_url` and `batch_capture` tools and the docs said captures complete in 5-15 seconds; on-demand captures take 36 seconds at the median and 1% finished within 15 seconds, so they now say 20-60 seconds. The MCP guide said WRL retries a failed attempt up to four times (it makes four attempts in all)
- The batch docs and the OpenAPI description said URLs over the rate limit or the monthly quota get per-item `429` results while the rest are accepted. With an API key, a batch with more URLs than are left of the minute, or one that would go past the quota, is refused as a whole with one `429`; per-item `429` results come only from a self-hosted operator's legacy key. The quota example submitted a batch of 50 URLs, which the 20-URL maximum refuses first, and the per-tenant rate limit was called a rolling window; it starts again at the start of each minute
- `HEAD` requests got a 404 on every route, so link checkers and uptime monitors saw verification links, capture records and `/health` as missing. `HEAD` now answers like `GET` without a body on `/health`, `/ui`, `/v1/verify/{id}`, `/v1/captures/{id}` with its status, certificate and artifacts, and the signing keys
- The comparison page gave SUCHO's archive as 5,400+ sites (SUCHO says more than 5,000), named Harvard Library instead of the Harvard Law School Library as Perma.cc's maintainer and called Perma.cc free for all institutions (only courts and academic institutions), and described TrueScreen as mobile apps only (it also has a forensic browser and a browser extension)
- The comparison pages marked PageFreezer's format as PDF only and its timestamps as not RFC 3161; PageFreezer exports WARC as well as PDF and describes a time stamp authority synchronized with a Stratum-1 time server. They also said Hanzo documents no integrity approach (it documents SHA-256 hashes), called Page Vault's capture tool a browser extension, and linked MirrorWeb, which has combined with Red Oak
- The comparison page said it covered 13 tools and the landing page linked to it as 14, while its table compared WRL with 9; both pages now give the number of tools in the table
- The MCP `verify_capture` description names the eIDAS-qualified timestamp check, and `delete_schedule` says it answers "Schedule not found." for an unknown or another account's schedule; it said it returns 404, which MCP callers never see

## [1.4.0] - 2026-11-14

### Added

- A new account's empty captures list says what a capture produces, offers Wikipedia's "Link rot" article as an example URL to fill in, and links the API quick start and the MCP setup guide; it said only "Submit a URL above to create your first capture"
- Links to the landing page, its policy pages and the docs show a preview image when shared; the landing page asked for a large preview card but named no image

### Changed

- The weekly digest goes to every account with captures that week, not only to accounts with an active schedule; captures from the dashboard, the API or MCP get their own row beside the schedules

### Removed

- `tenant_id` from schedule responses (create, list, get, update): an internal field that the API reference never listed, holding the caller's own tenant id

### Fixed

- The webhooks guide lists every delivery header, including `X-WRL-Event` and `X-WRL-Delivery` (the event id, the same on every retry), and says an endpoint can receive an event more than once; it named only the signature and timestamp headers
- The MCP server reports the WRL release in `serverInfo.version` (it said `0.2.0` since March), the same release as `/health`
- The "Sign in" and "Get started free" buttons on the landing page and in the docs open the sign-in page, which offers GitHub and an emailed link; they started GitHub sign-in directly, so the emailed link added on 2026-10-23 never showed to visitors coming from the website
- The subprocessor list, the DPA and the privacy policy name Sectigo (Europe) SL in Spain, the provider of the eIDAS-qualified timestamps according to its certificates, instead of Sectigo Limited in the USA
- The MCP endpoint answers `server/discover` without a key with "method not found" instead of 401; MCP directories that try it before `initialize` recorded WRL as asking for sign-in and never listed its tools
- The API reference lists the `qualifiedTimestamp` verification check, which captures with an eIDAS-qualified timestamp get, and `signing.qualifiedTimestamp`; a client validating verify responses against the reference rejected them. It also documents `capture.url` in verify responses, `html.additions`, `html.deletions` and `headers.changes` in change summaries, `changeSummary` and `updatedAt` on schedules, and `updatedAt` in the admin usage history
- The API reference and the schedules guide say a paused schedule keeps its `nextRunAt`; the reference said it was null

## [1.3.0] - 2026-11-14

### Added

- The dashboard suggests a schedule: a capture's page links to the schedule form with its URL filled in, and the captures list offers the same once a capture finishes in an account without schedules
- `GET /v1/schedules` returns the account's schedule limit as `limit`, and MCP `list_schedules` starts with "N of LIMIT schedules"

### Changed

- Evidence bundles name the WRL release and commit that made them, such as `WRL/1.3.0+564eae4`, in `datapackage.json`, the signed `datapackage-digest.json` and the WARC `warcinfo` record. Every bundle said `WRL/0.1`. The fetch of a page's HTTP headers sends the same value as its User-Agent

### Removed

- The unread `STRIPE_PUBLISHABLE_KEY` variable (checkout and the billing portal are Stripe-hosted pages)

### Fixed

- Staging emails (email confirmation, unsubscribe, billing) and staging webhook payloads link to staging. They linked to production, where staging captures and tokens don't exist
- The data-retention page says what Cloudflare's edge cache holds: verification responses of verified captures, for up to 24 hours. It said capture artifacts, which are not edge-cached
- OPERATIONS.md and INTERNALS list every secret and variable the Worker reads, including `PIRSCH_ACCESS_KEY`, `VERIFICATION_BASE_URL`, `MAX_BATCH_SIZE` and `ANALYTICS_EXCLUDE_TENANTS`; a sync test keeps them in step with the code
- The webhooks guide says WRL waits 10 seconds for an endpoint to answer before it counts the delivery as failed and retries
- The README and the MCP guide count five verification checks for captures with a qualified timestamp; they said four
- The dashboard's schedule panel shows the account's real schedule limit. It read `limit` from `GET /v1/schedules`, which didn't send one, so it always showed 10 and refused an eleventh schedule in the browser even when an operator had raised the limit

## [1.2.0] - 2026-11-14

### Added

- Admin routes for account deletion: `POST /v1/admin/tenants/{tenantId}/deletion` requests it (captures answer 403 and schedules are skipped from then on), `DELETE` on the same path cancels it, and `DELETE /v1/admin/tenants/{tenantId}` removes all of the tenant's data 30 days or more after the request. The admin tenant detail shows `deletionRequestedAt`

### Security

- `@w-r-l/verify` requires fflate 0.8.3 or later; with 0.8.0 to 0.8.2 a malformed ZIP64 archive could make it loop forever while unzipping (GHSA-px8p-9vwx-vf98). The service already ran 0.8.3
- MCP `capture_url` and `batch_capture` screen URLs with Google Web Risk before capturing, like the REST endpoints; before, an MCP client could capture a flagged page, which the daily re-scan quarantined up to a day later
- `GET /v1/account/first-key` answers 403 until the terms of service are accepted, like the other account routes; before, the first API key could be fetched and used without accepting them
- A request without credentials no longer runs as the previous caller of the same Worker instance: keyless reads of public captures returned 404 after an authenticated request, and the diff endpoint accepted a keyless request as that caller

### Fixed

- The SWGDE page says the browser process is reused between captures (each capture still gets its own browser context), that WRL declines cookie banners and keeps a screenshot from before, that the bundle doesn't name the browser version, and that bundles download without an API key; it said every capture got a fresh browser, the browser version was logged and downloads needed authentication
- The API reference documents `GET` and `PUT /v1/admin/tenants/{tenantId}/config`, which the limits page already described; the limits page said a single override could be set to `null` to remove it, which answers `400`
- `POST /v1/schedules` over the schedule limit answers `429` with `limitType: "schedules"`, as the API reference and the schedules guide say; the field was missing
- `PUT /v1/admin/tenants/{tenantId}/config` answers `400` for a `schedules.maxSchedules` below 1 or above 100; it answered 500
- The schedules guide and the limits page state the limit of 10 schedules and how operators change it; the landing and compare pages said WRL has no scheduled monitoring, and the schedules guide was hidden from search engines
- Batch captures, MCP captures and scheduled captures get a qualified (eIDAS) timestamp when the account has qualified timestamps turned on; only `POST /v1/captures` requested one
- The security overview and whitepaper say eleven alert rules (they said nine), the subprocessor list covers email sign-in and Pirsch, and the whitepaper says which capture paths are screened
- The legal-evidence page and the verify README describe what the `--legal` report contains; they listed an operator identity, the timestamp token and the TSA certificate chain, which the report doesn't include, and said every capture has a timestamp
- MCP `capture_url` and `batch_capture` check the monthly quota and the account state, like the REST capture endpoints; before, an MCP client could capture past the 200 free captures, and a blocked account could still capture through MCP
- MCP `get_usage` shows the real numbers for an account that is blocked, has a pending deletion or is past a limit; it showed 0 captures, billing status `free` and an unknown period
- The limits page quotes the actual quota and rate-limit 429 responses, and explains the 403 for accounts that can't capture
- Captures for an account blocked for non-payment answer 403 with a message saying so; they answered 429 with a storage-quota message and an invalid `Retry-After` date
- The DPA, security whitepaper and data-retention page cover email sign-in and the stored notification address; the legal-evidence page says a capture made while the timestamp authority is unreachable has no timestamp
- The authentication guide's scope table lists the sitemap, schedule, diff, certificate and usage endpoints, and says which scope each needs
- The incident-response page and the security whitepaper list all eleven alert rules (they said nine and lacked Captures Dead-Lettered and New API Key Created) with their actual thresholds

## [1.1.0] - 2026-11-14

### Added

- MCP: `initialize`, `ping` and `tools/list` answer without an API key, so MCP directories and clients can list WRL's tools; tool calls still need a key. Keyless requests are limited to 60 a minute per IP
- `PATCH /v1/schedules/{id}` edits a schedule's name, URL or cron and pauses or resumes it; resuming sets the next run from now
- MCP tool `update_schedule`; `list_captures` takes `schedule_id`
- Dashboard: Pause/Resume and Edit on each schedule, and a Captures link that lists only that schedule's captures
- Sign in with an emailed link instead of GitHub; a first sign-in with the verified email of an existing account signs into that account
- `POST /v1/sitemap` and MCP tool `read_sitemap`: read up to 200 page URLs from a sitemap or sitemap index
- Dashboard: capture a pasted list of URLs or a sitemap, submitted at the tenant's rate limit
- Support page in the docs: where to ask, what to include, and that no plan includes an SLA
- Captures quarantined by threat detection are deleted 90 days after quarantine, and usage counters older than 12 billing periods are removed, as the data-retention page describes
- Landing hero links to a real capture (Wikipedia's "Link rot" article) that visitors can verify without an account
- Captures record what the screenshot covers (`render.pageHeight`, `render.screenshotHeight`, `render.screenshotClipped`), also in the WACZ's `captureQuality`; the verification page and MCP `get_capture` say when a screenshot shows only the top of a taller page
- MCP guide: how to get an API key for an agent; authentication guide: creating and revoking keys in Settings → API Keys
- Every WACZ bundle records `captureQuality` (`renderQuality`, `waitUntilReached`, `timedOut`) in its signed `datapackage.json`
- The verification page shows a "Page load" row for a partial capture, and MCP `verify_capture` prints the render quality

### Privacy

- Analytics events (signup, captures, schedules, payment activation) no longer include tenant, capture or Stripe ids; the privacy policy says so

### Removed

- `POST /v1/webhooks/coralogix` and the GitHub Actions alert-investigation workflow; Coralogix alerts notify by email only

### Changed

- Data, deletion, refund and takedown requests go to hello@webresourceledger.com instead of a personal address
- Free tier storage limit raised from 1 GB to 10 GB per month, so the 200 free captures fit at up to 50 MB each
- `429` for a free tenant at the storage limit now states storage used and limit and says to add a payment method
- The first API key shown after signup is kept for 24 hours instead of 1 hour; it is still shown once
- Captures of a Cloudflare bot check ("Just a moment...") now fail with a message instead of completing; they aren't counted against the quota and no timestamp is spent on them
- Failed captures keep the reason of the last attempt, followed by "WRL tried 4 times.", instead of "Capture permanently failed after all retry attempts", in the API, webhooks, failure emails and the dashboard
- Screenshots render at 2x device scale instead of 4x, so the largest is 2,560 by 16,000 pixels and screenshots take about a quarter of the space
- Partial captures (the page timed out after its HTML loaded) get a signed, timestamped WACZ bundle, a verification link and a certificate, like full captures; with qualified timestamps turned on they use one too

### Fixed

- `X-RateLimit-Limit` on sign-in, account, billing, unsubscribe and verify-email routes said 20 or 30 requests a minute; they share a limit of 10 a minute per IP address, and the header now says 10. The limits page lists the per-IP limits
- The API reference listed `GET` and `PUT /v1/account/notifications` as needing no authentication; they take a dashboard session only and refuse API keys. The API key description says where keys come from (first sign-in, Settings → API Keys)
- The API reference didn't list `timestamps` (which timestamps a capture's bundle holds) on capture records and list items, or `render.stages.scrollMs`
- The weekly digest's subject and heading showed the period as timestamps ("2026-11-02T09:00:19.051Z - 2026-11-09T09:00:19.051Z"); they show dates ("Nov 2 - Nov 9")
- Captures whose queue message was lost stayed `pending` for good (8 in production since July); a capture still pending 24 hours after it was submitted is now marked failed with "WRL lost track of this capture before it finished." and `retryable: true`
- MCP `capture_url` and the MCP guide said a capture still pending after 30 seconds may have failed; retries can keep it pending for a few minutes, and resubmitting creates a second capture
- The `capture.complete` webhook sent a `verificationUrl` for partial captures that answered 404; partial captures now verify
- MCP `list_schedules` shows whether each schedule is active or paused, and `(paused)` instead of a next run for paused schedules
- The MCP guide documents `update_schedule` and the `schedule_id` filter on `list_captures`, and its `get_usage` example matches the output
- `GET /v1/account/usage` answered 401 to API keys although the API reference documents bearer auth; it now takes an API key with the `read` scope, like the MCP tool `get_usage`. The API reference now lists the fields the endpoint returns (`billingStatus`, `hasPaymentMethod`, `gracePeriodEnd`, `billing`) instead of `tierDisplay`, which it never sent
- A schedule's `lastCaptureStatus` stayed `pending`; it now becomes `complete` or `failed` with its capture
- The dashboard's schedule badge showed "Active" after a failed capture; it shows Error, Skipped (quota) and Blocked (unsafe URL)
- Change detection compared captures of different URLs after a schedule's URL changed; it compares captures of the same URL only
- Docs headings have ids, so links to a section (for example /limits/#why-captures-fail) open at that section
- The weekly digest ran on Sundays (Cloudflare numbers weekdays from 1 = Sunday); it now runs on Mondays
- Scheduled captures due at the weekly cron could run twice
- Plain-HTTP requests to the landing page and docs were served without a redirect; every WRL host now redirects HTTP to HTTPS, and the landing page sends `Strict-Transport-Security` like docs and the API
- Scheduled captures counted twice toward the monthly limit and the Stripe meter (once when queued, once when complete); they now count once, when complete
- Captures of pages taller than 8,000 px no longer fail with "Unable to capture screenshot"; the screenshot covers the top 8,000 px and the HTML the whole page

- Reaching the free storage limit now sends the `limit_reached` email with a storage variant; before, only the capture limit did
- Scheduled captures skipped because the free limit is reached now send the `limit_reached` email instead of skipping silently
- Dashboard capture form names the limit that was hit (captures or storage), shows the reset date, and points free tenants to adding a payment method
- Welcome screen: when the first API key is no longer available, it offers to create a new key in place instead of only linking to Settings

### Security

- `/mcp` refuses request bodies over 256 KiB (413) and tool arguments with more than 1,000 array elements and object keys, and runs on MCP SDK 1.32.2 and zod 4.6.7 (GHSA-46jr-4wx8-v453, GHSA-f897-62hf-6gxq, GHSA-mrhx-c7xc-m3w5)

## [1.0.0] - 2026-03-25

### Added

- `WRL-API-Version` response header on all responses, reflecting the current API version
- Deprecation header mechanism per RFC 9745 (`Deprecation: @timestamp`) for signalling deprecated endpoints
- Sunset header per RFC 8594 (`Sunset: HTTP-date`) with minimum 6-month notice commitment
- `Link` header with `rel="deprecation"` pointing to migration guides when deprecation is active
- DEPRECATION-POLICY.md with formal breaking-change definitions and 6-month minimum notice commitment
- CHANGELOG.md with retroactive API history from 0.1.0 onward
- CI enforcement of version sync between openapi.yaml and package.json
- Pull request template with API changelog checklist

### Changed

- Version synchronized across openapi.yaml (was 0.8.0), package.json (was 0.1.0), and git tags to 1.0.0

## 0.8.0 - 2026-03-24

### Added

- `GET /v1/captures/{id}/certificate` — FRE 902(13) certification PDF for legal evidence use cases (#176)
- `GET /v1/notifications/preferences` and `PUT /v1/notifications/preferences` — per-tenant notification preference management (#178)
- `POST /v1/notifications/unsubscribe` — token-based unsubscribe endpoint for email notifications (#178)
- Email notification delivery for operational events (capture complete, capture failed) and billing events
- Build identity metadata fields (`commitSha`, `deployedAt`, `environment`) in `GET /health` response (#171)

### Removed

- Share token endpoints (`POST /v1/captures/{id}/share`, `DELETE /v1/captures/{id}/share/{tokenId}`) — access model simplified to public individual captures and authenticated list (#174)
- `shareToken` query parameter support on `GET /v1/captures/{id}` (#174)
- `tokens` array from capture metadata responses (#174)

## 0.7.0 - 2026-03-23

### Added

- `POST /v1/schedules` — create recurring capture schedules with cron expressions (#151)
- `GET /v1/schedules`, `GET /v1/schedules/{id}`, `PUT /v1/schedules/{id}`, `DELETE /v1/schedules/{id}` — schedule management CRUD (#151)
- `threatCheck` field on capture responses — Google Web Risk content security scan result with `status` and `threatType` (#155)
- Share token endpoints (`POST /v1/captures/{id}/share`, `DELETE /v1/captures/{id}/share/{tokenId}`) for access-controlled capture sharing (#157)
- `shareToken` query parameter on `GET /v1/captures/{id}` for unauthenticated access via share token (#157)
- `qualifiedTimestamp` field on capture responses — eIDAS-qualified RFC 3161 timestamp from a qualified TSA (#158)
- `GET /v1/settings/eidas` and `PUT /v1/settings/eidas` — per-tenant eIDAS qualified timestamp opt-in (#158)

## 0.6.0 - 2026-03-22

### Added

- `POST /v1/webhooks` — register webhook endpoints for event delivery (#130)
- `GET /v1/webhooks`, `GET /v1/webhooks/{id}`, `PUT /v1/webhooks/{id}`, `DELETE /v1/webhooks/{id}` — webhook management CRUD (#130)
- Webhook event delivery with HMAC-SHA256 payload signing via `X-WRL-Signature` header (#130)
- `GET /v1/admin/usage` — tenant usage metrics endpoint (#129)
- `X-RateLimit-Tenant-*` headers on all authenticated responses reflecting per-tenant quota status (#135)
- Custom API domain: `api.webresourceledger.com` replaces `wrl.benpeter.workers.dev` (#140)

## 0.5.0 - 2026-03-17

### Added

- Per-tenant API keys with scoped access (`capture`, `read`, `admin`) (#90)
- `POST /v1/admin/keys` — provision API keys with explicit tenant and scope (#90)
- `DELETE /v1/admin/keys/{keyId}` — revoke API keys (#90)
- `POST /v1/captures/batch` — submit up to 10 capture requests in a single call, returns 207 Multi-Status (#119)
- Stripe-based usage metering; capture events reported to `captures` and `eidas_timestamps` meters (#129)

## 0.4.0 - 2026-03-16

### Added

- RFC 3161 timestamp in every WACZ bundle; `timestamp` field in capture responses with `value` (base64 DER), `tsa`, and `algorithm` (#63)
- `captureSettings` field on capture responses reflecting effective browser configuration used during capture (#65)
- `screenshots` array on capture responses with `full` and `viewport` entries for dual-screenshot captures (#65)

## 0.3.0 - 2026-03-16

### Added

- CORS preflight support (`OPTIONS`) on all endpoints (#57)
- `X-RateLimit-Limit` and `X-RateLimit-Remaining` response headers on all endpoints (#57)
- `Strict-Transport-Security` header (`max-age=31536000; includeSubDomains; preload`) on all responses (#57)
- `partial` capture status for timeout fallback: WACZ is produced with whatever was captured before the timeout (#60)

### Fixed

- 13 discrepancies between OpenAPI spec and actual API behavior (#62)

## 0.2.0 - 2026-03-16

### Added

- `GET /v1/captures` — list captures for the authenticated tenant with cursor-based pagination and status filtering (#51)
- Key versioning: signing keys include a `kid` (key ID) field; `GET /v1/signing-key` returns current active key (#54)
- `GET /v1/signing-key/archive` — retrieve all historical public keys by `kid` (#54)
- Staging environment at `wrl-staging.benpeter.workers.dev` (#55)
- Terms of Service (`/terms`) and Content Policy (`/content-policy`) endpoints (#55)

## [0.1.0] - 2026-03-13

### Added

- `POST /v1/captures` — submit a URL for capture; returns a capture ID and `processing` status
- `GET /v1/captures/{id}` — retrieve capture metadata including status, screenshot URL, WACZ URL, and verify URL
- `GET /v1/captures/{id}/screenshot` — proxy artifact endpoint for screenshot image
- `GET /v1/captures/{id}/wacz` — proxy artifact endpoint for WACZ bundle
- `GET /v1/verify/{id}` — verify the integrity and signature of a captured resource; returns HTML or JSON per `Accept` header
- `GET /v1/signing-key` — retrieve the current Ed25519 public key for independent verification
- `GET /health` — health check endpoint
- WACZ bundle construction with Ed25519 signature over canonical JSON datapackage
- SSRF prevention on capture URLs (private IP ranges, localhost, link-local blocked)
- `Content-Security-Policy`, `X-Content-Type-Options`, and `X-Frame-Options` security headers on all responses
- Global rate limiter (100 requests per 10 seconds per IP) via Cloudflare Rate Limiting API
- RFC 9457 Problem Details error responses across all endpoints

---

[Unreleased]: https://github.com/benpeter/web-resource-ledger/compare/v1.7.0...HEAD
[1.7.0]: https://github.com/benpeter/web-resource-ledger/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/benpeter/web-resource-ledger/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/benpeter/web-resource-ledger/compare/v1.4.1...v1.5.0
[1.4.1]: https://github.com/benpeter/web-resource-ledger/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/benpeter/web-resource-ledger/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/benpeter/web-resource-ledger/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/benpeter/web-resource-ledger/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/benpeter/web-resource-ledger/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/benpeter/web-resource-ledger/releases/tag/v1.0.0
[0.1.0]: https://github.com/benpeter/web-resource-ledger/releases/tag/v0.1.0
