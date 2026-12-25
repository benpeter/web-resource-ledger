// tva
/**
 * browser.js -- the browser of the integration tests
 *
 * A browser stays open for two minutes after a test. Each test used to start one of its own,
 * so CI's machine ran dozens of them at once and new ones didn't start in time.
 */

import { env } from 'cloudflare:test';
import { acquire, connect, sessions } from '@cloudflare/playwright';

/** A free browser of the pool, or a new one, the way getOrCreateSession() chooses. The caller closes it. */
export async function openBrowser() {
  const free = (await sessions(env.BROWSER)).filter((session) => !session.connectionId);
  for (const { sessionId } of free) {
    try {
      return await connect(env.BROWSER, sessionId);
    } catch (err) {
      console.warn('This browser has ended, trying the next one:', err.message);
    }
  }
  const { sessionId } = await acquire(env.BROWSER, { keep_alive: 120000 });
  return connect(env.BROWSER, sessionId);
}

/**
 * Puts a browser that answers into the pool. miniflare doesn't implement limits(), so
 * getOrCreateSession() fails when it finds no free browser there.
 */
export async function ensureBrowserSession() {
  await (await openBrowser()).close();
}
