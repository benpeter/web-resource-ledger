// tva
// The GitHub Actions guide has two lines that turn changed files into page
// paths. Git prints a name such as preisübersicht.md in quotes with octal
// codes unless core.quotePath is off, and the hook can't use that (phase
// 0351). This runs the lines of the guide in a repository with such a file.
import { execFileSync } from 'child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, it, expect } from 'vitest';

const guide = readFileSync(join(import.meta.dirname, '..', 'site', 'content', 'github-actions.md'), 'utf8');

describe('the GitHub Actions guide', () => {
  it('turns changed files into paths, umlauts included', () => {
    const lines = guide.match(/^ *git .*diff --name-only[^\n]*\\\n[^\n]*> pages\.txt$/m)?.[0];
    expect(lines).toBeTruthy();
    const dir = mkdtempSync(join(tmpdir(), 'wrl-guide-'));
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, encoding: 'utf8' }).trim();
    try {
      git('init', '-q');
      git('commit', '-q', '--allow-empty', '-m', 'first');
      const before = git('rev-parse', 'HEAD');
      mkdirSync(join(dir, 'content', 'blog'), { recursive: true });
      for (const name of ['hero.md', 'preisübersicht.md', 'über uns.md', 'blog/index.md']) writeFileSync(join(dir, 'content', name), 'text\n');
      git('add', '.');
      git('commit', '-q', '-m', 'second');
      execFileSync('bash', ['-c', lines], { cwd: dir, env: { ...process.env, BEFORE: before, GITHUB_SHA: git('rev-parse', 'HEAD') } });
      expect(readFileSync(join(dir, 'pages.txt'), 'utf8').trim().split('\n').sort()).toEqual(['/blog/', '/hero/', '/preisübersicht/', '/über uns/']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
