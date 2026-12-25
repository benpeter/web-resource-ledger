# Decisions

- **Two forms, the person who ordered the capture first.** Most people who need the paper
  entered an address and looked at the result. They can swear to that. They can't swear to
  how WRL works, so WRL's description is an attachment that says on each page who wrote it.
- **The second form is for somebody who knows the process.** It leaves the reasons blank.
  The committee notes ask for what the witness would say at trial, and Judge Joseph's guide
  warns against a certification that only repeats the rule. WRL can't write those reasons.
- **The form of the first statement follows how the capture was started.** A schedule, a crawl
  and a site that WRL checks by itself have their own sentence, because nobody entered the
  address at that moment. A capture that came through the API gets the sentence about
  entering the address. WRL can't tell from its record, and the form says to change what isn't
  true.
- **Both wordings of 28 U.S.C. 1746.** The signer strikes out one. Asking for the country in
  the dashboard would add a step and a parameter for one sentence.
- **"Manifest hash" for people, `bundleHash` in the API.** The hash is that of
  `datapackage.json`. A new name in the API and in `@w-r-l/verify` would break those who read
  it, so the forms say that both names mean the same.
- **The SHA-256 of the WACZ file is shown.** The file is stored under its own hash and never
  written again. The same capture downloaded twice from production had the same SHA-256, equal
  to the name it is stored under.
- **The notes have a module of their own.** `src/capture-notes.js` has the sentences for the
  forms and for MCP `get_certificate`. The verification page builds its rows in the browser and
  keeps its own.
- **Cached for one hour.** It was a year and `immutable`. The text of the form changes with a
  release, and a wrong sentence must not stay in caches for a year.
- **Letter paper with one-inch margins.** Printed at its own size on A4 it keeps its margins.
- **The effective date of the terms stays.** The words on the screenshot now say what WRL has
  done since phase 0117. No right or duty changes.

## Read for this phase

FRE 901 and 902 with the committee notes, and 28 U.S.C. 1746, all at law.cornell.edu, and
Gregory P. Joseph's guide "Self-Authentication of Electronic Evidence" on the site of the US
District Court for the Southern District of Texas. No lawyer has read the forms.
