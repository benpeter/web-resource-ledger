# Decisions

## The API sends the words

`src/capture-warnings.js` returns `{ code, label, text }` for each thing that is wrong. The API
sends them as `warnings`, and the dashboard, the shared page, the report, the CSV and the MCP
tools show them. The other way was a function whose source goes into the dashboard, as for
`siteNote`. Then the rule would run in two places, and an API user would have to write it a
third time.

The verification page and `@w-r-l/verify` keep their own sentences. They read the signed
bundle, not the record in the database.

## What counts as covered

30% of the window, the limit the verification page and MCP `get_capture` have. From 90% the
label is "Page covered", below it "Page partly covered". An open login dialog covers the page
too. It gets the login label only.

## The title is stored at capture time, in `render`

The HTML is in memory when the capture is stored, so reading the title costs nothing. It goes
into the `render` column, so no migration is needed. It is not signed on its own, because the
HTML in the bundle has it. It is not logged either: `capture.partial` logs `render`, and a title is
text of the page.

Only a title in the head counts. A drawing in the body can have a `<title>` too. Characters
that change the direction of the text around them are dropped.

Captures made before have no title. The lists leave the line out.

## Place in the words of the verification page

"DFW, US (Cloudflare data center)". A city name would need a table of about 330 data centers
that somebody has to keep current.

## Which characters are shown as they are

Letters, their marks and digits of other scripts. Spaces, slashes, look-alikes of a slash,
characters that cannot be seen and those that turn the text around stay percent-encoded. The
host is not touched: a host in other letters is stored as `xn--...` and stays that way, so
`xn--80ak6aa92e.com` can't pass for apple.com.

## The API default for notes stays

The box in the dashboard starts off. `POST /v1/cases/{caseId}/report` still includes the notes
unless `notes` is false. A script that relies on the default would lose its notes without a
word.

## A title in the CSV

`captures.csv` has no notes because a spreadsheet program runs text that starts with `=`. A
title comes from a stranger, so one that starts with `=`, `+`, `-` or `@` gets a `'` in front.
The new columns are at the end, so a script that reads columns by position still works.
