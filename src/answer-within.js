// tva
/**
 * Waits for a call to the browser, for a limited time. A page that keeps the
 * browser busy can leave a call unanswered for minutes (backlog #102, #105).
 *
 * @template T
 * @param {Promise<T>} call
 * @param {number} maxMs
 * @param {string} message  Error message when the time is up
 * @returns {Promise<T>}
 */
export function answerWithin(call, maxMs, message) {
  let timer;
  return Promise.race([
    call,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), maxMs);
    }),
  ]).finally(() => clearTimeout(timer));
}
