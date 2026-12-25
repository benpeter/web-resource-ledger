# Decisions

## The browser loads the text

Both pages load `/v1/captures/{id}/artifacts/text`, as they load the screenshot. That
route decides who gets it: nothing for a capture that is held back after a security
check, nothing for another account's session, and the limit per address. Putting the text
into the page on the server would have needed the same rules a second time, and up to
several MB in a page that is cached.

The verification page needs JavaScript for its details already. `?quote=` works without.

## One function for both pages

`src/captured-text.js` has the browser code and the CSS, as `src/page-load.js` has the
code for "Which server answered". The verification page calls it from a function of its
own, `showCapturedText`.

## Cut after 2,000 characters

That is about 300 words. It counts characters and not words, because Chinese and
Japanese have no spaces. The cut is at a space if there is one in the last 100
characters. A button names the length and shows the rest. The focus goes to the first new
word, so a screen reader reads on where it stopped.

Folding the whole section away was the alternative. Then the text is one more thing to
find and open, and the people it is for can't see that it is there.

## Not read out by itself

On the verification page the result is in a live region, which is read out when it
arrives. The section is after it and outside of it, because nobody asked to hear 300
words. The text alternative of the screenshot says where the text is.

## Whose words they are

A sentence above the text says that the words are the page's and not WRL's, that words in
pictures are missing, and that some may not be in the screenshot, such as a closed menu.
Everything goes in with `textContent`. The curly quotes around the title and the name of
the section are the ones the dashboard has for names already.

## Base

The branch is on `fix/said-once` (0347), which has the page text (0335) and the changes
to the verification page (0344) in it.
