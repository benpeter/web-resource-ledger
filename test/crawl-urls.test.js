// tva
// Which addresses a crawl takes (spec sections 3.2 and 3.4): when two are the
// same page, what is in scope, and what is left out before capturing.
import { describe, it, expect } from 'vitest';
import { urlKey, captureAddress, crawlScope, leftOutReason, cleanPathPrefix } from '../src/crawl-urls.js';

const same = (a, b) => expect(urlKey(a), `${a} and ${b}`).toBe(urlKey(b));
const different = (a, b) => expect(urlKey(a), `${a} and ${b}`).not.toBe(urlKey(b));

describe('urlKey -- when two addresses are the same page', () => {
  it('ignores the fragment, the scheme, the default port and www', () => {
    same('https://example.com/a#x', 'https://example.com/a');
    same('http://example.com/a', 'https://example.com/a');
    same('https://example.com:443/a', 'http://example.com:80/a');
    same('https://www.example.com/a', 'https://example.com/a');
    same('https://EXAMPLE.com./a', 'https://example.com/a');
    different('https://example.com:8443/a', 'https://example.com/a');
    different('https://blog.example.com/a', 'https://example.com/a');
    different('https://example.com/A', 'https://example.com/a');
  });

  it('ignores one trailing slash and an index file', () => {
    same('https://example.com/blog/', 'https://example.com/blog');
    same('https://example.com', 'https://example.com/');
    for (const file of ['index.html', 'index.htm', 'index.php', 'default.asp', 'default.aspx', 'Index.HTM']) {
      same(`https://example.com/blog/${file}`, 'https://example.com/blog/');
    }
    same('https://example.com/index.php?p=1', 'https://example.com/?p=1');
    different('https://example.com/blog//', 'https://example.com/blog');
    different('https://example.com/my-index.html', 'https://example.com/');
    different('https://example.com/index.html/x', 'https://example.com/x');
  });

  it('ignores tracking and session parameters', () => {
    for (const p of ['utm_source=x', 'utm_id=1', 'gclid=1', 'fbclid=1', 'msclkid=1', 'mc_cid=1', 'mc_eid=1', '_ga=1', '_gl=1', 'PHPSESSID=1', 'jsessionid=1', 'sid=1']) {
      same(`https://example.com/a?${p}`, 'https://example.com/a');
      same(`https://example.com/a?b=1&${p}&c=2`, 'https://example.com/a?b=1&c=2');
    }
    same('https://example.com/a;jsessionid=0A1B2C?b=1', 'https://example.com/a?b=1');
    different('https://example.com/a?side=1', 'https://example.com/a');
    different('https://example.com/a?p=1', 'https://example.com/a?p=2');
  });

  it('ignores the order of the other parameters', () => {
    same('https://example.com/a?b=1&c=2', 'https://example.com/a?c=2&b=1');
    same('https://example.com/a?', 'https://example.com/a');
    different('https://example.com/a?b=1&c=2', 'https://example.com/a?b=2&c=1');
  });

  it('keeps an address with a host that starts with www and has nothing else to strip', () => {
    different('https://www.com/', 'https://com/');
  });
});

describe('captureAddress -- the address WRL captures', () => {
  it('is the one it found, without fragment, tracking and session parameters', () => {
    expect(captureAddress('https://www.example.com/a/?utm_source=x&b=2&a=1#top')).toBe('https://www.example.com/a/?b=2&a=1');
    expect(captureAddress('https://example.com/a?fbclid=1')).toBe('https://example.com/a');
    expect(captureAddress('https://example.com/a;jsessionid=0A1B?x=%20y+z')).toBe('https://example.com/a?x=%20y+z');
    expect(captureAddress('http://example.com/index.html')).toBe('http://example.com/index.html');
  });
});

describe('crawlScope', () => {
  it('host: the host of each start address and its www twin', () => {
    const inScope = crawlScope({ scope: 'host', startUrls: ['https://www.example.com/x', 'https://other.example/'], pathPrefix: null });
    expect(inScope('https://example.com/a')).toBe(true);
    expect(inScope('http://www.example.com/a')).toBe(true);
    expect(inScope('https://other.example/a')).toBe(true);
    expect(inScope('https://www.other.example/a')).toBe(true);
    expect(inScope('https://blog.example.com/a')).toBe(false);
    expect(inScope('https://example.org/a')).toBe(false);
    expect(inScope('https://example.com:8443/a')).toBe(false);
    expect(inScope('https://example.com.evil.example/a')).toBe(false);
  });

  it('subdomains: the start host without www and everything below it, never the parent or a neighbour', () => {
    const inScope = crawlScope({ scope: 'subdomains', startUrls: ['https://physics.example.edu/'], pathPrefix: null });
    expect(inScope('https://physics.example.edu/a')).toBe(true);
    expect(inScope('https://lab.physics.example.edu/a')).toBe(true);
    expect(inScope('https://www.physics.example.edu/a')).toBe(true);
    expect(inScope('https://example.edu/a')).toBe(false);
    expect(inScope('https://chemistry.example.edu/a')).toBe(false);
    expect(inScope('https://astrophysics.example.edu/a')).toBe(false);

    const www = crawlScope({ scope: 'subdomains', startUrls: ['https://www.example.com/'], pathPrefix: null });
    expect(www('https://shop.example.com/')).toBe(true);
    const pages = crawlScope({ scope: 'subdomains', startUrls: ['https://me.github.io/'], pathPrefix: null });
    expect(pages('https://you.github.io/')).toBe(false);
  });

  it('subdomains: a start host such as www.com does not cover a whole top-level domain', () => {
    const inScope = crawlScope({ scope: 'subdomains', startUrls: ['https://www.com/'], pathPrefix: null });
    expect(inScope('https://www.com/a')).toBe(true);
    expect(inScope('https://example.com/')).toBe(false);
  });

  it('pathPrefix: applies to the path on all hosts in scope, by characters', () => {
    const inScope = crawlScope({ scope: 'subdomains', startUrls: ['https://example.com/blog/'], pathPrefix: '/blog' });
    expect(inScope('https://example.com/blog/a')).toBe(true);
    expect(inScope('https://example.com/blogroll')).toBe(true);
    expect(inScope('https://news.example.com/blog/a')).toBe(true);
    expect(inScope('https://example.com/about')).toBe(false);
    expect(inScope('https://example.com/a?x=/blog')).toBe(false);
  });
});

describe('cleanPathPrefix', () => {
  it('writes the prefix the way addresses have it', () => {
    expect(cleanPathPrefix('/blog/')).toBe('/blog/');
    expect(cleanPathPrefix('/über uns/')).toBe('/%C3%BCber%20uns/');
    expect(cleanPathPrefix('/a/../b/')).toBe('/b/');
    expect(cleanPathPrefix('//evil.example/')).toBe('//evil.example/');
  });
});

describe('leftOutReason -- left out before capturing', () => {
  const reason = (path) => leftOutReason(`https://example.com${path}`);

  it('file_type: images, sound, video, archives, installers, fonts, styles, scripts and feeds', () => {
    for (const ext of ['png', 'JPG', 'svg', 'webp', 'mp3', 'mp4', 'zip', 'tar.gz', 'exe', 'dmg', 'woff2', 'css', 'js', 'rss', 'atom', 'xml']) {
      expect(reason(`/files/x.${ext}`), ext).toBe('file_type');
    }
    expect(reason('/img/x.png?w=200')).toBe('file_type');
  });

  it('takes pages, PDF and office files', () => {
    for (const path of ['/', '/a', '/a.html', '/a.php', '/a.aspx', '/report.pdf', '/x.docx', '/x.xlsx', '/x.pptx', '/v1.2/notes', '/example.js/guide', '/?file=x.png']) {
      expect(reason(path), path).toBeNull();
    }
  });

  it('trap: a path that repeats itself, is very deep or very long', () => {
    expect(reason('/a/b/a/b/a')).toBe('trap');
    expect(reason('/a/b/a/b')).toBeNull();
    expect(reason('/a//b//c//d')).toBeNull();
    expect(reason(`/${Array.from({ length: 21 }, (_, i) => `s${i}`).join('/')}`)).toBe('trap');
    expect(reason(`/${Array.from({ length: 20 }, (_, i) => `s${i}`).join('/')}`)).toBeNull();
    expect(reason(`/${'a'.repeat(2048)}`)).toBe('trap');
  });

  it('action_link: sign-in, API and shop links', () => {
    for (const path of ['/wp-login.php', '/blog/wp-login.php?redirect_to=x', '/xmlrpc.php', '/wp-json/wp/v2/posts', '/cdn-cgi/l/email-protection', '/post?replytocom=5', '/shop?add-to-cart=7', '/?action=logout&x=1']) {
      expect(reason(path), path).toBe('action_link');
    }
    expect(reason('/wp-login-help')).toBeNull();
    expect(reason('/?action=view')).toBeNull();
    expect(reason('/about-wp-json/')).toBeNull();
  });
});
