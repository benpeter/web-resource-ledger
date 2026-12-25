// tva
// Phase 0321: when most of a page's text has changed, a word-by-word comparison
// alternates old and new words ("LIVE Ukraine US and announces European new") and
// nobody can read it. The comparison then shows whole old and new passages, and the
// screenshots come first. A small change keeps its marked words.

import { describe, it, expect } from 'vitest';
import { diffText } from '../src/diff.js';
import { DIFF_VIEW_JS } from '../src/ui/ui-diff.js';
import { miniDocument } from './mini-dom.js';

const MENU = 'Home News Sport Business Technology Health Culture Arts Travel Earth Audio Video Live Documentaries Weather Newsletters';
const OLD = 'US announces new tariff proposals on EU, China, and other trade partners. Different tariffs will apply to different countries and products.';
const NEW = 'Ukraine and European allies call for 48-hour truce to extend into January. Kyiv along with several nations including the UK and France propose a ceasefire.';
const FOOTER = 'Terms of Use About us Privacy Policy Cookies Accessibility Help Contact Advertise with us Do not share my info';

function ui(names, scope = {}) {
  const globals = { document: miniDocument(), window: {}, ...scope };
  // eslint-disable-next-line no-new-func
  return new Function(...Object.keys(globals), `${DIFF_VIEW_JS}\nreturn { ${names.join(', ')} };`)(...Object.values(globals));
}

const { diff_mostText: mostText, diff_passages: passages, buildTextDiffSection } = ui(['diff_mostText', 'diff_passages', 'buildTextDiffSection']);

describe('when most of the text has changed', () => {
  const text = diffText(`${MENU} ${OLD} ${FOOTER}`, `${MENU} ${NEW} ${FOOTER}`);

  it('the word comparison alternates old and new words, which is the reason for all this', () => {
    expect(text.segments.filter((s) => s.op === 'delete').length).toBeGreaterThan(8);
  });

  it('is told from a small change', () => {
    expect(mostText(diffText(OLD.repeat(3), NEW.repeat(3)))).toBe(true);
    expect(mostText(diffText(`${MENU} ${OLD} ${FOOTER}`, `${MENU} ${OLD.replace('new tariff', 'old tariff')} ${FOOTER}`))).toBe(false);
  });

  it('counts the unchanged text that the answer leaves out', () => {
    const same = 'The same words over and over again. '.repeat(100);
    const cut = diffText(`${same}${OLD}`, `${same}${NEW}`);
    expect(cut.segments[0].op).toBe('skip');
    expect(mostText(cut)).toBe(false);
  });

  it('is no matter when text was only added or only removed: that can be read with marked words', () => {
    expect(mostText(diffText(MENU, `${MENU} ${NEW} ${OLD}`))).toBe(false);
    expect(mostText({ changed: false, segments: [] })).toBe(false);
  });

  it('gives whole passages, with the words both captures share in both of them', () => {
    const parts = passages(text.segments);
    const changed = parts.filter((p) => p.op === 'change');
    expect(changed).toHaveLength(1);
    expect(changed[0].before.trim()).toBe(OLD);
    expect(changed[0].after.trim()).toBe(NEW);
  });

  it('keeps a long unchanged stretch between two passages', () => {
    const parts = passages(diffText(`${OLD} ${MENU} ${OLD}`, `${NEW} ${MENU} ${NEW}`).segments);
    expect(parts.map((p) => p.op)).toEqual(['change', 'equal', 'change']);
    expect(parts[1].text).toContain(MENU);
  });

  it('shows each passage under the name of its capture', () => {
    const section = buildTextDiffSection(diffText(OLD, NEW), true);
    const [before, after] = [section.querySelector('del'), section.querySelector('ins')];
    expect(before.textContent).toContain(OLD);
    expect(after.textContent).toContain(NEW);
    expect(section.textContent).toContain('Most of the text is different');
    expect(section.textContent).not.toContain('struck through');
  });

  it('a small change keeps its marked words', () => {
    const section = buildTextDiffSection(diffText('Team plan $49 per month', 'Team plan $59 per month'), false);
    expect(section.querySelector('del').textContent).toBe('removed: $49');
    expect(section.querySelector('ins').textContent).toBe('added: $59');
  });
});

describe('the order of a comparison', () => {
  const order = (text) => ui(['diff_sections'], {}).diff_sections(text);

  it('has the text before the screenshots for a small change, and after them when most of the text differs', () => {
    expect(order(diffText('Team plan $49 per month', 'Team plan $59 per month'))).toEqual(['text', 'screenshots']);
    expect(order(diffText(OLD, NEW))).toEqual(['screenshots', 'text']);
    expect(order(null)).toEqual(['screenshots']);
  });
});
