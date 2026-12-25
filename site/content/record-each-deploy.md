---
layout: layouts/doc.njk
title: Record Each Deploy in One Workflow Step
description: A GitHub Actions step that has WRL capture the pages each push changed, followed from the first deploy to the site tree and one page's history a month later.
---

# Record each deploy in one workflow step

On a site that is deployed from a repository, a page changes at the moment a workflow run puts it online. One more step in that run tells WRL which pages changed. WRL captures them about two minutes later, from outside your systems. Each capture is signed and gets a timestamp from an independent authority.

This page follows one site through its first month with that step. The site is an example: 46 pages built from Markdown files in `content/` and deployed by a workflow on each push to `main`. Its dates and counts are invented. The workflows are copied from [Capture on Deploy with GitHub Actions](/github-actions/), which explains each line and has the variants for sites that a platform such as Vercel deploys.

## 1 December: put the site on record

In the [dashboard](https://api.webresourceledger.com/ui#/sites), open Sites, choose Add a site, enter `example.com` and choose "Read the sitemap". WRL answers: "The sitemap lists 46 pages. All 46 are free this month." Choose "Capture all 46 pages". WRL captures them in the background, ten a minute, and turns on a daily check of the sitemap. About five minutes later the site's page lists 46 pages with one capture each.

Open a few of the screenshots. If your site shows WRL a bot check instead of the page, the first day is the time to find out.

On the site's Settings page, choose "Create a hook URL". The hook is a secret URL that starts captures of this site and takes no API key. WRL shows it once, so store it as a repository secret right away:

```bash
gh secret set WRL_HOOK_URL
```

## The step

Add the step to the deploy workflow, after your deploy steps:

{% raw %}
```yaml
name: Deploy
on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      # Your build and deploy steps go here.
      - name: Ask WRL to check the site
        env:
          WRL_HOOK_URL: ${{ secrets.WRL_HOOK_URL }}
        run: curl --fail-with-body -sS -X POST "$WRL_HOOK_URL"
```
{% endraw %}

Push. The step's log has WRL's answer, `{"site":"example.com","mode":"check","status":"queued"}`. A call without a body asks for a check: within about a minute WRL reads your sitemap and captures the pages your account has no capture of yet, and the pages whose `<lastmod>` is later than their latest capture. With `--fail-with-body` the step fails when WRL answers with an error, such as a `404` for a mistyped secret, and prints the answer.

## The first week: what a check finds and what it misses

On 3 December you publish a blog post. The deploy runs, the step calls the hook, and the check finds one address in the sitemap that has no capture yet. A few minutes later the post is on record and the site has 47 pages.

The same push changes an answer in the FAQ on the pricing page. On 7 December you look at the site's page, and `/pricing/` still has its one capture from the first day. The line above the tree says why:

> Once a day WRL reads the sitemap and captures new pages and those it dates later than their last capture. The publish hook was last called on Dec 3, 2026. Last check Dec 7, 2026: 47 pages in the sitemap, all of them captured before, so nothing was captured. The sitemap has no last-modified dates, so a check finds new pages but not edited ones.

A check finds an edited page only through its `<lastmod>` in the sitemap, and this site's generator writes none. A sitemap that gives all pages the time of the build has the opposite problem: after each deploy all pages look edited, and a check captures them again.

You capture `/pricing/` by hand that day. The page now has a second version, first seen on 7 December. The edit went online on the 3rd.

## Name the pages that changed

Git can tell you which pages a push changed: `git diff` lists the files, and one `sed` line turns file names into page paths. Replace the step with this one:

{% raw %}
```yaml
name: Deploy
on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      # Your build and deploy steps go here.
      - name: Ask WRL to capture the pages that changed
        env:
          WRL_HOOK_URL: ${{ secrets.WRL_HOOK_URL }}
          BEFORE: ${{ github.event.before }}
        run: |
          if ! git cat-file -e "$BEFORE^{commit}" 2>/dev/null; then
            # First push of the branch or a force push: nothing to compare with.
            curl --fail-with-body -sS -X POST "$WRL_HOOK_URL"
            exit 0
          fi
          git diff --name-only --diff-filter=AMR "$BEFORE" "$GITHUB_SHA" -- 'content/*.md' \
            | sed -E -e 's#^content/#/#' -e 's#/index\.md$#/#' -e 's#\.md$#/#' > pages.txt
          [ -s pages.txt ] || exit 0
          split -l 100 pages.txt batch-
          for f in batch-*; do
            curl --fail-with-body -sS -X POST "$WRL_HOOK_URL" \
              -H "Content-Type: text/plain" --data-binary "@$f"
          done
```
{% endraw %}

The step compares the commit `main` pointed to before the push with the commit that was pushed. It keeps the added, modified and renamed Markdown files under `content/` and turns `content/pricing.md` into `/pricing/` and `content/blog/index.md` into `/blog/`. Change the `sed` line to the way your generator builds addresses. [Send the pages that changed](/github-actions/#send-the-pages-that-changed) goes through the step line by line.

The log now lists the captures WRL started. On 14 December a push edits `content/pricing.md` and `content/blog/index.md`, and the step prints:

```json
{
  "site": "example.com",
  "mode": "urls",
  "accepted": 2,
  "captures": [
    { "url": "https://example.com/pricing/", "id": "cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6" },
    { "url": "https://example.com/blog/", "id": "cap_b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6a7" }
  ],
  "skipped": [],
  "rejected": [],
  "leftOut": []
}
```

WRL waits 60 seconds before it captures these pages, so the CDN has time to serve the new version. A push that changes no file under `content/` leaves `pages.txt` empty, and the step ends without a call.

The step sees content files only. A new template or stylesheet changes pages without touching their files. A new post does the same to the blog's listing page: `/blog/` gets one more entry while `content/blog/index.md` is as it was. After a template change, capture the affected pages [in a batch](/batch/). For a listing page, add a [schedule](/schedules/) that captures it once a day.

## 30 December: the site as a tree

From 7 to 30 December, twelve pushes change content files. Between them they name 19 pages: two new posts and 17 edits. The other pushes change only code, and their runs send nothing.

That makes 67 captures in the month: 46 on the first day, the post that a check found, the pricing page you captured by hand, and the 19 that the step named. The site's page in the dashboard looks like this, with dates in your browser's format and long lines wrapped:

```
example.com
49 pages in the sitemap · 49 captured · 0 need attention
· last text change Dec 29, 2026 · last capture Dec 29, 2026

Once a day WRL reads the sitemap and captures new pages and those it
dates later than their last capture. The publish hook was last called on
Dec 29, 2026. Last check Dec 30, 2026: 49 pages in the sitemap, all of
them captured before, so nothing was captured. The sitemap has no
last-modified dates, so a check finds new pages but not edited ones.
Capture all pages on a schedule

All pages   Needs attention (0)   Changed (16)

/ (home page)   On record   2 captures · 2 versions
                · changed Dec 10, 2026 · last capture Dec 10, 2026
/about/         On record   1 capture · 1 version · last capture Dec 1, 2026
blog/           13 pages · 16 captures · last capture Dec 17, 2026
/contact/       On record   1 capture · 1 version · last capture Dec 1, 2026
/customers/     On record   1 capture · 1 version · last capture Dec 1, 2026
docs/           28 pages · 39 captures · last capture Dec 29, 2026
/pricing/       On record   4 captures · 3 versions
                · changed Dec 22, 2026 · last capture Dec 22, 2026
/privacy/       On record   1 capture · 1 version · last capture Dec 1, 2026
/security/      On record   1 capture · 1 version · last capture Dec 1, 2026
/terms/         On record   1 capture · 1 version · last capture Dec 1, 2026
```

A folder adds up the pages below it and opens when you select it. A page row has the path, the state of the latest capture, the number of captures and versions, the date the text last changed and the date of the last capture. "Changed" lists only the pages whose text changed at least once. "Needs attention" lists the pages whose latest capture failed, is partial or got an error status from the site. A wrong `sed` mapping shows up there: WRL captures your "not found" page for each wrong path, with the state "HTTP 404".

Inside `blog/`, the latest capture of the listing page `/blog/` is from 14 December, when its own file was last edited. The post of 17 December is on that page too, and no capture shows it there. That is the limit from the section above.

A month like this one adds about 20 captures, and 200 a month are free. On Mondays the [weekly digest](/notifications/) email has a part for the site: how many captures it got in the past week, how many pages are new, and on how many the text changed, with the five most recent by name.

## One page's history

Select `/pricing/` in the tree. Its history starts with "4 captures · 3 versions · since Dec 1, 2026" and lists the versions, newest first:

| Version | First seen | Last seen | Captures |
|---|---|---|---|
| 3 | Dec 22, 2026, 10:14 UTC | Dec 22, 2026, 10:14 UTC | 1 (on publish) |
| 2 | Dec 7, 2026, 10:05 UTC | Dec 14, 2026, 15:22 UTC | 2 (by request, on publish) |
| 1 | Dec 1, 2026, 09:41 UTC | Dec 1, 2026, 09:41 UTC | 1 (site check) |

Versions 2 and 3 each have a link, "Compare with version 1" and "Compare with version 2". A capture is listed with its time, how it was started and a link to its verification page. Above the versions the page says: "First and last seen are the times of captures. WRL knows nothing about the page between two captures."

A version is a run of captures with the same text. The capture of 14 December followed an edit to the page's description, which is in the head of the HTML and not in the text a reader sees. WRL captured the page because its file changed, found the same text and added the capture to version 2. The new price on 22 December started version 3, and "Compare with version 2" shows the words that changed.

Anyone can open a verification page without an account. That link is what you send when someone asks what the page said.

Now enter 5 December under "What did this page say on":

> The last capture by the end of Dec 5, 2026 (UTC) is from Dec 1, 2026, 09:41 UTC, version 1. The page changed before the next capture, from Dec 7, 2026, 10:05 UTC.

WRL can't say on which side of 5 December the text changed. Your workflow history says the edit was deployed on the 3rd. That is your own record, though, and the capture that would have shown it was never made, because in that week the step only asked for a check. For 10 December the answer is version 2 before and after, with the same text.

From 7 December on, each edit to a content file is captured about two minutes after its deploy.

## Related

- [Capture on Deploy with GitHub Actions](/github-actions/): the reference for both workflows, and for sites a platform deploys
- [Netlify, Vercel and Cloudflare Pages](/hosting-platforms/): the hook in the platform's deploy notification, with nothing added to the repository
- [Sites and Page History](/sites/): states, versions and the history of a page
- [A signed history for your terms](/terms-history/): finding the wording for a date and handing it to someone else
- [Keep a record of your own website](/use-cases/website-record/): the setup from start to end, with costs
