// tva
/**
 * Sites PR 35: the Captures form's sitemap import led site owners to one-off
 * captures without saying that Sites keeps a site's record current, and MCP's
 * check_site said a check starts "within a few minutes" where the API, docs
 * and dashboard say "within about a minute".
 */

import { describe, it, expect } from 'vitest';
import { SUBMIT_VIEW_JS } from '../src/ui/ui-submit.js';

describe('pointers to Sites', () => {
  it('the bulk capture form points site owners to Sites', () => {
    expect(SUBMIT_VIEW_JS).toContain('Recording your own site?');
    expect(SUBMIT_VIEW_JS).toContain("'#/sites'");
  });
});
