---
layout: layouts/doc.njk
title: WRL vs Page Vault
description: How WRL and Page Vault differ for capturing web pages as evidence, where Page Vault is the better choice, and where WRL fits instead.
---

# WRL and Page Vault

[Page Vault](https://page-vault.com) is built for US litigation. A legal team browses with Page Vault Browser, a remote browsing application, or sends pages to Page Vault On Demand, a managed capture service, and gets back documents ready for a case. Page Vault also provides affidavits and expert witness testimony. It says its captures have been used in federal courts and [names the cases](https://blog.page-vault.com/page-vault-ip-case-successes).

WRL (Web Resource Ledger) is a capture service for people and software. You paste an address into the dashboard, or a script or an AI agent sends it; WRL captures the page in a browser on its servers, signs the result and has it timestamped by an independent authority, and anyone can check later that the record hasn't changed. This page sets the two side by side.

## At a glance

| | WRL | Page Vault |
|---|---|---|
| Who captures | You, in the dashboard or with the Chrome extension, or your software through the API or MCP server | A person in Page Vault Browser, or Page Vault's team |
| Signature on each capture | Ed25519, over a SHA-256 hash of every file | SHA-256 hashing |
| Timestamp | RFC 3161 from DigiCert, an independent authority; eIDAS-qualified as an option | Page Vault's own timestamps |
| Checking a capture | Public verification page, or `npx @w-r-l/verify` on your own machine | Page Vault's expert witness service |
| Grouping | [Cases](/cases/): captures from any website with notes, a signed report and a shared page | Folders in the portal, exported as one merged PDF and shared by email or public link; cases in Page Vault Review |
| Affidavit or testimony | No | Yes |
| Court track record | New | Used in federal courts, says Page Vault, and [names cases](https://blog.page-vault.com/page-vault-ip-case-successes) |
| Format | WACZ (WARC inside), an open web archive format | Proprietary, PDF |
| Social media | [Public pages only](/limits/#sites-that-refuse-wrl-or-ask-for-a-login), not X, Instagram, Facebook or TikTok | Six platforms |
| Recurring captures | Schedules, up to every minute, with lists of up to 10,000 URLs or a crawl of a whole site | Recurring captures (since 2025) |
| API | REST API and MCP server | None |

Facts about Page Vault were checked against its public pages in November 2026, those about grouping in December 2026; see [How WRL compares](/compare/) for the full table.

## Where Page Vault is the better choice

You need a person to stand behind the evidence. Page Vault provides affidavits and expert witnesses who can explain its process to a court. WRL makes two forms with a description of its process attached, but someone on your side has to sign, and WRL does not testify.

The case is in a US court and the other side is likely to fight the evidence. Page Vault says its captures have been through that in federal courts; WRL's are new to it. A cryptographic proof is strong, but a judge has to be shown what it means, and Page Vault's people do that for you.

You want a capture service rather than a tool. With Page Vault On Demand, Page Vault's team captures the pages for you. WRL expects you, or your software, to send the URLs.

The evidence is on social media. Page Vault captures six social platforms. WRL captures public web pages. It can't capture what only a signed-in user sees, X refuses its browser, and Instagram, Facebook and TikTok show it a login.

## Where WRL is different

Anyone can check for themselves that a capture hasn't changed and when it existed. Each WRL capture has SHA-256 hashes of every file, an Ed25519 signature over them and an RFC 3161 timestamp from DigiCert. The verification page and the open-source `@w-r-l/verify` tool check that, and the timestamp comes from a third party, so not even WRL could backdate a capture. That WRL's browser recorded what it received remains WRL's statement. With Page Vault, the evidence for a capture's integrity is Page Vault's hashing, its own timestamps and its witnesses.

It works in the EU as well. To every capture, or only to the ones you choose, you can add an eIDAS-qualified timestamp, which under Article 41(2) of the eIDAS Regulation is presumed accurate in every EU member state. [Legal Evidence](/legal-evidence/) explains both the US and the EU rules.

It works with software too. WRL takes a URL through a REST API or an MCP server, captures batches and whole sites, runs schedules and sends webhooks. That suits work where many pages are captured without a person clicking through each one: monitoring sellers, documenting a compliance survey, or an AI agent that saves its sources.

The format is open. A WRL capture is a WACZ file, the web archive format Webrecorder created and the Library of Congress recognises, and it opens in [ReplayWeb.page](https://replayweb.page) without WRL. ReplayWeb.page shows the captured HTML without the page's stylesheets and images; the signed screenshot shows how the page looked.

The price is public. 200 captures a month are free; after that a capture costs €0.05 down to €0.015, depending on volume.

## Using both

Capturing with WRL does not rule out Page Vault later. If pages you captured with WRL become part of US litigation and you want a witness, Page Vault can capture the ones still online with its own process. For pages that have changed or gone since, the signed WACZ files are the record, and a lawyer or expert can work from them.

## Further reading

- [Are screenshots admissible in court?](/screenshots-in-court/)
- [Legal Evidence](/legal-evidence/): how WRL captures map to FRE 901 and 902 and to eIDAS Article 41
- [Verification](/verification/): what each check confirms
- [How WRL compares](/compare/) with ten tools and approaches
