# Prompt

From the coordinator, 2026-12-25, after a persona test with a developer of agents (finding 4,
"Pages that scroll inside a box: the picture holds only the first screen, and nothing says so"):

> A page that scrolls inside a box.
>
> - https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-50 scrolls in `<main>`: 612 of
>   2,575 px show, the screenshot ends after the first screen, and the record says "full". First:
>   find the largest box that scrolls and hides content, and say so on the record (dashboard,
>   public page, API, MCP, like the other facts in `src/capture-warnings.js`). Then try whether
>   giving the box the height of its content before the screenshot works without breaking pages
>   (test pages of your own with fixed headers, chat widgets, menus that scroll). If that isn't
>   safe, leave it at saying so.
> - This changes src/capture.js: name the pages for the staging battery in your ready note.

The page the persona captured is https://artificialintelligenceact.eu/article/50/. The one named
in the prompt scrolls as a whole.
