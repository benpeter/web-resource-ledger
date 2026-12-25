// tva
/*
 * offline-check.js -- the part of the READMEs in WRL's downloads that says how
 * to check them without WRL: the reports and bundles of a case (case-report.js,
 * case-export.js) and the list of a crawl (crawl-manifest.js).
 *
 * The tool has to be installed for it, because npx asks the npm registry.
 *
 * Tests: test/case-report.test.js, test/case-export.test.js, test/crawl-manifest.test.js
 */

/**
 * @param {string} fileName
 * @param {string} origin   Of the API
 * @param {string} [keyId]  Of the key that signed the file, where it is known
 */
export const offlineCheckText = (fileName, origin, keyId) => `To check without WRL, also if WRL is gone one day, do this now:

1. Save WRL's public key. Open this address and copy the value of "publicKey",
   without the quotation marks, into a text file named wrl-key.txt:
   ${origin}/.well-known/signing-key
   ${keyId ? `The ID of the key is ${keyId}.` : 'The ID of the key, "keyId", is there too.'}
2. Install the tool: npm install -g @w-r-l/verify

Then this command works without a network:

  wrl-verify ${fileName} --key-file wrl-key.txt
`;
