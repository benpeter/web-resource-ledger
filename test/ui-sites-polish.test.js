// tva
/**
 * UX review on staging, P3 polish: browser-blue links in the Sites views, a
 * Recent changes line without separators or time, "1 need attention" in the
 * live region, one tab title for every page history, "No pages match." for an
 * empty Changed filter, raw render words, the hook URL that cannot be shown
 * again, no hint at www or the bare domain, a text comparison box that is not
 * focusable, and a date field without a max.
 */

import { describe, it, expect } from 'vitest';
import { SITES_JS } from '../src/ui/ui-sites.js';
import { DIFF_VIEW_JS } from '../src/ui/ui-diff.js';
import { UI_CSS } from '../src/ui/ui-css.js';

function evalFromSource(source, functionName) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(source + '\nreturn ' + functionName + ';');
  return fn();
}

const renderWord = evalFromSource(SITES_JS, 'sites_renderWord');
const otherHost = evalFromSource(SITES_JS, 'sites_otherHost');
const attentionText = evalFromSource(SITES_JS, 'sites_attentionText');
const emptyMessage = evalFromSource(SITES_JS, 'sites_emptyMessage');

describe('Sites polish', () => {
  it('themes links in the Sites views', () => {
    expect(UI_CSS).toContain('#site-changes a,');
    expect(UI_CSS).toContain('.sites-at__answer a,');
  });

  it('separates a Recent changes line and gives its time', () => {
    expect(SITES_JS).toContain('li.appendChild(sites_timeEl(item.at, true));');
    expect(SITES_JS).toContain("li.appendChild(document.createTextNode(' \\u00b7 '));");
  });

  it('says needs for one page', () => {
    expect(attentionText(1)).toBe('1 needs attention');
    expect(attentionText(3)).toBe('3 need attention');
    expect(SITES_JS).not.toContain("result[0].attention + ' need attention.'");
  });

  it('names the page in the history tab title', () => {
    expect(SITES_JS).toContain("sites_view('History of ' + sites_displayUrl(url)");
  });

  it('explains an empty filter', () => {
    expect(emptyMessage('changed', '')).toBe('No page has changed between two captures yet.');
    expect(emptyMessage('attention', '')).toBe('No pages need attention.');
    expect(emptyMessage('changed', '/x')).toBe('No pages match.');
    expect(emptyMessage('all', '/x')).toBe('No pages match.');
  });

  it('says what render quality means', () => {
    expect(renderWord('full')).toBe('complete render');
    expect(renderWord('partial')).toBe('partial render');
    expect(renderWord('other')).toBe('other');
  });

  it('points from www to the bare domain and back', () => {
    expect(otherHost('www.example.com')).toBe('example.com');
    expect(otherHost('example.com')).toBe('www.example.com');
    expect(otherHost('docs.example.com')).toBe('www.docs.example.com');
  });

  it('says the hook URL cannot be shown again', () => {
    expect(SITES_JS).toContain('WRL cannot show the URL again. If you lost it, replace it.');
    expect(SITES_JS).not.toContain("dailyLabel.textContent = ' Check");
  });

  it('makes the text comparison box focusable', () => {
    expect(DIFF_VIEW_JS).toContain("box.setAttribute('role', 'region');");
    expect(DIFF_VIEW_JS).toContain("box.tabIndex = 0;");
  });

  it('separates the history link from Back to capture in Compare', () => {
    expect(DIFF_VIEW_JS).toContain("v.insertBefore(document.createTextNode(' \\u00b7 '), firstBack);");
  });

  it('caps the date field at today', () => {
    expect(SITES_JS).toContain('input.max = new Date().toISOString().slice(0, 10);');
  });
});
