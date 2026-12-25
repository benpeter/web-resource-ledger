// tva
// What is wrong with a capture that is complete, in words (phase 0322).
import { describe, it, expect } from 'vitest';
import { captureWarnings } from '../src/capture-warnings.js';
import { pageTitle } from '../src/page-title.js';
import { readableUrl } from '../src/readable-url.js';

const labels = (record) => captureWarnings(record).map((w) => w.label);
const texts = (record) => captureWarnings(record).map((w) => w.text);

describe('captureWarnings', () => {
  it('has nothing to say about a page that came through', () => {
    expect(captureWarnings({ renderQuality: 'full', render: { httpStatus: 200, screenshotClipped: false, overlayCoverage: 0.12 } })).toEqual([]);
    expect(captureWarnings({ renderQuality: null, render: null })).toEqual([]);
    expect(captureWarnings({})).toEqual([]);
  });

  it('names the error status the site answered with', () => {
    expect(captureWarnings({ render: { httpStatus: 403 } })).toEqual([{
      code: 'http_error', label: 'HTTP 403',
      text: 'The site answered with HTTP 403, so the capture can show an error page or a block page.',
    }]);
    expect(labels({ render: { httpStatus: 399 } })).toEqual([]);
  });

  it('says that the page asked for a login, and does not count the dialog twice', () => {
    expect(labels({ render: { loginWall: 'dialog', overlayCoverage: 1 } })).toEqual(['Login asked for']);
    expect(texts({ render: { loginWall: 'dialog' } })).toEqual(['A login dialog was open over the page. WRL does not sign in.']);
    expect(texts({ render: { loginWall: 'form' } })).toEqual(['The page is a login form. WRL does not sign in.']);
    expect(labels({ render: { loginWall: 'other' } })).toEqual([]);
  });

  it('says that something covered the page, and how much', () => {
    expect(captureWarnings({ render: { overlayCoverage: 1 } })).toEqual([{
      code: 'covered', label: 'Page covered', text: 'A popup or another fixed element covered 100% of the window in the screenshot.',
    }]);
    expect(labels({ render: { overlayCoverage: 0.3 } })).toEqual(['Page partly covered']);
    const popup = { pressed: 'Escape', closed: true };
    expect(texts({ render: { overlayCoverage: 1, popup: { ...popup, screenshotHeight: 8000 } } }))
      .toEqual(['A popup or another fixed element covered 100% of the window in the screenshot. WRL then pressed Escape, and another screenshot shows the page without it.']);
    expect(labels({ render: { overlayCoverage: 0.29 } })).toEqual([]);
  });

  it('says that the screenshot stops before the end of the page', () => {
    expect(captureWarnings({ render: { screenshotClipped: true, screenshotHeight: 8000, pageHeight: 20694 } })).toEqual([{
      code: 'top_only', label: 'Top of the page only', text: 'The screenshot shows the top 8,000 px of a 20,694 px page. The HTML has the whole page.',
    }]);
    expect(texts({ render: { screenshotClipped: true, screenshotHeight: 8000 } }))
      .toEqual(['The screenshot shows the top 8,000 px of the page. The HTML has the whole page.']);
  });

  it('says how much of a box that scrolls the screenshot shows (phase 0373)', () => {
    expect(captureWarnings({ renderQuality: 'full', render: { screenshotClipped: false, scrollBox: { shown: 612, height: 2575 } } })).toEqual([{
      code: 'inner_scroll', label: 'Part not shown',
      text: 'The page has a box that scrolls, and the screenshot shows 612 of the 2,575 px in it. The HTML has the rest if the page had loaded it.',
    }]);
  });

  it('says why a capture is partial', () => {
    expect(labels({ renderQuality: 'partial', render: null })).toEqual(['Partial']);
    expect(texts({ renderQuality: 'partial', render: { timedOut: true, subresourceLimitReached: true } }))
      .toEqual(['The page did not finish loading in time, so content that loads late can be missing.']);
    expect(texts({ renderQuality: 'partial', render: { subresourceLimitReached: true } }))
      .toEqual(['The page made more requests than WRL allows, so content that loads late can be missing.']);
    expect(texts({ renderQuality: 'partial', render: { sizeLimitReached: true } }))
      .toEqual(['The page loaded more data than WRL allows, so content that loads late can be missing.']);
    expect(texts({ renderQuality: 'partial', render: { screenshotFallback: 'earlier' } }))
      .toEqual(['The page stopped answering, so the screenshot and the HTML are from the moment before that.']);
    expect(texts({ renderQuality: 'partial', render: { screenshotFallback: 'window' } }))
      .toEqual(['The browser could not take a screenshot of the whole page, so it shows only the part that was in the window.']);
  });

  it('says which part of the screenshot is blank, and nothing more when only that makes it partial', () => {
    const screenshotBlank = [{ from: 752, to: 6361 }];
    expect(captureWarnings({ renderQuality: 'partial', render: { screenshotBlank } })).toEqual([{
      code: 'blank_part', label: 'Blank part', text: 'The screenshot is blank from 752 to 6,361 px, although the page has text there. The HTML has that text.',
    }]);
    expect(labels({ renderQuality: 'partial', render: { screenshotBlank, timedOut: true } })).toEqual(['Blank part', 'Partial']);
  });

  it('lists all of them, the ones that matter most first', () => {
    expect(captureWarnings({
      renderQuality: 'partial', render: { httpStatus: 404, loginWall: 'form', overlayCoverage: 0.5, screenshotClipped: true, screenshotHeight: 8000, pageHeight: 9000 },
    }).map((w) => w.code)).toEqual(['http_error', 'login', 'covered', 'top_only', 'partial']);
  });
});

describe('pageTitle', () => {
  it('reads the title of the head as text on one line', () => {
    expect(pageTitle('<html><head><title>\n  Tom &amp; Jerry &lt;3\n</title></head><body></body></html>')).toBe('Tom & Jerry <3');
    expect(pageTitle('<html><head><TITLE lang="ru">Ледокол &#8211; новости</TITLE></head></html>')).toBe('Ледокол – новости');
  });

  it('is null without one, and never the title of a drawing in the body', () => {
    expect(pageTitle('<html><head></head><body><svg><title>Menu</title></svg></body></html>')).toBeNull();
    expect(pageTitle('<html><head><title>  </title></head></html>')).toBeNull();
    expect(pageTitle(undefined)).toBeNull();
  });

  it('drops characters that turn the text around, and cuts a long one', () => {
    expect(pageTitle('<head><title>abc\u202Egpj.exe\u2066\u0007</title></head>')).toBe('abcgpj.exe');
    const long = pageTitle(`<head><title>${'x'.repeat(5000)}</title></head>`);
    expect(long).toBe('x'.repeat(299) + '…');
  });
});

describe('readableUrl', () => {
  it('shows letters of other scripts as letters', () => {
    expect(readableUrl('https://ru.wikipedia.org/wiki/%D0%9B%D0%B5%D0%B4%D0%BE%D0%BA%D0%BE%D0%BB?q=%d0%b0#%D0%B1'))
      .toBe('https://ru.wikipedia.org/wiki/Ледокол?q=а#б');
    expect(readableUrl('https://ar.example/%D9%85%D8%B1%D8%AD%D8%A8%D8%A7/1')).toBe('https://ar.example/مرحبا/1');
    expect(readableUrl('https://hi.example/%E0%A4%B9%E0%A4%BF')).toBe('https://hi.example/हि');
  });

  it('leaves what could mislead as it is written', () => {
    for (const url of [
      'https://example.com/a%20b%2Fc%3Fd%26e%23f%25D0',   // means something in an address
      'https://example.com/%E2%80%AEgpj.exe',             // turns the text around
      'https://example.com/%E2%80%8B%E3%85%A4%C2%A0',     // cannot be seen
      'https://example.com/%E2%88%95%EF%BC%8F',           // looks like a slash
      'https://example.com/%FF%D0',                       // is not text
      'https://xn--80ak6aa92e.com/',                      // a host that would look like apple.com
      'https://example.com/plain',
    ]) expect(readableUrl(url)).toBe(url);
  });

  it('works on its own, as the dashboard takes its source', () => {
    // eslint-disable-next-line no-new-func
    const inPage = new Function(`return ${readableUrl.toString()}`)();
    expect(inPage('https://e.org/%C3%BC%20%E2%80%AE')).toBe('https://e.org/ü%20%E2%80%AE');
  });
});
