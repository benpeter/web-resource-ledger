// Page-level CSS for the WRL Web UI.
// Uses design system tokens exclusively -- no hardcoded hex values.

import { CAPTURED_TEXT_CSS } from '../captured-text.js';

export const UI_CSS = `
/* ---------------------------------------------------------------------------
   Reset + base
--------------------------------------------------------------------------- */

*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

/* Suppress focus ring on programmatically-focused non-interactive elements */
[tabindex="-1"]:focus:not(:focus-visible) { outline: none; }

/* The header is 56px high: what the browser scrolls to must not end up behind it */
html { font-size: 100%; scroll-padding-top: calc(56px + var(--space-4)); }

body {
  font-family: var(--font-sans);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
  color: var(--color-text);
  background: var(--color-bg);
  min-height: 100vh;
}

/* Prevent iOS zoom on input focus */
input, select, textarea {
  font-size: 1rem;
}

/* ---------------------------------------------------------------------------
   Site header (shared across all WRL subdomains)
--------------------------------------------------------------------------- */

.site-header {
  position: sticky;
  top: 0;
  z-index: 100;
  height: 56px;
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
}

.site-header .container {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 100%;
  gap: var(--space-4);
  max-width: 1120px;
  margin: 0 auto;
  padding: 0 var(--space-6);
}

.site-header__logo {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  text-decoration: none;
  color: var(--color-text);
  flex-shrink: 0;
}

.site-header__logo img {
  width: 28px;
  height: 28px;
}

.site-header__wordmark {
  font-size: var(--text-md);
  font-weight: var(--weight-bold);
  letter-spacing: -0.01em;
  color: var(--color-primary);
}

.site-header__nav {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  min-width: 0;
}

.site-header__nav .btn {
  flex-shrink: 0;
}

.site-header__nav a:not(.btn) {
  padding: var(--space-2) var(--space-3);
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
  color: var(--color-text-muted);
  text-decoration: none;
  border-radius: var(--radius-md);
  white-space: nowrap;
}

.site-header__nav a:not(.btn):hover {
  color: var(--color-text);
  background: var(--color-surface-muted);
}

.site-header__nav a:not(.btn):focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.site-header__username {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  padding: var(--space-2) var(--space-3);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ---------------------------------------------------------------------------
   Site footer (shared across all WRL subdomains)
--------------------------------------------------------------------------- */

.site-footer {
  background: var(--color-primary);
  color: var(--color-primary-text);
  padding: 4rem 0 2rem;
}

.site-footer .container {
  max-width: 1120px;
  margin: 0 auto;
  padding: 0 var(--space-6);
}

.site-footer__inner {
  display: flex;
  flex-direction: column;
  gap: 2rem;
}

.site-footer__brand {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.site-footer__brand img {
  width: 28px;
  height: 28px;
}

.site-footer__wordmark {
  font-size: var(--text-md);
  font-weight: var(--weight-bold);
  letter-spacing: -0.01em;
  color: var(--color-primary-text);
}

.site-footer__tagline {
  margin: var(--space-3) 0 0;
  font-size: var(--text-sm);
  color: rgba(248, 248, 250, 0.7);
}

.site-footer nav {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.site-footer nav a {
  padding: var(--space-2) var(--space-3);
  font-size: var(--text-sm);
  color: rgba(248, 248, 250, 0.8);
  text-decoration: none;
  border-radius: var(--radius-md);
}

.site-footer nav a:hover {
  color: var(--color-primary-text);
  background: rgba(248, 248, 250, 0.1);
}

.site-footer nav a:focus-visible {
  outline: 2px solid var(--color-primary-text);
  outline-offset: 2px;
}

.site-footer__bottom {
  padding-top: var(--space-6);
  border-top: 1px solid rgba(248, 248, 250, 0.15);
  font-size: var(--text-sm);
  color: rgba(248, 248, 250, 0.6);
}

.site-footer__links {
  display: flex;
  gap: 3rem;
}

.site-footer__heading {
  font-size: var(--text-xs);
  font-weight: var(--weight-medium);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: rgba(248, 248, 250, 0.6);
  margin: 0 0 var(--space-3);
}

.site-footer__operator {
  font-size: var(--text-sm);
  color: rgba(248, 248, 250, 0.6);
  margin: 0 0 var(--space-2);
}

.site-footer__operator a {
  color: rgba(248, 248, 250, 0.7);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.site-footer__operator a:hover {
  color: var(--color-primary-text);
}

@media (max-width: 767px) {
  .site-header__wordmark { display: none; }
  .site-header .container { padding: 0 var(--space-4); }
  .site-footer .container { padding: 0 var(--space-4); }
  .site-footer__links { flex-direction: column; gap: 2rem; }
}

@media (min-width: 768px) {
  .site-footer__inner {
    flex-direction: row;
    justify-content: space-between;
    align-items: flex-start;
  }
  .site-footer__brand {
    flex-direction: column;
    align-items: flex-start;
  }
}

/* ---------------------------------------------------------------------------
   App layout
--------------------------------------------------------------------------- */

#app {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
}

/* ---------------------------------------------------------------------------
   Navigation bar
--------------------------------------------------------------------------- */

.app-nav {
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
  padding: 0 var(--space-4);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2);
  min-height: 52px;
}

.nav-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-4);
}

.nav-link {
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  color: var(--color-primary);
  text-decoration: none;
  padding: var(--space-2) 0;
  border-bottom: 2px solid transparent;
}

.nav-link:hover {
  color: var(--color-accent);
}

.nav-link:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}

.nav-link[aria-current="page"] {
  border-bottom-color: var(--color-primary);
}

.nav-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

/* External nav link (e.g. Docs) */
.nav-link--external {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}

/* Screen reader only utility */
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border-width: 0;
}

/* Small ghost button variant for nav */
.btn--sm {
  min-height: 36px;
  padding: var(--space-1) var(--space-3);
  font-size: var(--text-sm);
}

/* ---------------------------------------------------------------------------
   View container
--------------------------------------------------------------------------- */

.view-container {
  flex: 1;
  padding: var(--space-8) var(--space-4);
  width: 100%;
  max-width: 860px;
  margin: 0 auto;
}

/* ---------------------------------------------------------------------------
   Auth gate
--------------------------------------------------------------------------- */

.auth-gate {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-8) var(--space-4);
}

.auth-card {
  width: 100%;
  max-width: 400px;
  padding: var(--space-8);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.auth-wordmark {
  font-size: var(--text-xl);
  font-weight: var(--weight-bold);
  color: var(--color-primary);
  letter-spacing: 0.01em;
}

.auth-tagline {
  font-size: var(--text-base);
  color: var(--color-text-muted);
}

/* Spacing within the auth form */
#auth-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

/* ---------------------------------------------------------------------------
   Global error banner (429 etc.)
--------------------------------------------------------------------------- */

.global-error {
  margin-bottom: var(--space-4);
}

/* ---------------------------------------------------------------------------
   Stub view placeholder
--------------------------------------------------------------------------- */

.view-placeholder {
  color: var(--color-text-muted);
  font-size: var(--text-base);
  padding: var(--space-8) 0;
}

/* ---------------------------------------------------------------------------
   Captures view
--------------------------------------------------------------------------- */

.captures-heading {
  font-size: var(--text-2xl);
  font-weight: var(--weight-bold);
  color: var(--color-text);
  margin-bottom: var(--space-6);
  overflow-wrap: anywhere;
}

/* Long addresses in the Compare heading (UX re-review, finding 8) */
.diff-h1 {
  overflow-wrap: anywhere;
}

/* Submit form */

.captures-form-section {
  margin-bottom: var(--space-8);
}

.capture-form-row {
  display: flex;
  gap: var(--space-3);
  align-items: flex-start;
}

.capture-form-row .input {
  flex: 1;
  min-width: 0;
}

.capture-form-error {
  margin-top: var(--space-2);
}

/* What is known about a site before it is captured, under the URL field */
.capture-site-note {
  font-size: var(--text-sm);
  color: var(--color-text);
  margin: 0;
}

.capture-site-note:not(:empty) {
  margin-top: var(--space-2);
}

.capture-own-file {
  font-size: var(--text-sm);
  margin: var(--space-2) 0 0;
}

.capture-own-file .btn,
.detail-next .btn {
  display: flex;
  width: fit-content;
  margin-top: var(--space-2);
}

.detail-next p {
  margin: 0 0 var(--space-4);
}

.detail-next p:empty {
  margin: 0;
}

.detail-delete p {
  max-width: 40rem;
  margin: 0 0 var(--space-3);
}

.detail-delete p:empty {
  margin: 0;
}

.detail-delete [role="group"] .btn {
  margin: 0 var(--space-2) var(--space-2) 0;
}

.detail-again-error {
  color: var(--color-error-text);
}

.bulk-capture__known {
  margin: var(--space-1) 0 var(--space-2);
  padding-left: var(--space-5);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}

/* Qualified Timestamps (eIDAS) choice: label, select and price in one line (phase 0285) */
.qualified-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  margin-top: var(--space-3);
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.qualified-row .input {
  width: auto;
  max-width: 100%;
  font-size: var(--text-sm);
}

/* Change notifications: the choice in forms, the panel of a page, the list (phase 0311) */
.changes-fields {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
  font-size: var(--text-sm);
}

.changes-fields > legend {
  padding: 0;
  margin-bottom: var(--space-1);
  font-weight: var(--weight-medium);
  color: var(--color-text-muted);
}

.schedule-edit-form .changes-fields {
  grid-column: 1 / -1;
}

.changes-choice,
.changes-rule {
  display: block;
  padding: var(--space-1) 0;
}

.changes-choice input {
  margin-right: var(--space-2);
}

.changes-rule .input {
  display: inline-block;
  width: 6rem;
  margin: 0 var(--space-1);
}

.changes-rules {
  margin-top: var(--space-2);
}

.changes-rules summary {
  cursor: pointer;
}

.changes-rules textarea.input {
  width: 100%;
  max-width: 40rem;
  box-sizing: border-box;
  resize: vertical;
}

.changes-hint,
.changes-blocked {
  margin: var(--space-1) 0;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.changes-hint:empty,
.changes-blocked:empty {
  margin: 0;
}

.changes-blocked {
  color: var(--color-warning-text);
}

.changes-panel {
  margin: var(--space-3) 0;
}

.changes-panel .changes-state {
  margin-bottom: var(--space-2);
}

.changes-form {
  margin: var(--space-3) 0;
}

.changes-form .btn[type="submit"] {
  margin: var(--space-3) var(--space-2) 0 0;
}

.schedule-change-emails {
  display: block;
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.changes-list {
  list-style: none;
  margin: 0;
  padding: 0;
  font-size: var(--text-sm);
}

.changes-list li {
  display: grid;
  grid-template-columns: 6rem 1fr 8rem auto;
  gap: var(--space-1) var(--space-3);
  padding: var(--space-2) 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.changes-list__scope,
.changes-list__email {
  color: var(--color-text-muted);
}

.changes-list__name {
  overflow-wrap: anywhere;
}

.changes-list a,
.changes-blocked a {
  color: var(--color-accent-hover);
}

@media (max-width: 640px) {
  .changes-list li {
    grid-template-columns: 1fr auto;
  }
  .changes-list__name {
    grid-row: 1;
    grid-column: 1;
  }
  .changes-list__scope {
    grid-row: 2;
    grid-column: 1;
  }
  .changes-list__email,
  .changes-list a {
    justify-self: end;
  }
}

/* Bulk capture: pasted list or sitemap (phase 0130) */
.bulk-capture {
  margin-top: var(--space-4);
}

.bulk-capture summary {
  cursor: pointer;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.bulk-capture__label {
  display: block;
  margin: var(--space-3) 0 var(--space-1);
  font-size: var(--text-sm);
}

.bulk-capture__list {
  width: 100%;
  min-height: 8rem;
  font-family: var(--font-mono, monospace);
  resize: vertical;
}

.bulk-capture__sitemap {
  margin-top: var(--space-2);
}

.bulk-capture__hint,
.bulk-capture__status {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  margin-top: var(--space-2);
}

.bulk-capture__actions {
  display: flex;
  gap: var(--space-3);
  margin-top: var(--space-2);
}

.bulk-capture__errors {
  font-size: var(--text-sm);
  color: var(--color-error-text);
  margin-top: var(--space-2);
  padding-left: var(--space-4);
}

/* List section */

.captures-list-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.captures-count {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  margin-bottom: var(--space-1);
}

.captures-since {
  margin: 0 0 var(--space-4);
}

.captures-since a {
  color: var(--color-accent);
  white-space: nowrap;
}

/* The filters above the list (phase 0317); search and buttons use the Sites styles below */

.captures-controls .sites-controls {
  margin-bottom: var(--space-2);
}

.captures-dates {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.captures-dates .input {
  width: auto;
  min-width: 0;
}

@media (max-width: 420px) {
  .captures-dates {
    display: grid;
    grid-template-columns: auto auto;
    justify-content: start;
  }
}

/* What the list is doing or what went wrong, next to "Load more" */
.captures-note {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  text-align: center;
  margin: var(--space-2) 0 0;
}

.captures-note:empty {
  display: none;
}

/* Shared column layout for header row and items */

.capture-header-row,
.capture-item {
  display: grid;
  grid-template-columns: 1fr 6rem 6rem;
  gap: var(--space-3);
  align-items: center;
  padding: var(--space-3) var(--space-4);
}

/* Header row */

.capture-header-row {
  padding-left: calc(2.75rem + var(--space-4));
  background: var(--color-surface-muted);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md) var(--radius-md) 0 0;
  font-size: var(--text-xs);
  font-weight: var(--weight-medium);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-text-muted);
}

/* Capture list */

.capture-list {
  border: 1px solid var(--color-border);
  border-top: none;
  border-radius: 0 0 var(--radius-md) var(--radius-md);
  overflow: hidden;
}

/* When there's no header row (empty state) ensure correct border-radius */
.capture-list:first-child {
  border-top: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

/* Individual capture items */

.capture-row {
  display: flex;
  border-bottom: 1px solid var(--color-border-subtle);
}

.capture-row:last-child {
  border-bottom: none;
}

.capture-tick {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 2.75rem;
  min-height: 44px;
  cursor: pointer;
}

.capture-tick:hover {
  background: var(--color-surface-muted);
}

.many-bar .cases-actions {
  align-items: center;
}

.many-bar {
  margin-bottom: var(--space-3);
}

.many-adder .qualified-row {
  margin: var(--space-3) 0 0;
}

.many-adder,
.many-cost,
.schedule-case .input {
  margin-bottom: var(--space-3);
}

.capture-item {
  flex: 1;
  min-width: 0;
  color: var(--color-text);
  text-decoration: none;
  background: var(--color-surface);
  transition: background 0.1s;
}

.capture-item:hover {
  background: var(--color-surface-muted);
}

.capture-item:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: -2px;
}

/* URL cell: truncate on desktop */
.capture-url {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-base);
  color: var(--color-primary);
}

/* Header URL cell: no truncation */
.capture-header-row .capture-url {
  color: var(--color-text-muted);
  overflow: visible;
  white-space: normal;
}

.capture-time {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  white-space: nowrap;
}

.capture-badge {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
  align-items: center;
}

/* "Scheduled" label shown on captures that belong to a schedule */
.capture-scheduled-label {
  display: inline-block;
  font-size: var(--text-xs);
  font-weight: var(--weight-medium);
  padding: 1px var(--space-2);
  border-radius: var(--radius-sm);
  background: var(--color-info-bg);
  color: var(--color-info-text);
  margin-left: var(--space-2);
  vertical-align: middle;
  white-space: nowrap;
}

/* Timeout note shown inside item */
.capture-timeout-note {
  grid-column: 1 / -1;
  font-size: var(--text-xs);
  color: var(--color-warning-text);
  background: var(--color-warning-bg);
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-sm);
  margin-top: var(--space-1);
}

.detail-warnings {
  list-style: none;
  margin: 0;
  padding: 0;
}

.detail-warnings li + li {
  margin-top: var(--space-1);
}

/* Why a capture failed, shown inside a failed item */
.capture-fail-reason {
  grid-column: 1 / -1;
  font-size: var(--text-xs);
  color: var(--color-error-text);
  background: var(--color-error-bg);
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-sm);
  margin-top: var(--space-1);
}

/* What a search found on the page (phase 0338) */
.capture-snippet {
  grid-column: 1 / -1;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}

.capture-snippet mark {
  background: var(--color-warning-bg);
  color: var(--color-text);
  font-weight: var(--weight-medium);
}

.capture-fail-more {
  display: block;
  text-decoration: underline;
}

/* Empty state and load error */

.capture-empty,
.capture-load-error {
  padding: var(--space-8) var(--space-4);
  font-size: var(--text-base);
  color: var(--color-text-muted);
  text-align: center;
}

.capture-load-error {
  color: var(--color-error-text);
}

.capture-empty p {
  margin: 0;
}

.capture-empty p + p {
  margin-top: var(--space-3);
}

/* Load more button */

.captures-more-btn {
  align-self: center;
  margin-top: var(--space-4);
}

/* ---------------------------------------------------------------------------
   Mobile: stacked layout for capture items (<640px)
--------------------------------------------------------------------------- */

@media (max-width: 640px) {
  /* Hide the desktop column header row */
  .capture-header-row {
    display: none;
  }

  /* Border-radius fix when header is hidden */
  .capture-list {
    border-top: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }

  /* Stack columns vertically */
  .capture-item {
    grid-template-columns: 1fr auto;
    grid-template-rows: auto auto;
    row-gap: var(--space-1);
    padding: var(--space-3);
  }

  /* URL spans full width, wraps */
  .capture-url {
    grid-column: 1 / -1;
    white-space: normal;
    word-break: break-all;
    overflow: visible;
    text-overflow: clip;
  }

  /* Time and badge on second row */
  .capture-time {
    grid-row: 2;
    grid-column: 1;
  }

  .capture-badge {
    grid-row: 2;
    grid-column: 2;
    justify-self: end;
  }

  /* Form row stacks on small screens */
  .capture-form-row {
    flex-direction: column;
  }

  .capture-form-row .btn {
    width: 100%;
  }
}

/* ---------------------------------------------------------------------------
   Responsive -- mobile-first
--------------------------------------------------------------------------- */

@media (max-width: 600px) {
  .app-nav {
    padding: var(--space-2) var(--space-3);
  }

  .view-container {
    padding: var(--space-4) var(--space-3);
  }

  .auth-card {
    padding: var(--space-6) var(--space-4);
  }
}

/* Nav stacks vertically on very small screens */
@media (max-width: 420px) {
  .app-nav {
    flex-direction: column;
    align-items: flex-start;
    padding: var(--space-3);
  }

  .nav-actions {
    align-self: flex-end;
  }
}

/* ---------------------------------------------------------------------------
   Loading spinner
--------------------------------------------------------------------------- */

.loading-spinner {
  width: 24px;
  height: 24px;
  border: 2px solid var(--color-border);
  border-top-color: var(--color-primary);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
  margin: var(--space-4) auto;
}

@keyframes spin { to { transform: rotate(360deg); } }

/* ---------------------------------------------------------------------------
   Login view -- GitHub OAuth + API key fallback
--------------------------------------------------------------------------- */

.btn--github {
  background: var(--color-primary);
  color: var(--color-primary-text);
  border-color: var(--color-primary);
  gap: var(--space-2);
  width: 100%;
  justify-content: center;
}

.btn--github:hover {
  background: var(--color-primary-hover);
  border-color: var(--color-primary-hover);
}

.login-github-section {
  margin-top: var(--space-2);
}

/* Email sign-in link (phase 0131) */
.login-email-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-4);
}

.login-email-row {
  display: flex;
  gap: var(--space-2);
}

.login-email-row .input {
  flex: 1;
  min-width: 0;
}

.login-email-status {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  min-height: 1.25em;
}

.login-divider {
  position: relative;
  display: flex;
  align-items: center;
  margin: var(--space-2) 0;
}

.login-divider-line {
  flex: 1;
  height: 1px;
  background: var(--color-border);
}

.login-divider-text {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  background: var(--color-surface);
  padding: 0 var(--space-2);
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.login-apikey-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.login-apikey-label {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  font-weight: var(--weight-medium);
}

/* ---------------------------------------------------------------------------
   Welcome view -- first-key display
--------------------------------------------------------------------------- */

.welcome-card {
  max-width: 480px;
}

.welcome-heading {
  font-size: var(--text-xl);
  font-weight: var(--weight-bold);
  color: var(--color-primary);
}

.welcome-subtitle {
  font-size: var(--text-base);
  color: var(--color-text-muted);
}

.welcome-warning {
  margin: var(--space-2) 0;
}

.welcome-key-area,
.welcome-key-section {
  margin: var(--space-2) 0;
}

.welcome-key-row {
  display: flex;
  gap: var(--space-2);
  align-items: stretch;
}

.welcome-key-input {
  flex: 1;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: var(--text-sm);
}

.welcome-loading {
  font-size: var(--text-base);
  color: var(--color-text-muted);
}

.welcome-no-key,
.welcome-error {
  font-size: var(--text-base);
  color: var(--color-text-muted);
}

.welcome-error a,
.welcome-no-key a {
  color: var(--color-accent);
}

/* ---------------------------------------------------------------------------
   ToS gate
--------------------------------------------------------------------------- */

.tos-gate {
  max-width: 480px;
}

.tos-heading {
  font-size: var(--text-xl);
  font-weight: var(--weight-bold);
  color: var(--color-primary);
}

.tos-description {
  font-size: var(--text-base);
  color: var(--color-text-muted);
}

.tos-checkbox-row {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin: var(--space-2) 0;
}

.tos-checkbox {
  margin-top: 0.2em;
  flex-shrink: 0;
}

.tos-check-label {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  cursor: pointer;
}

.tos-label-text,
.tos-label {
  font-size: var(--text-base);
  color: var(--color-text);
  line-height: var(--leading-normal);
}

.tos-label a,
.tos-label-text a {
  color: var(--color-accent);
}

.tos-actions {
  display: flex;
  gap: var(--space-3);
  margin-top: var(--space-2);
}

.tos-error {
  margin-top: var(--space-2);
}

/* aria-disabled styling */
[aria-disabled="true"] {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ---------------------------------------------------------------------------
   Settings view
--------------------------------------------------------------------------- */

.settings-section {
  margin-bottom: var(--space-8);
}

.settings-section-heading {
  font-size: var(--text-xs);
  font-weight: var(--weight-medium);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--color-text-muted);
  margin: 0 0 var(--space-4);
}

.settings-info-grid {
  display: grid;
  grid-template-columns: 8rem 1fr;
  gap: var(--space-2) var(--space-4);
}

.settings-section.card {
  padding: var(--space-4) var(--space-5);
}

.schedule-form-section.card {
  padding: var(--space-4) var(--space-5);
}

.settings-keys-header {
  display: flex;
  align-items: baseline;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}

.settings-keys-count {
  font-size: var(--text-sm);
}

.settings-keys-table {
  margin-bottom: var(--space-4);
}

.settings-info-row {
  display: contents;
}

.settings-info-label {
  font-size: var(--text-xs);
  font-weight: var(--weight-medium);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-text-muted);
}

.settings-info-value {
  font-size: var(--text-base);
  color: var(--color-text);
}

/* Download everything, delete account, and the notice while the 30 days run */
.leave-section p,
.leave-what li {
  max-width: 40rem;
}

.leave-section p {
  margin: 0 0 var(--space-3);
}

.leave-section .btn {
  margin: 0 var(--space-2) var(--space-2) 0;
}

.leave-section p:empty {
  margin: 0;
}

.leave-what {
  margin: 0 0 var(--space-4);
  padding-left: var(--space-5);
}

.leave-what li {
  margin-bottom: var(--space-2);
}

.leave-problem {
  color: var(--color-error-text);
}

.leave-banner {
  width: calc(100% - 2 * var(--space-4));
  max-width: calc(860px - 2 * var(--space-4));
  margin: var(--space-4) auto 0;
  /* It gets the focus, and the sticky header (56px) would cover it */
  scroll-margin-top: calc(56px + var(--space-4));
}

.leave-banner p {
  margin: 0 0 var(--space-2);
}

.leave-banner p:empty {
  margin: 0;
}

.leave-banner .btn {
  margin-right: var(--space-4);
}

.leave-banner a {
  color: inherit;
  text-decoration: underline;
}

.settings-key-list {
  margin-bottom: var(--space-4);
}

.settings-key-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3) 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.settings-key-row:last-child {
  border-bottom: none;
}

.settings-key-info {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.settings-key-name {
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  color: var(--color-text);
}

.settings-key-meta {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.settings-key-scopes {
  display: flex;
  gap: var(--space-1);
  flex-wrap: wrap;
}

.settings-key-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-shrink: 0;
}

.settings-keys-empty {
  padding: var(--space-4) 0;
  font-size: var(--text-base);
  color: var(--color-text-muted);
}

.settings-keys-limit {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.settings-create-heading {
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  color: var(--color-text);
  margin-bottom: var(--space-2);
}

.settings-create-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.settings-new-key-display {
  margin-top: var(--space-4);
  padding: var(--space-4);
  background: var(--color-surface-muted);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

.settings-scope-item {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  font-size: var(--text-base);
  cursor: pointer;
}

.settings-revoke-btn {
  min-height: 32px;
  padding: var(--space-1) var(--space-2);
  font-size: var(--text-sm);
}

.settings-confirm {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-2);
  padding: var(--space-2);
  background: var(--color-warning-bg);
  border-radius: var(--radius-md);
  flex-wrap: wrap;
}

.settings-confirm-text {
  font-size: var(--text-sm);
  color: var(--color-warning-text);
  flex: 1;
  min-width: 200px;
}

.settings-confirm-revoke {
  background: var(--color-error);
  color: var(--color-error-bg);
  border-color: var(--color-error);
}

.settings-create-btn {
  margin-top: var(--space-4);
}

.settings-create-form {
  margin-top: var(--space-4);
  padding: var(--space-4);
  background: var(--color-surface-muted);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.settings-create-label {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
  color: var(--color-text-muted);
}

.settings-create-input {
  margin-top: var(--space-1);
}

.settings-create-scopes {
  border: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.settings-create-scopes legend {
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
  color: var(--color-text-muted);
  margin-bottom: var(--space-1);
}

.scope-badge {
  display: inline-block;
  padding: var(--space-1) var(--space-2);
  font-size: var(--text-xs);
  font-weight: var(--weight-medium);
  border-radius: var(--radius-sm);
  background: var(--color-info-bg);
  color: var(--color-info-text);
  margin-right: var(--space-1);
}

/* Nav username */
.nav-username {
  font-size: var(--text-sm);
  padding: var(--space-1) 0;
}

/* Copied feedback */
.copied-feedback {
  color: var(--color-success-text);
}

/* ---------------------------------------------------------------------------
   Add-ons section
--------------------------------------------------------------------------- */

.settings-addon-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-3) 0;
}

.settings-addon-toggle-label {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  cursor: pointer;
}

.settings-addon-text {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.settings-addon-label {
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  color: var(--color-text);
}

.settings-addon-description {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  line-height: var(--leading-normal);
}

.settings-addon-cost {
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.settings-addon-confirm {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2);
  background: var(--color-warning-bg);
  border-radius: var(--radius-md);
  flex-wrap: wrap;
  margin-top: var(--space-1);
}

.settings-addon-billing-link {
  color: var(--color-accent);
}

/* Toggle switch -- native checkbox styled as a sliding pill */

.settings-toggle {
  appearance: none;
  -webkit-appearance: none;
  flex-shrink: 0;
  width: 40px;
  height: 22px;
  background: var(--color-border);
  border-radius: 11px;
  border: none;
  cursor: pointer;
  position: relative;
  transition: background 0.15s ease;
  margin-top: 2px;
}

.settings-toggle::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 16px;
  height: 16px;
  background: var(--color-surface);
  border-radius: 50%;
  transition: transform 0.15s ease;
}

.settings-toggle:checked {
  background: var(--color-primary);
}

.settings-toggle:checked::after {
  transform: translateX(18px);
}

.settings-toggle:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.settings-toggle:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

@media (prefers-reduced-motion: reduce) {
  .settings-toggle,
  .settings-toggle::after {
    transition: none;
  }
}

/* ---------------------------------------------------------------------------
   Usage section
--------------------------------------------------------------------------- */

.usage-metric { margin-bottom: var(--space-4); }
.usage-metric:last-of-type { margin-bottom: 0; }
.usage-metric-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: var(--space-1);
}
.usage-metric-label {
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--color-text-muted);
}
.usage-metric-value {
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  color: var(--color-text);
}
.usage-bar {
  height: 8px;
  background: var(--color-surface-muted);
  border-radius: var(--radius-sm);
  overflow: hidden;
  border: 1px solid var(--color-border-subtle);
}
.usage-bar-fill {
  height: 100%;
  background: var(--color-accent);
  border-radius: var(--radius-sm);
  transition: width 0.2s ease;
  min-width: 0;
}
.usage-bar-fill--warning { background: var(--color-warning); }
.usage-bar-fill--critical { background: var(--color-error); }
.usage-bar-fill--unlimited { background: var(--color-accent); opacity: 0.25; }
.usage-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: var(--space-3);
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}
.usage-refresh-btn {
  background: none;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  color: var(--color-text-muted);
  cursor: pointer;
  padding: 2px 8px;
  font-size: var(--text-sm);
}
.usage-refresh-btn:hover {
  background: var(--color-surface-muted);
  color: var(--color-text);
}

/* ---------------------------------------------------------------------------
   Schedules view
--------------------------------------------------------------------------- */

.schedule-form-section {
  margin-bottom: var(--space-4);
}

.schedule-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin-top: var(--space-4);
}

.schedule-field-label {
  display: block;
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
  color: var(--color-text-muted);
  margin-bottom: var(--space-1);
}

.schedule-form-preview {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
  margin-top: calc(-1 * var(--space-1));
}

/* Below the focus ring of its field */
#schedule-cron-hint {
  margin-top: var(--space-2);
}

/* What a schedule costs, one line per sentence. Not display: none while it is empty,
   because screen readers would then miss the first text. */

.schedule-cost {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text);
  white-space: pre-line;
}

.schedule-cost:empty {
  position: absolute;
}

.schedule-edit-form .schedule-cost {
  grid-column: 1 / -1;
}

/* Shared column layout for header row and items */

.schedule-header-row,
.schedule-item {
  display: grid;
  grid-template-columns: 1fr 8rem 7.5rem 18.5rem;
  gap: var(--space-3);
  align-items: center;
  padding: var(--space-3) var(--space-4);
}

/* Inline edit form, a full-width row under the schedule (phase 0132) */

.schedule-edit-form {
  grid-column: 1 / -1;
  order: 2;
  display: grid;
  grid-template-columns: 1fr 2fr 1fr;
  gap: var(--space-3);
  align-items: end;
  padding-top: var(--space-2);
  border-top: 1px dashed var(--color-border);
}

.schedule-edit-form[hidden] {
  display: none;
}

.schedule-edit-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

/* URL fields take one URL per line; a watch list has several (backlog #59) */
.schedule-form textarea.input,
.schedule-edit-field textarea.input {
  resize: vertical;
  font-family: inherit;
  line-height: 1.4;
}

.schedule-edit-form .qualified-row {
  grid-column: 1 / -1;
  margin-top: 0;
}

.schedule-edit-error {
  grid-column: 1 / -1;
  font-size: var(--text-sm);
  color: var(--color-error-text);
  margin: 0;
}

.schedule-edit-error:empty {
  display: none;
}

.schedule-edit-actions {
  grid-column: 1 / -1;
  display: flex;
  gap: var(--space-2);
}

/* Captures list filtered to one schedule */

.captures-filter,
.schedule-nudge {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  margin: 0 0 var(--space-2);
}

.captures-filter a,
.schedule-nudge a,
.schedule-name-text a,
.many-adder a,
.capture-empty a {
  color: var(--color-accent);
}

/* Schedule nudge on capture pages and in the captures list */

.detail-section .schedule-nudge {
  margin: var(--space-3) 0 0;
}

.schedule-nudge-dismiss {
  margin-left: var(--space-1);
}

/* Header row */

.schedule-header-row {
  background: var(--color-surface-muted);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md) var(--radius-md) 0 0;
  font-size: var(--text-xs);
  font-weight: var(--weight-medium);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-text-muted);
}

/* Schedule list */

.schedule-list {
  border: 1px solid var(--color-border);
  border-top: none;
  border-radius: 0 0 var(--radius-md) var(--radius-md);
  overflow: hidden;
}

.schedule-list:first-child {
  border-top: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

/* Individual schedule rows */

.schedule-item {
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border-subtle);
}

.schedule-item:last-child {
  border-bottom: none;
}

/* URL cell: stacked URL + name */

.schedule-url-cell {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  overflow: hidden;
}

.schedule-url-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-base);
  color: var(--color-primary);
}

.schedule-name-text {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Under the four columns; on a narrow screen it comes before the buttons */
.schedule-last-run {
  grid-column: 1 / -1;
  order: 1;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.schedule-badges {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
}

.schedule-badges:empty {
  display: none;
}

.schedule-col-freq,
.schedule-col-next {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

/* Actions cell */

.schedule-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}

/* Mobile: stacked layout (<640px) */

@media (max-width: 640px) {
  .schedule-header-row {
    display: none;
  }

  .schedule-list {
    border-top: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }

  .schedule-item {
    grid-template-columns: 1fr;
    grid-template-rows: auto auto auto auto;
    gap: var(--space-2);
    padding: var(--space-3);
  }

  .schedule-col-url {
    grid-column: 1;
  }

  .schedule-last-run {
    order: 0;
  }

  .schedule-actions {
    flex-wrap: wrap;
  }

  .schedule-edit-form {
    grid-template-columns: 1fr;
  }
}

/* Settings: mobile layout */

@media (max-width: 640px) {
  .settings-info-grid {
    grid-template-columns: 1fr;
  }

  .settings-key-row {
    flex-direction: column;
  }

  .settings-key-actions {
    align-self: flex-start;
  }
}

/* ---------------------------------------------------------------------------
   Reduced motion
--------------------------------------------------------------------------- */

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
  }

  .loading-spinner {
    animation: none;
    border: none;
    width: auto;
    height: auto;
  }
  .loading-spinner::before {
    content: "Loading...";
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
}

/* ---------------------------------------------------------------------------
   Detail view
--------------------------------------------------------------------------- */

.detail-back-link {
  display: inline-block;
  font-size: var(--text-sm);
  color: var(--color-accent-hover);
  text-decoration: none;
  margin-bottom: var(--space-4);
}

.detail-back-link:hover {
  text-decoration: underline;
}

.detail-back-link:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}

/* Status banner */

.detail-status-banner {
  width: 100%;
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md);
  margin-bottom: var(--space-4);
  display: flex;
  align-items: center;
}

.detail-status-banner--complete {
  background: var(--color-success-bg);
  border-left: 4px solid var(--color-success);
}

.detail-status-banner--failed {
  background: var(--color-error-bg);
  border-left: 4px solid var(--color-error);
}

.detail-status-banner--pending {
  background: var(--color-surface-muted);
  border-left: 4px solid var(--color-border);
}

.detail-status-label {
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
}

.detail-status-banner--complete .detail-status-label {
  color: var(--color-success-text);
}

.detail-status-banner--failed .detail-status-label {
  color: var(--color-error-text);
}

.detail-status-banner--pending .detail-status-label {
  color: var(--color-text-muted);
}

/* Card */

.detail-card {
  padding: 0;
}

.detail-section {
  padding: var(--space-6) var(--space-6);
}

/* Data grid two-column layout */

/* IDs and addresses break where they have to, so that a phone shows all of them */
.data-grid .data-value,
.detail-back-link {
  overflow-wrap: anywhere;
}

.detail-data-grid {
  grid-template-columns: 8rem 1fr;
  overflow-wrap: anywhere;
}

.detail-url-link {
  color: var(--color-accent);
  text-decoration: none;
}

.detail-url-link:hover {
  text-decoration: underline;
}

.detail-url-link:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}

/* Screenshots */

.detail-screenshot-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-4);
}

.detail-screenshot-figure {
  margin: 0;
}

.detail-screenshot-more {
  margin-top: var(--space-4);
}

.detail-screenshot-more .detail-screenshot-caption {
  margin: 0 0 var(--space-2);
}

.detail-screenshot-img {
  display: block;
  max-width: 100%;
  height: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

.detail-screenshot-caption {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  margin-top: var(--space-2);
}

${CAPTURED_TEXT_CSS}
/* Artifact links */

.detail-artifact-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.detail-artifact-link {
  font-size: var(--text-base);
  color: var(--color-accent);
  text-decoration: none;
}

.detail-artifact-link:hover {
  text-decoration: underline;
}

.detail-artifact-link:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}

.detail-artifact-cert {
  margin-top: var(--space-2);
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.detail-artifact-cert p {
  flex-basis: 100%;
  margin: 0;
}
.detail-artifact-cert .btn--ghost {
  font-size: var(--font-size-sm);
  display: inline-flex;
  align-items: center;
  text-decoration: none;
}

/* Verification link */

.detail-verify-link {
  font-size: var(--text-base);
  color: var(--color-accent);
  text-decoration: none;
}

.detail-verify-link:hover {
  text-decoration: underline;
}

.detail-verify-link:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}

.detail-cite p {
  margin-bottom: var(--space-3);
  overflow-wrap: anywhere;
}

/* Compare captures picker */

.compare-toggle {
  display: block;
  margin-top: var(--space-2);
  font-size: var(--text-sm);
}

.compare-picker {
  margin-top: var(--space-3);
}

.compare-picker-status {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  margin-bottom: var(--space-2);
}

.compare-picker-list {
  list-style: none;
  max-height: 320px;
  overflow-y: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
}

.compare-picker-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-2) var(--space-3);
  font-size: var(--text-sm);
  color: var(--color-text);
  text-decoration: none;
  border-bottom: 1px solid var(--color-border);
}

.compare-picker-list li:last-child .compare-picker-item {
  border-bottom: none;
}

a.compare-picker-item:hover {
  background: var(--color-surface-hover);
}

a.compare-picker-item:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: -2px;
  border-radius: var(--radius-sm);
}

.compare-picker-item--current {
  opacity: 0.5;
  cursor: default;
}

.compare-picker-item-date {
  flex: 1;
}

.compare-picker-item-badge {
  font-size: var(--text-xs);
  color: var(--color-text-muted);
  margin-left: var(--space-3);
  white-space: nowrap;
}

.compare-picker-item-badge--scheduled {
  color: var(--color-accent);
}

.compare-picker-more {
  margin-top: var(--space-2);
  font-size: var(--text-sm);
}

/* Polling row */

.detail-poll-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.detail-poll-label {
  font-size: var(--text-base);
  color: var(--color-text-muted);
}

/* Spinner (reused for loading + polling) */

.detail-spinner {
  width: 20px;
  height: 20px;
  border: 2px solid var(--color-border);
  border-top-color: var(--color-text-muted);
  border-radius: 50%;
  animation: detail-spin 0.8s linear infinite;
  flex-shrink: 0;
}

@keyframes detail-spin { to { transform: rotate(360deg); } }

@media (prefers-reduced-motion: reduce) {
  .detail-spinner {
    animation: none;
    border: none;
    width: auto;
    height: auto;
  }
  .detail-spinner::before {
    content: "...";
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
}

/* Loading state */

.detail-loading {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-8) 0;
}

.detail-loading-text {
  font-size: var(--text-base);
  color: var(--color-text-muted);
}

/* Not found / error */

.detail-not-found,
.detail-retry-btn {
  margin-top: var(--space-4);
}

.detail-retry-btn {
  display: inline-flex;
}

/* Mobile: screenshots stack, data grid single column */

@media (max-width: 640px) {
  .detail-screenshot-grid {
    grid-template-columns: 1fr;
  }

  .detail-data-grid {
    grid-template-columns: 1fr;
  }

  .detail-section {
    padding: var(--space-4) var(--space-4);
  }

  .compare-picker-list {
    max-height: 240px;
  }
}

/* ---------------------------------------------------------------------------
   Billing tab
--------------------------------------------------------------------------- */

.billing-stats-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--space-4);
  margin-bottom: var(--space-4);
}
.billing-stat {
  text-align: center;
}
.billing-stat-value {
  display: block;
  font-size: var(--text-xl);
  font-weight: var(--weight-bold);
  color: var(--color-text);
}
.billing-stat-label {
  display: block;
  font-size: var(--text-xs);
  color: var(--color-text-muted);
  margin-top: var(--space-1);
}

.billing-tier-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-sm);
}
.billing-tier-table th {
  text-align: left;
  font-weight: var(--weight-medium);
  padding: var(--space-1) var(--space-2);
  border-bottom: 1px solid var(--color-border);
  color: var(--color-text-muted);
}
.billing-tier-table td {
  padding: var(--space-1) var(--space-2);
}
.billing-tier-active {
  background: var(--color-info-bg);
}

.billing-status-badge {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  font-size: var(--text-sm);
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-sm);
}
.billing-status-badge--active {
  background: var(--color-success-bg);
  color: var(--color-success-text);
}
.billing-status-badge--none {
  background: var(--color-info-bg);
  color: var(--color-info-text);
}

/* Billing: mobile layout */
@media (max-width: 640px) {
  .billing-stats-row {
    grid-template-columns: 1fr;
    gap: var(--space-2);
  }
  .billing-stat {
    text-align: left;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }
  .billing-tier-table thead { display: none; }
  .billing-tier-table tr {
    display: block;
    padding: var(--space-2) 0;
    border-bottom: 1px solid var(--color-border);
  }
  .billing-tier-table td {
    display: block;
    padding: var(--space-1) 0;
  }
  .billing-tier-table td::before {
    content: attr(data-label);
    font-weight: var(--weight-medium);
    color: var(--color-text-muted);
    margin-right: var(--space-2);
  }
}

/* ---------------------------------------------------------------------------
   Notifications tab
--------------------------------------------------------------------------- */

.notifications-email-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
  min-height: 2.25rem;
}

.notifications-email-address {
  font-size: var(--text-base);
  color: var(--color-text);
  word-break: break-all;
}

.notifications-email-input-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}

.notifications-email-input-row .input {
  flex: 1 1 14rem;
  min-width: 0;
}

.notifications-verify-status {
  margin-top: var(--space-3);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.notifications-verify-actions {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex-wrap: wrap;
}

/* ---------------------------------------------------------------------------
   Diff view
--------------------------------------------------------------------------- */

/* Summary banner */

.diff-summary-banner {
  width: 100%;
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md);
  margin-bottom: var(--space-4);
  background: var(--color-info-bg);
  border-left: 4px solid var(--color-info);
  color: var(--color-info-text);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
}

.diff-summary-banner--loading {
  background: var(--color-surface-muted);
  border-left-color: var(--color-border);
  color: var(--color-text-muted);
}

/* Two-column capture details */

.diff-details-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-6);
}

.diff-details-col-heading {
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
  color: var(--color-text-muted);
  margin-bottom: var(--space-3);
}

.diff-data-grid {
  grid-template-columns: 5rem 1fr;
}

/* Screenshot comparison */

.diff-screenshot-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-4);
  margin-bottom: var(--space-3);
}

.diff-screenshot-caption {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  margin-bottom: var(--space-3);
}

/* Tab bar */

.diff-tab-bar {
  display: flex;
  gap: var(--space-1);
  border-bottom: 2px solid var(--color-border);
  margin-bottom: var(--space-4);
}

.diff-tab {
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  margin-bottom: -2px;
  padding: var(--space-2) var(--space-3);
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
  color: var(--color-text-muted);
  cursor: pointer;
  border-radius: var(--radius-sm) var(--radius-sm) 0 0;
  transition: color 0.1s, border-color 0.1s;
}

.diff-tab:hover {
  color: var(--color-text);
}

.diff-tab[aria-selected="true"] {
  color: var(--color-primary);
  border-bottom-color: var(--color-primary);
}

.diff-tab:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.diff-panels {
  min-height: 4rem;
}

.diff-panel:focus {
  outline: none;
}

/* Overlay */

.diff-overlay-container {
  position: relative;
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  cursor: col-resize;
  user-select: none;
}

.diff-overlay-img {
  display: block;
  max-width: 100%;
  height: auto;
}

.diff-overlay-img--top {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
}

.diff-overlay-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--color-primary);
  pointer-events: auto;
  transform: translateX(-50%);
  z-index: 2;
  cursor: col-resize;
}

/* Wider invisible hit area around the line */
.diff-overlay-line::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: -12px;
  width: 27px;
  cursor: col-resize;
}

/* Grip handle — positioned by JS to stay in viewport while scrolling */
.diff-overlay-slider {
  position: absolute;
  transform: translateX(-50%);
  width: 28px;
  height: 40px;
  background: var(--color-primary);
  border-radius: 4px;
  border: 2px solid var(--color-primary-text);
  cursor: col-resize;
  z-index: 3;
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: top 0.05s linear;
}

/* Drag grip dots */
.diff-overlay-slider::before {
  content: '';
  display: block;
  width: 8px;
  height: 20px;
  background-image: radial-gradient(circle, var(--color-primary-text) 1.5px, transparent 1.5px);
  background-size: 4px 4px;
  opacity: 0.8;
}

.diff-overlay-slider:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

/* Pixel diff canvas */

.diff-canvas-wrap {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  overflow: auto;
  background: var(--color-surface-muted);
  min-height: 4rem;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

.diff-canvas {
  display: block;
  max-width: 100%;
  height: auto;
}

/* HTML diff code block */

.diff-code-block {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  background: var(--color-surface-muted);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  overflow-x: auto;
  line-height: 1.5;
}

.diff-line {
  display: flex;
  align-items: stretch;
  min-height: 1.5em;
  white-space: pre;
}

.diff-line--add {
  background: var(--color-success-bg);
  border-left: 3px solid var(--color-success);
}

.diff-line--remove {
  background: var(--color-error-bg);
  border-left: 3px solid var(--color-error);
}

.diff-gutter {
  display: flex;
  gap: 0;
  flex-shrink: 0;
  border-right: 1px solid var(--color-border);
  background: var(--color-surface-muted);
  padding: 0 var(--space-2);
}

.diff-gutter-num {
  display: inline-block;
  width: 3.5em;
  text-align: right;
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  line-height: 1.5em;
  padding: 0 var(--space-1);
  user-select: none;
}

.diff-prefix {
  display: inline-block;
  width: 1.5em;
  text-align: center;
  flex-shrink: 0;
  user-select: none;
  color: var(--color-text-muted);
  padding: 0 var(--space-1);
}

/* Not in what is copied, like the signs */
.diff-line .sr-only { user-select: none; }

.diff-line--add .diff-prefix {
  color: var(--color-success-text);
}

.diff-line--remove .diff-prefix {
  color: var(--color-error-text);
}

.diff-content {
  flex: 1;
  padding: 0 var(--space-2);
  overflow: visible;
}

.diff-separator {
  height: 1.5em;
  background: var(--color-surface-muted);
  border-top: 1px dashed var(--color-border);
  border-bottom: 1px dashed var(--color-border);
  display: flex;
  align-items: center;
  padding: 0 var(--space-3);
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.diff-separator::before {
  content: '\\00b7\\00b7\\00b7';
  letter-spacing: 0.2em;
}

.diff-truncation-note {
  margin-top: var(--space-2);
  font-size: var(--text-sm);
  color: var(--color-warning-text);
  background: var(--color-warning-bg);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  border-left: 3px solid var(--color-warning);
}

.diff-no-changes {
  font-size: var(--text-base);
  color: var(--color-text-muted);
  padding: var(--space-2) 0;
}

/* Header diff table */

.diff-header-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-sm);
  margin-bottom: var(--space-2);
}

.diff-header-table th {
  text-align: left;
  font-weight: var(--weight-medium);
  color: var(--color-text-muted);
  padding: var(--space-1) var(--space-2);
  border-bottom: 1px solid var(--color-border);
  font-size: var(--text-xs);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.diff-header-table td {
  padding: var(--space-1) var(--space-2);
  border-bottom: 1px solid var(--color-border-subtle);
  vertical-align: top;
  word-break: break-all;
}

.diff-header-table tr:last-child td {
  border-bottom: none;
}

.diff-row--add {
  background: var(--color-success-bg);
}

.diff-row--add td:first-child {
  border-left: 3px solid var(--color-success);
}

.diff-row--remove {
  background: var(--color-error-bg);
}

.diff-row--remove td:first-child {
  border-left: 3px solid var(--color-error);
}

.diff-row--change {
  background: var(--color-warning-bg);
}

.diff-row--change td:first-child {
  border-left: 3px solid var(--color-warning);
}

.diff-unchanged-headers summary {
  padding: var(--space-2) var(--space-3);
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  cursor: pointer;
}

/* Change badges on schedule/capture list */

.badge--change {
  background: var(--color-warning-bg);
  color: var(--color-warning-text);
  border-color: var(--color-warning);
}

.badge--change-link {
  background: var(--color-warning-bg);
  color: var(--color-warning-text);
  border-color: var(--color-warning);
  text-decoration: none;
  cursor: pointer;
}

.badge--change-link:hover {
  background: var(--color-warning);
  color: var(--color-surface);
}

.badge--change-link:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.badge--unchanged {
  background: var(--color-surface-muted);
  color: var(--color-text-muted);
  border-color: var(--color-border);
}

/* Mobile: diff view */

@media (max-width: 640px) {
  .diff-details-grid {
    grid-template-columns: 1fr;
    gap: var(--space-4);
  }

  .diff-screenshot-grid {
    grid-template-columns: 1fr;
  }

  .diff-data-grid {
    grid-template-columns: 1fr;
  }
}

/* Text diff (sites PR 12) */

.diff-text {
  white-space: pre-wrap;
  line-height: 1.7;
  max-height: 32rem;
  overflow: auto;
  padding: var(--space-3);
  border: 1px solid var(--color-border-subtle);
  border-radius: 4px;
  background: var(--color-surface, #fff);
}

.diff-text ins {
  background: #dafbe1;
  text-decoration: underline;
}

.diff-text del {
  background: #ffebe9;
  text-decoration: line-through;
}

/* Whole passages when most of the text is different (phase 0321) */

.diff-passages {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-3);
  margin: var(--space-3) 0;
}

.diff-text .diff-passage {
  padding: var(--space-3);
  text-decoration: none;
  overflow-wrap: anywhere;
}

.diff-passage__label {
  display: block;
  font-weight: 600;
}

@media (max-width: 640px) {
  .diff-passages {
    grid-template-columns: 1fr;
  }
}

.diff-text-skip {
  color: var(--color-text-muted);
  font-style: italic;
}

.diff-text-intro {
  color: var(--color-text-muted);
  margin-bottom: var(--space-2);
}

/* Page history (sites PR 8) */

.sites-version {
  margin: var(--space-5) 0;
}

.sites-version h2 {
  margin-bottom: var(--space-1);
}

.sites-at {
  margin: var(--space-4) 0;
}

.sites-at .input {
  display: inline-block;
  width: auto;
  max-width: 12rem;
  margin: 0 var(--space-2);
}

.sites-at__answer {
  margin-top: var(--space-2);
}

.sites-page--attempt {
  color: var(--color-text-muted);
}

.detail-history-link {
  display: block;
  margin-top: var(--space-2);
}

/* Keeping a site current (sites PR 6) */

/* .btn sets display, which would override the hidden attribute */
.btn[hidden],
.sites-filters [hidden],
.sites-add [hidden],
#site-changes [hidden],
#site-settings [hidden],
.sites-controls[hidden],
#case [hidden],
#crawl [hidden],
#crawls-new [hidden],
.many-adder [hidden],
.bulk-capture__actions [hidden] {
  display: none !important;
}

.sites-current {
  margin-bottom: var(--space-3);
}

.sites-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
}

.sites-add {
  margin-bottom: var(--space-5);
}

.sites-add__toggle {
  list-style: none;
  cursor: pointer;
}

.sites-add__toggle::-webkit-details-marker {
  display: none;
}

.sites-add__form {
  margin-top: var(--space-3);
  max-width: 40rem;
}

.sites-add__form .btn {
  margin-right: var(--space-2);
}

.sites-add__intro {
  margin: 0 0 var(--space-3);
}

.sites-hint {
  color: var(--color-text-muted);
  font-size: 0.875rem;
  margin: var(--space-1) 0 var(--space-3);
}

.sites-settings-section {
  margin: var(--space-5) 0;
  max-width: 40rem;
}

.sites-settings-section .btn {
  margin-right: var(--space-2);
}

.sites-field {
  margin-bottom: var(--space-3);
}

.sites-field > label {
  display: block;
  font-weight: 600;
  margin-bottom: var(--space-1);
}

.sites-field > .input {
  width: 100%;
  box-sizing: border-box;
}

.sites-field > .input.input--short {
  max-width: 8rem;
}

.sites-field--check > label {
  display: inline;
  font-weight: normal;
  margin-left: var(--space-2);
}

.sites-settings-section h2 {
  margin-bottom: var(--space-2);
}

.sites-settings-section p {
  margin-bottom: var(--space-2);
}

.sites-hook-url {
  display: flex;
  gap: var(--space-2);
  margin: var(--space-2) 0;
}

.sites-hook-url .input {
  flex: 1;
  font-family: var(--font-mono, monospace);
}

/* Recent changes on the site page (sites PR 18) */

.sites-changes {
  margin: 0 0 var(--space-5);
  max-width: 48rem;
}

.sites-changes h2 {
  margin-bottom: var(--space-1);
}

.sites-changes__list {
  list-style: none;
  padding: 0;
  margin: 0 0 var(--space-2);
}

.sites-changes__list li {
  padding: var(--space-1) 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.sites-change__page {
  font-family: var(--font-mono, monospace);
  word-break: break-all;
}

.sites-change__places p {
  margin: 0;
  overflow-wrap: anywhere;
}

.sites-change__places .sites-change__first {
  margin-top: var(--space-1);
  color: var(--color-text-muted);
}

.sites-change__first + .sites-change__first {
  margin-top: 0;
}

/* Ownership on the Settings page (sites PR 15) */

.sites-token code,
.sites-dns code,
.sites-tabpanel code {
  font-family: var(--font-mono, monospace);
  word-break: break-all;
}

.sites-token__label {
  font-weight: 600;
}

.sites-tabs {
  display: flex;
  gap: var(--space-1);
  border-bottom: 1px solid var(--color-border);
  margin: var(--space-3) 0 0;
}

.sites-tab {
  background: none;
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: 4px 4px 0 0;
  padding: var(--space-2) var(--space-3);
  color: var(--color-text-muted);
  cursor: pointer;
  font: inherit;
  margin-bottom: -1px;
}

.sites-tab[aria-selected="true"] {
  background: var(--color-surface);
  border-color: var(--color-border);
  color: var(--color-text);
  font-weight: 600;
}

.sites-tab:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.sites-tabpanel {
  border: 1px solid var(--color-border);
  border-top: none;
  padding: var(--space-3);
  margin-bottom: var(--space-3);
}

.sites-dns {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: var(--space-1) var(--space-3);
  margin: 0 0 var(--space-3);
}

.sites-dns dt {
  font-weight: 600;
}

.sites-dns dd {
  margin: 0;
}

.sites-warning,
.sites-alert {
  border-radius: 4px;
  padding: var(--space-2) var(--space-3);
}

.sites-warning {
  background: var(--color-warning-bg);
  color: var(--color-warning-text);
}

.sites-alert {
  background: var(--color-error-bg);
  color: var(--color-error-text);
}

/* Sites view (phase 0223) */

.sites-intro,
.sites-summary {
  color: var(--color-text-muted);
  margin-bottom: var(--space-4);
}

.sites-rows,
.sites-tree {
  list-style: none;
  margin: 0;
  padding: 0;
}

.sites-tree .sites-tree {
  padding-left: var(--space-5);
  border-left: 1px solid var(--color-border-subtle);
  margin-left: var(--space-2);
}

.sites-row,
.sites-page,
.sites-folder {
  padding: var(--space-2) 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.sites-row,
.sites-page {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-2) var(--space-3);
}

/* Links inside the Sites and Your files views use the theme, not browser blue (UX review, P3) */
#site-changes a,
#site-current a,
.sites-version a,
.sites-at__answer a,
.sites-settings-section a:not(.btn),
.sites-empty a,
.records-columns a,
.sites-why {
  color: var(--color-accent-hover);
}

/* Text links get the dashboard's focus ring, as buttons and page links do (UX re-review, P3) */
#site-changes a:focus-visible,
#site-current a:focus-visible,
.sites-version a:focus-visible,
.sites-at__answer a:focus-visible,
.sites-settings-section a:not(.btn):focus-visible,
.sites-empty a:focus-visible,
.records-columns a:focus-visible,
.sites-why:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}

.sites-host,
.sites-page-link {
  font-weight: var(--weight-medium);
  overflow-wrap: anywhere;
  color: var(--color-accent-hover);
  text-decoration: none;
}

.sites-host:hover,
.sites-page-link:hover {
  text-decoration: underline;
}

/* A page in the sitemap without a capture is not a link (UX review, finding 8) */
span.sites-page-link {
  color: var(--color-text);
}

span.sites-page-link:hover {
  text-decoration: none;
}

.sites-why {
  font-size: var(--text-sm);
}

.sites-host:focus-visible,
.sites-page-link:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}

.sites-meta {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}

.sites-folder-toggle {
  background: none;
  border: none;
  padding: 0;
  margin-right: var(--space-3);
  font: inherit;
  font-weight: var(--weight-medium);
  color: var(--color-primary);
  cursor: pointer;
}

.sites-folder-toggle::before {
  content: '\\25B8';
  display: inline-block;
  width: 1.25em;
}

.sites-folder-toggle[aria-expanded="true"]::before {
  content: '\\25BE';
}

.sites-folder-toggle:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.sites-folder > .sites-tree {
  margin-top: var(--space-2);
}

.sites-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}

.sites-group-heading {
  font-size: var(--text-lg);
  margin: var(--space-6) 0 var(--space-2);
}

.sites-row__second {
  flex-basis: 100%;
}

.sites-filters {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.sites-filter[aria-pressed="true"] {
  background: var(--color-primary);
  color: var(--color-primary-text);
  border-color: var(--color-primary);
}

.sites-search {
  max-width: 16rem;
}

.sites-more {
  margin-top: var(--space-3);
}

.sites-empty {
  color: var(--color-text-muted);
  padding: var(--space-4) 0;
}

/* Crawls (phase 0293); lists, fields and hints use the Sites styles above */

.crawls-scope {
  border: 0;
  padding: 0;
  margin: 0 0 var(--space-3);
}

.crawls-scope legend {
  font-weight: 600;
  margin-bottom: var(--space-1);
  padding: 0;
}

.crawls-scope .sites-field {
  margin-bottom: var(--space-1);
}

.crawls-form .sites-field--check,
.schedule-form .sites-field--check,
.schedule-edit-form .sites-field--check {
  display: flex;
  align-items: baseline;
}

.schedule-form .crawls-scope,
.schedule-form .crawls-more {
  margin-bottom: 0;
}

.schedule-edit-form .crawls-scope,
.schedule-edit-form .schedule-crawl {
  grid-column: 1 / -1;
}

/* As the other fields of the schedule forms */
.schedule-form .crawls-scope,
.schedule-edit-form .crawls-scope,
.schedule-crawl {
  font-size: var(--text-sm);
}

.schedule-form .crawls-scope legend,
.schedule-edit-form .crawls-scope legend,
.schedule-crawl .sites-field:not(.sites-field--check) > label {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
}

.schedule-crawl .crawls-scope {
  margin-bottom: var(--space-3);
}

.schedule-crawl-text {
  white-space: normal;
}

.crawls-more {
  margin-bottom: var(--space-4);
}

.crawls-more > summary {
  cursor: pointer;
  margin-bottom: var(--space-3);
}

.crawls-estimate p {
  margin: 0 0 var(--space-3);
}

.crawls-status {
  margin-bottom: var(--space-3);
}

.crawls-progress {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  margin-bottom: var(--space-3);
}

.crawls-progress progress {
  flex: 0 1 24rem;
  height: 0.75rem;
  accent-color: var(--color-primary);
}

.crawls-counts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-5);
  margin-bottom: var(--space-3);
  font-variant-numeric: tabular-nums;
}

.crawls-question {
  margin: var(--space-4) 0;
  padding: var(--space-4);
  background: var(--color-surface-muted);
  border-radius: var(--radius-md);
  max-width: 40rem;
}

.crawls-question p {
  margin: 0 0 var(--space-3);
}

#crawl .cases-actions {
  margin-bottom: var(--space-3);
}

.crawls-question .cases-actions {
  margin-bottom: 0;
}

.crawls-pages {
  margin-top: var(--space-2);
}

.crawls-page__path {
  flex: 1 1 18rem;
  overflow-wrap: anywhere;
}

.crawls-page__state {
  flex: 1 1 14rem;
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}

.crawls-page__state--bad {
  color: var(--color-error-text);
}

@media (min-width: 641px) {
  .crawls-page {
    display: grid;
    grid-template-columns: 1fr 1fr 6.5rem;
  }
}

.crawls-page a,
.crawls-estimate a,
.sites-intro a,
.sites-hint a,
.sites-add__intro a,
.bulk-capture__hint a {
  color: var(--color-accent-hover);
}

/* Cases (phase 0300); lists, fields and hints use the Sites styles above */

.cases-wrap {
  overflow-wrap: anywhere;
}

.cases-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-width: 48rem;
}

#case > .cases-text {
  margin-bottom: var(--space-3);
}

.cases-list {
  margin-top: var(--space-4);
}

.cases-form,
.cases-panel {
  max-width: 40rem;
}

.cases-panel {
  margin-top: var(--space-4);
}

.cases-form textarea.input {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
}

.cases-error {
  color: var(--color-error-text);
  margin-bottom: var(--space-2);
}

.cases-result {
  margin-top: var(--space-3);
  overflow-wrap: anywhere;
}

.cases-error:empty,
.cases-result:empty {
  display: none;
}

.cases-link {
  display: flex;
  gap: var(--space-2);
}

.cases-link .input {
  flex: 1;
  min-width: 0;
}

.exhibits {
  margin-top: var(--space-3);
}

.exhibits-result {
  margin-top: var(--space-3);
}

.cases-files {
  list-style: none;
  margin: var(--space-3) 0;
}

.cases-files a {
  color: var(--color-accent-hover);
  display: inline-block;
  padding: var(--space-1) 0;
}

.cases-command {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--color-surface-muted);
  padding: var(--space-3);
  margin-top: var(--space-2);
}

.cases-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.cases-capture {
  margin: 0 var(--space-2) var(--space-3) 0;
}

.cases-item {
  padding: var(--space-4) 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

/* The account's own files, not captures (phase 0333) */
.cases-item--file {
  border-left: 4px solid var(--color-info);
  padding-left: var(--space-3);
}

.badge--file {
  background: var(--color-info-bg);
  color: var(--color-info-text);
  border-color: var(--color-info);
}

.cases-item__line {
  display: flex;
  gap: var(--space-3);
}

.cases-no {
  min-width: 1.75rem;
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}

.cases-item__status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  margin: var(--space-1) 0 var(--space-3);
}

.cases-item__title {
  margin: var(--space-1) 0 0;
  text-align: left;
  overflow-wrap: anywhere;
}

.cases-item__warning {
  flex-basis: 100%;
}

.cases-item__reason {
  flex-basis: 100%;
  overflow-wrap: anywhere;
}

.cases-find {
  margin-bottom: var(--space-3);
}

.cases-find .sites-meta {
  margin-top: var(--space-2);
}

.cases-item__snippet {
  max-width: 48rem;
  margin: 0 0 var(--space-3);
}

.cases-item__snippet:empty {
  display: none;
}

.cases-note {
  background: var(--color-surface-muted);
  border-radius: var(--radius-md);
  padding: var(--space-3);
  margin-bottom: var(--space-3);
  max-width: 48rem;
}

.cases-note__label {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}

.cases-select {
  max-width: 100%;
}

@media (max-width: 480px) {
  .cases-capture {
    display: flex;
    margin-right: 0;
  }

  #case > .cases-actions .btn {
    flex: 1 1 40%;
    min-height: 44px;
  }
}

/* ---------------------------------------------------------------------------
   Your files (phase 0297)
--------------------------------------------------------------------------- */

.records-intro {
  margin: 0 0 var(--space-5);
}

.records-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 17rem);
  gap: var(--space-4);
  align-items: start;
  margin-bottom: var(--space-8);
}

.records-columns .card {
  padding: var(--space-4) var(--space-5);
}

.records-columns p {
  margin: 0 0 var(--space-3);
}

.records-columns .input {
  width: 100%;
}

.records-columns .qualified-row .input {
  width: auto;
}

/* The hint has the gap to the next field, also while it is empty */
.records-columns .sites-hint {
  margin: var(--space-1) 0 var(--space-4);
  min-height: 1.25rem;
}

#records-page {
  margin-bottom: var(--space-4);
}

.records-cases {
  font-size: var(--text-sm);
  white-space: normal;
  max-width: 24rem;
}

.records-cases a {
  color: var(--color-accent-hover);
}

.records-add-case {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  max-width: 16rem;
  margin-top: var(--space-1);
}

.records-add-case[hidden] {
  display: none;
}

.records-add-case .cases-select {
  flex: 1 1 100%;
  min-width: 0;
}

.records-add-case .btn[hidden] {
  display: none;
}

.records-error {
  margin-top: var(--space-4);
}

.records-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-4);
}

.records-progress {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.records-done-heading {
  font-size: var(--text-lg);
  font-weight: var(--weight-bold);
  margin: 0 0 var(--space-3);
}

.records-table {
  font-size: var(--text-sm);
}

.records-table td {
  vertical-align: baseline;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.records-page-url {
  max-width: 24rem;
  color: var(--color-text-muted);
}

.records-table td:nth-child(5),
.records-page-url,
.records-confirm p {
  white-space: normal;
  overflow-wrap: anywhere;
}

.records-row-actions {
  text-align: right;
}

.records-row-actions .btn {
  margin: 0 0 var(--space-1) var(--space-2);
}

.records-confirm {
  text-align: left;
  max-width: 20rem;
}

.records-confirm p {
  margin: 0 0 var(--space-2);
}

.records-confirm .btn {
  margin: 0 var(--space-2) 0 0;
}

@media (max-width: 640px) {
  .records-columns {
    grid-template-columns: minmax(0, 1fr);
  }
  .records-table thead { display: none; }
  .records-table tr {
    display: block;
    padding: var(--space-3) 0;
    border-bottom: 1px solid var(--color-border);
  }
  .records-table td {
    display: block;
    padding: var(--space-1) 0;
    border-bottom: 0;
  }
  .records-table td:empty { display: none; }
  .records-table td[data-label]::before {
    content: attr(data-label);
    display: inline-block;
    min-width: 7rem;
    color: var(--color-text-muted);
  }
  .records-page-url { max-width: none; padding-left: 7rem; }
  .records-table .records-cases,
  .records-add-case { max-width: none; margin-left: 7rem; }
  .records-row-actions { text-align: left; }
  .records-row-actions .btn { margin: var(--space-1) var(--space-2) 0 0; }
  .records-confirm { max-width: none; }
}
`;
