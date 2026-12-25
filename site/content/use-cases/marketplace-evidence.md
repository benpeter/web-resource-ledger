---
layout: layouts/doc.njk
title: Capture Evidence of a Seller or Listing
description: What WRL can capture on eBay, Amazon, Etsy and other marketplaces, what to do when a site refuses it, and what platforms and the police ask for.
---

# Capture evidence of a seller or listing

You're in a dispute with an online seller, you found a counterfeit or illegal listing, or a review or profile matters to a complaint. The page can change or vanish once the other side notices. A screenshot alone is easy to dispute.

A WRL capture loads the page in a real browser, records what it showed, signs it, and has an independent authority timestamp it. Anyone can check the capture from its verification page, and the WACZ bundle holds the screenshot, the rendered HTML and the server's response headers.

Did an online shop take your money? [This page](/use-cases/online-shop/) is shorter and says what to do first.

## What WRL gets from each marketplace

Many marketplaces refuse automated browsers or show them a login. WRL doesn't get around that. This is what a test on 25 December 2026 showed. It changes, so capture one listing and look at the screenshot before you plan with it.

| Site | What the captures showed | Good enough? |
|---|---|---|
| Kaufland.de, listing | The product, price, seller, stock and delivery | Yes |
| Amazon.de, seller page | The seller's business name, address and VAT number | Yes |
| Amazon, listing | The product. The price, currency and seller depend on the country WRL's browser was in. From the United States, two listings showed "cannot be dispatched to your selected delivery location" and no seller | In part |
| Shops made with Shopify | One of four showed the product and price. On three, a discount popup covered them. WRL now presses Escape at such a popup and, if it closes, takes another screenshot without it | Depends on the shop |
| Walmart.com, listing | "Robot or human?" over the page, with price and seller readable next to it | In part |
| DHgate, search results | A readable list with a coupon popup over it | In part |
| eBay (.com, .de, .co.uk) | An error page, HTTP 403, in all nine captures | No |
| Etsy | A bot check. The capture fails and is not counted | No |
| Otto.de | An empty page, HTTP 400. The capture fails and is not counted | No |
| AliExpress | A login or a robot check over the listing, no price and no seller | No |
| Temu | A login page | No |
| Shein, TikTok Shop | A robot check | No |
| Facebook Marketplace, Instagram | A login | No |

WRL doesn't choose the country its browser runs in. It is usually the United States, and each capture says where it was. [Sites that refuse WRL or ask for a login](/limits/#sites-that-refuse-wrl-or-ask-for-a-login) has the social networks.

## Capture the pages

[Sign in](https://api.webresourceledger.com/ui?from=docs) and paste the address into the capture form. Capture each page that matters on its own: the listing, the seller's profile, the reviews, the terms you relied on. A capture usually takes 20-60 seconds.

Then open the screenshot of each capture. A block page is signed and timestamped like any other page. The dashboard warns you about the ones WRL recognizes, and it doesn't recognize all of them.

Capture the same page again later if you need to show that it changed or was taken down. Each capture keeps its own time and signature. For many listings, make a [case](/cases/): it numbers the captures, keeps your notes and makes one report.

## When a site refuses WRL

Try once more later. If that fails too, save the listing yourself while it is still there:

1. Open the listing in your own browser. Save it as a PDF from the print dialog and take a screenshot, on a phone a screenshot of the whole page. Do the same with the seller's profile. [The steps for a computer and a phone](/limits/#what-you-can-do-instead) are on the limits page.
2. Record the files under [Your files](https://api.webresourceledger.com/ui?from=docs#/records?page=) on the same day, with the address of the listing and when you saw it.
3. Keep the ZIP you download. Your lawyer or the platform can [check it](/chat-exports/#check-a-record) without an account.

This shows that your file existed on that day and has not changed since. It doesn't show that the listing looked like that, because WRL did not open it. So keep what else ties the listing to the seller: the order confirmation, the messages, the item number.

## What a platform asks for

When you report a listing, most platforms want its address, a screenshot, the item number, the price and who the seller is ([Corsearch, a brand protection company](https://corsearch.com/blogs/protecting-your-brand-how-to-remove-counterfeits-from-online-marketplaces)). Capture the listing and the seller's page before you report it, because a report that works takes the page down. Put the verification link next to the address. [Evidence for takedowns](/use-cases/takedown-evidence/) has what US and EU law ask of a notice.

## What the police asks for

German police advice names screenshots of the pages with their address, your messages with the seller and the bank statement with the payment. The online police station takes only `.pdf`, `.jpg`, `.jpeg` and `.png` files, at most 5 MB each and at most 7 of them, and suggests putting several screenshots into one PDF ([police advice, in German](https://www.polizei-praevention.de/themen-und-tipps/serviceangebot/ihr-weg-zur-strafanzeige), read on 25 December 2026). It doesn't take a ZIP or a WACZ file.

A verification page printed from your browser as a PDF has the address, the time and the screenshot. The screenshot of a long page can be larger than 5 MB, so check the size of the file. Put the verification links into the text of your report.

## Qualified timestamps for EU proceedings

Every capture carries a standard RFC 3161 timestamp. If you may need the evidence in an EU member state, set Qualified Timestamps (eIDAS) to Always on the capture form before you capture, or turn it on in Settings for every capture. Captures then also carry a timestamp from a qualified trust service provider. Under eIDAS Article 41(2), such a timestamp is presumed accurate, which shifts the burden to whoever disputes the time. The first 50 qualified timestamps each month are free, then €0.10 each.

[Legal Evidence](/legal-evidence/) explains how WRL captures map to the US Federal Rules of Evidence and to eIDAS. Whether a court admits a capture is up to the court; WRL gives you the technical record, not legal advice.

## Share the evidence

Send the verification link (`https://api.webresourceledger.com/v1/verify/{id}`) to your lawyer, the platform's complaints team or the other party. It works without an account. For an offline check, the [`@w-r-l/verify`](/verification/) CLI verifies the downloaded WACZ bundle against WRL's published signing key.
