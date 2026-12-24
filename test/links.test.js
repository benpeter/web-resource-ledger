// tva
// Links of a captured page (spec section 3.3): read from the rendered HTML the
// capture stored, not fetched again.
import { describe, it, expect } from 'vitest';
import { extractLinks, MAX_LINKS_PER_PAGE } from '../src/links.js';

const BASE = 'https://example.com/blog/post';
const links = (html, base = BASE) => extractLinks(new Response(html), base);

describe('extractLinks', () => {
  it('resolves absolute, relative and protocol-relative links', async () => {
    expect(await links(`
      <a href="https://example.com/abs">a</a>
      <a href="next">b</a>
      <a href="/root">c</a>
      <a href="../up/">d</a>
      <a href="?page=2">e</a>
      <a href="//other.example/x">f</a>`)).toEqual([
      'https://example.com/abs',
      'https://example.com/blog/next',
      'https://example.com/root',
      'https://example.com/up/',
      'https://example.com/blog/post?page=2',
      'https://other.example/x',
    ]);
  });

  it('starts from the address it is given, so /blog and /blog/ differ', async () => {
    expect(await links('<a href="post-1">x</a>', 'https://example.com/blog')).toEqual(['https://example.com/post-1']);
    expect(await links('<a href="post-1">x</a>', 'https://example.com/blog/')).toEqual(['https://example.com/blog/post-1']);
  });

  it('starts from the first base element, wherever it is in the page', async () => {
    expect(await links('<head><base href="/en/"><base href="/de/"></head><a href="a">x</a>')).toEqual(['https://example.com/en/a']);
    expect(await links('<a href="a">x</a><base href="https://cdn.example/dir/">')).toEqual(['https://cdn.example/dir/a']);
    expect(await links('<base target="_top"><base href="/en/"><a href="a">x</a>')).toEqual(['https://example.com/en/a']);
    expect(await links('<base href="javascript:alert(1)"><a href="a">x</a>')).toEqual(['https://example.com/blog/a']);
  });

  it('decodes entities in the address', async () => {
    expect(await links('<a href="/s?a=1&amp;b=2&#x26;c=3">x</a>')).toEqual(['https://example.com/s?a=1&b=2&c=3']);
  });

  it('reads areas, frames and iframes', async () => {
    expect(await links('<map><area href="/area"></map><iframe src="/in"></iframe>')).toEqual(['https://example.com/area', 'https://example.com/in']);
    expect(await links('<html><frameset cols="20%,80%"><frame src="nav.htm"><frame src="main.htm"></frameset></html>')).toEqual([
      'https://example.com/blog/nav.htm', 'https://example.com/blog/main.htm',
    ]);
  });

  it('ignores links in comments, scripts and text', async () => {
    expect(await links(`<!-- <a href="/comment">x</a> -->
      <script>document.write('<a href="/script">x</a>')</script>
      <style>/* <a href="/style"> */</style><textarea><a href="/textarea">x</a></textarea>
      <a href="/yes">x</a>`)).toEqual(['https://example.com/yes']);
  });

  it('ignores addresses that are not web pages, and links within the page', async () => {
    expect(await links(`<a href="mailto:a@example.com">1</a><a href="javascript:void(0)">2</a>
      <a href=" java\nscript:alert(1)">3</a><a href="data:text/html,x">4</a><a href="tel:+1">5</a>
      <a href="ftp://example.com/">6</a><a href="#top">7</a><a href="">8</a><a>9</a>
      <a href="http://[broken">10</a><iframe src="about:blank"></iframe>`)).toEqual([]);
  });

  it('gives each address once, without its fragment', async () => {
    expect(await links('<a href="/a#one">x</a><a href="/a#two">x</a><a href=" /a ">x</a>')).toEqual(['https://example.com/a']);
  });

  it('drops an address with a user name or password', async () => {
    expect(await links('<a href="https://user:pw@example.com/">x</a><a href="/ok">x</a>')).toEqual(['https://example.com/ok']);
  });

  it('stops at 5,000 different links', async () => {
    const html = Array.from({ length: MAX_LINKS_PER_PAGE + 50 }, (_, i) => `<a href="/p${i}">x</a>`).join('');
    const found = await links(html);
    expect(MAX_LINKS_PER_PAGE).toBe(5000);
    expect(found).toHaveLength(5000);
    expect(found.at(-1)).toBe('https://example.com/p4999');
  });

  it('skips addresses longer than a capture URL may be', async () => {
    const html = `<a href="/${'a'.repeat(3000)}">x</a><a href="data:image/png;base64,${'A'.repeat(200000)}">x</a><a href="/ok">x</a>`;
    expect(await links(html)).toEqual(['https://example.com/ok']);
  });

  it('reads a page with 200,000 links to the same places in reasonable time', async () => {
    const html = '<a href="/a">x</a><a href="mailto:x@y.z">x</a>'.repeat(100000);
    const start = Date.now();
    expect(await links(html)).toEqual(['https://example.com/a']);
    expect(Date.now() - start).toBeLessThan(5000);
  });
});
