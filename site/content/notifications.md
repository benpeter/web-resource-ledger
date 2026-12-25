---
layout: layouts/doc.njk
title: Email Notifications
description: Which emails WRL sends about captures, sites, limits, invoices and weekly activity, when each one goes out, and how to change the address or turn them off.
---

# Email Notifications

WRL sends emails about your account from `notifications@webresourceledger.com`. Each kind can be turned on or off on the **Notifications** page of the [dashboard](https://api.webresourceledger.com/ui?from=docs). All of them are on for a new account. **Page changes** sends nothing until you turn it on for a schedule, a site or a page.

For events your own code should act on, use [webhooks](/webhooks/) instead: the `capture.failed` webhook fires for every failed capture, while the failure email goes out at most once a month.

## Where the emails go

A new account's address is the one you signed in with: your primary GitHub email, if GitHub has verified it, or the address an emailed sign-in link was sent to. Until you set an address of your own, a GitHub account's address follows its primary GitHub email each time you sign in.

To use another address, enter it on the **Notifications** page. WRL sends a verification link to it, and the emails keep going to the old address until you open that link.

## The emails

| Notification | When it is sent |
|---|---|
| **Capture failures** | A capture failed after its attempts (WRL makes up to four), or was still pending 24 hours after it was submitted, whether it came from the dashboard, the API, MCP, a schedule, a publish hook call or a site check. At most one a month; later failures in the same month send no email. The email names the URL and the reason. |
| **Approaching limit** | An account without a payment method has used 160 of its 200 free captures this month, or 8 GB of its 10 GB of storage. Or an account has used 80% of the [monthly limit](/limits/#monthly-limit) it has set. Once a month for each. |
| **Limit reached** | An account without a payment method had a capture refused because the 200 free captures or the 10 GB of storage for the month are used up. Once a month. A batch that asks for more captures than are left is refused as a whole, and the email says how many are left; that one also comes once a month, apart from the other. An account with a [monthly limit](/limits/#monthly-limit) gets the email when a capture is refused because of it, once a month for each amount. See [Limits & Quotas](/limits/). |
| **Invoice generated** | Stripe finalized an invoice for your account, with the amount due. |
| **Payment failure** | A payment for an invoice failed. |
| **Weekly digest** | Mondays at 09:00 UTC, for the seven days before, in weeks with at least one capture. It lists the results of each active schedule and of the other captures. Each [site](/sites/) with settings and at least one capture that week gets a part: its captures, the number of pages whose text changed (the five most recent by name), the pages captured for the first time, and the pages whose latest capture failed. What changed on a page is in the emails about page changes, not here. |
| **Site check problems** | A [site check](/capture-on-publish/) left pages out because of the limit of captures per check or the monthly quota, or could not read the site's sitemap on three checks in a row. At most one a month per site. Pages left out are taken by the next check if there is room. |
| **Site ownership** | A 30-day check of a site whose [ownership](/site-ownership/) you verified did not find your token. The email says what WRL saw at the file and the DNS record and when it looks again (check 1 or 2 of 3). A third miss ends the verification, and a last email says so. A check you start yourself sends nothing. |
| **First run of a site** | The first run of a site you added with **Add a site** (or a check with `maxCaptures`) is done: none of its captures is pending, or 24 hours have passed. It says how many pages were captured and how many failed. Once per first run. |
| **Finished crawls** | A crawl you started is done or WRL stopped it, if it took longer than 5 minutes or ended early. The email says how many pages were captured, how many failed and why the others were left out, and links the [signed list](/crawls/#the-signed-list). A second email goes out, once per crawl, when the free captures are used up or the monthly limit is reached and the crawl has to wait. Runs of a [schedule](/schedules/) and crawls you cancel send none. |
| **Page changes** | The text of a page you watch changed, the page answers with an error, or it is back. For a schedule that crawls a website, the email also lists new and gone pages. Only for the schedules, sites and pages where you turned it on: Mondays at 07:00 UTC, also when nothing changed, once a day at 07:00 UTC, or as it happens, at most one email an hour for each. See [Change Notifications](/change-notifications/). |

Sign-in links and address verification emails are always sent; they have no setting.

## When emails don't arrive

When an email to your address bounces for good (the mailbox doesn't exist, or the receiving server rejects it), WRL stops treating the address as verified: notification emails stop, and you can't sign in with an emailed link to it until you verify it again on the **Notifications** page. A bounce that only means "try later", a full mailbox for example, changes nothing.

When you mark a WRL email as spam, WRL turns off all notification emails for your address. Sign-in links still work. Turn the emails you want back on on the **Notifications** page.

## Turning emails off

Every notification email has an unsubscribe link, and mail clients that support one-click unsubscribe show a button for it. It turns off that one kind of email, not the others. To turn it back on, or to change several at once, use the **Notifications** page of the dashboard.

The link in an email about page changes stops these emails for all schedules, sites and pages. To stop them for one of them only, see [Stop the emails](/change-notifications/#stop-the-emails).
