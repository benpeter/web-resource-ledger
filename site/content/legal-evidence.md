---
layout: layouts/doc.njk
title: Legal Evidence
description: How WRL captures map to FRE 901/902 authentication requirements and eIDAS Article 41(2) qualified timestamps.
---

# Legal Evidence

Web Resource Ledger (WRL) captures web pages and packages them as WACZ bundles (Web Archive Collection Zipped), open-format ZIP archives containing the page's HTML, the response headers and screenshots, a manifest with their hashes, a cryptographic signature, and an independent RFC 3161 timestamp. This page explains how those technical properties map to legal authentication requirements under the Federal Rules of Evidence and the EU eIDAS Regulation.

## What a WRL capture proves

Two things anyone can check, without taking WRL's word for them:

- **Integrity**: no byte of the record has been modified since WRL signed it. Every file is covered by a SHA-256 hash, and the full bundle is covered by an Ed25519 signature.
- **Timing**: the record existed at the time in the timestamp. An independent Timestamp Authority (DigiCert) signed the bundle hash with a specific UTC time using the RFC 3161 protocol. That timestamp is bound to this bundle and cannot be transferred to a different one.

One thing rests on WRL's word:

- **Content**: WRL's browser received this page from this address and recorded it as it was. No signature can show that from the outside, whichever tool made the capture. The capture process and its [source code](https://github.com/benpeter/web-resource-ledger) are public, and each capture says how it was made.

A capture doesn't show who runs the site, whether the page is true, or that other visitors saw the same page. [What a record can't show](/what-a-record-cant-show/) lists what the other side can ask, and how to back a record up.

For a full explanation of how verification works and what each check confirms, see [Verification](/verification/). For the cryptographic implementation details behind signing and timestamping, see the [Security Whitepaper — Encryption section](/security/whitepaper/#5-encryption).

---

## Federal Rules of Evidence

Electronically stored information (ESI) introduced at trial must be authenticated. Under Rule 901(a), a proponent must "produce evidence sufficient to support a finding that the item is what the proponent claims it is." Rule 901(b) provides non-exclusive examples of how authentication can be satisfied.

### Rule 901(b)(9): Process or system

Rule 901(b)(9) allows authentication by "evidence describing a process or system and showing that it produces an accurate result." Courts have applied this provision to automated processes that capture and preserve digital content.

These parts of WRL's process can be described and checked:

- **Automated pipeline**: captures are performed by a headless browser process with no human operator involved in the capture itself. Each capture goes through the same steps, and the steps are logged. The result can differ, because the site decides what it sends.
- **Signed output**: each WACZ bundle is signed with an Ed25519 key. A valid signature proves the bundle was produced by the operator who holds the signing key and has not been modified since.
- **Independent timing**: an RFC 3161 timestamp from DigiCert proves when the bundle hash was observed. Because the timestamp is cryptographically bound to the hash, it cannot be reused for a different bundle or backdated.
- **Public verification**: anyone can run `npx @w-r-l/verify` against the capture URL and confirm on their own machine that all checks pass. With the key and the file saved, this works [without WRL](/verification/#check-without-wrl).

Somebody still has to describe the process to the court and show that its result is accurate. WRL publishes a description and its source code, and doesn't testify.

### Rules 902(13) and 902(14): which is for what

Both rules let a record in without a witness who authenticates it in court. A written certification of a qualified person takes the witness's place.

- **Rule 902(13)** is for a record that an electronic process or system generated. A web capture is one: WRL's process opened the page and made the record.
- **Rule 902(14)** is for data copied from a device, a storage medium or a file. It fits when you have to show that the file you hand over is an exact copy, for example of the WACZ file WRL made or of a chat export.

**Written notice to the other side.** Both rules take over the notice requirement of [Rule 902(11)](https://www.law.cornell.edu/rules/fre/rule_902). Before the trial or hearing you have to give the other side reasonable written notice that you intend to offer the record, and make the record and the certification available for them to inspect, so that they have a fair chance to challenge them. Leave time for that.

A certification settles authenticity only. The other side can still object for other reasons, for example hearsay or relevance.

### Rule 902(14): Data copied from an electronic device

Rule 902(14) allows self-authentication of data copied from an electronic device, storage medium, or file, if a written certification from a qualified person shows that it was "authenticated by a process of digital identification."

The committee note to the 2017 amendment that added the rule explains that such data "are ordinarily authenticated by 'hash value'": when the hash values of the original and the copy are the same, "it is highly improbable that the original and copy are not identical." The rule also accepts other reliable processes.

WRL computes SHA-256 hashes for every artifact at capture time and embeds them in the bundle manifest. When verification runs, it recomputes those hashes and compares them against the recorded values. A passing verification confirms the comparison succeeds.

Rule 902(14) still requires a written certification from a qualified person. WRL provides the hashes, the tool that compares them, and [a form](#rule-902-13-certified-records): the certification by a qualified person covers this rule too.

WRL can also sign and timestamp the hash of a file you already have, such as a [screenshot or a chat export](/chat-exports/). That record is about the file's hash and the time only: WRL doesn't receive the file and doesn't check where it comes from.

### Rule 902(13): Certified records

Rule 902(13) allows self-authentication of records generated by an electronic process or system using a written certification meeting the requirements of Rule 902(11) or (12).

For every completed capture with a signed WACZ bundle, WRL makes two forms for federal courts in the United States. Someone on your side signs, not WRL. Only the second is a certification under this rule:

| Form | Who signs it | What the signer states |
|------|--------------|------------------------|
| Declaration of the person who ordered the capture (`requester`, the default) | You, or whoever ordered the capture or set up the schedule, crawl or site | How and when you ordered it, when you looked at the result, that the exhibit is a true copy of it, and what you saw when you opened the page in your own browser |
| Certification by a qualified person, for Rules 902(13) and 902(14) (`qualified-person`) | Someone who has examined how WRL makes a capture, such as a forensic examiner | Their training, what they examined and tested, why the process produces an accurate result, its known errors, and with which tools they checked the file, its signature and its timestamp |

The declaration says what you did and saw. By itself it doesn't take the place of a witness who can explain WRL's process.

You fill in the blanks by hand. Strike out or change every sentence that is not true for you, because you sign under penalty of perjury. Both forms have the words that [28 U.S.C. 1746](https://www.law.cornell.edu/uscode/text/28/1746) gives for signing outside the United States, which fit inside it too. If you sign a certification abroad, ask the lawyer in the case first: Rule 902(12) has a condition of its own. State courts can ask for other words.

**Have a lawyer read the form before you sign it.** WRL gives no legal advice. The first page of each form is for the person who signs. It isn't part of the form, so don't hand it in.

**How to get a form:**

- **Dashboard:** Open a completed capture. Both forms are among its downloads.
- **API:** `GET /v1/captures/{captureId}/certificate` returns the declaration. Add `?form=qualified-person` for the certification. No API key is needed. WRL signs the PDF as it is downloaded with its Ed25519 key; the signature is in the `X-Signature-Ed25519` response header and the key's ID in `X-Signature-Key-Id`.

**Important:** An unsigned form is not a certification, and the declaration isn't one either. The rule asks for a written certification of a qualified person, and whether the person who signs is qualified, and whether the certification is enough, is for the court to decide.

**To attach the page itself:** **Make an exhibit (PDF)** on a capture, or **Make exhibits** on a [case](/cases/#make-exhibits), gives you the screenshot cut into letter or A4 pages with the address, the time and an exhibit number. It is a copy for reading, not a certification.

### What WRL attaches to the form

Both forms end with Attachment A. WRL wrote it, and it says so on every page, so that nobody vouches for a process they only used. In the certification, the qualified person says which of the steps they found described correctly.

| Part | What it has |
|------|-------------|
| The capture | Address, final address after redirects, capture ID, when it was ordered and when the file was made, the site's HTTP status, where WRL's browser went out to the web, the size of its window, and the versions of the browser and of WRL if the capture has them on record |
| What this capture shows and what it does not show | The same notes as on the verification page: how much of the page the screenshot shows, what WRL did with a cookie banner, what covered the page, whether the site answered with an error |
| How WRL makes a capture | What the person who orders it can choose, the automatic steps, from checking the address to storing the signed file, with what WRL changes on the page for the screenshot, and who can change WRL's software |
| Hashes and signature | The SHA-256 of the WACZ file, the manifest hash, and the key that signed it |
| Timestamps | The time and the authority of the RFC 3161 timestamp and, if there is one, of the eIDAS qualified timestamp |
| Who runs WRL | The operator's name, postal address and email, and the source code |
| How to check this capture | The verification page, the command for the CLI tool, and the address of the public key |

The two hashes are not the same. The SHA-256 of the WACZ file is what `shasum -a 256` prints for the file you downloaded. The manifest hash is the SHA-256 of the list inside that file, `datapackage.json`, and it is the hash that WRL signed and had timestamped. The API and the CLI tool call it the bundle hash.

Keep the WACZ file with the signed form. The file is what others can check.

### Legal verification report

The `--legal` flag on the `@w-r-l/verify` CLI produces a structured plain-text report designed to accompany a capture when submitted as evidence.

```bash
npx @w-r-l/verify <capture-url> --legal > verification-report.txt
```

The report is formatted as WRL-LEGAL-1.0 and contains seven sections:

| Section | Contents |
|---------|----------|
| Summary | Plain-language pass/fail result, how many checks ran, the captured page, what was verified (the capture URL or WACZ file given to the tool) and when |
| Subject | What a WACZ capture contains; the captured page, where WRL's browser loaded it from (Cloudflare data center and country) and when; when it was signed and its bundle hash; and what the capture service recorded about a partial render, a cut-off screenshot or an error status from the site |
| Check explanations | Each verification check described in non-technical terms |
| Chain of custody | Narrative from capture request through signing and timestamping |
| Legal standards | How the verification properties map to FRE 901(b)(9) and eIDAS Art. 41; does not claim admissibility |
| Methodology | Description of the automated pipeline and the `@w-r-l/verify` tool |
| Technical details | All cryptographic values untruncated: bundle hash, Ed25519 signature, signing key and where it came from, and each timestamp's time and authority |

No ANSI color codes are written, so the output is safe to save as a file or paste into a document. All cryptographic values appear in full; none are shortened.

Standard and qualified timestamps are reported separately when both are present. The report identifies which tier applies to the capture and what that means under FRE and eIDAS.

For a machine-readable version with the same sections as JSON fields, add `--json`:

```bash
npx @w-r-l/verify <capture-url> --legal --json > verification-report.json
```

The legal report supplements the WACZ bundle and the two forms; it does not replace them. It describes how the file was checked, not how the page was captured. The WACZ bundle remains the primary cryptographic artifact.

### Several captures in one report

When a matter has many captures, put them into a [case](/cases/) and make one report. The PDF lists each capture with its item number, URL, capture time, the SHA-256 of its WACZ file and its manifest hash. It comes in a ZIP that WRL signs and has timestamped, so anyone can check later that the list was not changed.

The report has limits you should know before you hand it over:

- Its timestamp says when the report was made. The time of each page is confirmed by the timestamps in the bundle of that capture, so keep the bundles with the report.
- It does not show that the case is complete. The owner of the case chooses the captures and can remove them.
- Notes are the owner's words, and WRL has not checked them. You can leave them out of the report.

For a certification under Rule 902(13) or 902(14), use the form of each capture. The case report does not replace it.

### Evidence foundation checklist

The table below maps common opposing-counsel challenges to the technical properties WRL provides. This is practical trial-preparation guidance, not a formal analysis of which rule applies in any given case. That analysis follows from the rule mapping above.

| What opposing counsel will ask | How WRL addresses it |
|---|---|
| Who captured it? | WRL's browser, on the order of a customer. The signature shows that the file comes from the holder of WRL's key, which is public at `GET /.well-known/signing-key`. The file doesn't say who ordered it; the declaration of that person does. |
| When was it captured? | An RFC 3161 timestamp from DigiCert records the UTC time. The timestamp is bound to this exact bundle and cannot be transferred or backdated. |
| Has it been altered? | SHA-256 hashes cover every individual artifact. The Ed25519 signature covers the full bundle manifest hash. Any modification breaks verification. |
| How do I verify it independently? | `npx @w-r-l/verify <capture-url>` runs all checks on your own machine. It does not ask WRL whether the capture passed, and with the key saved it [works without WRL](/verification/#check-without-wrl). |
| Is the capture process reliable? | Each capture goes through the same steps, and the steps are logged. The result can differ, because the site decides what it sends. The process and the source code are public. |
| Is there a written description of the process? | `GET /v1/captures/{captureId}/certificate` returns a form with WRL's description of its process, the hashes of the capture and the operator's name and address attached. |

---

## eIDAS: Qualified electronic timestamps

The EU eIDAS Regulation (Regulation 910/2014/EU) establishes a legal framework for electronic signatures, seals, and timestamps across EU Member States. Article 41(2) provides:

> "A qualified electronic time stamp shall enjoy the presumption of the accuracy of the date and the time it indicates and the integrity of the data to which the date and time are bound."

This is a rebuttable presumption: courts must accept the time and data integrity as accurate unless the opposing party produces evidence to the contrary. The burden of proof shifts to the party challenging the timestamp.

Article 24a(6) further provides that a qualified electronic timestamp issued by a qualified Trust Service Provider (TSP) in one Member State is recognized across all EU Member States.

**Standard vs. qualified timestamps.** Every WRL capture requests a standard RFC 3161 timestamp from DigiCert. If DigiCert can't be reached, the capture still completes and is signed, but the verifier reports the timestamp check as skipped ("No independent timestamp was obtained for this capture"), and that capture has no independent proof of when it was made. Standard RFC 3161 timestamps provide strong cryptographic assurance but are **not** eIDAS-qualified. They do not trigger the Article 41(2) presumption. Only captures made with qualified timestamps turned on carry an eIDAS-qualified timestamp, from a TSP on the EU Trust List. Qualified timestamps are opt-in, not applied to all captures by default.

### Turn on qualified timestamps

You can turn them on for every capture of your account, or choose for a single capture, a schedule or a site:

| For | In the dashboard | With the API |
|---|---|---|
| Every capture | Settings, **Qualified Timestamps (eIDAS)** | `PATCH /v1/account/settings` with `{"qualifiedTimestamps": true}`, signed in with a session |
| One capture | The capture form | `qualifiedTimestamp` on `POST /v1/captures` |
| All captures of one batch | **Capture a list of URLs or a sitemap** | `qualifiedTimestamp` on `POST /v1/captures/batch` |
| The captures of a schedule | The schedule's form | `qualifiedTimestamp` when you [create or change the schedule](/schedules/#choose-qualified-timestamps) |
| The captures of a site's checks and publish hook | The site's Settings | `qualifiedTimestamp` in the [site settings](/capture-on-publish/#set-up-a-site) |

`true` requests a qualified timestamp although the account setting is off. `false` skips it although the account setting is on. Without a value, or with `null`, the account setting decides. The choice made for a single capture wins over the one of its schedule or site, and that wins over the account setting.

The first 50 qualified timestamps each month are free, then they cost €0.10 each, whichever setting asked for them. Only captures that got one count. When the qualified TSA can't be reached, the capture still completes with the standard timestamp, and its record says `"qualified": false` under `timestamps`. The Billing page and [`GET /v1/account/usage`](/api-reference/) show how many you used this month.

| | US (Federal Rules of Evidence) | EU (eIDAS Regulation) |
|---|---|---|
| Authentication model | Proponent demonstrates reliability of process or system to the tribunal | Qualified TSP certification creates a statutory presumption of accuracy and integrity |
| What is presumed | Nothing is presumed; proponent must produce sufficient authenticating evidence | Accuracy of date/time and integrity of bound data are presumed (rebuttable) |
| Burden on challenger | No presumption to overcome; challenger disputes sufficiency of authentication evidence | Challenger must produce affirmative evidence to rebut the presumption |
| Geographic scope | Jurisdiction of the tribunal | Recognized across all EU Member States under Art. 24a(6) |
| WRL coverage | All captures with a timestamp (standard RFC 3161 timestamps support 901(b)(9) arguments) | Qualified timestamps available as an opt-in, for the whole account or per capture, schedule or site; standard timestamps do not qualify |

---

## WRL vs. traditional evidence preservation

The previous sections addressed the legal standards. This section and the next compare WRL's approach against the methods practitioners most commonly use today.

Digital forensics examiners evaluating WRL against professional standards can refer to the [SWGDE Alignment](/security/swgde-compliance/) page. It maps WRL's capture pipeline to SWGDE Best Practices for Acquiring Online Content (21-F-001, Version 1.1), working through each relevant section of the standard and noting where WRL's automated-pipeline approach differs from the manual-examiner model the document describes.

| Approach | Integrity proof | Time proof | Independent verification | Scalability |
|---|---|---|---|---|
| Screenshot + affidavit | Affiant's testimony that the screenshot was not altered | Affiant's testimony about when the screenshot was taken | None: no method exists for a third party to confirm the screenshot matches the original page | Manual; one screenshot per URL per person |
| Web archive services | None provided to the requester; the service controls the archive | The service's own records | The service's own confirmation; no cryptographic mechanism available to third parties | High, but dependent on service availability and crawl scheduling |
| WRL | SHA-256 hashes + Ed25519 signature over the full WACZ bundle | RFC 3161 timestamp from an independent TSA (DigiCert) | Any party can run `npx @w-r-l/verify` against the capture URL and verify all checks independently | Signed captures of public pages on demand, through the dashboard, the API or a schedule. WRL doesn't sign in to sites |

The check of a WRL capture doesn't depend on WRL. The verifier runs on the reader's machine and, once the key is saved, contacts nobody. It shows that the record hasn't changed and how old it is. That WRL's browser recorded what it received is WRL's statement.

<details>
<summary>Why screenshots and affidavits fall short</summary>

A screenshot is a raster image of what the operator saw at one moment. It carries no cryptographic proof of integrity: any image editor can alter pixels without detectable trace. Authentication depends entirely on the affiant's credibility and testimony, a human assertion that is inherently subject to cross-examination on the affiant's competence, bias, and process.

Timestamps on screenshots (file system metadata, EXIF data, email headers) are controlled by the capturing device or service and are trivially adjustable. They do not involve an independent third party.

An affidavit that only says "I took a screenshot" does not describe a process, so it does not help under Rule 901(b)(9). It can still be enough under Rule 901(b)(1), as the testimony of a witness who knows.

None of this means screenshots are inadmissible. In uncontested matters they often suffice. The gap appears when opposing counsel challenges authenticity and the proponent has no mechanism to respond beyond testimony.

</details>

---

## How verification compares across services

The table below describes how verification works across different approaches. It focuses on the verifiable mechanism rather than the services offering it. No brand names are used because the relevant question for evidence purposes is the mechanism, not the vendor.

| Approach | How verification works |
|---|---|
| Open-standard signed archives (WRL) | SHA-256 hashes per artifact, Ed25519 signature over the bundle manifest, RFC 3161 timestamp from an independent TSA. Verifier is a separate source-available package that resolves the signing key independently and confirms the certificate chain. All verification data is embedded in the bundle. |
| Web archive services | Verification is typically the service's assertion that the archived copy matches the original capture. No cryptographic mechanism is provided to external parties to confirm independently. |
| Enterprise capture platforms | Approaches vary. Some provide hash-based integrity checks; fewer provide independent timestamp authorities. Verification typically requires access to the platform. |
| Browser extension tools | Capture is performed by the browser extension on the user's machine. Integrity depends on the extension's implementation; no independent timestamp is standard. Chain of custody depends on how the captured file is handled after capture. |
| Manual screenshots | No integrity proof. Authentication depends entirely on testimony. No independent timing mechanism. |

---

> **This page is for informational purposes only and does not constitute legal advice.** The applicability of any legal standard depends on your jurisdiction, the specific proceeding, and the rules of the tribunal. Consult qualified legal counsel to evaluate how WRL evidence applies to your matter.
