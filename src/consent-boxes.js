// tva
/*
 * consent-boxes.js -- where the consent and privacy notices of well-known tools are in
 * a page (phase 0361). They depend on the place WRL opens the page from, so a change in
 * them is no change of the page. Change detection compares the text without them. The
 * capture and its text hash keep them.
 *
 * The names are from the rules of autoconsent 19.4.0 (prehideSelectors in lib/cmps and
 * rules/autoconsent), without those another part of a page could have too, such as
 * #cc-main. The exceptions are from captures of asana.com and trello.com.
 *
 * Tests: test/consent-notices.test.js
 */

export const CONSENT_BOXES = [
  // OneTrust, with the links that open its settings
  '#onetrust-consent-sdk', '#onetrust-banner-sdk', '.ot-sdk-show-settings', '#ot-button-show-settings',
  // Atlassian's own link to its notices, next to OneTrust
  '.atl-policy-link-container',
  '#CybotCookiebotDialog',
  '#usercentrics-root', '#usercentrics-cmp-ui',
  '#didomi-host', '#didomi-popup', '#didomi-notice',
  // Sourcepoint
  "[id^='sp_message_container_']", '#sp_privacy_manager_container',
  // TrustArc
  '#truste-consent-track', '.truste_popframe', '.trustarc-banner-container',
  '.osano-cm-window', '.osano-cm-dialog',
  // Quantcast
  '#qc-cmp2-container',
  // consentmanager
  '#cmpbox',
  // CookieYes, and Cookie Law Info before it
  '.cky-consent-container', '#cookie-law-info-bar',
  // Complianz
  '#cmplz-cookiebanner-container',
  '.klaro',
  '#termly-code-snippet-support',
  '#tarteaucitronRoot',
  // HubSpot
  '#hs-eu-cookie-confirmation',
  '#BorlabsCookieBox',
  '.axeptio_widget', '.axeptio_mount',
  '#cookiescript_injected',
  '#iubenda-cs-banner',
  '#cookie-notice',
  '#moove_gdpr_cookie_info_bar',
  '#cookiefirst-root',
  // CookieHub
  '.ch2-container',
  '#cookie-information-template-wrapper',
  '#ketch-banner', '#ketch-modal',
  '#transcend-consent-manager',
  '#shopify-pc__banner',
  // Google Funding Choices
  '.fc-consent-root',
];

/** An HTMLRewriter that removes the elements the selectors match. Throws on a selector it doesn't support. */
export function selectorRemover(selectors) {
  return selectors.reduce((rewriter, selector) => rewriter.on(selector, { element(el) { el.remove(); } }), new HTMLRewriter());
}
