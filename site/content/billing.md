---
layout: layouts/doc.njk
title: Billing
description: When the bill comes, what happens when a payment fails, how to cancel the paid plan and what stays after that, and where to find your invoices.
---

# Billing

Every account has 200 free captures a month. If you need more, open the [Billing page](https://api.webresourceledger.com/ui?from=docs#/billing) of the dashboard and click **Set up billing**. This starts a monthly subscription at Stripe. It has no basic fee: you pay for the captures and qualified timestamps of a month that go over the free ones. The [price table](https://webresourceledger.com/#pricing) has the prices. Captures that fail are free.

Prices are final. No VAT is added, because WRL is a small business under German law (§ 19 UStG).

To cap the bill, set a [monthly limit](/limits/#monthly-limit) on the same page.

## When the bill comes

Stripe makes the bill on the 1st, for the month before. A month starts and ends at midnight UTC. WRL checks each one by hand before it goes out, so it can arrive some days later. You get an email with the amount, unless you have turned it off under [Notifications](/notifications/), and WRL charges your payment method.

Amounts under €5 wait and are added to the next bill. The first bill then has the line "Moved to the next bill" and ends at €0.00, and the next one has the line "From the bill for December 2026". After you have cancelled there is no next bill, so the last one can be under €5.

During the month, the Billing page shows how many captures you have made and what the next bill comes to so far. If an amount moved there from the bill before, it says how much.

## When a payment fails

You get an email, and the Billing page says until when you can pay. For 7 days everything works as before. If the bill still isn't paid then, WRL stops capturing:

- New captures are refused with `403` and "This account is blocked because a bill isn't paid."
- A crawl that is running stops. Its page lists the pages that are missing.
- Schedules skip their runs.

Nothing is deleted. You can still open and download your captures, and the links you have shared keep working.

To pay, click **Update payment method** or **Pay the bill** on the Billing page. Both open your page at Stripe, which has the open bill. WRL captures again when Stripe has the money, and schedules go on with their next run. If Stripe has ended the subscription in the meantime, you are on the free plan after paying and can set up billing again.

## Cancel the paid plan

Click **Manage billing** on the Billing page, then **Cancel plan** on Stripe's page. The plan goes on until the end of the month, and the Billing page shows the day. You pay for the captures you make until then. If you change your mind before that day, you can take the cancellation back on the same page.

After that day you are on the free plan:

- You have 200 free captures a month. What you captured in the month in which the plan ends counts toward them.
- Schedules go on while there are free captures left, and again next month.
- Your captures, cases and shared links stay as they are.

**Set up billing** brings the paid plan back at any time. To delete your account with everything in it, see [Data Retention](/security/data-retention/).

## Find your invoices

**Manage billing** opens your page at Stripe, where you can see and download every invoice. After you have cancelled, the button is called **See your invoices**.

## Get the bill for your company

When you set up billing, tick **I'm purchasing as a business** below the billing address and enter the company name and its VAT ID. To add or change them later, click **Manage billing** and edit your billing information on Stripe's page. The change is on every bill that goes out after that.

## With the API

[`GET /v1/account/usage`](/api-reference/) shows the same to a script. `billingStatus` is `free`, `active`, `grace_period` (the 7 days after a failed payment) or `blocked`, `gracePeriodEnd` is the end of these days, and `planEndsAt` is the end of a cancelled plan.
