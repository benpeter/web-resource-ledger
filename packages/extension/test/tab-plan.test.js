// tva
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTabs } from '../extension/lib/tab-plan.js';

const NOW = Date.UTC(2026, 11, 24, 12);
const tab = (id, url, title = `Tab ${id}`) => ({ id, url, title });
const plan = (tabs, options = {}) => planTabs(tabs, { selected: [], items: [], now: NOW, ...options });

test('every tab that can be captured is ticked', () => {
  const rows = plan([tab(1, 'https://a.test/'), tab(2, 'https://b.test/')]);
  assert.deepEqual(rows, [
    { id: 1, title: 'Tab 1', url: 'https://a.test/', kind: 'ready', checked: true },
    { id: 2, title: 'Tab 2', url: 'https://b.test/', kind: 'ready', checked: true },
  ]);
});

test('with several tabs selected only those are ticked, with one selected all are', () => {
  const tabs = [tab(1, 'https://a.test/'), tab(2, 'https://b.test/'), tab(3, 'https://c.test/')];
  assert.deepEqual(plan(tabs, { selected: [1, 3] }).map((r) => r.checked), [true, false, true]);
  assert.deepEqual(plan(tabs, { selected: [2] }).map((r) => r.checked), [true, true, true]);
});

test('what cannot be captured is listed with the reason and cannot be ticked', () => {
  const rows = plan([tab(1, 'chrome://settings/'), tab(2, 'http://localhost:3000/')], { selected: [1, 2] });
  assert.deepEqual(rows.map((r) => [r.kind, r.reason, r.checked]), [['blocked', 'urlBrowserPage', false], ['blocked', 'urlLocal', false]]);
});

test('an address that looks private starts unticked, even when its tab is selected', () => {
  const rows = plan([tab(1, 'https://a.test/?token=x'), tab(2, 'https://b.test/')], { selected: [1, 2] });
  assert.deepEqual([rows[0].kind, rows[0].suspect, rows[0].checked], ['private', 'token', false]);
});

test('the same address in two tabs is captured once', () => {
  const rows = plan([tab(1, 'https://a.test/'), tab(2, 'https://a.test/')]);
  assert.deepEqual(rows.map((r) => [r.kind, r.checked]), [['ready', true], ['duplicate', false]]);
});

test('of two tabs with one address the selected one is ticked', () => {
  const tabs = [tab(1, 'https://a.test/'), tab(2, 'https://a.test/'), tab(3, 'https://b.test/')];
  assert.deepEqual(plan(tabs, { selected: [2, 3] }).map((r) => r.checked), [false, true, true]);
});

test('pages captured in the last day start unticked, failed and older ones do not', () => {
  const HOUR = 3_600_000;
  const items = [
    { url: 'https://a.test/', state: 'done', addedAt: NOW - 2 * HOUR },
    { url: 'https://b.test/', state: 'failed', addedAt: NOW - 2 * HOUR },
    { url: 'https://c.test/', state: 'done', addedAt: NOW - 25 * HOUR },
    { url: 'https://d.test/', state: 'capturing', addedAt: NOW - 1000 },
  ];
  const rows = plan([tab(1, 'https://a.test/'), tab(2, 'https://b.test/'), tab(3, 'https://c.test/'), tab(4, 'https://d.test/')], { items });
  assert.deepEqual(rows.map((r) => [r.kind, r.checked]), [['recent', false], ['ready', true], ['ready', true], ['recent', false]]);
  assert.equal(rows[0].capturedAt, NOW - 2 * HOUR);
});
