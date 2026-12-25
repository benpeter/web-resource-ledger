# Decisions

- **It is worth building.** The brief's limit was half of the shops in the report. On 25
  December 2026, from Germany, nine shops of 27 covered their page with a sales popup. One
  press of Escape uncovered eight of them: vessi, topodesigns, taylorstitch, brooklinen,
  bombas, chubbiesshorts, parachutehome and stevemadden. It did nothing on dhgate. Of the
  four shops with a popup in the report that is two; cotopaxi showed none in Germany.
- **Escape, and no click on a close button.** Escape can't sign up, buy or accept anything,
  and the record says all of it in one word. A close button has to be found among buttons
  such as "No thanks, I'll pay full price". The script that looked for one on the shops where Escape
  didn't help found none, on dhgate either.
- **The first screenshot and the HTML stay as they were.** Escape comes after both. So the
  capture has the page as a visitor sees it first, and what is below the popup besides.
- **WRL leaves three things alone:** a login dialog, a page with signs of a paywall, and a
  cookie banner it couldn't answer. Escape could get past an offer to subscribe, and that is
  not WRL's to do.
- **From 30% of the window on.** The verification page and the warnings use the same limit.
- **A page that Escape leads away from is left out.** When the page goes to another address
  after Escape, there is no second screenshot and no further ones of a long page, because they
  would show another page.
- **One pixel per CSS pixel**, like the further screenshots of a long page. On the shops that
  is 2 to 8.4 MB.
- **It is not in the PDF exhibits.** The first page of an exhibit says that there is another
  screenshot. An exhibit with both would need to say on each page which one it shows.
- **An empty style attribute stayed in the HTML.** The test for the HTML found it: Chromium
  leaves `style=""` when a style set by a script is removed. That was from phase 0329, whose
  docs say that the signed HTML has none of WRL's changes. It is fixed here.
