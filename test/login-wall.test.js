// tva
// Pages that ask the visitor to log in (phase 0307): the rule, and where the
// note is shown. What the browser reads from a page is in the integration tests.
import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { classifyLoginWall, isLoginLabel } from '../src/login-wall.js';
import { createCapture, getCapture } from '../src/db.js';
import { performCapture } from '../src/capture.js';
import { DETAIL_VIEW_JS } from '../src/ui/ui-detail.js';
import { unzipSync } from 'fflate';
import { fetchMock } from './fetch-mock.js';
import { cleanDb, TEST_URL, TEST_ORIGIN, TEST_IP } from './fixtures.js';

const page = (over) => ({ dialogs: [], passwordField: false, textChars: 5000, ...over });
const dialog = (labels, over) => page({ dialogs: [{ coverage: 0.35, hasPassword: false, labels, ...over }] });

describe('isLoginLabel', () => {
  it('knows the label in the languages of the pages', () => {
    for (const label of ['Log in', 'LOGIN', 'Sign in or register', 'Sign in with Email', 'Anmelden', 'Einloggen', 'Se connecter', 'Iniciar sesión', 'Accedi', 'Entrar', 'Inloggen', 'Zaloguj się', 'Logga in', 'Войти', 'Увійти', 'Giriş yap', 'تسجيل الدخول', 'ورود', 'התחברות', 'ログイン', '登录', '로그인', 'Continue with Google', 'Continue with Instagram', 'Weiter mit Apple']) {
      expect(isLoginLabel(label), label).toBe(true);
    }
  });

  it('does not take other labels for it', () => {
    for (const label of ['', 'Subscribe', 'Close', 'Skip', 'Continue', 'Continue reading', 'Share on Facebook', 'Sign up', 'Blog in English', 'Already a member? Log in here to read the rest of this long story', 'Accept all', 'Acceder al contenido completo', 'Signing you up']) {
      expect(isLoginLabel(label), label).toBe(false);
    }
  });
});

describe('classifyLoginWall', () => {
  it('a dialog with a password field, or with a button to log in', () => {
    expect(classifyLoginWall(dialog([], { hasPassword: true }))).toBe('dialog');
    expect(classifyLoginWall(dialog(['Dismiss', 'Continue with google', 'Sign in with Email', 'Join now', 'Cookie Policy']))).toBe('dialog');
  });

  it('not a cookie or pay wall that also has a link to log in', () => {
    // motor-talk.de, 2026-12-24
    expect(classifyLoginWall(dialog(['Anmelden', 'Accept all', 'privacy policy', 'Ad-free for 3.99 € / month', 'Login']))).toBe('none');
    expect(classifyLoginWall(dialog(['Reject all', 'Log in']))).toBe('none');
    expect(classifyLoginWall(dialog(['Subscribe', 'Log in']))).toBe('none');
  });

  it('not a dialog without a login, and not a hint in a corner', () => {
    expect(classifyLoginWall(dialog(['Subscribe', 'No thanks']))).toBe('none');
    expect(classifyLoginWall(dialog(['Log in'], { coverage: 0.05 }))).toBe('none');
  });

  it('a page that is little more than a login form', () => {
    expect(classifyLoginWall(page({ passwordField: true, textChars: 811 }))).toBe('form');
    expect(classifyLoginWall(page({ passwordField: true, textChars: 2772 }))).toBe('none');
    expect(classifyLoginWall(page({ textChars: 100 }))).toBe('none');
  });
});

describe('a capture of such a page', () => {
  const ID = 'cap_' + '7'.repeat(32);

  beforeEach(() => {
    fetchMock.activate();
    fetchMock.disableNetConnect();
  });
  afterEach(async () => {
    fetchMock.deactivate();
    await cleanDb(env.DB);
  });

  const renderer = (render, consent) => async () => ({
    screenshot: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), html: '<html></html>', partial: false, consent, screenshotBefore: null,
    render: { waitUntilReached: 'load', timedOut: false, durationMs: 1, ...render },
  });
  async function capture(render, consent = null) {
    fetchMock.get(TEST_ORIGIN).intercept({ path: '/', method: 'GET' }).reply(200, 'ok', { headers: { 'content-type': 'text/html' } });
    await createCapture(env.DB, ID, TEST_URL, TEST_IP, 'default');
    await performCapture(env, TEST_URL, TEST_IP, ID, 'default', undefined, renderer(render, consent));
    return getCapture(env.DB, ID);
  }

  it('signs loginWall into the bundle', async () => {
    const record = await capture({ loginWall: 'dialog' });
    expect(record.render.loginWall).toBe('dialog');
    const files = unzipSync(new Uint8Array(await (await env.BUCKET.get(record.wacz.key)).arrayBuffer()));
    expect(JSON.parse(new TextDecoder().decode(files['datapackage.json'])).captureQuality.loginWall).toBe('dialog');
  });

  const declined = { status: 'dismissed', cmp: 'Sourcepoint-frame', popupFound: true, durationMs: 1 };

  it('records a refusal that a pay wall followed as paywall', async () => {
    const record = await capture({ overlayCoverage: 1, paywallSignals: ['piano', 'paywall-element'] }, declined);
    expect(record.captureSettings.consent.result).toBe('paywall');
  });

  it('keeps success when nothing covers the page, or what covers it is no pay wall', async () => {
    expect((await capture({ overlayCoverage: 0.1, paywallSignals: ['paywall-element'] }, declined)).captureSettings.consent.result).toBe('success');
    await cleanDb(env.DB);
    // The schema.org note is in the page's data and says nothing about the window
    expect((await capture({ overlayCoverage: 0.6, paywallSignals: ['isAccessibleForFree'] }, declined)).captureSettings.consent.result).toBe('success');
  });

  it('keeps accepted, whatever covers the page', async () => {
    const accepted = { ...declined, cmp: null, wall: { route: 'accept', button: 'Accept' } };
    expect((await capture({ overlayCoverage: 1, paywallSignals: ['piano'] }, accepted)).captureSettings.consent.result).toBe('accepted');
  });
});

describe('dashboard capture page', () => {
  it('says what the visitor sees', () => {
    const text = new Function(DETAIL_VIEW_JS + '\nreturn detail_loginWallText;')();
    expect(text({ loginWall: 'dialog' })).toBe('A login dialog was open over the page');
    expect(text({ loginWall: 'form' })).toBe('The page is a login form');
    expect(text({ loginWall: 'none' })).toBeNull();
    expect(text({})).toBeNull();
    expect(text(null)).toBeNull();
  });
});
