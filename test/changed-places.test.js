// tva
// The places of a page that a change report shows (phase 0360): up to three,
// those with a price first, and how many there are.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { textChange } from '../src/changed-places.js';
import { diffText } from '../src/diff.js';

const words = (n, word = 'w') => Array.from({ length: n }, (_, i) => `${word}${i}`).join(' ');
const page = (parts) => parts.join(` ${words(12, 'same')} `);
const nows = ({ places }) => places.map(({ after }) => after);

describe('the places of a change', () => {
  it('has the new price before the countdown above it, and keeps the first place in before and after', () => {
    const at = (days, price) => page([`Sale ends in ${days} days Plans and pricing Starter $19 per user`, `Team ${price} per user per month, billed yearly`]);
    const change = textChange(at(8, '$49'), at(6, '$59'));
    expect(change).toMatchObject({ addedWords: 2, removedWords: 2, placeCount: 2 });
    expect(change.places[0].before).toContain('Team $49 per user per month, billed yearly');
    expect(change.places[0].after).toContain('Team $59 per user per month, billed yearly');
    expect(change.places[1].after).toContain('Sale ends in 6 days');
    expect(change.before).toBe(change.places[1].before);
    expect(change.after).toBe(change.places[1].after);
  });

  it('shows three places in the order of the page, and counts them all', () => {
    const names = ['one', 'two', 'three', 'four', 'five'];
    const change = textChange(page(names.map((name) => `old ${name}`)), page(names.map((name) => `new ${name}`)));
    expect(change.placeCount).toBe(5);
    expect(nows(change)).toEqual([expect.stringContaining('new one'), expect.stringContaining('new two'), expect.stringContaining('new three')]);
  });

  it('finds the price that changed far down the page', () => {
    const at = (word, price) => page([...['one', 'two', 'three', 'four'].map((name) => `${word} ${name}`), `Business ${price} a year`]);
    const change = textChange(at('old', '€ 99'), at('new', '€ 129'));
    expect(nows(change)).toEqual([expect.stringContaining('Business € 129 a year'), expect.stringContaining('new one'), expect.stringContaining('new two')]);
  });

  it.each([
    ['$49', '$59'], ['49 €', '59 €'], ['€ 49', '€ 59'], ['USD 49', 'USD 59'], ['49.- CHF', '59.- CHF'], ['1.299,00 kr', '1.399,00 kr'], ['£9.99', '£10.99'],
    ['no price', '$149'], ['49 EUR', 'on request'], ['¥4900', '¥5900'], ['49 USD', '49 EUR'],
  ])('puts %s and %s first', (before, after) => {
    const change = textChange(page(['old top', `Team ${before} here`]), page(['new top', `Team ${after} here`]));
    expect(change.places[0].after).toContain(`Team ${after} here`);
  });

  it('does not take a number next to a price that stayed the same for one', () => {
    const at = (word, n) => page([`${word} top`, `Seats ${n} for everybody at $19 only`]);
    expect(nows(textChange(at('old', 8), at('new', 6)))[0]).toContain('new top');
  });

  it('starts a long passage at its price', () => {
    const change = textChange('Plans end', `Plans ${words(80, 'text')} Business $149 a month ${words(80, 'more')} end`);
    expect(change.placeCount).toBe(1);
    expect(change.places[0].after).toContain('Business $149 a month');
    expect(change.places[0].after.length).toBeLessThanOrEqual(160);
    expect(change.after).toMatch(/^Plans text0 text1/);
  });

  it('is null for the same text, and has no words for a text over 500 KB', () => {
    expect(textChange('same', 'same')).toBeNull();
    expect(textChange('x '.repeat(260 * 1024), 'y')).toEqual({ addedWords: null, removedWords: null, before: null, after: null, places: [], placeCount: null, hiddenOnly: null });
  });

  it('compares without the numbers when asked, and shows the real ones', () => {
    const at = (time, word, price) => page([`It is ${time}`, `Team ${price} ${word}`]);
    const change = textChange(at('12:01', 'monthly', '$49'), at('12:02', 'yearly', '$59'), { ignoreNumbers: true });
    expect(change).toMatchObject({ addedWords: 1, removedWords: 1, placeCount: 1 });
    expect(change.places[0].after).toContain('Team $59 yearly');
    expect(textChange(at('12:01', 'monthly', '$49'), at('12:02', 'monthly', '$59'), { ignoreNumbers: true })).toBeNull();
  });
});

// On Workers the clock stands still while code computes, so a time limit never ends a comparison
describe('a page that was rewritten, without a clock', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('still finds the price among 40,000 new words', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const at = (word, price) => `${words(20_000, word)} Our prices in detail Business ${price} a year for each of your teams ${words(20_000, `${word}b`)}`;
    const change = textChange(at('old', '$99'), at('new', '$129'));
    expect(change).toMatchObject({ addedWords: 40_001, removedWords: 40_001, placeCount: 3 });
    expect(change.places[0].after).toContain('Business $129 a year');
  });

  it('is compared by the page that shows two captures too', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const vocabulary = words(3000, 'v').split(' ');
    const mixed = (step) => Array.from({ length: 30_000 }, (_, i) => vocabulary[(i * step) % 2999]).join(' ');
    const { changed, segments } = diffText(`Start ${mixed(7)} end`, `Start ${mixed(11)} end`);
    expect(changed).toBe(true);
    expect(segments[0]).toMatchObject({ op: 'equal' });
  });
});
