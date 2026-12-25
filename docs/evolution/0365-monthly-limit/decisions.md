# Decisions

## An amount in euros

Captures get cheaper with their number, and qualified timestamps cost extra. A limit in captures
would leave the customer to work out the bill. `capturesWithin` asks the price list how many more
captures an amount pays for, so there is one price list and no second formula.

EUR 0 is a limit too. It keeps the 200 free captures and the 50 free qualified timestamps.

## The same way as the free limit

`checkQuota` and `quotaRoom` already answer every place that starts captures: the API, batches,
file records, MCP, crawls, schedules, site checks and publish hooks. The limit is one more reason
in them, `monthly_limit`. The number of captures that fit is the `room` crawls and schedules work
with, so they needed no logic of their own.

The text of the refusal, the `quota` field of the 429 and the emails were written out in up to
four places each. They are in `quotaField`, `refuseCapture` and `src/limit-emails.js` now.

## How exact it is

Captures in progress count as done. D1 has no lock across requests, so requests that arrive at the
same moment can each find the last place. The overshoot is at most the captures in progress at
that moment, and the docs say so. A reservation row for each capture would be exact and cost a
write for every capture of every account, for cents.

A pending capture doesn't store whether it asked for a qualified timestamp. All of them are
counted like the new one. Crawls of one account are counted with qualified timestamps when one of
them asks for these. So the others may wait up to EUR 0.10 early, and none goes over the limit.

A single capture is checked by the account setting before its body is read, and a second time when
the body asks for a qualified timestamp. A capture that turns them off while the account has them
on can therefore be refused when up to EUR 0.15 are left.

## Schedules

The limit is compared with the price of all active schedules over 30 days, the number the
estimate already shows. A change that makes a schedule no dearer is saved, also when the total is
over the limit, because lowering the limit must not lock the schedules. Nothing pauses existing
schedules when the limit is set. They stop when the money is used up.

409, not 402 or 422: the request is right and conflicts with a setting that the customer can
change.

## Who can change it

Only a signed-in session. An API key can read it. The case in the brief is a script that spends
too much, and a script that can raise its own limit has none. For the same reason no MCP tool
sets it.

## Without a payment method

The field isn't on the page, and a limit that is still set does nothing. After a cancelled plan
the amount stays and works again with the next one.

## Emails

One at 80% and one at the first refused capture, both of the kinds that exist (`approaching_limit`
and `limit_reached`), so the switches on the Notifications page work for them. The key that keeps
them to one a month has the amount in it: someone who raises the limit from EUR 20 to EUR 50
hears about EUR 50 too. A batch that is refused while smaller ones fit sends none, the answer
says it.

## Not done

- No limit is suggested as an amount. When a card is there and no limit is set, the page says what
  it does and has an empty field.
- The limit doesn't stop storage, which costs nothing.
