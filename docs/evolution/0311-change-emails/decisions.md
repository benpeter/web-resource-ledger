# Decisions

## Mark the changes as sent, then send

The sender marks its rows in `change_events` with one `UPDATE ... RETURNING`
and makes the email from the rows it got. Two crons that overlap can't get the
same row, so no change is sent twice. An error after the update loses the
email. That is the smaller harm: the changes stay in the dashboard, and an
account whose email always fails would otherwise try again every minute.

## An email per run, not per change

The spec says one email per run. The last capture of a run is compared in the
seconds after the run ended, so the sender waits a minute after `finished_at`.
Captures without a run (publish hook, site check, API) wait 10 minutes after
the first change, so that the pages of one release come in one email.

The hour until the next email starts only when an email goes out.

## The daily summary is one email per account

At 07:00 UTC, with the changes from before that time. If the tick at 07:00 is
missed, the next one sends it. If a summary could not go out for a day, the
next one covers both days and says so in its first line.

## A page appears once per email

A page that changed three times in a day is compared from the version before
the first change to the last capture. If the text is the old one again, the
email says that instead of showing two changes that cancel each other out.

## Turning emails off drops what is waiting

After Off, Mute or Unsubscribe nothing goes out any more, also nothing that was
found before. Turning emails on again starts from there. For a muted page that
includes the changes its schedule or its site found.

## The account switch is on, the settings are off

`notify_page_changes` has the default 1 like all other kinds, but without a
setting for a schedule, a site or a page nobody gets an email. So the switch is
what the unsubscribe link turns off, and turning it on again brings the
settings back. The form says so when the switch, a missing address or an
unverified address keeps the emails away, and has a button or a link for it.

## Where the settings are

In the schedule form, in the settings of a site, in the history of a page, and
as a list on the Notifications page. No new entry in the navigation, as the
coordinator asked.

The page panel says which setting sends its changes now. For the schedule it
takes the one of the last scheduled capture, so the page history gives each
capture its `scheduleId`. If two schedules capture the same page, only the
newer one is named.

A page without captures can have a setting too: its captures expired, or the
setting was made with the API first. Its history answers 404 and still shows
the panel, so the setting can be changed and removed.

## The rules are folded away

"Ignore small changes" is closed unless a rule is set, and hidden with Off.
Most people need only the choice. When a page changed in each of its last 5
captures, the panel opens it with a hint, and the email links there.

## MCP: a tool and one parameter

`set_change_notifications` has all fields. `create_schedule` and
`update_schedule` only have `change_emails`, because "watch this page and email
me" is one request. The tools take no email address: emails go only to the
verified address of the account.

## The privacy sentence says less than the spec

The spec has "You can turn each kind off". Sign-in links and address
verification can't be turned off, so the text names them. The crawl emails are
left out until PR 6 sends them.

The intro of the docs page doesn't promise a link to the proof in each email.
Only the email about a single page has it, as in the texts of the spec.

## No claim on the comparison pages

They say nothing about notifications today, and the task was to change them
only where they do. The landing page has a new question.
