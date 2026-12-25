// tva
/*
 * search-index.js -- the write side of the search (phase 0338). Who reads the
 * index: search.js. What it holds and what empties it: migration 0041.
 *
 * Tests: test/search-text.test.js
 */

// The part of a page's text that is searched, in characters
export const MAX_SEARCH_TEXT = 100_000;

/**
 * Puts the text of a finished capture into the index, unless the account has a
 * capture with the same text in it. The capture has to have its text_hash.
 */
export async function indexText(env, captureId, text) {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO search_texts (tenant_id, text_hash)
       SELECT tenant_id, text_hash FROM captures WHERE id = ? AND text_hash IS NOT NULL
       ON CONFLICT DO NOTHING`,
    ).bind(captureId),
    env.DB.prepare(
      `INSERT INTO search_index (rowid, tenant, text)
       SELECT s.id, 't' || lower(hex(s.tenant_id)), ? FROM captures c
       JOIN search_texts s ON s.tenant_id = c.tenant_id AND s.text_hash = c.text_hash
       WHERE c.id = ? AND NOT EXISTS (SELECT 1 FROM search_index WHERE rowid = s.id)`,
    ).bind(text.slice(0, MAX_SEARCH_TEXT), captureId),
  ]);
}
