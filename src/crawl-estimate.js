// tva
/*
 * crawl-estimate.js -- what a crawl costs at most and how long it takes (spec
 * section 3.9).
 *
 * Tests: test/crawl-settings.test.js
 */

import { calculateCharges, EIDAS_UNIT_PRICE_EUR, EIDAS_FREE_LIMIT } from './pricing.js';

const cents = (amount) => Math.round(amount * 100) / 100;

/**
 * What a number of captures adds to the bill of this month.
 *
 * @param {number} captures
 * @param {{ captureCount: number, pendingCount: number, qualifiedCount: number }} usage  Of this month
 * @param {boolean} qualified  Whether the captures get qualified timestamps
 * @returns {{ currency: 'EUR', amount: number, qualifiedTimestamps: number }}
 *   amount: for the captures. qualifiedTimestamps: for the timestamps, on top of it
 */
export function estimateCost(captures, { captureCount, pendingCount, qualifiedCount }, qualified) {
  const used = captureCount + pendingCount;
  const paidTimestamps = (count) => Math.max(0, count - EIDAS_FREE_LIMIT);
  const timestamps = qualified ? paidTimestamps(qualifiedCount + captures) - paidTimestamps(qualifiedCount) : 0;
  return {
    currency: 'EUR',
    amount: cents(calculateCharges(used + captures).amount - calculateCharges(used).amount),
    qualifiedTimestamps: cents(timestamps * EIDAS_UNIT_PRICE_EUR),
  };
}

/**
 * How long starting the pages takes: the account's pace for all of them, and
 * for each host the pace of the host.
 *
 * @param {{ pages: number, perMinute: number }[]} hosts  perMinute: Infinity without a limit
 * @param {number} accountPerMinute
 * @returns {number}  Minutes, at least 1
 */
export function minutesFor(hosts, accountPerMinute) {
  const all = hosts.reduce((n, host) => n + host.pages, 0) / accountPerMinute;
  return Math.max(1, Math.ceil(Math.max(all, ...hosts.map((host) => host.pages / host.perMinute))));
}
