# Decisions

- Two captures of one URL get a first link "History of {path}" to the page
  history, and the navigation marks Sites. "Back to capture" stays.
- h1 and tab title: "Changes to {url}", or "Comparison of two captures" for
  two pages.
- The banner starts with the text result ("152 words removed, 3 added" or
  "Text unchanged") when the API sends one; HTML, screenshot and headers follow.
- Text Changes moves above the screenshots; HTML and headers stay below.
- Columns: Earlier capture and Later capture when the first is not later than
  the second, else First capture and Second capture (the API compares in URL
  order, so the names follow the times).
- Focus goes to the h1 once loaded, not to the back link.
