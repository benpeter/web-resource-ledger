---
layout: layouts/doc.njk
title: Subprocessors
description: Third-party subprocessors used by WRL — cloud infrastructure, storage, timestamp authorities, and services that process customer capture data.
---

# Subprocessors

Last updated: 2026-12-26

> **What this page is:** WRL runs on Cloudflare's infrastructure and integrates with a small set of external services to authenticate users, process payments, send email, screen URLs for threats, and issue cryptographic timestamps. This page lists every third-party service that processes data on behalf of WRL or its customers, what data each service receives, and the legal mechanism that governs the transfer. No service receives personal data beyond what is strictly necessary for its function.

## Subprocessor changes

WRL will notify account contacts by email at least 30 days before adding a new subprocessor that receives personal data. Changes that reduce the scope of data shared (for example, removing a subprocessor) take effect immediately and are reflected here on the same day.

If you object to a planned addition, contact [hello@webresourceledger.com](mailto:hello@webresourceledger.com) before the 30-day notice period expires.

---

## Current subprocessors

### Cloudflare

**Entity:** Cloudflare, Inc. (USA)
**Purpose:** Infrastructure — compute (Workers), relational database (D1), key-value store (KV), object storage (R2), headless browser rendering, and message queues
**Data processed:** All service data, including capture artifacts, account records, session state, and operational logs
**Data location:** WRL's database and the captured files are stored in Cloudflare's region Eastern Europe (checked on 2026-12-25), but Cloudflare gives no guarantee for this location. Requests are handled in the Cloudflare data center nearest to the caller, and the browsers that open the pages run mostly in the USA. Each capture says where it ran.
**Transfer mechanism:** EU-US Data Privacy Framework + Standard Contractual Clauses
**DPA / Privacy:** [cloudflare.com/trust-hub/gdpr](https://www.cloudflare.com/trust-hub/gdpr/)

---

### GitHub

**Entity:** GitHub, Inc. (USA), a Microsoft subsidiary
**Purpose:** OAuth authentication — one of two ways to sign in to WRL (the other is a sign-in link sent by email through Resend)
**Data processed:** GitHub user ID, GitHub username, and primary verified email address (via `read:user user:email` OAuth scopes). The GitHub access token is used once to fetch identity, then discarded and never stored.
**Data location:** USA
**Transfer mechanism:** EU-US Data Privacy Framework + Standard Contractual Clauses
**DPA / Privacy:** [docs.github.com/en/site-policy/privacy-policies/github-data-protection-agreement](https://docs.github.com/en/site-policy/privacy-policies/github-data-protection-agreement)

---

### Stripe

**Entity:** Stripe, Inc. (USA)
**Purpose:** Payment processing
**Data processed:** Customer identifier, name, billing address and VAT ID, payment methods, invoices, and metered usage events. Payment card data is entered directly into Stripe's hosted fields and never passes through WRL's systems.
**Data location:** USA
**Transfer mechanism:** EU-US Data Privacy Framework + Standard Contractual Clauses
**DPA / Privacy:** [stripe.com/en-de/legal/dpa](https://stripe.com/en-de/legal/dpa)

---

### DigiCert

**Entity:** DigiCert, Inc. (USA)
**Purpose:** RFC 3161 timestamping — WRL submits a SHA-256 hash of each WACZ bundle and file record to DigiCert's timestamp authority to obtain a signed proof of the time
**Data processed:** SHA-256 hash of the WACZ bundle or file record only. No personal data is transmitted.
**Data location:** USA
**Transfer mechanism:** No personal data transferred
**DPA / Privacy:** [privacy.digicert.com/policies/en](https://privacy.digicert.com/policies/en/)

---

### Sectigo

**Entity:** Sectigo (Europe) SL (Spain), the qualified trust service provider named in the timestamp certificates
**Purpose:** eIDAS-qualified RFC 3161 timestamping — WRL submits a SHA-256 hash of the WACZ bundle or file record to Sectigo's qualified timestamp authority (EU Trust List) when the customer has turned on eIDAS timestamps, for the account or for the capture, its schedule or site, or the file record
**Data processed:** SHA-256 hash of the WACZ bundle or file record only. No personal data is transmitted.
**Data location:** Spain (EU)
**Transfer mechanism:** No personal data transferred
**DPA / Privacy:** [sectigo.com/privacy-policy](https://sectigo.com/privacy-policy)

---

### Coralogix

**Entity:** Coralogix Ltd. (Israel / EU operations)
**Purpose:** Operational logging, monitoring, and alerting
**Data processed:** Pseudonymized IP identifiers (HMAC-SHA-256 with a daily rotating key — not reversible to the original IP), tenant IDs, capture event metadata, and Worker error traces. Raw IP addresses and email addresses are never logged.
**Data location:** EU (Coralogix EU2 region, AWS eu-north-1, Stockholm)
**Transfer mechanism:** EU processing (no transfer outside the EU for this region)
**DPA / Privacy:** [coralogix.com/privacy-policy](https://coralogix.com/privacy-policy/)

---

### Resend

**Entity:** Resend, Inc. (USA)
**Purpose:** Transactional email delivery — WRL sends notifications such as capture failures, quota alerts, finished crawls, invoices, page changes you asked for, email verification messages and sign-in links through Resend
**Data processed:** Recipient email addresses and email content (notification text). An email about a page change contains the address of the page and up to three places of its text that differ, each with up to 160 characters before and after. Email addresses are never logged by WRL; they pass directly to Resend in queue messages.
**Data location:** USA
**Transfer mechanism:** Standard Contractual Clauses
**DPA / Privacy:** [resend.com/legal/dpa](https://resend.com/legal/dpa)

---

### Google (Web Risk API)

**Entity:** Google LLC (USA)
**Purpose:** URL threat screening — WRL checks each URL against Google's Web Risk threat intelligence before a capture starts (REST API, MCP tools and scheduled captures), and re-checks captured URLs daily
**Data processed:** The URL submitted for capture. URLs may contain personal data if query strings include identifiable information (for example, a URL with a name or email address as a parameter).
**Data location:** USA
**Transfer mechanism:** EU-US Data Privacy Framework + Standard Contractual Clauses
**DPA / Privacy:** [cloud.google.com/terms/data-processing-addendum](https://cloud.google.com/terms/data-processing-addendum)

---

### Pirsch Analytics

**Entity:** Emvi Software GmbH (Germany)
**Purpose:** Privacy-focused website analytics (server-side, no cookies) — WRL counts page visits and anonymous conversion events across all WRL properties
**Data processed:** IP address (processed transiently for session fingerprinting, never stored — hashed with a daily-rotating salt and discarded within milliseconds), User-Agent, page URL, Referer
**Data location:** Germany (EU)
**Transfer mechanism:** None required (EU only)
**DPA / Privacy:** [pirsch.io/privacy](https://pirsch.io/privacy)
**Role:** Pirsch processes data about visitors to WRL's own websites (the landing page, the docs and the dashboard pages), for WRL's own purposes. For that data WRL is the controller, so Pirsch is WRL's processor, not a sub-processor of customer data under the [Data Processing Agreement](/security/dpa/), and is not listed in its Annex C. It receives nothing from your captures.
