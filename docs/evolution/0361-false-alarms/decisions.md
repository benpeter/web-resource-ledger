# Decisions

## The hash stays, a second look decides

A page counts as changed when its text hash differs **and** the text without the consent
notices differs. `text_hash` is still the hash of the whole text. It is documented so that
anybody can recompute it from the signed HTML, and the search index finds texts by it.

The second text is made from the stored HTML of both captures at the moment they are
compared. No version of it is stored, so there is nothing to compare across versions,
and the list of tools can grow without another thought.

## No wave of alerts after the deploy

The rule can only take changes away. A page that stayed the same has the same hash as
before and is not looked at. A page with another hash was a change before this phase
too. Three tests in `test/consent-notices.test.js` hold this: the hash of a fixed page
is written out as it was before, captures from before the deploy followed by one of the
same page report nothing, and a page that did change is reported once.

## Which boxes

The containers from the rules of autoconsent 19.4.0, for the tools the brief names and
the common ones next to them. All names were looked up in the package. Left out are
names another part of a page could have, such as `#cc-main` or `#ccc`: a wrong name
would hide real changes without anybody noticing. Three selectors are from the captures of the finding
or belong to OneTrust's documented links: `#ot-button-show-settings` on asana.com,
`.ot-sdk-show-settings`, and Atlassian's `.atl-policy-link-container` on trello.com.

Measured on the stored pairs of the persona test, in words that differ:

| Page | Before | Without the boxes |
|---|---|---|
| asana.com/pricing | 14 places | 0 |
| trello.com/pricing | 3 places | 0 |
| clickup.com/pricing | 10 places | 0 |

Considered: every rule of autoconsent (2,041 files). Most are for one site, and they
use `:has()` and other selectors HTMLRewriter doesn't have.

## Text the page hides still counts

The brief asked to leave out text with `display:none`, and to look at what is cheap.
Phase 0335 stores `pageText` as an artifact, which has the hidden text. Marking hidden
elements while the page is open is cheap: 5 ms on asana.com/pricing, 33 elements. But
leaving them out would do harm. Measured in a browser on 2026-12-25:

| Pricing page | Words in hidden elements | Hidden prices |
|---|---|---|
| asana.com | 66% | 4 |
| clickup.com | 36% | 92 |
| trello.com | 44% | 0 |
| slack.com | 88% | 2 |
| mailchimp.com | 81% | 27 |
| zendesk.de | 85% | 4 |

The hidden words are the answers of the FAQ, the yearly prices behind a switch, the
comparison table for phones. Somebody who watches prices or terms wants to hear about
them. notion.com was hidden as a whole at the moment of the measurement, because it
sets its theme late. Its next capture would have reported the entire page as new.

None of the five false alarms came from hidden text. The hidden line that was reported
was on a test page made to check the sentence in the docs. The sentence was wrong and
is fixed. A setting "Ignore text the page hides" is possible with the marks above. It
is a decision for the owner, not a default.

## A case gets no capture for a notice either

A schedule adds a capture to its case when the text differs from the newest one in the
case. It uses the same rule now.

## A tag of more than 3 MB

HTMLRewriter stops with an error at a tag that long, for example an `img` with the
picture in its address. The comparison would then fail and the page would never change.
Attribute values of more than 10,000 characters are emptied before. They are no text.
