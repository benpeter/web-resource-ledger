# Decisions

## Who read the forms

An AI agent in the role of a lawyer read both forms and Attachment A, with the texts of
the federal rules and some court decisions next to it. No licensed attorney did. The
forms, the site and the docs don't say or hint otherwise, and the first page of each form
says "Have a lawyer read the form before you sign."

Each claim of that review about WRL was compared with the code and with the signed files
of eight real captures before it was printed. FRE 901 and 902, 28 U.S.C. 1746 and Florida
Statutes 92.525 were read at the source. The pages of California, New York and Texas could
not be opened, so the form only says that these states can ask for other words, and quotes
none.

## What each form is now

- `requester`: "Declaration of the person who ordered the capture", under 28 U.S.C. 1746.
  Rule 902(13) wants a certification of a process that gives accurate results, by somebody
  who knows it. The person who ordered a capture can't say that, so the paper no longer
  has the number of the rule in its title, and the first page says it is not such a
  certification.
- `qualified-person`: "Certification by a qualified person", for Rules 902(13) and 902(14).
  It asks for training, what was examined, tests, reasons and known errors, and has the
  hash and signature checks that 902(14) is about. One form does both, so there is no
  third.

The endpoint, the `form` values, the default and the file names are as they were.

## The page to read first is not part of the form

Instructions were printed inside the paper that somebody signs. They are on a page of
their own now, which has no page number. Pages are counted from the form on, and each has
the capture ID.

## Times, versions and sizes come from the signed file

Both forms printed `completed_at` from the database as the time of the capture. For
`cap_d02f4a8ba4124397a52b1c3882c329a3` that is 19:06:05, a time that is nowhere in the
signed file, and later than the timestamp of 19:06:02. They now print `created` of the
signed digest, 19:05:59. WRL's version comes from the same place. If the file can't be
read, the form has blanks there, and the log has `certificate.bundle_not_read`.

The public key is the one WRL checked the file with, from its list of keys. The copy in
the file proves nothing about the file.

## A step is printed only when the record of the capture shows it

| Text | Printed when |
|---|---|
| window of 8,000 px for the screenshot | `render.windowHeight` is larger than the window |
| the changed image tags | the record has a scroll step; `src` and `srcset` only with `render.lazyLoad` |
| the header of Cloudflare, the check before a page moves to another host, elements held in place | `captureSettings.browserVersion` is there, which the code records since the same days |
| the address was checked with Google Web Risk | `threatCheck` is `pass`, or WRL started the capture itself. Only captures ordered one by one have the answer on record |
| the person can choose the size of the window | the record has a window size |
| cookie banner, popup, further screenshots, timestamps | the record has them |

A capture whose record has fewer details gets the sentence "This is an older capture, and
its record has fewer details than newer ones. The list has the steps that are certain for
it."

## Who ordered it

"I entered this address" was printed for every capture that didn't come from a schedule, a
crawl or a site. The record doesn't know whether an order came from the dashboard, the
API, an agent over MCP or the browser extension, so the signer writes it down. For a
schedule, a crawl and a site the form names what the signer had set up, and Attachment A
says that WRL started the capture by itself.

## Where the text differs from the review

- "DigiCert issued it" about the timestamp: the file has an address, not a company. The
  form says "The file says that it comes from the authority at http://timestamp.digicert.com."
- "The time at which it started" for a schedule: WRL records when the capture went into the
  queue. The form says that.
- "WRL held it in place" about fixed elements: only since December 24, so it depends on the
  record.
- "He can change WRL's software": the form says "that person".
- The closing line "WRL's software made this document. Whether a court accepts it is for
  the court to decide." is gone. The top of Attachment A says who wrote it, and for some
  captures the line filled a page of its own.

## Left out of the review

- The declaration of WRL's operator. Ben decides about that.
