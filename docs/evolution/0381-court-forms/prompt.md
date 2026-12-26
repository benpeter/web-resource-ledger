# 0381: the court forms say only what is true

Task from the coordinating session, December 26, 2026 (paths on the operator's machine left out):

> The two forms and Attachment A
>
> Apply findings 1 to 13 with the texts from review.md and new-forms.txt. In short: the requester's paper is a declaration under 28 U.S.C. 1746 and no longer calls itself a Rule 902(13) certification; both forms take the time from the signed file; the signer compares the capture with the page in their own browser; Attachment A says what WRL does to a page, and in the qualified person's form somebody swears to it; "READ THIS FIRST" is a page of its own that isn't filed; one signature block that works inside and outside the United States.
>
> What to watch:
> - **Every printed sentence has to be true for every capture that can get a certificate.** Work through the kinds: ordered in the dashboard, through the API, over MCP, by a schedule, a site check, a crawl, a hook, the browser extension; full and partial; with and without a timestamp, with a qualified one; the lighter retry (`render.screenshotScale`), pages that scroll in a box, further pictures, a site that answered 403; the customer's own files, if they can get a certificate; older captures whose record lacks the newer fields. Today "I entered this address" is printed for everything that isn't a schedule, crawl or site. If the record can't tell who ordered it or how, let the signer fill it in.
> - Numbers and versions (8,000 px window, Chromium version, WRL version, user agent) come from the capture's own record. If a record lacks one, the sentence goes away. No constant from today's code may describe a capture made last year.
> - Keep the API as it is: the same endpoint, the same `form` values, the same default, the same dashboard buttons in the same place. No new fields to fill in on the dashboard.
> - The first page carries "This form is not a substitute for the advice of an attorney", the line about federal courts, and the line about signing abroad. Nowhere on the site, the forms or the docs may it say or hint that a lawyer has reviewed the forms. None has. In docs/evolution write it as it is: an AI agent in the role of a lawyer read them, no licensed attorney did.
> - Leave out the operator's own declaration ("A declaration by you, if you ever want one"). Ben decides about that.
> - Layout: letter and A4 both fine, nothing runs off the paper, blanks are long enough to write in, page numbers and the capture ID on each page that gets filed. A form that is short enough to read: if a paragraph says something twice, cut it.
> - The dashboard's box and its two buttons (src/ui/ui-detail.js), the texts of openapi.yaml and the MCP tool `get_certificate` that describe the two forms belong to this PR, because they'd be wrong the moment it is live. Run test:sync, build:docs and lint:api.
>
> Look at the result: make both PDFs for at least five kinds of captures (the real record of cap_d02f4a8ba4124397a52b1c3882c329a3 from `GET https://api.webresourceledger.com/v1/verify/<id>`, a partial one, a scheduled one, one without a timestamp, an old one), turn the pages into pictures and look at each page. Put the PDFs and pictures into your artifacts folder.
>
