// tva
// The captures of this extension, from "waiting" to a result. Runs in the
// service worker, which Chrome may stop at any time, so all state is saved:
//
//   { items, notBefore, step, perMinute, failures, needsKey }
//
// An item's state: queued -> sending -> capturing -> done | failed (reason).
//
// WRL counts a batch as a whole against a fixed clock minute and refuses all of
// it when it doesn't fit, so `step` is how many pages the next batch may have
// and `notBefore` when it may go.
import { quotaReason, reasonFor } from './reasons.js';

export const DEFAULT_PER_MINUTE = 10;
const MAX_BATCH = 20;
const MAX_ITEMS = 200;
const MAX_OFFLINE = 5;
const MINUTE = 60_000;
const POLL_MS = 10_000;
const SLOW_POLL_MS = 30_000;
const SLOW_AFTER_MS = 3 * MINUTE;
const GIVE_UP_AFTER_MS = 60 * MINUTE;

const running = (item) => item.state === 'queued' || item.state === 'sending' || item.state === 'capturing';

export function createQueue({ load, save, api, getKey, now = Date.now, newId = () => crypto.randomUUID() }) {
  const inFlight = new Set(); // items this service worker is sending right now
  let writing = Promise.resolve();
  let current = null;

  // One read-modify-write at a time.
  function update(change) {
    const result = writing.then(async () => {
      const state = { items: [], notBefore: 0, step: DEFAULT_PER_MINUTE, failures: 0, needsKey: false, ...await load() };
      const value = change(state);
      await save(state);
      return value;
    });
    writing = result.catch(() => {});
    return result;
  }

  function finish(item, state, reason) {
    item.state = state;
    item.doneAt = now();
    if (reason) item.reason = reason;
  }

  const waiting = (state) => state.items.filter((item) => item.state === 'queued');

  async function takeBatch(hasKey) {
    return update((state) => {
      // Left over from a service worker that was stopped while it was sending.
      for (const item of state.items) {
        if (item.state === 'sending' && !inFlight.has(item.id)) finish(item, 'failed', { key: 'failNoAnswer' });
      }
      const queued = waiting(state);
      if (queued.length === 0) return null;
      if (!hasKey) state.needsKey = true;
      if (state.needsKey || state.notBefore > now()) return null;
      const { qualified } = queued[0];
      const batch = [];
      for (const item of queued) {
        if (item.qualified !== qualified || batch.length === state.step) break;
        item.state = 'sending';
        inFlight.add(item.id);
        batch.push({ id: item.id, url: item.url });
      }
      return { batch, qualified };
    });
  }

  function applyAnswer(state, sent, answer) {
    const items = sent.map(({ id }) => state.items.find((item) => item.id === id)).filter(Boolean);
    const again = () => items.forEach((item) => { item.state = 'queued'; });
    const failAll = (reason) => [...items, ...waiting(state)].forEach((item) => finish(item, 'failed', reason));

    if (answer.error) {
      if (answer.error.name === 'TimeoutError') {
        items.forEach((item) => finish(item, 'failed', { key: 'failNoAnswer' }));
        return;
      }
      state.failures += 1;
      state.notBefore = now() + MINUTE;
      again();
      if (state.failures >= MAX_OFFLINE) {
        state.failures = 0;
        failAll({ key: 'failOffline' });
      }
      return;
    }

    const { status, body, limit, remaining, reset, retryAfter } = answer;
    state.failures = 0;
    if (limit) state.perMinute = limit;
    const fullStep = Math.min(limit || DEFAULT_PER_MINUTE, MAX_BATCH);

    if (status === 207) {
      items.forEach((item, i) => {
        const result = body.items[i];
        if (result?.status === 202) {
          Object.assign(item, { state: 'capturing', captureId: result.id, sentAt: now(), askedAt: now() });
        } else {
          finish(item, 'failed', reasonFor(result?.status ?? 500, result?.error));
        }
      });
      state.step = remaining > 0 ? Math.min(remaining, MAX_BATCH) : fullStep;
      state.notBefore = remaining === 0 ? now() + (reset ?? 60) * 1000 : 0;
      return;
    }

    if (status === 401) {
      state.needsKey = true;
      again();
      return;
    }

    if (status === 429 && body?.limitType === 'quota') {
      const { quota } = body;
      const left = quota.resource === 'captures' ? quota.limit - quota.used : 0;
      if (left > 0 && left < items.length) {
        state.step = left;
        again();
      } else {
        failAll(quotaReason(quota));
      }
      return;
    }

    if (status === 429 || (status === 503 && retryAfter)) {
      state.step = Math.min(state.step, fullStep);
      state.notBefore = now() + (retryAfter ?? 60) * 1000;
      again();
      return;
    }

    failAll(reasonFor(status, body));
  }

  async function sendWaiting() {
    for (;;) {
      const key = await getKey();
      const next = await takeBatch(Boolean(key));
      if (!next) return;
      let answer;
      try {
        answer = await api.send(key, next.batch.map(({ url }) => url), next.qualified);
      } catch (error) {
        answer = { error };
      }
      await update((state) => applyAnswer(state, next.batch, answer));
      next.batch.forEach(({ id }) => inFlight.delete(id));
    }
  }

  const askAt = (item) => item.askedAt + (now() - item.sentAt > SLOW_AFTER_MS ? SLOW_POLL_MS : POLL_MS);

  async function askForResults() {
    const key = await getKey();
    const { items = [] } = await load() ?? {};
    const due = items.filter((item) => item.state === 'capturing' && askAt(item) <= now());
    const answers = await Promise.all(due.map(async ({ id, captureId }) => {
      const answer = await api.status(key, captureId).catch(() => ({ status: 0 }));
      return { id, ...answer };
    }));
    if (answers.length === 0) return;
    await update((state) => {
      for (const { id, status, body } of answers) {
        const item = state.items.find((candidate) => candidate.id === id);
        if (item?.state !== 'capturing') continue;
        item.askedAt = now();
        if (status === 404) finish(item, 'failed', { key: 'failGone' });
        else if (body?.status === 'complete') finish(item, 'done');
        else if (body?.status === 'failed') finish(item, 'failed', body.error ? { text: body.error } : { key: 'failUnknown' });
        else if (body?.status === 'quarantined') finish(item, 'failed', { key: 'failQuarantined' });
        else if (now() - item.sentAt > GIVE_UP_AFTER_MS) finish(item, 'failed', { key: 'failSlow' });
      }
    });
  }

  return {
    add(urls, { qualified = null, run = null }) {
      return update((state) => {
        const added = urls.map((url) => ({ id: newId(), url, state: 'queued', qualified, run, addedAt: now() }));
        state.items.push(...added);
        let extra = state.items.length - MAX_ITEMS;
        state.items = state.items.filter((item) => running(item) || extra <= 0 || (extra -= 1) < 0);
        return added;
      });
    },

    retry(id) {
      return update((state) => {
        const item = state.items.find((candidate) => candidate.id === id && candidate.state === 'failed');
        if (!item) return;
        const { url, qualified, run } = item;
        state.items.splice(state.items.indexOf(item), 1, { id, url, state: 'queued', qualified, run, addedAt: now() });
      });
    },

    stop() {
      return update((state) => waiting(state).forEach((item) => finish(item, 'failed', { key: 'failStopped' })));
    },

    clear() {
      return update((state) => { state.items = state.items.filter(running); });
    },

    // There is a new key.
    resume() {
      return update((state) => { state.needsKey = false; });
    },

    // Sends what may go now and asks for results.
    async run() {
      current ??= (async () => {
        await sendWaiting();
        await askForResults();
      })().finally(() => { current = null; });
      return current;
    },

    // Milliseconds until run() has something to do, or null.
    async next() {
      const { items = [], notBefore = 0, needsKey } = await load() ?? {};
      const times = items.filter((item) => item.state === 'capturing').map(askAt);
      if (!needsKey && items.some((item) => item.state === 'queued')) times.push(notBefore);
      return times.length ? Math.max(0, Math.min(...times) - now()) : null;
    },
  };
}

export function summarize({ items = [], notBefore = 0 }, now) {
  const of = (...states) => items.filter((item) => states.includes(item.state)).length;
  const waiting = of('queued');
  return {
    total: items.length,
    waiting,
    running: of('sending', 'capturing'),
    done: of('done'),
    failed: of('failed'),
    nextIn: waiting ? Math.max(0, Math.ceil((notBefore - now) / 1000)) : 0,
  };
}

// What the toolbar button shows. Results count until `seenAt`, when the popup was last open.
export function badge({ items = [], needsKey = false }, seenAt) {
  const { waiting, running: active } = summarize({ items }, 0);
  if (needsKey && waiting) return { text: '!', kind: 'failed' };
  if (waiting + active) return { text: String(waiting + active), kind: 'running' };
  const fresh = items.filter((item) => item.doneAt > seenAt);
  if (fresh.some((item) => item.state === 'failed')) return { text: '!', kind: 'failed' };
  return fresh.length ? { text: '✓', kind: 'done' } : { text: '', kind: 'none' };
}

// Minutes between the first and the last batch.
export function minutesToSend(pages, perMinute = DEFAULT_PER_MINUTE) {
  return Math.ceil(pages / perMinute) - 1;
}
