# Decisions

**`signDatapackage()` from phase 0296, with `requireTimestamp`.** File records
had split the signing out of `buildWacz()` already, so the report uses that. The
commit with the split came by cherry-pick, and `requireTimestamp` was copied
into the same file, so the two branches merge without a difference.

**No report without the timestamp.** A capture goes on without one, since the
page may be gone a minute later. A report can be made again at any time, so it
answers 503. A deployment without `TSA_URL` makes reports without a timestamp,
and neither the PDF nor the README speaks of one then.

**The mark is `wrlRecord: { kind: 'case-report' }`.** File records use the same
field with another kind. `record.json` keeps a `recordType` of its own, because
it can be read without the ZIP around it.

**The PDF is made from HTML by the browser that captures.** The PDF fonts of the
certificate (`pdf-lib`) hold Latin letters only, and notes come in every script.
`htmlToPdf()` in `src/pdf.js` is the only place that asks for a PDF. It has no
fallback. If `page.pdf()` doesn't work on Cloudflare, the staging check shows it
before the merge.

**Three locks against a note that loads something.** Every text is escaped.
Scripts are off and the route handler refuses each request. The page has a
content security policy of its own. The third came out of a test in a real
Chromium: with markup put in place of the description, a
`<link rel="prefetch">` got past the route handler and past an offline browser
context, but not past the policy. The test fails without it.

**30 seconds for the PDF, then 503.** `page.pdf()` has no time limit. A browser
that hangs would hold the request and one of the few sessions. 500 captures took
3 seconds on this Mac.

**"All browsers are busy" is only said when it is true.** Getting no browser and
failing to print are two answers and two log steps. The first passes by itself.
The second logs at severity 5, since someone has to look.

**The address of a capture is text in the PDF, not a link.** A click would visit
the site, which someone who investigates it may not want. The verification link
is a link.

**A capture without a bundle is listed.** WRL finishes a capture even when the
bundle could not be made. It is in the case, so it is in the report, with "None"
as its bundle hash and `null` in `record.json`.

**A running capture is under "Not captured".** The text above that list says
that WRL could not capture these pages "or was still working on them", because
"could not" alone would be wrong for them.

**The report needs the `capture` scope.** It changes nothing in the account, but
it uses WRL's signature, a browser and the timestamp authority. The spec gives
`read` to the GET routes only.

**The signing key is published before the ZIP goes out.** The verifier looks it
up in WRL's list of keys. A capture does the same. After a change of the key, a
report can be the first thing signed with the new one.
