// tva
/**
 * Whether another attempt at a failed capture can help: when WRL itself calls the
 * failure one that passes (retryable), or used all its attempts on it, which is
 * what these texts say.
 *
 * MCP and the dashboard ask it. The dashboard takes the source of this function
 * (ui-detail.js), so it uses nothing from outside.
 *
 * Tests: test/ui-own-files.test.js, test/mcp.test.js
 *
 * @param {{ error?: string | null, retryable?: boolean }} capture
 * @returns {boolean}
 */
export function worthTryingAgain({ error, retryable }) {
  return Boolean(retryable) || /(WRL tried \d+ times\.|failed \d+ times without a recorded reason\.)$/.test(error || '');
}
