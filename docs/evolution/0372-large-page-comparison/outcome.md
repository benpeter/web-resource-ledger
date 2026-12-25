# Outcome

- Two pages of 3 MB of HTML have their texts compared, in the dashboard, the API and MCP.
- What WRL did not compare says "not compared" and why. At the top of the page in the dashboard it
  is there in the place of "No HTML changes" and "0 words removed".
- API: `compared: false` in `html`, `text`, `screenshot` and `headers`, and in the summary.
- `src/compare.js` replaces two copies of the same code in `src/index.js` and `src/mcp.js`.

## Surprises

- A test expected "Page text: unchanged" for two captures without any stored page. It was the
  same mistake as in the finding.
- `changeSummary` of a capture also said that large HTML changed by 0 lines. It has
  `compared: false` now. Summaries made before stay as they are.

## Backlog changes

`docs/backlog.md` is frozen; no change there.
