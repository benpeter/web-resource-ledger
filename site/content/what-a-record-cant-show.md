---
layout: layouts/doc.njk
title: What a Record Can't Show
description: A verified WRL record shows that nothing in it changed since a time. What it leaves open, how it can mislead, and how to back it up with other evidence.
---

# What a WRL record can't show, and how to back it up

A verified record shows two things. WRL recorded this at this address, and nothing in the record has changed since the time it names. The other side in a dispute will ask about everything else. This page lists what they can ask, and what you can do about it beforehand.

## What you have to believe

You don't have to believe WRL about what happened after the capture. The signature shows a change of any byte, and an independent authority confirms the time. When none did, the verification page says so. Anyone can [check both without WRL](/verification/#check-without-wrl).

You do have to believe that WRL's browser recorded what it received. The site doesn't sign what it sends, so no tool can prove that part afterwards. WRL is run by one person, Gerhard Benjamin Peter in Marburg, Germany, and [its code is public](https://github.com/benpeter/web-resource-ledger).

## What the record leaves open

- **Whether the page is true.** A record of a false claim is a true record of a false claim.
- **Who runs the site.** The record has the address and what the page said, not who is behind it.
- **Which server answered.** The record doesn't have the server's IP address or its certificate, because Cloudflare's browser, which WRL uses, doesn't report them.
- **How long the page was like that.** It shows one moment. Before and after, the page can have been different.

## How a record can mislead

- **The site showed WRL something else.** WRL's browser says that it is automated, and it runs in a data center. A site can recognize that and send it another page, an error or a login.
- **Another place, another page.** The browser is usually in the United States. Prices, languages, delivery notes and cookie banners can differ from what you see at home. Each record says where it was made.
- **It isn't the page itself.** A block page or "Not found" is signed like any other page. The verification page then says that the site answered with an error, but some block pages answer as if nothing were wrong. Look at the picture.
- **The address wrote the text.** Some pages show words from their own address, for example a search page that repeats what was searched for. Somebody can put a sentence into the address and then record the page. Read the address, not only the picture.
- **Somebody chose.** The person who ordered the record chose the address, the time and the size of the window. They can also have made ten records and shown you one.
- **Part of it is missing.** The screenshots end after 40,000 pixels, and a popup can cover the page. The verification page says so when WRL noticed it. WRL doesn't log in, so it doesn't see what a customer sees.

## How to back it up

1. **Record the page twice, on different days.** Two records that agree are harder to explain away as a mistake. A [schedule](/schedules/) does it for you.
2. **Record it with a second service.** The Wayback Machine's [Save Page Now](https://web.archive.org/save) is free, and its operator has nothing to do with WRL.
3. **Look at the page yourself, and ask somebody else to look.** Use your own computer or phone, and write down the day. A person can say in court what they saw. If the page looks different to you, [save it from your own browser](/chat-exports/#save-a-web-page) as well.
4. **Record what belongs to the page.** The terms, the page that says who runs the site, the page before and after. In a case about an eBay offer, a screenshot didn't convince a German court. It showed the terms only in part, and a link that didn't match the offer (OLG Jena, 28 November 2018, 2 U 524/17, [reported by Händlerbund, in German](https://ohn.haendlerbund.de/recht/rechtsfragen/137655-wettbewerbsverstoesse-beweissicher-dokumentieren)).
5. **Save the file and the key.** Whoever ordered a record can have it deleted, and then the link stops working. Download the WACZ file, and [save WRL's public key](/verification/#check-without-wrl) with it.
6. **For a case in the EU, turn on qualified timestamps.** EU law presumes that [their time is right](/legal-evidence/#eidas-qualified-electronic-timestamps).
7. **When much is at stake, ask a lawyer first.** A notary or a bailiff who looks at the page can say so as a public officer. WRL does not testify.

## If somebody shows you a record

Open the verification link yourself, from the address `api.webresourceledger.com` or `verify.webresourceledger.com`. A picture of the page proves nothing. If you were given a file, open **Check the file you were given** on that page. Then read the address, the place and the notes under the checks, and look at the page on your own device, if it still exists.

This page is general information, not legal advice.
