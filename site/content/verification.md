---
layout: layouts/doc.njk
title: Verification
description: How to verify a WRL capture using the CLI or REST API, what each check confirms, and how the Ed25519 and RFC 3161 trust model works.
---

# Verification

Every WRL capture produces a WACZ bundle signed with Ed25519 and timestamped by an independent RFC 3161 authority. Verification confirms the capture has not been modified since it was created and that an independent party recorded the time.

## How to verify

### Command-line (on your own machine)

The `@w-r-l/verify` CLI runs entirely on your machine. It fetches the WACZ bundle, resolves the signing key from the operator's public endpoint, and performs all checks without trusting the WRL server for the verification decision itself.

Pass the capture URL directly:

```bash
npx @w-r-l/verify https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6
```

Or download the WACZ file first and verify it locally:

```bash
npx @w-r-l/verify capture.wacz --origin https://api.webresourceledger.com
```

Requires Node.js 20 or later. No installation needed: `npx` fetches the package on demand.

### Check without WRL

The commands above fetch WRL's public key from WRL. If you may have to prove something years from now, make sure you can check it then without WRL. Do this today:

1. Download the WACZ file of each capture you rely on. An owner can delete a capture, and then the link only shows its ID, its time and its hashes.
2. Save WRL's public key. Open [api.webresourceledger.com/.well-known/signing-key](https://api.webresourceledger.com/.well-known/signing-key) and copy the value of `publicKey`, without the quotation marks, into a text file named `wrl-key.txt`. In December 2026 the ID of the key (`keyId`) is `ab487612`. The verification page shows the ID for each capture under "Cryptographic details".
3. Install the tool, because `npx` asks the npm registry each time: `npm install -g @w-r-l/verify`

Then this works with the network switched off:

```bash
wrl-verify capture.wacz --key-file wrl-key.txt
```

The same option checks a [case report](#case-reports) with its bundles, the list of a crawl and a file record. The output names the ID of the key a file was signed with. If it isn't the one you saved, look for it in [the list of all keys](https://api.webresourceledger.com/.well-known/signing-keys).

**Example output (all checks passing):**

```
Fetching capture from https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/artifacts/wacz
Verified  https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6

  File integrity        pass
  Bundle integrity      pass
  Digital signature     pass
  Time verification     pass
  Timestamp chain       pass

  Page      https://example.com/
  From      LAX, US (Cloudflare data center)
  Signed    2026-03-22T10:30:12.350Z
  TSA       DigiCert SHA256 RSA4096 Timestamp Responder 2025 1 at 2026-03-22T10:30:12.000Z
  Key       ab487612 (from api.webresourceledger.com)
  Hash      sha256:e3b0c44298fc1c14...

Verdict: All 5 cryptographic checks passed. This capture has not been modified since it was signed by the capture service.
```

Exit code `0` means all checks passed. Exit code `1` means one or more checks failed. Exit code `2` means a usage error (bad arguments, missing file, or network failure fetching the key or bundle).

`Page` is the captured page and `From` where WRL's browser loaded it from (see [Where the capture was made from](#where-the-capture-was-made-from)); both come from the signed `datapackage.json`. When the capture service recorded something a reader should know (a partial render, a screenshot that shows only the top of the page, or an error status from the site), a `Note` line says so. These lines need `@w-r-l/verify` 0.5.0 or later; `npx` fetches the latest.

For machine-readable output, add `--json`. For a legal report, add `--legal` (see below). For full CLI options, see the [verify package README](https://github.com/benpeter/web-resource-ledger/tree/main/packages/verify).

The CLI also checks file records: ZIPs with files of your own, such as a screenshot or a chat export, whose hashes WRL signed and timestamped. Their output starts with "Unchanged since" and a date. See [Record Your Own Files](/chat-exports/#check-a-record).

### Check a file you were given

The verification page checks the copy that WRL stores. If somebody gave you a WACZ file, it can be a changed one, and the page of the same capture still says "Verified". Open **Check the file you were given** on that page and choose the file. Your browser works out its SHA-256 hash and compares it with the one of WRL's file. Nothing is uploaded.

This works up to 300 MB. For a larger file, or without JavaScript, the page shows the hash and the command to work out yours. The command-line check above finds a change too, and tells you what was changed.

### Case reports

A [case](/cases/) is a named group of captures. Its report is a ZIP with a PDF, a list of the captures, and WRL's signature and timestamp over both. The CLI checks it like a capture:

```bash
npx @w-r-l/verify@latest wrl-case-report.zip --origin https://api.webresourceledger.com
```

The bundles of the captures are separate files. Add `--captures` and a folder that has them, and the CLI finds each bundle by the hash in the report and checks it too. The exit code is `1` when a bundle fails or is missing.

A report can also list files that the owner of the case supplied. The CLI counts them on the line `Captures` as "supplied by the case owner and not seen by WRL". That needs 0.10.0 or later. To check such a file, ask the owner for [its record](/chat-exports/#check-a-record).

[Check a report](/cases/#check-a-report) shows the output, and [What a report shows](/cases/#what-a-report-shows) says what a report does not prove. This needs `@w-r-l/verify` 0.8.0 or later.

### The list of a crawl

A [crawl](/crawls/) ends with a signed list of its captures, a ZIP that the CLI checks like a capture. [The signed list](/crawls/#the-signed-list) says what is in it and how to get it.

### Legal report

Add `--legal` to produce a structured plain-text report formatted for use in legal proceedings or formal documentation:

```bash
npx @w-r-l/verify https://api.webresourceledger.com/v1/captures/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6 --legal
```

The report contains seven sections: a plain-language summary, a subject description, per-check explanations, a chain of custody narrative, applicable legal standards, a methodology description, and full technical details. All cryptographic values are untruncated. No ANSI color codes are written, so the output is safe to redirect to a file or paste into a document.

Add `--json` alongside `--legal` for a machine-readable JSON version with the same seven sections as structured fields.

For the legal context behind the report, including how WRL captures map to FRE 901(b)(9) and eIDAS Art. 41, see [Legal Evidence](/legal-evidence/).

### REST API (server-side)

The `GET /v1/verify/{id}` endpoint runs the same checks on the server and returns JSON. No authentication required.

```bash
curl https://api.webresourceledger.com/v1/verify/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6
```

```json
{
  "verified": true,
  "capture": {
    "id": "cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
    "url": "https://example.com/terms",
    "createdAt": "2026-03-22T10:30:00.000Z",
    "completedAt": "2026-03-22T10:30:12.481Z",
    "renderQuality": "full"
  },
  "signing": {
    "bundleHash": "sha256:e3b0c44298fc1c149afbf4c8996fb924...",
    "signedAt": "2026-03-22T10:30:12.350Z",
    "timestamp": {
      "genTime": "2026-03-22T10:30:12.481Z",
      "tsa": "http://timestamp.digicert.com"
    }
  },
  "checks": [
    { "name": "artifactHashes", "status": "pass" },
    { "name": "bundleHash",     "status": "pass" },
    { "name": "signature",      "status": "pass" },
    { "name": "timestamp",      "status": "pass" }
  ]
}
```

> **Note:** A `200` response does not mean the capture is verified. Always check the `verified` field. A `200` with `"verified": false` means the endpoint ran successfully but one or more checks failed.

The `verifyUrl` included in every capture record also renders as a human-readable browser page. Share it freely; no account is needed to view it.

Pasted into Slack, Teams, LinkedIn, X, WhatsApp, Discord, Telegram, Mastodon or Bluesky, the link shows a preview card: "Verified capture of example.com/pricing", the capture time, and the Web Resource Ledger card image. The card never shows the screenshot. Those services fetch the link with `Accept: */*`, so WRL recognises them by their user agent and serves them the page; every other client that doesn't ask for `text/html` still gets JSON.

### What each check confirms

| Check | What it confirms |
|-------|-----------------|
| **File integrity** (`artifactHashes`) | Every file in the WACZ archive matches its recorded SHA-256 hash. No individual artifact has been modified. From version 0.8.0 on, the CLI also fails when the archive has a file that WRL did not sign, and names it. |
| **Bundle integrity** (`bundleHash`) | The archive manifest (`datapackage.json`) has not been altered. The hash covers the canonical form of the manifest. The verification page and the certification form call it the manifest hash. It is not the SHA-256 of the WACZ file. |
| **Digital signature** (`signature`) | The bundle was signed by the operator's Ed25519 private key. The signature is over the bundle hash. |
| **Time verification** (`timeVerification`) | An independent timestamp authority recorded the time of capture. The verification page and the CLI name each authority with its time: the standard one (RFC 3161), and the qualified one (eIDAS Art. 41) when the capture has it. |
| **Timestamp chain** (`timestampChain`) | A trusted authority signed the timestamp, and nobody changed it since (CLI only). |
| **Qualified chain** (`qualifiedTimestampChain`) | The same for a qualified timestamp, when the capture has one (CLI only). |

The browser page and the CLI's readable output show time verification as one row. In the JSON of `GET /v1/verify/{id}` and of the CLI's `--json` it is two checks: `timestamp` for the RFC 3161 timestamp, and `qualifiedTimestamp` for captures that also have an eIDAS-qualified one.

The verification page starts with "Verified: unchanged since" and a time. It is the time of the independent authority, or that of WRL's own clock when no authority confirmed one, and the page then says so. A page that answered with an error is verified too, because the record shows what the site answered. [What a record can't show](/what-a-record-cant-show/) lists what the checks leave open and how to back a record up.

When all checks pass, you know: every byte matches what was captured; the WACZ was assembled by the operator who holds the signing key; and an independent authority recorded the time at capture, so the capture cannot have been backdated. WRL's SHA-256 hashing and documentation practices align with SWGDE Best Practices for Acquiring Online Content sections 7.3 and 7.5; see [SWGDE Alignment](/security/swgde-compliance/) for the full mapping.

For how these technical properties map to legal authentication standards (FRE 901/902, eIDAS), see [Legal Evidence](/legal-evidence/). For a form that someone on your side can sign as a certification under Rule 902(13), use `GET /v1/captures/{captureId}/certificate` or the downloads of the capture in the dashboard; see [Certified records](/legal-evidence/#rule-902-13-certified-records).

### What the timestamp check covers

A timestamp has the hash of the bundle and a time, signed by the authority. WRL's own servers only compare the hash. The CLI checks everything else too, on your machine. Use version 0.10.0 or later, because earlier versions passed a changed time and called any timestamp with that label qualified. A timestamp passes when

- its hash is the bundle hash, and the authority's signature covers this content
- the certificate that signed it is for timestamps, and each certificate above it signed the next one, up to one that comes with the CLI
- all of them were valid at the time of the timestamp
- its time is not before the time WRL signed

| Timestamp | Certificate that comes with the CLI |
|-----------|-------------------------------------|
| Standard | DigiCert Trusted Root G4, and DigiCert's timestamp authority of 2025 below it |
| Qualified | Sectigo Qualified Time Stamping CA R35, as the EU Trusted List of Spain named it on 22 December 2026 |

The CLI doesn't ask whether a certificate was revoked. To trust the certificate of another authority, add `--trust-root` with a PEM file.

A capture without a timestamp passes too, and the first line then says that only WRL states the date. With `--require-timestamp` it fails.

### Partial captures

WRL captures a page as it stands, instead of failing, when one of these happens:

- The page has not finished loading after 20 seconds but its HTML has (the browser fired `DOMContentLoaded`).
- The page made more than 2000 requests. WRL lets the first 2000 through and blocks the rest (see [Requests and Page Size](/limits/#requests-and-page-size)).
- The page's responses added up to more than 50 MB. WRL blocks the requests after that point (see the same section).
- The browser could not take a screenshot of the whole page. The screenshot then shows only the part in the window.
- The page stopped answering after WRL answered the cookie banner, or after the page changed by itself. WRL then keeps the screenshot and the HTML from before that.
- A long stretch of the screenshot is blank, and the page has text there.

In each case the capture has `"renderQuality": "partial"`. Images, fonts or content that would have loaded later may be missing from the screenshot and the HTML.

A page that ran into the 20 seconds still gets every step a loaded page gets: WRL waits up to 3 seconds for open requests, scrolls the page so lazy images load, and handles the cookie banner, so the capture has `captureSettings.consent` and, when a banner was dismissed, the screenshot from before it. It also fails for the same reasons: a blank page or a Cloudflare bot check is not stored as a capture. Until 15 November 2026 WRL took one screenshot the moment the 20 seconds were up, without those steps, so older partial captures can show a cookie banner or unloaded images, and their `render.stages.settleMs` and `consentMs` are `null`.

A partial capture is signed and timestamped like a full one, and every check above runs the same way. The bundle's `datapackage.json` records how far the page got, so that record is covered by the signature too:

```json
"captureQuality": {
  "renderQuality": "partial",
  "waitUntilReached": "domcontentloaded",
  "timedOut": true
}
```

A page that hit the request cap records `"subresourceLimitReached": true`; when it finished loading otherwise, `"waitUntilReached"` is `"load"` and `"timedOut"` is `false`. Captures made before 15 November 2026 don't have that field. A page whose responses added up to more than 50 MB records `"sizeLimitReached": true` in the same way; captures made before 25 November 2026 don't have it.

`screenshotFallback` says that another screenshot stands in for the last one of the whole page: `window` when it shows only the part in the window, `earlier` when the screenshot and the HTML are from the moment before the cookie banner was answered or the page changed. With `earlier`, `captureSettings.consent` still says what WRL did with the banner, but the screenshot shows the page before that. The verification page, the dashboard, the certification form and MCP `get_capture` say so. Both captures are partial. Captures made before 25 December 2026 don't have the field; such pages failed then.

`screenshotBlank` lists the stretches of the screenshot that show nothing though the page has text there, for example `[{"from": 752, "to": 6361}]`, in CSS pixels from the top. WRL looks for 300 pixels or more in one colour and counts the text the page has in them; empty space without text is not listed. The verification page, the dashboard, the certification PDF, MCP `get_capture` and `@w-r-l/verify` 0.10.0 and later say so, and the capture is partial. The HTML has the whole text. The field is there only when WRL found such a stretch, and captures made before 26 December 2026 were not checked.

`screenshotScale` is `1` when the screenshot has one pixel per CSS pixel instead of two. WRL takes it like that when the larger one is too much for its browser, and when it tries a page again (see [Screenshot Size](/limits/#screenshot-size)). It doesn't make a capture partial. The verification page says it under the screenshot. The field is signed with the rest of `captureQuality`, and captures made before 26 December 2026 don't have it.

`windowHeight` is how high the window was for the screenshot, in CSS pixels. WRL makes it as high as the page where the page allows it (see [Screenshot Size](/limits/#screenshot-size)).

`lazyLoad` says what WRL did to load lazy images before the screenshot: `imagesFilled` counts the images inside the screenshot whose `data-src` or `data-srcset` WRL used as their `src` or `srcset`, as a lazy-load library such as lazysizes does once an image scrolls into view (on spiegel.de these showed as empty boxes before 26 November 2026), and `scrollCutShort` is `true` when WRL stopped scrolling after 10 seconds, before the bottom of the page. Images below the screenshot are left alone.

`requestsHeldBack` counts the requests the page started while WRL took its screenshots, which WRL held back so the screenshot doesn't wait for them; they are mostly ads, and an ad slot that would only have filled then is empty in the screenshot. It doesn't make a capture partial. When it is above 0, the verification page says so under the screenshot, MCP `get_capture` mentions it, and `@w-r-l/verify` 0.6.0 and later show a note. Captures made before 25 November 2026 don't have it.

`overlayCoverage` is the share of the browser window that elements fixed to it covered when the screenshot was taken: a newsletter popup and its backdrop, an open dialog, a fixed header, a banner. WRL reads the topmost element at 100 points spread over the window and counts the points that fall in a fixed element; a fixed element that holds the page's main content is the page itself and doesn't count. A popup over the page is in the screenshot, and from 0.3 (30%) the verification page and MCP `get_capture` say so. `paywallSignals` lists what on the page says it is behind a paywall: `isAccessibleForFree` when its schema.org data marks the content as not free (paywalled news sites do this for search engines), `piano` for a visible Piano paywall, `paywall-element` for a visible element with "paywall" in its id or class. The capture shows what a visitor without a subscription saw, and the verification page lists the signals under the checks. Both fields are signed into the bundle with the rest of `captureQuality`. Captures made before 26 November 2026 don't have them.

`popup` says what WRL did about such a popup. From 0.3 on, WRL presses Escape once, after it has taken the screenshot and read the HTML: `{"pressed": "Escape", "closed": true, "screenshotHeight": 5553}`. When that closes the popup, the bundle has another screenshot of the page, 5,553 pixels high in this example. The verification page and the dashboard show it below the first, and `artifacts.screenshotUncovered` has its address. WRL clicks nothing in a popup. It leaves a login dialog, an offer to subscribe and a cookie banner it couldn't answer alone, and then there is no `popup`. The field is signed with the rest of `captureQuality`. Captures made before 26 December 2026 don't have it.

`loginWall` says whether the page asked the visitor to log in. It is `dialog` when an open dialog offered to log in and covered at least a tenth of the window, `form` when the page is a login form with little else on it, and `none` otherwise. WRL doesn't sign in and doesn't close the dialog, so the capture shows what a visitor without an account sees first. For `dialog` and `form` the verification page has a "Login" row under the checks, and the dashboard and MCP `get_capture` say the same. The field is signed into the bundle with the rest of `captureQuality`. WRL stays silent when it isn't sure: a login page that asks for the email address first and shows no password field is `none`, and so is a page with content that has a login field in its header. Captures made before 25 December 2026 don't have the field.

A full capture records `"renderQuality": "full"`, `"waitUntilReached": "load"` and `"timedOut": false`. Captures made since November 2026 also record `pageHeight`, `screenshotHeight` and `screenshotClipped`, which say whether the screenshots show the whole page or only its top. A page of more than 8,000 pixels has further screenshots, listed in `moreScreenshots` (see [Screenshot Size](/limits/#screenshot-size)). `GET /v1/verify/{id}` returns `capture.renderQuality`, and the verification page shows a partial capture with a "Page load" row under the checks.

### Cookie banners

WRL answers the cookie banner, and it declines whenever the banner lets it. It never clicks anything outside the banner. Where a banner has no "Reject" button, declining takes more than one click: WRL opens the banner's settings, unticks what is ticked and saves. It accepts only a wall that offers no way to decline at all, and the capture then says so.

After the page has loaded and been scrolled, WRL takes a screenshot. Then it runs [@duckduckgo/autoconsent](https://github.com/duckduckgo/autoconsent), which looks for a cookie banner it knows and chooses the opt-out. autoconsent knows a banner from one of about 1,000 rules: some cover a consent tool that many sites use (OneTrust, Cookiebot, Sourcepoint, CookieHub), others one site. When the opt-out worked, WRL takes a second screenshot. Some banners stay open for a few seconds to say that the choice was saved, so WRL waits until the banner is gone, up to about 6 seconds after the click. The capture's `captureSettings.consent` says what happened:

| `result` | What it means | Screenshots |
|---|---|---|
| `notDetected` | No banner that autoconsent knows was showing. When `cmpDetected` is there, that consent tool is on the page but showed no banner within 5 seconds; many tools only ask visitors from some countries. | One. A banner autoconsent does not know is still in it. |
| `success` | A banner was found and declined; `cmpDetected` names the rule that matched, for example `Onetrust` or `cookiehub`. | Two: `artifacts.screenshot` is the page without the banner, `artifacts.screenshotBefore` is the page with it. |
| `failed` | A banner was found but could not be declined. `failureReason` says why: `timeout` when declining took longer than 10 seconds, `optOutFailed` when the banner or wall stayed after WRL declined, `error` when the consent step failed in the browser, for example because WRL could not start looking for a banner within 15 seconds, which can happen on a page with hundreds of ad frames. Captures made before 26 November 2026 have no `failureReason`. | One. A banner that was showing is in it. |
| `accepted` | A wall offered no way to decline, only "Accept" or "Reject and subscribe", so WRL accepted it. The page shows what a visitor who accepts cookies sees. The verification page says so under the checks. | Two, as for `success`. |
| `paywall` | The banner was declined, and the site then covered half of the window or more with an offer to subscribe. `render.paywallSignals` says how WRL recognized it. Captures made before 25 December 2026 say `success` there. | Two: `artifacts.screenshot` shows the offer, `artifacts.screenshotBefore` the page with the banner. |

When the page stops answering after its banner was answered, there is one screenshot, the one with the banner, and `render.screenshotFallback` is `earlier` (see [Partial captures](/verification/#partial-captures)).

Some sites build their own wall, which autoconsent has no rule for (lemonde.fr, corriere.it, nu.nl and kleinanzeigen.de do). When a wall is still on screen after autoconsent, WRL reads its buttons itself. It counts only buttons inside an overlay (a fixed or sticky element, or a dialog) whose text is about cookies, consent, privacy or partners, so a "Subscribe" link in the page is never read. Then it tries, in this order: a decline button ("Reject all", "Tout refuser", "Rifiuta"); the banner's settings, where it unticks every choice and saves; and only when the wall has neither, its accept button. Settings that WRL opened and can't save are closed again, and the `result` is `failed`. It never clicks a button that declines by taking out a subscription or costs money, such as "Rifiuta e abbonati", "S'abonner" or "Acquista". Some sites answer a refusal with a pay wall ("read with a subscription, or accept"); WRL then accepts, and the capture says so. When a banner's settings are a page of their own (kleinanzeigen.de/gdpr), WRL declines there and, if that page doesn't send it back, opens the captured URL again, so the capture is of the page that was asked for. WRL clicks for up to 15 seconds. `captureSettings.consent` then has `"library": "wrl-consent-wall"`, a `route` (`decline`, `settings` or `accept`) and the `button` WRL clicked last:

```json
{ "library": "wrl-consent-wall", "action": "acceptAll", "route": "accept", "result": "accepted", "button": "Accepter et continuer" }
```

Captures made before 26 November 2026 never ran this step: a wall autoconsent has no rule for is in their screenshot, with `result` `notDetected`.

Setting the step up in the page takes well under a second on most pages and has 15 seconds at most. From then on the step takes 2 seconds on a page without a consent tool, and up to 6 on a page that keeps the browser so busy that autoconsent has not been through its rules once by then. When autoconsent detects a consent tool, its banner has until 5 seconds after the step began to show, and until 10 seconds to be declined, because some banners need their settings opened first.

Some sites reload themselves once a choice is made (theguardian.com does), and many change the page. Before the second screenshot WRL waits for that: up to 2 seconds for a reload to start, then up to 3 seconds for the page's requests to finish. After a reload, whether it started in the 2 seconds or in the 3 after them, WRL waits for the new page to load and scrolls it again so lazy images load. A reload that starts later, while WRL takes the second screenshot or reads the HTML, is noticed: WRL then does the wait, the scroll, the screenshot and the HTML over, once, on the reloaded page. The HTML artifact is read after the second screenshot, so it matches it.

All screenshots and `captureSettings`, with the autoconsent version, are in the WACZ bundle and covered by its signature. Captures made until 15 November 2026 knew only the 11 consent tools autoconsent detects in code and gave the whole step 2 seconds, so many of them say `notDetected` or `failed` for a banner that a capture made today declines. They also took the second screenshot the moment the banner was gone; on a site that reloads, that screenshot can show the page halfway through loading, with images missing, while `screenshotBefore` shows it whole.

### Captures of an error answer

WRL captures what the site answers, also when that is an error. A page that answers `404` or `410` is often exactly what you want on record, and a site that blocks automated visitors may answer `403` with a block page ("Access Denied"). Such a capture completes and is signed like any other, so check `render.httpStatus` on the capture: it is the status of the page's own response as WRL's browser received it, after redirects. With a 4xx or 5xx status the verification page shows a "Site answer" row under the checks ("The site answered with HTTP 403"), the dashboard shows the status in the capture's details, and MCP `get_capture` and `verify_capture` say so. The status is signed into the bundle as `captureQuality.httpStatus`. Captures made before 15 November 2026 don't have it.

The headers artifact has the same status. In captures made before late December 2026 it can be a different one, see [The response headers](#the-response-headers).

The captures list of the dashboard shows an error status as a badge, next to other [warnings](/cases/#look-at-the-warnings) such as a login form. `httpStatus` is also in `GET /v1/captures`, in `GET /v1/captures/{id}/status` once the capture is complete, and in MCP `list_captures`.

An error answer with an empty page fails instead, with a reason such as "The site refused WRL's browser (HTTP 403)". So does Cloudflare's block page ("Sorry, you have been blocked"), like its bot check. [Why captures fail](/limits/#why-captures-fail) lists the reasons.

Partial captures made before November 2026 have no WACZ bundle, because partial captures were not signed then. They cannot be verified, and `GET /v1/verify/{id}` returns `404` for them.

### Captures of an address that redirects

WRL's browser follows redirects, also to another host. The capture keeps the address you asked for as `url`, and `render.finalUrl` is the address of the page it shows. The field is there only when the two differ: after a redirect, for example from `http://` to `https://` or from `/blog` to `/blog/`, or when the page's own script or a meta refresh moved it. The verification page shows it as "Final address" under "Capture details". The dashboard, the certification form and MCP `get_capture` and `verify_capture` show it too. It is signed into the bundle as `captureQuality.finalUrl`.

Another host has to pass the checks of a URL you submit: no private address, and no address on Google's list of dangerous sites (Web Risk). When a redirect ends at a refused address, the capture fails with "The URL redirects to an address WRL does not capture". When the page's own script wants to go to one, WRL keeps the page where it is and captures it there.

WRL leaves the field out when only the part after `#` differs and when the final address is longer than 2,048 characters. Captures made before 24 December 2026 don't have it.

---

<details>
<summary>Under the hood: how the trust model works</summary>

### Where the capture was made from

Cloudflare runs WRL's browsers in several data centers and picks one for each browser session. It is usually in the United States (Los Angeles, Dallas, San Jose and others) and sometimes in another country; Canada and Germany have been seen. What a site shows can depend on where the visitor is. For example, theguardian.com, slashdot.org and samsung.com showed a cookie banner to WRL's browser in Los Angeles and none to the one in Dallas in November 2026.

Each capture records where its browser went out to the web, as Cloudflare's trace page (`https://www.cloudflare.com/cdn-cgi/trace`) reported it to that browser: `captureSettings.browserLocation`, with `colo`, the data center's three-letter airport code, and `country`, a two-letter country code. The verification page shows it under "Capture details" ("Captured from: LAX, US (Cloudflare data center)"), and so do the dashboard, the certification form and MCP `get_capture` and `verify_capture`. It is in the WACZ bundle's `datapackage.json` with the rest of `captureSettings`, covered by the signature.

You cannot choose the place. When the browser could not read the trace page, the capture has no `browserLocation`. Captures made before 25 November 2026 don't have it.

### The viewport

A page can look different in a narrow window: a phone layout, a menu folded into a button, other images. Each capture records the window it was rendered in as `captureSettings.viewport`, in CSS pixels (`{"width": 390, "height": 844}`), signed into the WACZ bundle with the rest of `captureSettings`. The verification page shows it under "Capture details" ("Viewport: 390 x 844 CSS pixels"), and so do the dashboard, the certification form and MCP `get_capture`. Captures made before 26 November 2026 don't record it; they were all rendered at 1,280 by 720. While WRL takes the screenshot, the window can be as high as the page, which the signed `captureQuality.windowHeight` says.

### Captures of a file

When the URL answered with a file rather than a web page (a PDF, JSON, an image), WRL signed the file's bytes instead of a screenshot. When the address ends like a file, for example in `.pdf`, WRL fetches the file itself. Other files, and those that a site's bot protection keeps from WRL's own fetch, come from WRL's browser, and `captureSettings.fetchedBy` is `browser`. The WARC record for the URL holds the file with the content type the site sent, and there are no screenshot records. `captureSettings.method` is `fetch`. The verification page shows a "Fetched file" section with a download link instead of the screenshot, the dashboard and MCP `get_capture` list the file, and the certification form describes the fetch instead of the browser steps. Checking the file is the same as for a page: the CLI and the API confirm the WACZ bundle's hashes, signature and timestamp, which cover the file.

### The response headers

The headers artifact (`/artifacts/headers`) says what the server answered when WRL's browser loaded the page: `status`, `statusText`, the `headers`, and in `url` the address they belong to. After a redirect that is the page the browser ended at. The same record is in the WACZ bundle, covered by the signature.

The headers are written the way Chromium reports them. Names are in lower case, and a header the server sent several times is one entry with the values joined by commas. A `set-cookie` header stays in the list, but WRL replaces its value with `[redacted]`, because a cookie can identify a visitor.

Until late December 2026 WRL fetched the headers of a page in a separate request, without a browser and without following redirects. A site could answer that request differently. When Cloudflare, which runs WRL, couldn't reach the site with it, the headers are Cloudflare's own error answer, for example status `525` with `server: cloudflare`. So in these older captures, take the status from `render.httpStatus`, which has always come from the browser.

You can tell the two apart. When the headers came with the page, the file has `"source": "browser"` and `captureSettings.headersSource` is `browser`. For older captures the verification page says under "Capture details" that the headers are from a separate request, and so does the certification form. When you compare an older capture with a newer one, WRL leaves the headers out of the comparison (`"compared": false`), because the difference would come from WRL and not from the site.

### Which server answered

`captureSettings.pageLoad` says which server sent the page to WRL's browser:

- `steps`: the addresses the browser went through, in order, each with the HTTP status of its answer. A redirect is a step with a status such as `301`. The last step is the page the capture shows, also when the page's own script went there.
- `server`: the IP address and port the browser was connected to for the last step.
- `protocol`: for example `HTTP/2.0`.
- `tls`: the TLS version and the server's certificate, with its subject, issuer, dates, names and SHA-256 fingerprint. At most 20 names are listed, and `namesTotal` has the number when there are more.

`captureSettings.browserVersion` is the version of Chromium. All of this comes from the page load itself, so the site gets no extra request, and it is signed into the WACZ bundle. The verification page shows it in sentences under "Capture details", for example: "The server identified itself as www.example.com with a certificate from Let's Encrypt. Its IP address was 93.184.216.34." The dashboard and MCP `get_capture` and `verify_capture` have the same sentences.

A certificate shows that the server was allowed to answer for that name. Chromium opens a page over `https` only when the certificate is valid for the host, and a capture fails otherwise. It does not show whose computer it was. Many sites use a CDN, a service that delivers the site from its own servers, and then the IP address belongs to the CDN. Over `http` there is no certificate, so nothing shows who answered, and the page says that.

You can look up a fingerprint in the public logs of certificates, for example at [crt.sh](https://crt.sh/), and see when the certificate was issued and for which names.

Some parts can be missing. When the page went on to another host by itself, the certificate has no list of names and no fingerprint, because Chromium gives those only for the first page. A file WRL fetched without its browser has no `pageLoad` and no `browserVersion`. WRL does not record the DNS answers. Captures made before late December 2026 have none of this.

### Ed25519 signatures

When WRL completes a capture, it signs the WACZ bundle using an Ed25519 private key held by the operator. The signature covers the SHA-256 hash of the bundle manifest. Ed25519 is a modern elliptic-curve signing algorithm; the signature is 64 bytes and the public key is 32 bytes.

What a valid signature proves: the operator who holds the corresponding private key signed this exact bundle hash. If any byte of the bundle changes after signing, the signature will not verify.

What a valid signature does not prove: that the operator is trustworthy, that the captured page is accurate, or that the page has not since changed. The signature attests to the operator's action, not to the content's meaning.

The operator's current public key is available at `GET /.well-known/signing-key`. Third-party verifiers can fetch it independently rather than trusting the key embedded in the WACZ bundle itself.

### RFC 3161 timestamps

After signing the bundle, WRL submits the bundle hash to a third-party Timestamp Authority (TSA), currently DigiCert, using the RFC 3161 protocol. The TSA records the hash along with the current time and signs the result with its own certificate.

What this timestamp proves: DigiCert observed this exact bundle hash at this specific time. Because the timestamp is bound to the hash, it cannot be transferred to a different bundle. Because DigiCert signed the timestamp, it cannot be forged without DigiCert's private key.

Why this matters: a capture signed only by the operator could theoretically be backdated, because the operator controls the clock. An RFC 3161 timestamp from an independent TSA removes that possibility. A third party (DigiCert) independently confirms when the bundle hash existed.

The TSA identity and the raw timestamp are embedded in the WACZ bundle's `datapackage-digest.json`. The CLI checks the TSA's signature and its certificates up to a DigiCert root that comes with it, so a changed time is found. Use version 0.10.0 or later: earlier versions did not notice a time that was changed inside a timestamp.

### The words of the page

**Text of this page** on the verification page has the title and the words of the captured page, for everybody who can't make out the screenshot. A long text is cut after 2,000 characters, and a button shows the rest. The words come from the captured HTML, so words in pictures are missing. The text can also have words that the screenshot doesn't show, for example from a closed menu.

### Is a quote in the capture?

Add `?quote=` and a text to the address of a verification page, or open **Check a quote** on it. The page then says whether the text is in the captured page and shows the words around it. As JSON it is the field `quote`. [Cite a Web Page](/cite-a-web-page/) says what counts as the same text.

### WACZ bundle structure

A WRL WACZ bundle is a ZIP archive containing:

```
datapackage.json           Manifest: file list with SHA-256 hashes for each artifact
datapackage-digest.json    Signing metadata: bundle hash, Ed25519 signature, RFC 3161 timestamp
pages/pages.jsonl          Page records, with the text of the page
archive/                   WARC file(s) containing the captured content
```

The hash chain works bottom-up: each artifact file is hashed individually and recorded in `datapackage.json`. The canonical JSON of `datapackage.json` is then hashed to produce the bundle hash. The bundle hash is what gets signed and timestamped. Verification runs the chain in reverse: verify individual files against the manifest, verify the manifest hash, verify the signature over the manifest hash, verify the timestamp over the same hash.

`pages/pages.jsonl` follows the [WACZ format](https://specs.webrecorder.net/wacz/1.1.1/), so [ReplayWeb.page](https://replayweb.page) finds words of the page in a bundle you open there. To print the text yourself:

```bash
unzip -p capture.wacz pages/pages.jsonl | tail -n 1 | jq -r .text
```

The bundles of older captures have no text in this file. Their text is at `/v1/captures/{id}/artifacts/text`, worked out from the signed HTML.

### Key rotation

Old captures continue to verify after the operator rotates signing keys. Each capture records which key signed it. The key archive at `GET /.well-known/signing-keys` lists all historical public keys. During verification, the correct historical key is looked up automatically; you do not need to manage this yourself.

The list says for each key from when to when it signed (`validFrom`, `validUntil`). `validUntil` is `null` for the key in use.

Rotating the signing key does not break existing captures or existing verification links.

If others may have a key, WRL adds `compromisedSince` to it in the list. The CLI, from version 0.10.0 on, then fails each file that was signed with this key, unless a timestamp shows that it is from before that time. No key has this mark today. The CLI sees it only when it gets the key from WRL: a key that you give it with `--key` or `--key-file` is not looked up.

</details>
