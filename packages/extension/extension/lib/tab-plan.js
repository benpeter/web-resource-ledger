// tva
// Which tabs of a window to capture. Every tab gets a row; `kind` says why it
// starts ticked or not:
//   ready      can be captured
//   private    the address looks like a sign-in token or private link (suspect)
//   recent     captured by this extension in the last day (capturedAt)
//   duplicate  another tab has the same address
//   blocked    WRL can't capture it (reason); can't be ticked
import { checkUrl } from './url-check.js';

const RECENT_MS = 24 * 60 * 60 * 1000;

export function planTabs(tabs, { selected, items, now }) {
  const wanted = (tab) => selected.length < 2 || selected.includes(tab.id);
  const recent = new Map(items
    .filter((item) => item.state !== 'failed' && now - item.addedAt < RECENT_MS)
    .map((item) => [item.url, item.addedAt]));
  const seen = new Set();

  const rows = new Map();
  // Wanted tabs first, so that of two tabs with one address the selected one counts.
  for (const tab of [...tabs].sort((a, b) => wanted(b) - wanted(a))) {
    const check = checkUrl(tab.url);
    const row = { id: tab.id, title: tab.title, url: check.url ?? tab.url, kind: 'ready', checked: wanted(tab) };
    if (!check.ok) Object.assign(row, { kind: 'blocked', reason: check.reason });
    else if (seen.has(check.url)) row.kind = 'duplicate';
    else if (check.suspect) Object.assign(row, { kind: 'private', suspect: check.suspect });
    else if (recent.has(check.url)) Object.assign(row, { kind: 'recent', capturedAt: recent.get(check.url) });
    if (row.kind !== 'ready') row.checked = false;
    seen.add(check.url);
    rows.set(tab.id, row);
  }
  return tabs.map((tab) => rows.get(tab.id));
}
