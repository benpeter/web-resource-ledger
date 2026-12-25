# Decisions

## What the page may say

Each sentence was looked up in the code or in Stripe's docs. Three rest on something else, and the
outcome names them for the owner: the EUR 5, that somebody finalizes the bills by hand, and the
words on Stripe's page ("Cancel plan"), which come from the tester's account in Stripe's test mode.

The page says that a bill can differ from the Billing page by the captures of a few hours. Stripe's
month starts at the time of day of the checkout, because the checkout only names the day, and the
report to Stripe runs once an hour.

VAT, the company name and tax details are left out. They are decisions of the owner.

## The invoices after a cancelled plan

The brief asks where the invoices are. For somebody who has cancelled the answer was "nowhere": the
Billing page of a free account only had **Set up billing**. The last bill comes after the plan has
ended, and the email about it links to that page. The route that opens Stripe's page works for every
account with a Stripe customer, so the button was all that was missing. `hasBillingPortal` in the
usage answer says when to show it.

## X-Quota-Used without a limit

A made-up limit ("unlimited", or a large number) in the other two headers would break scripts that
read them as numbers. A missing header is what paid accounts have today, so nothing breaks for
them. `X-Quota-Used` counts finished captures, as before, and the docs say that now.

## The question before qualified timestamps

It uses the captures of the month so far, the days that have passed and the days of the month. The
first day counts as a whole one, or 10 captures at half past midnight would become thousands. An
account without a payment method is charged nothing, so it gets that sentence and no estimate.

The calculation is in the browser with the data the page has already. The estimate routes answer
for schedules and crawls, and there is none for an account.

## A test for sentences

`test/billing-docs-sync.test.js` reads the numbers from the code: the days after a failed payment,
the EUR 5, the 200. It also fails when the refund policy says again that there is no subscription.
