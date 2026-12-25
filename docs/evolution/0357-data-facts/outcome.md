# Outcome

The papers say the same thing about where the data is and who is responsible for it, and the
export recipe works.

- Whitepaper, DPA, subprocessor list, privacy policy: one sentence on the place of the data.
- Whitepaper, privacy policy: WRL is the controller for account data, the customer for personal
  data in captured pages, cases and file records.
- Terms and privacy policy: what is stored about an account, and that anyone who has the link to
  a capture can open it. The panel **Share** of a case says it above "Turn off link".
- Retention page: export through a case or with two commands that were run. No "prepaid captures".
- Footer of the docs: Data Processing Agreement and Subprocessors.

`test/data-facts-sync.test.js` holds all of it.

## Already done elsewhere

The command with `artifacts/screenshot.png`, which answered 404, was corrected in phase 0337.

## Surprises

- In the privacy policy the row on the Link Rot Checker was in the table of legal bases, with its
  retention period in the column "Legal Basis". It is in the retention table now. The legal basis
  for these runs isn't named anywhere; the owner has to decide on one.

## Not done

The audit clause, liability, notice periods, tax and VAT texts, and what happens if WRL stops are
the owner's to decide. So is Cloudflare's EU jurisdiction: it needs a new database and a new bucket.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private backlog: name a legal basis for the
runs of the Link Rot Checker in the privacy policy.
