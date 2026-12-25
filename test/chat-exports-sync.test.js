// tva
// The docs page on your own files, such as chat exports (phase 0298), says what a file record shows and
// what it doesn't. This holds its sentences on evidence and on other people's
// data, checks that the dashboard's "How to export from ..." links have a
// heading to land on, and that no public text claims more than WRL does.
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { describe, it, expect } from 'vitest';

const root = join(import.meta.dirname, '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const page = () => read('site/content/chat-exports.md');
const oneLine = (text) => text.replace(/\s+/g, ' ');

function textFiles(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return textFiles(path);
    return /\.(md|njk|html|txt|js)$/.test(entry.name) ? [path] : [];
  });
}

describe('docs page on chat exports', () => {
  it('says what a record shows and what it does not', () => {
    const text = oneLine(page());
    expect(text).toContain('An account holder gave WRL this SHA-256 hash. WRL signed it at this time, and an independent timestamp authority confirmed the time. A file that has this hash existed at that time and has not changed since.');
    for (const limit of ['who wrote the messages', 'where the file comes from', 'complete', 'nobody edited it before']) {
      expect(text.toLowerCase()).toContain(limit);
    }
    expect(text).toContain('someone can edit a chat export and then record it');
  });

  it('tells readers about other people\'s data and asks what they need', () => {
    const text = oneLine(page());
    expect(text).toContain("Chats contain other people's personal data. Make sure you are allowed to export and keep them. At work, ask your data protection officer, and in Germany also the works council.");
    expect(text).toContain('Do you need WRL to fetch messages from Slack or Teams?');
    expect(text).toContain('mailto:hello@webresourceledger.com');
  });

  it('has a heading for every app the dashboard links to', () => {
    const apps = read('src/ui/ui-records.js').match(/var RECORDS_APPS = \{([\s\S]*?)\};/)[1];
    const names = [...apps.matchAll(/: '([^']+)'/g)].map((m) => m[1]).filter((name) => !['Other', 'Web page'].includes(name));
    expect(names).toHaveLength(9);
    const headings = [...page().matchAll(/^#+ (.+)$/gm)].map((m) => m[1]);
    expect(names.filter((name) => !headings.includes(name))).toEqual([]);
  });
});

// Phase 0332: the page has what the form links to, and the words WRL signs
describe('docs on a saved web page', () => {
  it('has the section the form links to, and quotes the signed statement', () => {
    expect(read('src/ui/ui-records.js')).toContain("'save-a-web-page'");
    expect(page()).toMatch(/^## Save a web page$/m);
    const statement = read('src/records.js').match(/const WEBPAGE_STATEMENT = ([\s\S]*?);\n/)[1].split('\n').map((line) => line.match(/'(.*)'/)[1]).join('');
    expect(statement).toContain('WRL did not open the page');
    expect(statement.length).toBeLessThan(500); // what @w-r-l/verify prints
    expect(oneLine(page())).toContain(statement);
  });

  it('never calls it a capture', () => {
    expect(read('src/records.js').match(/const WEBPAGE_STATEMENT = ([\s\S]*?);\n/)[1]).not.toMatch(/captur/i);
  });
});

describe('claims about chats', () => {
  it('no public text says more than a record shows', () => {
    const files = [
      ...textFiles('site/content'), ...textFiles('landing/public'), ...textFiles('src/ui'),
      'README.md', 'openapi.yaml', 'src/mcp.js', 'src/records.js', 'packages/verify/README.md',
    ];
    expect(files.length).toBeGreaterThan(60);
    const never = /archives slack|captures teams|slack integration|proves who wrote it|court-proof|compliant with 17a-4/i;
    expect(files.filter((path) => never.test(oneLine(read(path))))).toEqual([]);
  });
});
