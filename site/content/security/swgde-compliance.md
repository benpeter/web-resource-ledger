---
layout: layouts/doc.njk
title: SWGDE Alignment
description: How WRL's capture pipeline maps to SWGDE 21-F-001, Best Practices for Acquiring Online Content, with SHA-256 hashes, collection records and RFC 3161 timestamps.
---

# SWGDE Best Practices: Mapping to WRL

SWGDE (Scientific Working Group on Digital Evidence) is a professional body that publishes consensus best practices for digital forensics practitioners. This page maps Web Resource Ledger's automated capture capabilities to the requirements in *SWGDE Best Practices for Acquiring Online Content, 21-F-001, Version 1.1 (March 15, 2024)*, available at [swgde.org](https://www.swgde.org/documents/published-complete-listing/21-f-001-best-practices-for-acquiring-online-content/). Readers should verify they are consulting the current version of that document directly at swgde.org, as SWGDE revises its publications over time.

**SWGDE does not certify tools, vendors, or services, and does not grant compliance status.** This page demonstrates where WRL's design aligns with the document's requirements and where responsibility remains with the examiner or tenant. It is not a certification claim and should not be represented as one.

---

## How to read this mapping

SWGDE 21-F-001 was written for a human examiner manually operating tools on a forensic workstation. The document's recurring subject is "the examiner", a qualified individual making real-time judgments about configuration, scope, documentation, and preservation. WRL is an automated capture service. No human examiner operates the capture pipeline; a tenant sends a URL, from the dashboard, the API or a schedule, and receives a signed, timestamped WACZ bundle in return.

This architectural difference matters for how the mapping works. Where the document says "the examiner should configure the device," the equivalent in WRL is the automated pipeline design itself: a fixed, documented configuration applied to every capture. Where SWGDE describes examiner judgment (legal authority, investigation scope, supplemental preservation decisions), no automated tool can substitute for that judgment, and WRL makes no claim to do so.

WRL opens the page in a browser and takes screenshots. In the document's terms that is the method of sections 8.1.2 and 8.1.3, which it ranks below the API of the captured platform (section 8.1.1). See [Section 8.1](#section-8-1-methods-of-acquisition).

These postures appear in the mapping below:

- **Fully addressed**: WRL's automated pipeline directly satisfies the requirement as stated.
- **Partly addressed**: WRL does a part of what the section asks for. The details say what is missing.
- **Addressed differently**: WRL achieves the same evidentiary goal through a different mechanism than a manual examiner would use; the underlying intent is met.
- **Tenant/examiner responsibility**: the requirement involves judgment, legal authority, or scope decisions that fall outside an automated capture tool's proper role.
- **Not applicable**: the section is about something WRL doesn't do.

---

## Summary mapping table

| SWGDE Section | Title | Alignment | Details |
|---|---|---|---|
| 3.1 | Principles of Digital Evidence | Partly addressed | Auditable and repeatable pipeline; relevance and sufficiency are the examiner's judgment |
| 3.4 | Evidence Contamination | Fully addressed | Fresh ephemeral browser per capture; no plugins, cache, or history |
| 4.1 | Configuration | Addressed differently | Fixed config except for the window size; no configurable geolocation or user agent |
| 4.2 | Content Volatility | Addressed differently | Scheduled captures and batch API enable multiple acquisitions |
| 4.3 | Tool Validation | Addressed differently | Source-available verifier; CI test suite; documented pipeline |
| 7.2 | Format | Partly addressed | WACZ (open-standard ZIP/WARC) with the rendered HTML, the response headers and the screenshots; the page's images, style sheets and scripts are not in it as files |
| 7.3 | Hashing | Fully addressed | SHA-256 (NIST-approved) per artifact and bundle |
| 7.5 | Collection Documentation | Partly addressed | URL, times, place, browser version and process description in every capture; no access IP address and no domain registration |
| 8.1.1 | Utilities | Not applicable | About the API of the captured platform, which WRL doesn't use |
| 8.1.2 | Web Browser / Plug-ins / Extensions | Addressed differently | WRL's own browser opens the page and keeps its HTML |
| 8.1.3 | Screenshots | Partly addressed | A screenshot next to the HTML, down to a height limit |
| 9 | Preservation | Addressed differently | WACZ bundle is the preservation format; not a forensic disk image |

**Sections not mapped.** The following sections address requirements outside an automated web capture tool's scope:

- **3.2 Accessibility**: restricted sites, hidden URLs, and credential-gated content require investigator judgment; WRL captures publicly accessible URLs.
- **3.3 Supplemental Preservation**: relates to legal process against Electronic Service Providers; a parallel investigative track, not a capture tool function.
- **3.5 Legal Authority**: the examiner retains responsibility for establishing appropriate legal authority before initiating a capture. WRL does not assess or enforce legal authority.
- **5 Goals of Acquisition**: investigative scoping (what to capture and why) is a human judgment preceding tool use.
- **6 Categories**: static, dynamic, and ephemeral content classification is an investigator determination; WRL captures any publicly accessible URL.
- **7.1 Screen Captures**: the document prefers video of the screen. WRL takes still pictures and records no video. The address and the time are not in the picture; they are in the signed file with it.
- **7.4 Network Documentation**: packet capture and network traffic logging are examiner-side controls; WRL logs metadata about the capture request but does not instrument the network path.

---

## Section 3.1: Principles of Digital Evidence

SWGDE 21-F-001 Section 3.1 states that digital evidence is governed by three basic principles: relevance, reliability, and sufficiency. It requires that all acquisition processes be auditable and repeatable, meaning that applying the same method to the same content should produce reproducible results.

**Relevance and sufficiency** are investigator judgments that precede tool use. The examiner decides which URLs to capture and whether the captured content is sufficient for the investigation. WRL does not assess relevance or sufficiency; those determinations belong to the tenant or examiner submitting the capture request.

**Reliability and repeatability** are where WRL's automated design is directly applicable. Every WRL capture runs through the same documented pipeline: URL validation and threat screening, headless Chromium rendering with a fixed configuration, WACZ assembly with SHA-256 hashing of each artifact, Ed25519 signing, and RFC 3161 timestamping. The steps are the same for every capture. The person who orders one can choose the size of the window and a qualified timestamp, and nothing else about how it is made.

The pipeline is **auditable** in two senses. First, the source code is publicly available and the capture process is described in [Architecture](/architecture/) and the [Security Whitepaper](/security/whitepaper/). Second, the output of every capture is independently verifiable: any party can run `npx @w-r-l/verify` against the capture bundle and confirm all integrity checks without contacting WRL. The verification decision is made by the verifier, not by WRL's infrastructure.

The pipeline produces **repeatable** results in the sense that the same URL captured at the same time through the same process produces the same output structure, with all artifacts hashed and the bundle signed and timestamped. Independent re-capture of a live URL at a later time will produce a different result if the content has changed, which is the point: captures are point-in-time records. The signed file names the version of the software that made it.

For how these reliability properties map to legal authentication standards, see [Legal Evidence](/legal-evidence/).

---

## Section 3.4: Evidence Contamination

SWGDE 21-F-001 Section 3.4 requires examiners to understand how their collection tools affect the integrity of the target site, specifically that browser plugins, cached data, stored credentials, MAC addresses, and browser fingerprints may alter what content is displayed or may alert the target site to the investigation.

WRL's capture pipeline addresses this through its isolated browser architecture. Each capture runs in a fresh browser context with no plugins, no cache, no cookies, and no browsing history. The headless Chromium process itself keeps running between captures so it doesn't have to start for each one, but browser contexts share no state: the `BrowserContext` is opened per capture and closed in a `try/finally` block that discards its cookies, cache, local storage, and session storage when the capture completes. No state carries over between captures.

The pipeline uses headless Chromium with no extensions installed. There is no translator plugin to modify displayed text, no ad blocker to hide page elements, and no password manager to inject credentials. The browser presents the target URL as a visitor who isn't signed in. It tells the site that it is Chrome on Windows, with the version that ran, and a header that Cloudflare adds says that it is automated.

WRL does act on the page in six ways, and each one shows in the capture:

- **It scrolls.** Once from top to bottom, 12,000 px and 10 seconds at most, and back to the top, so that content which loads when it comes into view is there. `render.stages.scrollMs` has the time it took.
- **It loads lazy images.** Images marked `loading="lazy"` are told to load at once. In the stored HTML those images read `loading="eager"`, and a lazy image that kept its address in `data-src` has it in `src`. WRL changes nothing else in the page's markup.
- **It declines cookies.** After the first screenshot, WRL runs the open-source `@duckduckgo/autoconsent` library, which looks for a cookie consent banner and declines it, by the banner's "Reject" button or, where there is none, by opening its settings, unticking what is ticked and saving. A wall autoconsent has no rule for gets the same treatment from WRL itself (since 26 November 2026): its decline button, else its settings, and only when it offers neither, its accept button. When a banner was dismissed, WRL waits for the page to come to rest (a site that reloads itself on the choice is scrolled again) and takes a second screenshot, so the capture shows the page both with and without the banner, and `captureSettings` in `datapackage.json` records the outcome. Both screenshots and the settings are covered by the signature. See [Cookie banners](/verification/#cookie-banners).
- **It scrolls down a long page.** A page of more than 8,000 px has up to four further screenshots; one that keeps crashing the browser has them from 4,000 px on. For these WRL scrolls down, moves what is fixed to the window out of the picture, and puts what sticks to the window back to its own place on the page. It does this last, after the HTML was read, so none of it is in the signed HTML. `captureQuality.moreScreenshots` lists the part of the page each one shows, signed.
- **It presses Escape at a popup.** When something fixed to the window, such as a newsletter popup, covers 30% of it or more, WRL presses Escape once. It does this after the first screenshot and the HTML were taken, so both have the popup. If the popup closes, there is another screenshot without it. `captureQuality.popup` says what was pressed and whether it helped, signed. WRL presses nothing at a login dialog, an offer to subscribe or a cookie banner it couldn't answer. The further screenshots of a long page are taken after that.
- **It makes the window higher.** For each screenshot the window gets as high as the page, 8,000 px at most, because many pages draw a section only while it is in the window. A page that changes its layout in a high window keeps the usual one. A popup over the page is held at its place and size meanwhile, and a page that the popup cut off at the height of the window gets its whole height; both are undone before the HTML is read. `captureQuality.windowHeight` has the height, signed. See [Screenshot Size](/limits/#screenshot-size).

WRL accepts cookies only on a wall that offers no way to decline, and then records `"result": "accepted"` in `captureSettings.consent` and says so on the verification page. It never fills in a form or clicks anything outside the cookie banner, and does not answer a bot check: a page that shows one fails. The first screenshot is the page after the scroll and before the cookie step.

WRL also holds the page back in four ways. Service workers are blocked. When the page wants to move to another host by itself, WRL checks that address first, and stays on the page if the check fails. Requests past the first 2000 are blocked, in which case the capture is marked partial (see [Partial captures](/verification/#partial-captures)). And while WRL takes the screenshots, after the page has loaded, settled and been scrolled, requests the page starts then are held back, except a reload of the page itself; the cookie-banner step in between may load. On ad-heavy pages a screenshot set off hundreds of new requests, mostly ads, and waited for them; an ad slot that would only have filled then stays empty in the screenshot. The capture records how many requests were held back as `requestsHeldBack` (since November 2026).

WRL captures originate from Cloudflare's network, from a data center that Cloudflare picks, usually in the United States and sometimes in another country. WRL doesn't choose the place. Each capture records it in `captureSettings.browserLocation`. The capture does not originate from the tenant's IP address or the examiner's workstation. This architectural separation means the examiner's own network presence is not exposed to the target site during capture. However, the capture does originate from Cloudflare infrastructure, with a user agent that says Chrome on Windows; the target site may log the request with Cloudflare egress IP addresses. This should be understood and accounted for in the investigation.

WRL does not support configuring the browser to present specific geolocation signals or custom user agent strings. For investigations where the target site serves different content based on visitor location or identity, the examiner should assess whether WRL's standard capture configuration is appropriate for that specific collection goal.

---

## Section 4.1: Configuration

SWGDE 21-F-001 Section 4.1 requires that the capture device be equipped with appropriate tools and free of extraneous applications that could interfere with acquisition or alter displayed content. It also recommends configuring the device to mimic the target audience (through regional settings, browser agent strings, and IP addresses consistent with investigation goals) and using sanitized environments to avoid cross-contamination.

WRL's pipeline provides a standardized, fixed configuration for every capture:

- Headless Chromium with no extensions, no plugins, and no user data directory
- A 1280 × 720 viewport at device scale factor 2, unless the request names another size; the capture records the size it used, signed, as `captureSettings.viewport`. For the screenshot the window can be higher, see Section 3.4 above
- No cookies or cached data from prior sessions
- A user agent string that says Chrome on Windows, with the version of the browser that ran. Until December 2026 it named Chrome 119 whatever version ran
- Google Web Risk threat screening before each capture
- Capture originates from Cloudflare's network

This configuration satisfies the "sanitized environment" requirement: there is no pre-existing data, extraneous software, or cross-capture contamination. The `BrowserContext` isolation described in Section 3.4 above applies here as well.

The SWGDE document's recommendation to mimic the target audience (presenting a specific location, user agent, or IP profile) is a configurable behavior in manual forensic workflows. WRL currently does not support configurable geolocation, custom user agent overrides, or proxy routing to present a specific geographic origin. Captures present Cloudflare egress IPs with a user agent that says Chrome on Windows, and each records the Cloudflare data center and country it went out from, so an examiner can tell afterwards which regional version of a page the capture shows.

For investigations where the target content is gated behind geographic or identity signals, this limitation is material and the examiner should assess whether alternative acquisition methods are appropriate.

For the complete capture pipeline configuration, see [Architecture](/architecture/).

---

## Section 4.2: Content Volatility

SWGDE 21-F-001 Section 4.2 notes that content volatility or tampering may require multiple acquisitions to document content changes.

WRL supports this directly. Scheduled captures ([Schedules](/schedules/)) capture a URL or a list of URLs at set times, as often as every minute. The batch API ([Batch](/batch/)) allows submitting large sets of URLs for capture in a single request, supporting efficient acquisition of many URLs at once.

Each individual capture is a discrete signed, timestamped record. Comparing two captures of the same URL at different times produces two independently verifiable records that can demonstrate content change between those points in time. The bundle hashes of two captures always differ, because the time of the capture is part of what is hashed. What you can compare is the hash of the HTML: `digest` in the first line of `indexes/index.cdxj` in each WACZ file, which is also the SHA-256 of the HTML you download. When these two are the same, the HTML was the same both times. When they differ, the visible text can still be the same, because many pages put a new number or date into their code at each visit; [comparing two captures](/mcp/#diff-captures) shows what changed.

For volatile or ephemeral content, the schedules feature is the primary mechanism for documenting change over time. For one-time captures of many URLs, the batch API supports efficient acquisition without multiple individual API calls.

---

## Section 4.3: Tool Validation

SWGDE 21-F-001 Section 4.3 refers to the companion document *SWGDE Minimum Requirements for Testing Tools used in Digital and Multimedia Forensics* for tool validation guidance. That document establishes that forensic tools should be tested, and results should be repeatable and reproducible.

WRL's approach to tool validation operates across three layers:

**Source availability.** WRL's capture pipeline is source-available. The code that performs URL validation, browser rendering, WACZ assembly, hashing, signing, and timestamping can be read and audited at [github.com/benpeter/web-resource-ledger](https://github.com/benpeter/web-resource-ledger). Every security claim in the [Security Whitepaper](/security/whitepaper/) cites the specific source file implementing it.

**Independent verification.** The `@w-r-l/verify` package is a separate, source-available verifier that runs independently of WRL's infrastructure. Any party can verify a capture bundle by fetching it and running the verifier locally. The verifier resolves the signing key from WRL's public key endpoint and validates the RFC 3161 timestamp against DigiCert's certificate chain. This verification does not require trusting WRL for the pass/fail decision. See [Verification](/verification/) for the full verification protocol.

**CI test suite.** Deployments to production require a passing CI run. The test suite exercises the capture pipeline, hashing, signing, and verification against the Cloudflare Workers runtime using `@cloudflare/vitest-plugin`. Tests are run against the real Workers runtime, not a mocked environment.

WRL does not hold a third-party forensic tool certification. Examiners whose agency policies require a certified tool should evaluate WRL's source availability and independent verification capability against those requirements.

---

## Section 7.2: Format

SWGDE 21-F-001 Section 7.2 requires that online content be acquired in its native form, file formats, and language. Documentary evidence generated during acquisition should be preserved in standard formats.

WRL captures produce WACZ (Web Archive Collection Zipped) bundles. WACZ is an open standard maintained by the Webrecorder project, built on the established WARC (Web ARChive) format. A WACZ bundle is a ZIP archive containing:

- a WARC file with the page's HTML as the browser held it after the page had loaded, a record of the HTTP response headers, and one or two screenshots (PNG)
- CDXJ index files referencing the archived resources
- `pages/pages.jsonl` with page-level metadata and the text of the page
- `datapackage.json` manifest with SHA-256 hashes for every artifact
- `datapackage-digest.json` with the Ed25519 signature, RFC 3161 timestamp, and signing metadata

The rendered HTML is the page after its own scripts ran and after the steps described under [Section 3.4](#section-3-4-evidence-contamination). It is not the response of the server byte for byte. The HTTP response headers are the ones the browser received with the page. Until late December 2026 WRL fetched them in a separate request, see [The response headers](/verification/#the-response-headers). The images, style sheets, scripts and fonts of the page are not in the bundle as files; the screenshot shows how the page looked with them. When the captured address is itself a file, such as a PDF or an image, the bundle has that file byte for byte.

When you need the raw files of a page, take them with another tool as well, for example [ArchiveWeb.page](https://archiveweb.page), which records every response the browser gets.

SWGDE Section 9 explicitly identifies zip and gzip as acceptable archive formats for preservation. WACZ is a ZIP-based format and satisfies this requirement directly.

For the full WACZ structure and integrity chain, see [Architecture](/architecture/).

---

## Section 7.3: Hashing

SWGDE 21-F-001 Section 7.3 requires using NIST-approved secure hash algorithms to calculate digests that validate and uniquely identify the entire collection data set and individual content files.

WRL uses SHA-256 throughout the capture pipeline. SHA-256 is a NIST-approved secure hash algorithm (FIPS 180-4). Hashing is applied at two levels:

- **Per-artifact hashes**: every individual file in the WACZ bundle (WARC files, CDXJ index, pages.jsonl) is hashed with SHA-256 at capture time. Hashes are recorded in `datapackage.json`.
- **Bundle hash**: the canonical JSON of `datapackage.json` is itself hashed with SHA-256 to produce the `bundleHash`. This single hash covers the integrity of all artifact hashes, making it the root of the integrity tree.

The `bundleHash` is the value that is signed with Ed25519 and submitted to the RFC 3161 Timestamp Authority. Verification recomputes the hash chain from individual artifacts through the bundle manifest and confirms the signature and timestamp match.

For the complete verification protocol and what each check confirms, see [Verification](/verification/).

---

## Section 7.5: Collection Documentation

SWGDE 21-F-001 Section 7.5 identifies the components that should be documented during the acquisition process:

- The URL, including protocol, domain, subdomains, and path, with session information where available
- Domain registration information
- History of the website from archival resources, if applicable
- Physical location, access IP address, browser, dates, timestamps, and local time zone of website access

WRL records the following documentation automatically for every capture:

| SWGDE 7.5 Item | WRL Record |
|---|---|
| URL (full, with protocol, domain, path) | Captured URL stored in D1 and recorded in WACZ `pages.jsonl` and `datapackage.json` |
| Timestamps | Capture-submitted-at and capture-completed-at in UTC; RFC 3161 timestamp from DigiCert binding the bundle hash to an independently verified time |
| Browser identity | Headless Chromium on Cloudflare Browser Rendering. The WACZ names the WRL release and commit that made it (`software` in `datapackage.json`, the signed `datapackage-digest.json` and the WARC `warcinfo` record, for example `WRL/1.3.0+564eae4`). `captureSettings.browserVersion` is the version of Chromium, signed too. Captures made before late December 2026 don't have the browser version |
| Access IP address | Originates from Cloudflare egress; Cloudflare egress IPs are publicly documented |
| Redirects | Each address the browser went through, with the HTTP status of its answer: `captureSettings.pageLoad`, signed into the WACZ. Captures made before late December 2026 don't have it |
| Server that answered | Not recorded. The browser on Cloudflare Browser Rendering reports neither the server's IP address nor its certificate, and WRL does not record DNS answers. An examiner who needs them looks them up at the time of the capture |
| Physical location of access | The Cloudflare data center and country WRL's browser went out to the web from, as Cloudflare's trace page reported it to that browser: `captureSettings.browserLocation`, for example `LAX` and `US`. Signed into the WACZ, shown on the verification page, the dashboard, in the forms for US courts and in MCP. Captures made before 25 November 2026 don't have it |
| Process description | Automated capture pipeline described in Attachment A of the forms for US courts and in [Architecture](/architecture/) |

Domain registration information and archival history (WHOIS, archive.org) are investigator-side documentation tasks that fall outside automated capture scope. The tenant or examiner is responsible for those records.

For every signed capture WRL makes two forms for US federal courts (`GET /v1/captures/{captureId}/certificate`). Their Attachment A has the process description, the operator's name and address, the SHA-256 of the WACZ file, the manifest hash, the public key and the timestamps in one document, for the collection documentation. See [Legal Evidence](/legal-evidence/) for how these documentation elements map to legal authentication standards.

---

## Section 8.1: Methods of acquisition

SWGDE 21-F-001 Section 8.1 names three methods "in order of most inclusive": utilities, the web browser, and screenshots. It says acquisition "should be accomplished using a combination of the following methods".

**8.1.1 Utilities: not applicable.** The section is about the interfaces of the site you want to record: "Many websites, particularly social media platforms, have Application Programming Interfaces (APIs) available for developers to communicate with the service." WRL has an API of its own for ordering captures, but it doesn't ask the captured platform's API for data. If the platform has an API that returns the post, the account or the metadata you need, the document prefers that method. Use it as well.

**8.1.2 Web browser: addressed differently.** WRL opens the page in a Chromium browser and keeps the HTML as the browser held it, with the response headers. The document describes saving a page from the examiner's browser; WRL's browser runs on a server, starts clean for each capture, and signs the result. The document's caution applies to WRL too: "Dynamic content captured via this method may be limited to the current user's view at that time". What WRL sees is the view of a visitor who isn't signed in, from a data center.

**8.1.3 Screenshots: partly addressed.** Each capture of a page has a screenshot of its top 8,000 CSS pixels in a window up to 1,280 pixels wide, and up to four further ones of what is below. The document calls screenshots "the least forensically sound manner" that "should always be used in conjunction with the methods above". In a WRL capture the screenshot comes with the HTML of the same visit, and both are covered by the same signature.

Until December 2026 this page said that WRL fulfills section 8.1.1 because it has an API. That was wrong.

---

## Section 9: Preservation

SWGDE 21-F-001 Section 9 requires that all online content acquired be preserved, together with the documentary evidence generated during the process, to "a forensically sound image (e.g., .Lx01, .ad1) or other archive (e.g., zip, gzip) using industry standard procedures." The preservation artifact should include the examiner name, acquisition date and time, and evidence descriptions. For cases where the target site is still active, the document recommends preserving a working copy with live links disabled.

WRL's preservation format is the WACZ bundle. WACZ is a ZIP-based archive satisfying SWGDE's explicit acceptance of zip as an archive format. The bundle contains:

- The captured content (via WARC): the rendered HTML, the response headers and the screenshots, or the file when the address was one
- The captured URL and the capture time in UTC (`mainPageUrl`, `mainPageDate`) and per-artifact SHA-256 hashes in `datapackage.json`, whose hash is the bundle hash
- Ed25519 signature and RFC 3161 timestamp in `datapackage-digest.json`

The operator identity is in Attachment A of the forms for US courts (`GET /v1/captures/{captureId}/certificate`), and the submitted-at and completed-at times are in the capture record (`GET /v1/captures/{captureId}`); neither is inside the bundle.

The WACZ bundle is stored in R2 object storage. Anyone with the capture ID can download it without an API key, unless the capture was quarantined (its artifacts then answer `451`). Tenants can download the bundle to long-term storage under their own custody. For preservation beyond WRL's infrastructure, tenants are responsible for downloading and archiving the bundle according to their evidence management procedures. See [Data Retention](/security/data-retention/) for WRL's retention policies.

**What WRL does not produce.** SWGDE references forensic disk images (`.Lx01`, `.ad1`) as one acceptable preservation format. WRL is a web capture service, not a disk imaging tool. The WACZ bundle is the output artifact; no forensic disk image is produced. Examiners whose agency requires a forensic disk image format should account for this in their evidence handling procedures, for example by writing the downloaded WACZ bundle into a forensic container using their agency's standard imaging tools.

SWGDE also recommends preserving working copies with live links disabled. WRL doesn't disable the links in the captured HTML. [ReplayWeb.page](https://replayweb.page) shows the HTML from the bundle, without the images and style sheets that are not in it. If you take the HTML out of the bundle and open it in a browser, the browser loads those from the live site, so work without a network connection or use the screenshot.

---

> **This page is for informational purposes only and does not constitute legal advice.** The applicability of any legal standard depends on your jurisdiction, the specific proceeding, and the rules of the tribunal. Consult qualified legal counsel to evaluate how WRL evidence applies to your matter.
