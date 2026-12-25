---
layout: layouts/doc.njk
title: Cases
description: Group the captures about one subject, add notes, make one signed report, share them with one link and download all their bundles.
---

# Cases

A case groups captures about one subject: a company, a dispute, a website that is going offline. You add notes, make one report for all captures, and share the case with one link. A page that WRL can't open can be in it as [a file of your own](#add-your-own-files). Cases are free.

A capture can be in several cases, with its own note in each. When you take a capture out of a case or delete the case, the capture stays in your account.

## Make a case

1. Open [Cases](https://api.webresourceledger.com/ui?from=docs#/cases) in the dashboard and click **New case**.
2. Enter a name, for example "Northwind Ltd, website and job ads". You can add a description.
3. If you made captures in the last 24 hours, you can tick the box that adds them all.
4. Click **Create case**.

While you have no case, the page of each capture has the link **New case** too. The capture you came from goes into the case you make there.

Then add captures:

- **New captures**: click **Capture into this case** on the page of the case. The forms for a single page, a list of URLs, a sitemap and a [crawl](/crawls/) have a field for the case too.
- **Rows of a spreadsheet**: copy them in Excel or Google Sheets and paste them into **Capture a list of URLs or a sitemap** with the case chosen. WRL captures the address in each row, and the other cells become the note of that capture.
- **Captures from your list**: tick them under [Captures](https://api.webresourceledger.com/ui?from=docs#/captures), choose a case above the list and click **Add**. Your ticks stay when you filter the list or load more.
- **All captures of a website or a crawl**: click **Add all captures to a case** on its page. For a website you can give a day, and only captures since then are added.
- **One capture you have open**: choose the case in the row **Cases** and click **Add**.

From the list, a website or a crawl, you can also add them to a new case. Captures that are in the case already stay as they are. When the others don't all fit, none is added.

Each capture gets an item number. It never changes, so "item 12" in a letter means the same capture next year. When you remove item 12, the number is not used again.

A page that could not be captured is in the case as well, with the reason. **Capture again** tries it once more, as a new item.

## Capture all pages again

**Capture all again** captures each address of the case once more. You see the number of pages and the cost before anything starts. The new captures become new items and the old ones stay. An item says "2nd capture of item 4" when the case has an earlier capture of the same address.

The pages run as a [crawl](/crawls/) at about 10 a minute, and you can close the page of the case while it runs.

## Watch the pages

**Watch these pages** opens the form for a [schedule](/schedules/) with the addresses of the case filled in. Choose how often to capture them, look at the cost, and save.

The case then gets a new item when the text of a page has changed since its newest capture in the case. Captures without a change stay in your account and under the schedule, and they count like any other capture. A run in which a page fails, or in which the site shows WRL a block page or a login form, adds nothing for that page.

When the case has 500 captures and file records, it gets no more, and its page says so. The schedule goes on, so nothing is lost: make a new case and choose it under **Edit** in the schedule.

## Look at the warnings

A capture is complete when WRL recorded and signed what the site sent. That can be a block page or a login form. The list of a case, the captures list and the page of a capture say so with a label next to **Complete**, and the case counts them at the top:

| Label | What it means |
|---|---|
| **HTTP 403**, **HTTP 404** and other numbers from 400 | The site answered with an error status. The capture can show an error page or a block page |
| **Login asked for** | A login dialog was open over the page, or the page is a login form |
| **Page covered**, **Page partly covered** | A popup or another fixed element covered 90% of the window or more, or from 30%. If the Escape key closed it, the capture has another screenshot without it |
| **Blank part** | A part of the screenshot is blank where the page has text. The HTML has that text |
| **Top of the page only** | The page is longer than the screenshot. The HTML has the whole page |
| **Part not shown** | A box on the page scrolls, and the screenshot shows only a part of what is in it |
| **Partial** | The page did not load completely |

A failed capture has its reason instead. Labels don't change what a capture costs: a complete one counts.

Each capture also shows the title of its page and where it was captured from. Captures made before 26 December 2026 have no title.

## Add your own files

Some sites refuse WRL. When you have a screenshot or PDF of such a page, or a chat export, [record the file](/chat-exports/) and put the record into the case:

- **A new file**: click **Add your own file** on the page of the case. Next to a failed capture the button is called **Sign my own screenshot or PDF** and fills in the address of the page. Both open the form with this case chosen.
- **A record you already have**: open [Your files](https://api.webresourceledger.com/ui?from=docs#/records) and click **Add to case** in its row.

The file gets the next item number and can have a note, like a capture. It is not a capture, though, and it is marked everywhere: "File supplied by the owner of the case. WRL has not seen its content." The case, the shared page and the report show what you said the file is, the address and the time you typed in, its size and its hash. The file itself stays with you, so keep the ZIP you downloaded.

When you delete a record under Your files, it leaves its cases too, with its notes there. The dashboard names the case and asks first. To take a record out of a case and keep it, click **Remove** on the page of the case. The same goes for a capture that you delete on its page: the other items keep their numbers.

## Add notes

A capture or file can have a note, for example what the page shows and why it matters. Only your account sees the notes and the description of a case, until you put them into a report or show them on the shared page.

Notes often name other people. You are responsible for what you write about them, as you are for the pages you capture.

## Make a report

Click **Make report** on the page of the case. You get a ZIP with these files:

| File | What it is |
|---|---|
| `report.pdf` | For people: every capture with its item number, URL, page title, time, place, warnings, bundle hash and verification link, and your own files in a section of their own |
| `record.json` | The same list for programs |
| `notes.json` | Your description and notes. Only when you tick **Include my description and notes**, and then they are in the PDF too |
| `README.txt` | How to check the ZIP |
| `datapackage.json`, `datapackage-digest.json` | The hashes of the files above, WRL's signature and the timestamp of an independent authority |

Keep the ZIP, also when you only pass on the PDF: the PDF can't be checked without it. WRL doesn't store reports. The next one you make shows the case as it is then.

### What a report shows

- These captures were in the case when the report was made.
- Each capture has the bundle hash that WRL signed. A bundle with the same hash has not been changed since.
- The report existed at the time in its timestamp and has not been changed since.

It doesn't show that a page told the truth, who wrote it, or when it was first or last online. A page that WRL could not capture may well have existed.

For a file of your own it shows the hash and the time WRL signed it. It doesn't show that the file is a true picture of the page, because WRL never saw either.

It also doesn't show that the case is complete. You choose what goes into it and can remove it again. A missing number in the list belonged to a capture or file that is no longer in the case.

The notes are your words. The PDF marks them as text of the case owner that WRL has not checked.

The timestamp of the report says when the report was made. The time of each capture is confirmed by the timestamps in its own bundle.

### Check a report

Anyone who has the ZIP can check it on their own computer, without an account. It takes Node.js 20 or later:

```bash
npx @w-r-l/verify@latest wrl-case-report.zip --origin https://api.webresourceledger.com
```

The check fails when a file in the ZIP was changed, or when someone added one.

To check a file of your own, the reader needs the record itself, the ZIP you downloaded from [Your files](/chat-exports/#check-a-record).

The bundles of the captures are not in the ZIP. To check them too, [download them](#download-the-bundles), unpack them into a folder and add the folder to the command:

```bash
npx @w-r-l/verify@latest wrl-case-report.zip --origin https://api.webresourceledger.com --captures ./bundles
```

```
Verified  wrl-case-report.zip

  File integrity        pass
  Bundle integrity      pass
  Digital signature     pass
  Time verification     pass
  Timestamp chain       pass

  Case      Northwind Ltd, website and job ads
  Captures  2 captured, 1 not captured, 0 withheld
  Signed    2026-12-24T14:12:38.000Z
  TSA       DigiCert SHA256 RSA4096 Timestamp Responder 2026 1 at 2026-12-24T14:12:40.000Z
  Key       ab487612 (from api.webresourceledger.com)
  Hash      sha256:678487e5f9459233...

    1  pass     https://northwind.example/
    2  pass     https://northwind.example/jobs

Verdict: This case report has not been modified since WRL signed it. All 2 bundles match the report.
```

## Quotes in notes

When a note has at least three words in quotation marks, WRL adds the link **Check the quote** under it. It opens the verification page of the capture, which says whether these words are in the captured page. In a shared case the link is there only if you show your notes.

## Make exhibits

**Make exhibits** turns the screenshots of a case into a PDF you can print, file or send. Each screenshot is cut into pages, and each page repeats the last 48 px of the one before, so no line is lost. The screenshots of a page of more than 8,000 px follow each other, one below the other. At the bottom of each page are the address, the time in UTC, the capture ID and "Page 2 of 6".

1. Type a label if you need one, such as "Exhibit A". The number after it is the item number of the case, so item 3 becomes "Exhibit A-3".
2. Choose US letter or A4.
3. Choose **Sharp** for files of up to 50 MB, or **Small** for files of up to 5 MB, for example for an upload form with a limit.
4. Click **Make PDF** and leave the page open until it is done. 20 captures take about 10 seconds on a laptop.

The first page of each capture says what the pictures show and what they don't: the [warnings](#look-at-the-warnings), the final address after a redirect, the place, the hashes and the link to check the capture. Your notes are not in the PDF.

A new file starts after 20 captures, or earlier when the next capture would go over the size. A capture that needs more than that on its own gets a larger file.

The PDF is a copy for reading, and WRL doesn't sign it. The evidence is the signed bundle of each capture. A capture of a file, such as a PDF, has only the first page.

For a single capture, open it and click **Make an exhibit (PDF)**.

Your browser makes the PDF, so it takes the dashboard; the API can't do it. The text on the screenshots can't be searched, and the PDF is not a PDF/A file. If your court asks for one of those, convert it first.

## Find in a case

**Find in this case** above the captures works like [the search of all captures](/sites/#find-a-capture), and covers your notes too. It shows only the captures that match, with the words around the match. Your own files are found by the address you gave them and by your note, because WRL doesn't have their content. The case itself stays as it is, and so do its report and its link.

With the API, add `?q=` to `GET /v1/cases/{caseId}`.

## Share a case

Click **Share**, then **Create link**. Anyone who has the link can open the page, without an account. It shows:

- the name of the case
- each finished capture with its item number, URL, page title, time, place and warnings, a link to its verification page and its bundle
- how many pages could not be captured
- the address of a page that WRL withholds after a security check, without its files
- each file you supplied, marked as yours: what it is, the address and time you typed in, its size and hash. The file is not there

It doesn't show who you are. Your description and notes are on it only if you tick **Show my description and notes**. Search engines are told not to list the page.

The page always shows the case as it is now, so captures you add later appear too. If you want to send a fixed state, send a report.

**Turn off link** closes the page at once, and a new link gets a new address. Each capture keeps its own link, so someone who saved one can still open that capture.

## Download the bundles

**Download bundles** gives you the original signed WACZ files of the case and a list of them, `captures.csv`, with address, title, HTTP status, warnings, time, place, hashes and verification link. Your notes are not in it. If the case has files of your own, there is also a list of those, `owner-files.csv`, and a folder `files` with WRL's signature on each record. The files are not in it, because WRL doesn't have them. A case with more than 500 MB is split into several ZIP files. If a download stops, start that file again.

If you only need the list, use **Download list**. **Download CSV** saves item, title, address, final address, HTTP status, warnings, time, place and verification link, and your notes if you tick the box. **Copy list** copies the same rows, ready to paste into a spreadsheet.

Each bundle has the page as HTML, the HTTP response headers, the screenshots, and the signature with its timestamps. The pictures, videos, style sheets and scripts of the page are not in it as files. You see them in the screenshots. If you need a photo in its original size, or its camera data where the site kept it, capture the address of the picture as well. WRL then signs the file.

You can open a bundle in [ReplayWeb.page](https://replayweb.page), and check it with the [verify tool](/verification/).

## With the API

Making and changing a case takes an [API key](/authentication/) with the `capture` scope. The first command makes a case, the second captures a page into it, and the third adds the captures you made of one host on one day. Without `createdAfter` and `createdBefore`, it adds all you have of the host:

```bash
API=https://api.webresourceledger.com
CASE=$(curl -s $API/v1/cases \
  -H "Authorization: Bearer $WRL_API_KEY" -H "Content-Type: application/json" \
  -d '{"name": "Northwind Ltd, website and job ads"}' | jq -r .id)

curl -s $API/v1/captures \
  -H "Authorization: Bearer $WRL_API_KEY" -H "Content-Type: application/json" \
  -d "{\"url\": \"https://northwind.example/\", \"caseId\": \"$CASE\"}"

curl -s $API/v1/cases/$CASE/captures \
  -H "Authorization: Bearer $WRL_API_KEY" -H "Content-Type: application/json" \
  -d '{"host": "northwind.example", "createdAfter": "2026-12-24T00:00:00Z", "createdBefore": "2026-12-25T00:00:00Z"}'
```

To put a file of your own into the case, pass `caseId` to `POST /v1/records`, or add records you have:

```bash
curl -s $API/v1/cases/$CASE/records \
  -H "Authorization: Bearer $WRL_API_KEY" -H "Content-Type: application/json" \
  -d '{"recordIds": ["rec_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6"], "note": "The profile page on the morning of 24 December"}'
```

`GET /v1/cases/$CASE` lists them under `fileRecords`, apart from `captures`. `DELETE /v1/records/{id}` doesn't ask: it takes the record out of its cases too. `GET /v1/records/{id}` names them under `cases`.

When the captures are finished, make the report and download the bundles. `export.parts` of the case has the address of each ZIP file:

```bash
curl -s -OJ -X POST $API/v1/cases/$CASE/report -H "Authorization: Bearer $WRL_API_KEY"

curl -s $API/v1/cases/$CASE -H "Authorization: Bearer $WRL_API_KEY" | jq -r '.export.parts[].url' |
while read -r url; do
  curl -OJ -H "Authorization: Bearer $WRL_API_KEY" "$url"
done
```

The [API reference](/api-reference/#createCase) has all routes and fields. AI agents can make a case, add captures and file records, and write notes with the [MCP tools for cases](/mcp/#cases). They can't share or delete a case. That is up to you.

## Limits

An account can keep 200 cases, and a case can hold 500 captures and file records. You can make 10 reports a minute. [Case Limits](/limits/#case-limits) has the rest.

A crawl or a schedule puts its captures into a case when you choose one in its form, or send `caseId` with `POST /v1/crawls` or `POST /v1/schedules`. The captures of a [site check](/capture-on-publish/) go into no case by themselves.
