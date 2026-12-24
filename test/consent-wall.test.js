// tva
// Consent walls autoconsent has no rule for (backlog #104, #47). WRL reads
// the buttons of a wall that is still showing: it declines when it can,
// tries the settings when it can't, never takes a "reject and subscribe"
// button, and accepts only when nothing else is left.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { classifyConsentButton, dismissConsentWall, wallConsentSettings } from '../src/consent-wall.js';

describe('classifyConsentButton', () => {
  it('reads decline buttons in the languages of the sites WRL sees', () => {
    for (const text of ['Reject all', 'Decline', 'Alle ablehnen', 'Nur notwendige Cookies', 'Rifiuta',
      'Tout refuser', 'Continuer sans accepter', 'Alles weigeren', 'Rechazar todo', 'Only necessary cookies',
      'Nicht erlauben']) {
      expect(classifyConsentButton(text), text).toBe('decline');
    }
  });

  it('never takes a decline that is a subscription', () => {
    for (const text of ['Rifiuta e abbonati', 'S’abonner', 'Subscribe', 'Ablehnen und Abo abschließen', 'Mehr erfahren über PUR',
      'Acquista ora', 'Scopri tutte le offerte', 'Für 2,99 € lesen']) {
      expect(classifyConsentButton(text), text).toBe('pay');
    }
  });

  it('reads settings, save and accept buttons', () => {
    for (const text of ['Cookie settings', 'Datenschutzeinstellungen', 'Preferenze', 'Instellen', 'Gérer mes choix', 'Manage options', 'Verwalten']) {
      expect(classifyConsentButton(text), text).toBe('settings');
    }
    for (const text of ['Save choices', 'Auswahl speichern', 'Salva e chiudi', 'Enregistrer', 'Opslaan', 'Confirm my choices']) {
      expect(classifyConsentButton(text), text).toBe('save');
    }
    for (const text of ['Accept', 'Alle akzeptieren', 'Accetta e continua', 'Accepter et continuer', 'Akkoord', 'Agree', 'Akzeptieren und speichern']) {
      expect(classifyConsentButton(text), text).toBe('accept');
    }
  });

  it('ignores a link inside a sentence of the banner', () => {
    for (const text of ['ablehnen, ändern oder widerrufen', 'you can reject the cookies we and our partners use here']) {
      expect(classifyConsentButton(text), text).toBeNull();
    }
  });

  // reddit.com, 2026-12-24: WRL took this link of the footer for an accept
  // button, left the page and signed what came next
  it('ignores links to the terms', () => {
    for (const text of ['User Agreement', 'Agreements', 'Acceptable Use Policy', 'Acceptance of terms']) {
      expect(classifyConsentButton(text), text).toBeNull();
    }
    for (const text of ['I agree', 'Agree & close', 'AGREE', 'Agreed', 'J’accepte', 'Accepted']) {
      expect(classifyConsentButton(text), text).toBe('accept');
    }
  });

  it('ignores everything else', () => {
    for (const text of ['Mehr erfahren', 'Menu', 'Login', '', 'What are cookies used for?']) {
      expect(classifyConsentButton(text), text).toBeNull();
    }
  });
});

describe('wallConsentSettings', () => {
  it('records a decline or the settings route as an opt-out that worked', () => {
    expect(wallConsentSettings('decline')).toEqual({ library: 'wrl-consent-wall', action: 'optOut', route: 'decline', result: 'success' });
    expect(wallConsentSettings('settings')).toEqual({ library: 'wrl-consent-wall', action: 'optOut', route: 'settings', result: 'success' });
  });

  it('discloses an accept as accepted, not as a success', () => {
    expect(wallConsentSettings('accept')).toEqual({ library: 'wrl-consent-wall', action: 'acceptAll', route: 'accept', result: 'accepted' });
  });
});

// Phase 0308: cnn.com keeps its script busy once "Agree" is clicked. The wall
// step waited for the page without a limit, with the browser held.
describe('dismissConsentWall on a page that stops answering', () => {
  afterEach(() => { vi.useRealTimers(); });

  /** A wall with one button; the page answers `answers` scans and then no more. */
  const fakePage = (label, answers) => {
    let scans = 0;
    return {
      url: () => 'https://example.com/',
      mainFrame: () => null,
      evaluate: () => (scans++ < answers ? Promise.resolve({ buttons: [label] }) : new Promise(() => {})),
      locator: () => ({ first: () => ({ click: async () => {} }) }),
      waitForEvent: async () => { throw new Error('no navigation'); },
    };
  };
  const run = async (page) => {
    vi.useFakeTimers();
    const result = dismissConsentWall(page).catch((err) => err);
    await vi.advanceTimersByTimeAsync(16000);
    return Promise.race([result, Promise.resolve('still waiting')]);
  };

  it('records the acceptance when "Agree" was clicked', async () => {
    const wall = await run(fakePage('Agree', 1));
    expect(wall).toMatchObject({ status: 'dismissed', route: 'accept', button: 'Agree', clicks: ['accept:Agree'] });
  });

  it('claims no refusal when nobody can say whether it worked', async () => {
    const wall = await run(fakePage('Reject all', 1));
    expect(wall).toMatchObject({ status: 'failed', route: null, clicks: ['decline:Reject all'] });
  });

  it('fails when the page never answered', async () => {
    const error = await run(fakePage('Agree', 0));
    expect(error.message).toBe('The page stopped answering while WRL looked for a cookie wall');
  });

  it('does not wait for a page that hangs while its settings are closed', async () => {
    const scans = [['Cookie settings', 'Accept'], ['Close'], ['Close'], ['Close'], ['Close']];
    const page = {
      ...fakePage('', 0),
      evaluate: async () => ({ buttons: scans.shift() }),
      keyboard: { press: () => new Promise(() => {}) },
    };
    vi.useFakeTimers();
    const result = dismissConsentWall(page);
    await vi.advanceTimersByTimeAsync(20000);
    const wall = await Promise.race([result, Promise.resolve('still waiting')]);
    expect(wall).toMatchObject({ status: 'failed', route: null, clicks: ['settings:Cookie settings', 'close:Escape'] });
  });
});
