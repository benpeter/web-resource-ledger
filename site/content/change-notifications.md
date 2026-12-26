---
layout: layouts/doc.njk
title: Change Notifications
description: Get an email or a webhook event when the text of a page you capture has changed, for a schedule, a site or one page, and leave out the changes you don't need.
---

# Change Notifications

WRL can email you when the text of a page you capture has changed. This is off until you turn it on for a schedule, a site or a single page. The email shows up to three places of the page that differ, before and after, and links to the comparison. An email about a single page also links to the proof of the new capture.

WRL sees a page only when it captures it. To hear about a page, let a [schedule](/schedules/), a [site check](/capture-on-publish/) or a publish hook capture it again. The captures count against your monthly quota, the emails cost nothing.

## Turn it on

In the [dashboard](https://api.webresourceledger.com/ui?from=docs), look for **Email me when a page changes**:

- For a schedule, in the form for a new schedule, or under **Edit** in the list.
- For a site, on the site's page or in its settings. It covers all pages of the host, however they are captured.
- For one page, in the page's history. Open the site and choose the page.

Choose **Once a week**, **Once a day** or **As it happens**. [How often the emails come](#how-often-the-emails-come) says what each one does. The **Notifications** page lists everything you turned on.

To watch a page you just captured, click **Capture this page every Monday and email me what changed**. It opens the form for a new schedule with everything filled in. A page a week is 4 or 5 captures a month, and 200 a month are free, so 40 pages a week cost nothing.

The same with the API, for a schedule:

```bash
curl -X PUT "https://api.webresourceledger.com/v1/change-notifications/schedule/sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4" \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"email": "daily"}'
```

```json
{
  "scope": "schedule",
  "target": "sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4",
  "scheduleName": "Competitor pricing",
  "email": "daily",
  "minWords": 1,
  "ignoreNumbers": false,
  "ignoreHidden": false,
  "ignoreSelectors": [],
  "muted": false,
  "emailBlocked": null,
  "lastChangeAt": null,
  "createdAt": "2026-12-26T09:03:11.000Z"
}
```

The path ends with the scope and what the setting is for:

- `/v1/change-notifications/schedule/{id}` covers the captures the schedule makes. `changeNotifications` in `POST` and `PATCH /v1/schedules` sets the same.
- `/v1/change-notifications/site/{host}` covers all captures of a host. The site needs no settings of its own.
- `/v1/change-notifications/page/{address}` covers all captures of one URL. Encode the address, and give it exactly as the captures have it.

`PUT` changes only the fields you send. `GET /v1/change-notifications` lists all settings, and `DELETE` removes one. An account can have 5,000 of them.

An AI agent can do it with the MCP tool [`set_change_notifications`](/mcp/#set-change-notifications).

The emails go to the address of your account, and only if it is verified. If something keeps them from going out, `emailBlocked` says so: `no_address`, `not_verified` or `unsubscribed`. The dashboard shows the same next to the choice.

## What counts as a change

WRL compares the text of the page, also the parts that show only after a click, such as the answers of an FAQ. A new script, another response header or another picture is not a change. Neither is a change in the [cookie or privacy notice](/sites/#cookie-and-privacy-notices) of a well-known consent tool. [How WRL decides the text changed](/sites/#how-wrl-decides-the-text-changed) has the rule.

You also hear about it when:

- The page answers with an error. 404 and 410 are reported at once. Other errors, such as 403, 429 or 503, often pass, so they are reported when two captures in a row show one.
- The page is back after an error.

The first capture of a page is never a change, and neither is a capture that failed. A [partial capture](/verification/#partial-captures) is not compared, because its text may be cut off. The next full one is. If the capture is partial only because its screenshot has a blank part, WRL has the whole text and compares it. A capture that shows only a login form is not compared either, and a capture in a window of another size is compared with the last one of that size.

A capture is compared with the version WRL reported last, not with the capture before it. For a new setting that is the last capture from before you turned it on. So small changes add up: if a page changes by two words a day and you asked for changes of five words, you hear about it on the third day. A page that goes back to the reported version is not reported.

The email, the webhook event and [Recent changes](/sites/#recent-changes) show up to three places of the page that differ, each with up to 160 characters before and after, and say how many more there are. Places with a price come first, meaning a currency sign or code next to a number. The others follow in the order of the page. So a new price is shown even when a countdown at the top of the page changed too. Places that the page hides come after all the others and are marked "Hidden on the page".

For a file, such as a PDF, WRL says only that it changed. The same goes for a page with more than 500 KB of text.

### Text that the page hides

On many pages most of the words are hidden until a click: the answers of an FAQ, the yearly prices behind a switch, a second menu for phones. Such text counts as a change like any other. When nothing else changed, the email says so in the subject and in the text:

> Only text that the page hides has changed. A visitor sees it after a click, or not at all.

[Recent changes](/sites/#recent-changes) says the same, and the webhook event has `hiddenOnly`. If you don't want to hear about hidden text, [turn it off](#ignore-small-changes).

Hidden is what a visitor can't see on the open page without pressing something: elements with `display: none` or `visibility: hidden`, a closed `<details>`, a list or an answer that is folded up. Text further down the page or in a box that scrolls is not hidden, and neither is a section that fades in while you scroll. The same words shown or hidden now are no change.

WRL notes what a page hides when it captures it, next to the capture and not in the signed file. Captures from before WRL did so have no note, and neither has a page that was hidden as a whole at that moment. A comparison with one of them counts all text and says nothing about hidden text.

### New and gone pages of a website

When a schedule [crawls a website](/schedules/#crawl-a-website), its emails also list the pages that are new and those that are gone since the run before, with the reason: the page answers HTTP 404, or no link leads to it any more. An email goes out even if no other page changed. The subject has the numbers, for example "old.example.edu weekly: 4 changed, 2 new, 1 gone". The first run has nothing to compare with and sends none.

The rules for small changes don't apply to new and gone pages. A page with its own setting is not in these lists.

## Ignore small changes

By default each changed word counts. For a page with a clock, a counter or rotating news, open **Ignore small changes** under the choice:

| In the dashboard | API field | Default | What it does |
|---|---|---|---|
| Report a change of at least N words | `minWords` | `1` | Report a change when at least this many words were added or removed, whichever is more. Up to 10,000. |
| Ignore numbers | `ignoreNumbers` | `false` | Leave numbers out of the comparison. Price changes are ignored too. |
| Count text that the page hides until a click | `ignoreHidden` | `false` | [Hidden text](#text-that-the-page-hides) counts, such as yearly prices behind a switch. Turn this off, or send `true`, and only text counts that a visitor sees without pressing something. |
| Ignore these parts of the page | `ignoreSelectors` | `[]` | Up to 10 CSS selectors. WRL removes the elements they match before it compares. `+`, `~`, `:has()` and pseudo-elements are not supported. |

```bash
curl -X PUT "https://api.webresourceledger.com/v1/change-notifications/page/https%3A%2F%2Fexample.com%2Fpricing" \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"minWords": 5, "ignoreSelectors": [".clock", "#latest-news"]}'
```

These settings don't touch the captures. A capture always records the HTML of the whole page. A schedule that [puts captures into a case](/schedules/#collect-the-changes-in-a-case) when a page changed doesn't use them either: the case gets each version of the text, also when only hidden text changed.

When a page changed in each of its last five captures, the email says so and links to the page's history, where you can change these settings for the page. To find the part that keeps changing, compare two captures and look up its CSS selector in your browser's developer tools.

## How often the emails come

| Choice | API | When it comes | On a quiet day or week |
|---|---|---|---|
| **Once a week** | `weekly` | Mondays at 07:00 UTC, one email for everything set to it | It comes and says that nothing changed |
| **Once a day** | `daily` | 07:00 UTC, one email for everything set to it | No email |
| **As it happens** | `immediate` | When a run is finished, at most once an hour for each schedule, site or page | No email |

**Once a week** also says what WRL looked at: "15 pages checked, nothing changed". So you can tell a quiet week from a schedule that stopped. The email names each schedule, site or page without a single capture in the week. Your first one comes on the Monday after you choose it. For one email about Monday's prices, capture the pages before 07:00 UTC. **Weekly on Monday** in the form starts at midnight.

The weekly and the daily email also list the pages that could not be compared, with the reason:

```
Not compared:
  https://example.com/careers: larger than 50 MB
  https://example.com/login: it shows only a login form
  https://example.org/pricing: the site refused WRL (HTTP 403)
```

A page is in this list when none of its captures in the week, or in the day, could be compared. A day with such pages and no changes has no email, so choose **Once a week** if you want to hear about them in any case.

The [weekly digest](/notifications/#the-emails) is another email. It counts your captures and comes on Mondays at 09:00 UTC.

**As it happens** sends an email when the run that found the changes is finished. WRL captures about 10 pages a minute, so with a schedule of 1,000 pages the email comes about 100 minutes after the start. For a capture outside a run, such as a publish hook call, WRL waits 10 minutes, so that the pages of one release come in one email. You get at most one email an hour for each schedule, site or page. Changes in between wait and come together in the next one.

An email lists up to 20 pages that changed, 20 new and 20 gone ones, and links to the rest. A page that changed more than once is listed once, with the comparison from its first version to its last.

## A schedule, a site or one page

When several settings cover a capture, one of them counts: the page's own first, then the schedule's, then the site's. So you can:

- watch a whole site and use other rules for one page
- turn emails off for one schedule while the site keeps them on for its other captures
- mute a page, so that WRL sends neither emails nor webhook events about it, whatever its schedule or site says. The button is in the page's history, the API field is `muted`.

## The webhook event

The event [`capture.changed`](/webhooks/#capture-changed) tells your own code about the same changes, for each page right after its capture. Subscribing to it is enough, you don't have to turn on emails. If a schedule, a site or a page has a setting, the event follows its rules. For new and gone pages of a website, use `compared` in the event [`crawl.complete`](/webhooks/#crawl-complete).

## Stop the emails

To stop all of them, open the unsubscribe link in any of these emails, use the unsubscribe button of your mail program, or turn off **Page changes** on the **Notifications** page. Your settings stay, and webhook events go on.

To stop them for one schedule, site or page, choose **Off** where you turned it on. **Change or stop them** in the email leads there. The weekly and the daily email lead to the **Notifications** page, which links to each setting. With the API, send `{"email": "off"}`.

Changes that were waiting for an email are dropped. They are not sent when you turn the emails on again.

## What WRL stores

For each reported change WRL keeps the address, the time and up to three places of the text that differ, each with up to 160 characters before and after, for 90 days. The newest change of each page stays, because the next capture is compared with it. Deleting the setting deletes them all. See [Data Retention](/security/data-retention/).

Don't use this to monitor people. [The terms](https://webresourceledger.com/terms) don't allow it.

## Related

- [Schedules](/schedules/): capture pages again on a timetable
- [Sites and Page History](/sites/): the versions of a page and what it said on a date
- [Webhooks](/webhooks/): signatures and retries
- [Email Notifications](/notifications/): the other emails WRL sends
