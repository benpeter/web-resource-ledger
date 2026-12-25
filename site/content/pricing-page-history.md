---
layout: layouts/doc.njk
title: What Did Your Pricing Page Say in March?
description: A customer says your price was different when they ordered. What your CMS history, git, the Wayback Machine and a screenshot can show, and what they can't.
---

# What did your pricing page say in March?

In November a customer writes that the plan they bought in March was advertised at €29 a month, and that you have charged €39 ever since. They want the difference back. You did change the pricing page this year. Was it in February or in April? The page as it is today doesn't say.

The same question comes up about other pages: the refund policy on the day of an order, the terms on the day someone signed up, the "30% off" banner from a campaign that ended months ago. EU law has a rule that depends on it. An announcement of a price reduction "shall indicate the prior price", and the prior price is "the lowest price applied by the trader during a period of time not shorter than 30 days prior to the application of the price reduction" (Article 6a of Directive 98/6/EC, added by [Directive (EU) 2019/2161](https://eur-lex.europa.eu/eli/dir/2019/2161/oj), which member states apply through their own laws). The directive doesn't tell a shop to keep records. But a shop whose sale price is questioned will want to show what its pages displayed in those 30 days.

## Where people look first

The CMS history is the obvious place. Many content systems keep revisions with the editor's name and the time, and between colleagues that settles it. For someone outside the company it is weaker. A revision is the content field and not the page: a banner from a plugin or a price that a script loads from the billing system is not in it. And it is in your own database, where your administrators can change or delete entries, so the customer has to take your word for it.

Git has the same problems for a site built from a repository. `git log` lists each change with a date, but the date is whatever the committer's computer said, or whatever the committer typed: `git commit --date` accepts any date. History can be rewritten later, too. And a commit isn't a deploy. The repository shows what the source said. It doesn't show what your server sent to visitors on 14 March.

The Wayback Machine has what those two lack: its copy is held by someone else. Whether it has your page from the right week is luck. It crawls on its own timetable, and its help page says "We can't guarantee that your site has been or will be archived." Save Page Now stores "a specific page one time" and adds it to no later crawl. If the archive has a copy from the right time, use it. Our [comparison with the Wayback Machine](/compare/wayback-machine/) says when it is the better choice.

Then there is the screenshot somebody in sales pasted into a slide deck. It was made on a computer you control and has a file date you control, and there is nothing left to compare it with. [Are screenshots admissible in court?](/screenshots-in-court/) goes through what the other side will say about it.

So you have records that you could have changed yourself, and one outside copy that was made whenever a crawler came by.

## What a capture at publish time adds

A WRL capture is made from outside. WRL loads the page in a browser on its own servers and records the screenshot, the rendered HTML and the response headers. It signs the record and has DigiCert, an independent timestamp authority, timestamp it. The capture has a verification link that the customer or their lawyer can open without an account, and the open-source `@w-r-l/verify` tool checks the downloaded bundle offline. They don't have to take your word for when the capture was made, or that nobody changed it since.

Made when you publish, a capture also dates the change. The capture after a price change shows the new price about two minutes after you published it. The last capture before it shows the old price. Between those two times the page changed, and for the customer's question that is usually close enough: the €29 was last seen on 2 April, the €39 first seen on 3 April.

The limits, before you rely on it:

- WRL captures from now on. For what your page said last March it can't help, and the Wayback Machine is the place to look.
- WRL's browser is usually in the United States and sometimes in another country, and WRL doesn't choose the place. Each capture says where it ran. If your prices or currencies differ by country, the capture shows what a visitor there gets.
- It records the public page. A price that only appears after sign-in or inside the checkout is out of reach.
- A capture is a technical record. Whether a court or a regulator accepts it is up to them.

## Five pages, inside the free tier

On most sites a handful of pages decide these disputes: pricing, terms, privacy policy, refund policy, and whatever campaign is running. To record them:

1. [Sign in](https://api.webresourceledger.com/ui?from=docs) and capture each page once. That is your starting point.
2. Put the five on a [schedule](/schedules/) that captures them every day. This catches the changes nobody announced, such as a plugin update or a colleague's quick fix. Five pages a day are about 150 captures a month.
3. Add [capture on publish](/capture-on-publish/). Your deploy pipeline or CMS calls one URL with the page that changed, and WRL captures it a minute later. A dozen changes a month are a dozen captures.

That is under the 200 captures a month that are free. In the dashboard, the Sites view then lists each page with the number of its versions and the date its text last changed, and each capture has a link you can forward.

[Keep a record of your own website](/use-cases/website-record/) has the full setup, for five pages or for all of them.
