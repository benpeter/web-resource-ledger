// tva
/**
 * Pages that ask the visitor to log in, instead of or on top of what the
 * capture was made for (phase 0307). Instagram answers with its login page,
 * Facebook and TikTok put a dialog over the page. WRL notes it and changes
 * nothing: it doesn't sign in, and it doesn't close the dialog.
 *
 * The note is about what a visitor sees, so it is only made when that is
 * plain: a dialog that is open in the window and offers to log in, or a page
 * that is little more than a login form. A login field in the header of a page
 * that has its content is neither. A wrong note is worse than a missing one.
 */
import { classifyConsentButton } from './consent-wall.js';

/** Share of the window a dialog has to cover. Smaller ones are hints in a corner. */
const MIN_DIALOG_COVERAGE = 0.1;

/** Visible text of a page that is little more than its login form. */
const MAX_FORM_PAGE_CHARS = 1500;

/** Longest text that is read as the label of a button or a link. */
const MAX_LABEL_CHARS = 60;

// "Log in" at the start of a label, in the languages of the pages WRL is used
// on most. \b knows ASCII letters only, so the list has whole beginnings.
const LOG_IN = new RegExp(`^(${[
  'log[ -]?(in|on)\\b', 'sign[ -]?in\\b', // English, and "Login" in many others
  'anmelden', 'einloggen', 'jetzt anmelden', // German
  'se connecter', 'connexion', 'connectez-vous', "s['’]identifier", 'identifiez-vous', // French
  'inicia(r)? sesi[oó]n', 'acceder$', 'accede$', 'entrar', // Spanish, Portuguese
  'iniciar sess[aã]o', 'fa[çz]er? login', // Portuguese
  'accedi', // Italian
  'inloggen', 'aanmelden', // Dutch
  'zaloguj', 'logga in', 'log ind', 'logg inn', 'kirjaudu', // Polish, Swedish, Danish, Norwegian, Finnish
  'přihlásit', 'prihlásiť', 'bejelentkez', 'autentific', 'conectare', // Czech, Slovak, Hungarian, Romanian
  'giriş yap', 'oturum aç', 'σύνδεση', 'войти', 'вход', 'увійти', 'вхід', // Turkish, Greek, Russian, Ukrainian
  'تسجيل الدخول', 'ورود', 'התחבר', 'כניסה', // Arabic, Persian, Hebrew
  'लॉग इन', '登录', '登入', 'ログイン', '로그인', 'เข้าสู่ระบบ', 'đăng nhập', 'masuk',
].join('|')})`, 'i');

// "Continue with Google": the name of the account is the same in every language
const LOG_IN_WITH = /^(continue|weiter|fortfahren|continuer|continuar|continua|doorgaan|kontynuuj|fortsätt|fortsæt|fortsett|log ?in|sign ?in|anmelden)\b.{0,20}\b(google|apple|facebook|instagram|microsoft)\b/i;

/**
 * Whether the label of a button or link offers to log in.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function isLoginLabel(text) {
  const label = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!label || label.length > MAX_LABEL_CHARS) return false;
  return LOG_IN.test(label) || LOG_IN_WITH.test(label);
}

/**
 * Decides from what readLoginSignals() found.
 *
 * @param {{ dialogs: Array<{ coverage: number, hasPassword: boolean, labels: string[] }>, passwordField: boolean, textChars: number }} signals
 * @returns {'dialog'|'form'|'none'}
 */
export function classifyLoginWall({ dialogs, passwordField, textChars }) {
  const offersLogin = ({ coverage, hasPassword, labels }) => {
    if (coverage < MIN_DIALOG_COVERAGE) return false;
    if (hasPassword) return true;
    // "Accept all" next to "Subscribers log in here" is a cookie or pay wall
    const kinds = labels.map(classifyConsentButton);
    if (kinds.some((kind) => kind === 'pay' || kind === 'accept' || kind === 'decline')) return false;
    return labels.some(isLoginLabel);
  };
  if (dialogs.some(offersLogin)) return 'dialog';
  if (passwordField && textChars <= MAX_FORM_PAGE_CHARS) return 'form';
  return 'none';
}

/**
 * Runs in the page: the dialogs open in the window with the labels of their
 * buttons, whether a password field shows in the window outside them, and how
 * much text the page has outside them. Looks into open shadow roots too, where Reddit has
 * its forms.
 *
 * Kept free of outside references, since Playwright sends its source to the page.
 */
export function scanLogin() {
  const inWindow = (el) => {
    const box = el.getBoundingClientRect();
    const width = Math.min(box.right, innerWidth) - Math.max(box.left, 0);
    const height = Math.min(box.bottom, innerHeight) - Math.max(box.top, 0);
    if (width <= 0 || height <= 0) return 0;
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return 0;
    return width * height / (innerWidth * innerHeight);
  };
  const find = (root, selector) => {
    const found = [...root.querySelectorAll(selector)];
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) found.push(...find(el.shadowRoot, selector));
    }
    return found;
  };
  const PASSWORD = 'input[type="password"]:not([autocomplete="new-password"])';
  const label = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 100);

  const dialogs = find(document, '[aria-modal="true"], dialog[open]')
    .map((el) => ({ el, coverage: inWindow(el) }))
    .filter(({ coverage }) => coverage > 0);
  const inDialog = (field) => {
    for (let node = field; node; node = node.parentNode ?? node.host) {
      if (dialogs.some(({ el }) => el === node)) return true;
    }
    return false;
  };
  const fields = find(document, PASSWORD).filter((el) => inWindow(el) > 0);
  return {
    dialogs: dialogs.map(({ el, coverage }) => ({
      coverage: Math.round(coverage * 100) / 100,
      hasPassword: find(el, PASSWORD).some((field) => inWindow(field) > 0),
      labels: find(el, 'button, [role="button"], a, [role="link"], input[type="submit"], input[type="button"]')
        .filter((button) => inWindow(button) > 0).slice(0, 50).map(label).filter(Boolean),
    })),
    passwordField: fields.some((field) => !inDialog(field) && !field.closest('header, nav, [role="banner"], [role="navigation"]')),
    // What a dialog says (a cookie banner still open) is not the page's text
    textChars: dialogs.reduce((chars, { el }) => chars - (el.innerText ?? '').length, (document.body?.innerText ?? '').length),
  };
}

/**
 * Whether the page asks the visitor to log in, as `render.loginWall` has it.
 *
 * @param {import('@cloudflare/playwright').Page} page
 * @returns {Promise<'dialog'|'form'|'none'>}
 */
export async function inspectLoginWall(page) {
  return classifyLoginWall(await page.evaluate(scanLogin));
}
