/**
 * format-legal.js -- Legal verification report formatters for wrl-verify.
 *
 * Produces comprehensive, plain-language verification reports suitable for
 * submission in legal proceedings. No ANSI codes. All values untruncated.
 * Timestamps shown separately (not merged like formatHuman).
 *
 * Two output modes:
 *   formatLegal()     -- structured plain text for terminal/file
 *   formatLegalJson() -- machine-readable JSON for document assembly
 */ // tva

import {
  checkLabel, captureQualityNotes, browserLocationText, recordLines, recordVerdict, reportCountsText, reportVerdict,
  signedStatement, unlistedFilesNote, hasNoTimestamp, undatedVerdict, authorityName,
} from './format.js';

// ---------------------------------------------------------------------------
// Report format version -- bumped when report structure changes
// ---------------------------------------------------------------------------

const REPORT_FORMAT = 'WRL-LEGAL-1.0';

// ---------------------------------------------------------------------------
// Explanatory content constants
// ---------------------------------------------------------------------------

/**
 * The checks of the timestamps. The first two compare a token with the file, and
 * say nothing about who made the token. Only the chain checks do.
 *
 * @param {'archive'|'record'|'report'} container
 * @param {'capture'|'record'|'report'} noun
 * @param {string} [more]  One more sentence for a valid timestamp
 */
function timestampExplanations(container, noun, more = '') {
  const undated = `This ${noun} has no independent timestamp, so its date rests on ` +
    "WRL's statement alone.";
  const compared = `This check compares the hash in the token with the bundle hash of the ${container}, ` +
    `and the time in the token with the time WRL signed.`;
  const signed = 'The signature of the token was verified against the certificate it ' +
    'names, and the signed hash against the content of the token, so a changed ' +
    'time or hash is found (CMS/PKCS#7, RFC 5652). The certificate has to be one ' +
    'for timestamps. Each certificate above it was verified to have signed the ' +
    'one below, and all had to be valid at the time of the timestamp.';
  return {
    timestamp: {
      what: 'An RFC 3161 timestamp token holds a hash and a time, signed by a Time ' +
        `Stamping Authority (TSA). ${compared}`,
      pass: `The token is for this ${container}, and its time fits the time WRL signed. ` +
        'Who signed the token is a separate check, Timestamp chain.',
      fail: `The token is not for this ${container}, can't be read, or has a time before the ` +
        'one WRL signed.',
      skip: `${undated} The TSA may have been unreachable when WRL signed it, or the ` +
        'timestamp was removed later: the signature does not record that there was one.',
      significance: 'Counts only together with the check Timestamp chain.',
    },
    qualifiedTimestamp: {
      what: `The ${container} has a second token that is labelled as a qualified electronic ` +
        `timestamp. ${compared}`,
      pass: `The token is for this ${container}, and its time fits the time WRL signed. ` +
        'Whether it is a qualified timestamp is a separate check, Qualified chain.',
      fail: `The token is not for this ${container}, can't be read, or has a time before the ` +
        'one WRL signed.',
      significance: 'Counts only together with the check Qualified chain.',
    },
    timestampChain: {
      what: signed,
      pass: 'The token was signed by the TSA named below and not changed since. ' +
        `Its certificate chains to a trusted root. The ${container} existed at the time ` +
        `in the token.${more ? ` ${more}` : ''}`,
      fail: `The token does not prove a time. It says nothing about when this ${container} existed.`,
      skip: 'Certificate chain verification was not performed. No trusted ' +
        'root certificates were provided for chain validation.',
      significance: 'Provides independent, third-party evidence of the date and ' +
        `time at which the ${container} existed in its current form. Unlike the time ` +
        'WRL states, it comes from an independent authority.',
    },
    qualifiedTimestampChain: {
      what: `${signed} The chain has to end at a service that an EU Trusted List names ` +
        'for qualified timestamps, and the authority has to say in the token that ' +
        'it is a qualified one (ETSI EN 319 422, 9.1).',
      pass: 'The token was signed by the qualified timestamp service named below and ' +
        `not changed since. The ${container} existed at the time in the token.${more ? ` ${more}` : ''}`,
      fail: 'The token was not confirmed as a qualified electronic timestamp. No ' +
        'legal presumption follows from it.',
      skip: 'Not checked. No legal presumption follows from this token.',
      significance: 'A qualified electronic timestamp has a legal effect of its own ' +
        'under eIDAS Regulation (EU) No 910/2014. Only a token that passes this ' +
        'check is one.',
    },
  };
}

// Checks that only some verifications have, the same for each kind of file
const EXTRA_EXPLANATIONS = {
  timestampRequired: {
    what: 'The person who ran this verification asked for a file whose time an ' +
      'independent authority confirms (--require-timestamp).',
    fail: "No authority confirms the time. The date rests on WRL's statement alone.",
  },
  signingKey: {
    what: "WRL's list of keys says that the key of this signature must not be " +
      'trusted from a certain time on, because others may have it. Only a ' +
      'timestamp by an independent authority shows that a file was signed before.',
    pass: 'An independent timestamp is from before that time.',
    fail: 'No independent timestamp is from before that time, so the signature ' +
      'may be by somebody else.',
  },
};

const EXPLANATIONS = {
  artifactHashes: {
    what: 'Each file within the web archive was independently verified by ' +
      'recomputing its SHA-256 hash (a cryptographic fingerprint standardized ' +
      'by NIST in FIPS 180-4) and comparing it to the hash recorded in the ' +
      'archive manifest.',
    pass: 'All files within the archive match their recorded hashes. No ' +
      'file has been added, removed, or modified since the archive was created.',
    fail: 'One or more files within the archive do not match their recorded ' +
      'hashes, or the archive has a file its manifest does not list. The ' +
      'archive contents may have been modified after creation.',
    skip: 'File integrity verification was not applicable for this archive.',
    significance: 'Establishes that the individual captured resources ' +
      '(HTML pages, images, scripts) are identical to those recorded at ' +
      'capture time.',
  },
  bundleHash: {
    what: 'The archive manifest (a JSON document listing all captured ' +
      'resources and their properties) was re-serialized using canonical ' +
      'JSON encoding, and its SHA-256 hash was compared to the hash ' +
      'recorded in the signed digest.',
    pass: 'The manifest hash matches. The list of captured resources and ' +
      'their metadata have not been altered.',
    fail: 'The manifest hash does not match. The archive metadata may ' +
      'have been modified after signing.',
    skip: 'Bundle integrity verification was not applicable.',
    significance: 'Establishes that the archive metadata (resource list, ' +
      'file sizes, individual hashes) is identical to what was originally signed.',
  },
  signature: {
    what: 'The digital signature on the archive was verified using Ed25519 ' +
      '(an elliptic-curve signature algorithm standardized in RFC 8032). ' +
      'The signature covers the bundle hash, binding the archive contents ' +
      'to the signing key.',
    pass: 'The digital signature is valid. The archive was signed by the ' +
      'holder of the corresponding private key, and the signed content has ' +
      'not been modified.',
    fail: 'The digital signature is invalid. Either the archive contents ' +
      'have been modified after signing, or the wrong verification key was used.',
    skip: 'Digital signature verification was not applicable.',
    significance: 'Establishes that a specific party (identified by their ' +
      'signing key) attested to the archive contents at the time of signing.',
  },
  ...timestampExplanations('archive', 'capture'),
};

// The same checks on a file record: WRL's signature over the hashes of files
// that stayed with the user.
const RECORD_EXPLANATIONS = {
  artifactHashes: {
    what: 'The SHA-256 hash (a cryptographic fingerprint standardized by NIST ' +
      'in FIPS 180-4) of each file listed in the record was computed again ' +
      'and compared with the hash in the signed record.',
    pass: 'Each file listed in the record matches its recorded hash. The ' +
      'files have not changed since WRL signed the hashes.',
    fail: 'One or more files listed in the record are missing from the ZIP or ' +
      'do not match their recorded hashes.',
    skip: 'One or more files listed in the record were not supplied, so they ' +
      'were not checked.',
    significance: 'Establishes that the supplied files are the files whose ' +
      'hashes were recorded. It does not show who wrote their content, which ' +
      'app they come from, or whether they were complete or edited before ' +
      'their hashes were recorded.',
  },
  bundleHash: {
    what: 'The manifest of the record (a JSON document listing the hash and ' +
      'size of each file, the app the account holder selected, and WRL\'s ' +
      'statement) was re-serialized using canonical JSON encoding, and its ' +
      'SHA-256 hash was compared to the hash recorded in the signed digest.',
    pass: 'The manifest hash matches. The list of files and hashes has not ' +
      'been altered.',
    fail: 'The manifest hash does not match. The record may have been ' +
      'modified after signing.',
    skip: 'Bundle integrity verification was not applicable.',
    significance: 'Establishes that the record is identical to what was ' +
      'originally signed.',
  },
  signature: {
    ...EXPLANATIONS.signature,
    what: 'The digital signature on the record was verified using Ed25519 ' +
      '(an elliptic-curve signature algorithm standardized in RFC 8032). ' +
      'The signature covers the bundle hash, binding the listed file hashes ' +
      'to the signing key.',
    pass: 'The digital signature is valid. The record was signed by the ' +
      'holder of the corresponding private key and has not been modified.',
    fail: 'The digital signature is invalid. Either the record has been ' +
      'modified after signing, or the wrong verification key was used.',
    significance: 'Establishes that a specific party (identified by their ' +
      'signing key) signed the listed hashes. That party did not receive the ' +
      'files.',
  },
  ...timestampExplanations('record', 'record', 'A file that matches a hash in the record existed at that time.'),
};

// The same checks on the report of a case: a PDF and lists that WRL made and signed.
const REPORT_EXPLANATIONS = {
  artifactHashes: {
    what: 'The SHA-256 hash (a cryptographic fingerprint standardized by NIST ' +
      'in FIPS 180-4) of each file of the report was computed again and ' +
      'compared with the hash in the signed manifest. The files are the PDF, ' +
      'the list of captures and, when they were included, the notes.',
    pass: 'All files of the report match their recorded hashes. No file has ' +
      'been added, removed, or changed since WRL signed the report.',
    fail: 'One or more files of the report do not match their recorded hashes, ' +
      'or the ZIP has a file the signed manifest does not list.',
    skip: 'File integrity verification was not applicable.',
    significance: 'Establishes that the PDF and the lists are the ones WRL ' +
      'made. It does not check the bundles of the listed captures, which are ' +
      'separate files.',
  },
  bundleHash: {
    what: 'The manifest of the report (a JSON document listing the hash and ' +
      'size of each file) was re-serialized using canonical JSON encoding, ' +
      'and its SHA-256 hash was compared to the hash recorded in the signed ' +
      'digest.',
    pass: 'The manifest hash matches. The list of files and hashes has not ' +
      'been altered.',
    fail: 'The manifest hash does not match. The report may have been ' +
      'modified after signing.',
    skip: 'Bundle integrity verification was not applicable.',
    significance: 'Establishes that the manifest is identical to what was ' +
      'originally signed.',
  },
  signature: {
    ...EXPLANATIONS.signature,
    what: 'The digital signature on the report was verified using Ed25519 ' +
      '(an elliptic-curve signature algorithm standardized in RFC 8032). ' +
      'The signature covers the bundle hash, binding the files of the report ' +
      'to the signing key.',
    pass: 'The digital signature is valid. The report was signed by the ' +
      'holder of the corresponding private key and has not been modified.',
    fail: 'The digital signature is invalid. Either the report has been ' +
      'modified after signing, or the wrong verification key was used.',
    significance: 'Establishes that a specific party (identified by their ' +
      'signing key) made the report from its records.',
  },
  ...timestampExplanations('report', 'report', 'The timestamps of a listed capture are in its bundle.'),
};

const TRUST_MODELS = {
  embedded:
    'TRUST LEVEL: SELF-ASSERTED (LIMITED)\n\n' +
    'This verification used the signing key embedded within the archive\n' +
    'itself. This confirms the archive\'s contents have not been modified\n' +
    'since they were last signed, but it does not establish who performed\n' +
    'the signing or whether the archive originated from a trusted source.\n' +
    'A party who modifies the archive could also replace the embedded key\n' +
    'and re-sign it.',
  origin:
    'The signing key was retrieved from the capture service operator\'s\n' +
    'HTTPS endpoint. This establishes that the operator published this\n' +
    'key as their signing key at the time of verification. The trust in\n' +
    'this verification depends on the authenticity of the operator\'s\n' +
    'HTTPS endpoint and the integrity of the TLS connection used to\n' +
    'retrieve the key.',
  pinned:
    'The signing key was provided directly by the verifier. The trust\n' +
    'in this verification depends on the verifier\'s confidence that\n' +
    'this key belongs to the expected signing party.',
};

// Words that differ between a web resource capture, a file record and a case report
const CAPTURE_TERMS = {
  title: 'WEB RESOURCE CAPTURE',
  noun: 'capture',
  notDescribed: 'how the capture was made',
  container: 'archive',
  explanations: EXPLANATIONS,
  embeddedTrust: TRUST_MODELS.embedded,
  operator: 'the capture service operator',
  timeLabel: 'Capture time:',
  timeSource: 'self-asserted by capture service',
  subject:
    'A web resource capture is a snapshot of a web page (its HTML, the ' +
    'response headers and screenshots) or of a file, preserved in a WACZ ' +
    '(Web Archive Collection Zipped) archive format. The archive ' +
    'includes a cryptographic manifest listing each captured resource ' +
    'and its hash, a digital signature binding the manifest to a ' +
    'signing key, and optionally one or more timestamps from ' +
    'independent authorities.',
  limitation: 'This tool verifies cryptographic integrity only. It does not ' +
    'verify the accuracy, legality, or completeness of the captured ' +
    'web content itself.',
};

const RECORD_TERMS = {
  title: 'FILE RECORD',
  noun: 'record',
  notDescribed: 'how the files were made',
  container: 'record',
  explanations: RECORD_EXPLANATIONS,
  embeddedTrust: TRUST_MODELS.embedded.replaceAll('archive', 'record'),
  operator: 'the operator',
  timeLabel: 'Signing time:',
  timeSource: 'stated by WRL',
  subject:
    'A file record is a list of SHA-256 hashes of files, signed by WRL ' +
    'and timestamped by an independent authority. The files belong to an ' +
    'account holder, who worked out the hashes and gave them to WRL. A ' +
    'file that has one of these hashes existed at the time of the ' +
    'timestamp and has not changed since. A record does not show who ' +
    'wrote the content of a file, which app it comes from, or whether it ' +
    'was complete or edited before its hash was recorded.',
  limitation: 'This tool verifies cryptographic integrity only. It does not ' +
    'verify the origin, accuracy, legality, or completeness of the files.',
};

const REPORT_TERMS = {
  title: 'CASE REPORT',
  noun: 'report',
  notDescribed: 'how the captures in the case were made',
  container: 'report',
  explanations: REPORT_EXPLANATIONS,
  embeddedTrust: TRUST_MODELS.embedded.replaceAll('archive', 'report'),
  operator: 'the operator',
  timeLabel: 'Report time: ',
  timeSource: 'stated by WRL',
  subject:
    'A case report is a ZIP with a PDF and a list of web resource captures ' +
    'that an account holder put into one case. WRL made it from its records, ' +
    'signed it and had it timestamped by an independent authority. The name ' +
    'of the case and the notes are the words of the account holder. The ' +
    'report lists the hash of the bundle of each capture. The bundles with ' +
    'the captured pages are separate files.',
  limitation: 'This tool verifies cryptographic integrity only. It does not ' +
    'verify the accuracy, legality, or completeness of the captured pages or ' +
    'of the notes, or whether the case holds everything it should.',
};

function termsOf(result) {
  if (result.record) return RECORD_TERMS;
  return result.report ? REPORT_TERMS : CAPTURE_TERMS;
}

function explanationOf(terms, name) {
  return EXTRA_EXPLANATIONS[name] ?? terms.explanations[name];
}

const LEGAL_DISCLAIMER =
  'This report is a technical verification document. It does not\n' +
  'constitute legal advice. The admissibility of this evidence and\n' +
  'the legal weight of the verification results are matters for\n' +
  'determination by the relevant court or tribunal.';

const LIMITATIONS = (terms) => [
  terms.limitation,
  'CRL/OCSP certificate revocation checking is not performed. This ' +
    'tool is designed for offline verification where network access to ' +
    'revocation services may be unavailable.',
  'The tool has the certificate of the qualified timestamp service as ' +
    'the EU Trusted List of Spain named it on 22 December 2026. It does ' +
    'not read the list again, so a later change of the status is not ' +
    'noticed. The current status is at https://eidas.ec.europa.eu/efda/.',
  `Cryptographic verification is deterministic: the same ${terms.container} ` +
    'and signing key will always produce the same verification result.',
];

const ALGORITHMS = [
  { name: 'SHA-256', standard: 'FIPS 180-4 (NIST)', purpose: 'Hash computation for file and bundle integrity' },
  { name: 'Ed25519', standard: 'RFC 8032', purpose: 'Digital signature verification' },
  { name: 'RFC 3161', standard: 'RFC 3161 (IETF)', purpose: 'Timestamp token verification' },
  { name: 'CMS/PKCS#7', standard: 'RFC 5652', purpose: 'Timestamp signature and certificate chain' },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const LINE = '---------------------------------------------------------------------------';
const DOUBLE = '===========================================================================';

function shellQuote(s) {
  return "'" + String(s ?? '').replace(/'/g, "'\\''") + "'";
}

function toolLine(version) {
  return `@w-r-l/verify ${version} (Node.js ${process.versions.node}, ` +
    `${process.platform} ${process.arch})`;
}

function wrap(text, indent = 0, width = 78) {
  const prefix = ' '.repeat(indent);
  const maxLen = width - indent;
  const words = text.split(/\s+/);
  const lines = [];
  let current = '';
  for (const word of words) {
    if (current.length + 1 + word.length > maxLen && current.length > 0) {
      lines.push(prefix + current);
      current = word;
    } else {
      current = current ? current + ' ' + word : word;
    }
  }
  if (current) lines.push(prefix + current);
  return lines.join('\n');
}

function statusLabel(status) {
  if (status === 'pass') return 'PASSED';
  if (status === 'fail') return 'FAILED';
  return 'NOT APPLICABLE';
}

// ---------------------------------------------------------------------------
// formatLegal -- Plain-text legal report
// ---------------------------------------------------------------------------

/**
 * Formats a verification result as a comprehensive plain-text legal report.
 * No ANSI codes. All values untruncated. Timestamps shown separately.
 *
 * @param {object} result  The verification result from verifyWacz()
 * @param {{ version: string, requireTimestamp?: boolean }} opts  Tool version, and the options to repeat
 */
export function formatLegal(result, opts = {}) {
  const out = [];
  const version = opts.version ?? '0.0.0';
  const verifiedAt = new Date().toISOString();
  const { record, report } = result;
  const terms = termsOf(result);

  // Header
  out.push(DOUBLE);
  out.push(`VERIFICATION REPORT: ${terms.title}`);
  out.push(DOUBLE);
  out.push('');
  out.push(`Format:    ${REPORT_FORMAT}`);
  out.push(`Generated: ${verifiedAt}`);
  out.push(`Tool:      ${toolLine(version)}`);
  out.push('');

  // Section 1: Summary
  out.push('1. SUMMARY');
  out.push(LINE);
  out.push('');

  // Trust model warning leads if embedded key
  const kr = result.keyResolution;
  if (kr?.source === 'embedded') {
    out.push(terms.embeddedTrust);
    out.push('');
  }

  const checks = result.checks ?? [];

  // Display order for legal report -- all checks shown individually
  const checkOrder = [
    'artifactHashes',
    'bundleHash',
    'signature',
    'signingKey',
    'timestamp',
    'qualifiedTimestamp',
    'timestampChain',
    'qualifiedTimestampChain',
    'timestampRequired',
  ];

  // Summary counts use only checks that appear in Section 3
  const reportedChecks = checks.filter(c => checkOrder.includes(c.name));
  const applicable = reportedChecks.filter(c => c.status !== 'skip');
  const failed = applicable.filter(c => c.status === 'fail');

  const statement = record && signedStatement(result);
  if (statement) {
    out.push('Statement by WRL, covered by the signature:');
    out.push(wrap(`"${statement}"`));
    out.push('');
  }
  if (record) {
    out.push(wrap(`Result: ${recordVerdict(reportedChecks, record)}`));
  } else if (report) {
    out.push(wrap(`Result: ${reportVerdict(reportedChecks, report)}`));
  } else if (failed.length === 0 && hasNoTimestamp(checks)) {
    out.push(wrap(`Result: ${undatedVerdict()}`));
  } else if (failed.length === 0) {
    out.push(wrap(
      `Result: All ${applicable.length} cryptographic checks passed. ` +
      'No evidence of modification was detected.'
    ));
  } else {
    out.push(wrap(
      `Result: ${failed.length} of ${applicable.length} check(s) failed. ` +
      'This capture cannot be verified as unmodified.'
    ));
  }
  for (const warning of result.warnings ?? []) {
    out.push('');
    out.push(wrap(`Note: ${warning.detail}.`));
  }
  out.push('');
  if (record) {
    for (const [label, text] of recordLines(record)) out.push(`${`${label}:`.padEnd(11)}${text}`);
  }
  if (report) {
    out.push(`Case:      ${report.name ?? 'unknown'}`);
  }
  if (result.capture?.url) {
    out.push(`Page:      ${result.capture.url}`);
  }
  out.push(`Source:    ${result.source ?? 'unknown'}`);
  out.push(`Verified:  ${verifiedAt}`);
  out.push('');

  // Section 2: Subject of Verification
  out.push('2. SUBJECT OF VERIFICATION');
  out.push(LINE);
  out.push('');
  out.push(wrap(terms.subject));
  out.push('');

  const capture = record ?? report ?? result.capture ?? {};
  if (record) {
    for (const [label, text] of recordLines(record)) out.push(`${`${label}:`.padEnd(15)}${text}`);
    out.push(`Record ID:     ${record.id ?? 'unknown'}`);
  }
  if (report) {
    out.push(`Case:          ${report.name ?? 'unknown'}`);
    out.push(`Captures:      ${reportCountsText(report.counts)}`);
  }
  if (capture.url) {
    out.push(`Captured page: ${capture.url}`);
  }
  if (capture.finalUrl) {
    out.push(`Final address: ${capture.finalUrl}`);
  }
  const from = browserLocationText(capture.browserLocation);
  if (from) {
    out.push(`Captured from: ${from}`);
  }
  if (capture.capturedAt) {
    out.push(`Captured at:   ${capture.capturedAt}`);
  }
  out.push(`Source:        ${result.source ?? 'unknown'}`);
  if (capture.signedAt) {
    out.push(`Created:       ${capture.signedAt}`);
  }
  if (capture.bundleHash) {
    out.push(`Bundle hash:   ${capture.bundleHash}`);
  }
  out.push('');

  if (record) {
    out.push('Files listed in the record:');
    for (const file of record.files) {
      out.push(`  ${file.path} (${file.bytes} bytes${file.supplied ? '' : ', not supplied'})`);
      out.push(`  ${file.hash}`);
    }
    out.push('');
  }

  if (report && report.captures.length > 0) {
    out.push('Bundles of the captures listed in the report:');
    for (const { itemNo, url, bundleHash, status, detail } of report.captures) {
      out.push(`  ${itemNo ?? '?'}  ${url ?? 'unknown'}`);
      out.push(bundleHash
        ? `     ${bundleHash}  ${status ?? 'not checked'}${detail ? `: ${detail}` : ''}`
        : '     WRL has no bundle of this capture');
    }
    out.push('');
  }

  const unlisted = unlistedFilesNote(result);
  if (unlisted) {
    out.push(wrap(`${unlisted}.`));
    out.push('');
  }

  const qualityNotes = captureQualityNotes(capture.quality);
  if (qualityNotes.length > 0) {
    out.push('Recorded by the capture service and covered by the signature:');
    for (const note of qualityNotes) {
      out.push(wrap(`- ${note}.`));
    }
    out.push('');
  }

  // Section 3: Verification Checks Performed
  out.push('3. VERIFICATION CHECKS PERFORMED');
  out.push(LINE);
  out.push('');

  let subNum = 1;
  for (const name of checkOrder) {
    const check = checks.find(c => c.name === name);
    if (!check) continue;

    const label = checkLabel(name);
    const expl = explanationOf(terms, name);
    // Files that were not supplied: "not applicable" would hide that
    const unchecked = record && name === 'artifactHashes' && check.status === 'skip';

    out.push(`3.${subNum} ${label}`);
    out.push('');
    out.push(`Status: ${unchecked ? 'NOT CHECKED' : statusLabel(check.status)}`);
    out.push('');

    if (expl) {
      out.push(wrap(expl.what));
      out.push('');

      if (check.status === 'pass') {
        out.push(wrap(expl.pass));
      } else if (check.status === 'fail') {
        out.push(wrap(expl.fail));
        if (check.detail) {
          out.push('');
          out.push(wrap(`Detail: ${check.detail}`));
        }
      } else {
        out.push(wrap(expl.skip));
        if (check.detail) {
          out.push('');
          out.push(wrap(`Detail: ${check.detail}`));
        }
      }
      if (expl.significance) {
        out.push('');
        out.push(wrap(`Evidentiary significance: ${expl.significance}`));
      }
    }
    out.push('');

    // Timestamp-specific details
    const [stamp, kind] = name === 'timestampChain' ? [capture.timestamp, 'TSA']
      : name === 'qualifiedTimestampChain' ? [capture.qualifiedTimestamp, 'QTSA'] : [];
    if (stamp) {
      out.push(`  ${`${kind}:`.padEnd(10)}${authorityName(stamp)}`);
      out.push(`  Address:  ${stamp.tsa}`);
      out.push(`  Time:     ${stamp.genTime}`);
      out.push('');
    }

    subNum++;
  }

  // Section 4: Chain of Custody
  out.push('4. CHAIN OF CUSTODY');
  out.push(LINE);
  out.push('');
  out.push(wrap(
    `The ${terms.container} was obtained from: ${result.source ?? 'unknown'}`
  ));
  out.push('');

  if (kr) {
    if (kr.source === 'origin' && kr.origin) {
      out.push(wrap(
        `The signing key (ID: ${kr.keyId ?? 'unknown'}) was retrieved ` +
        `from ${terms.operator}'s HTTPS endpoint at ` +
        `${kr.origin}. The key retrieval was performed over an ` +
        'encrypted TLS connection.'
      ));
    } else if (kr.source === 'embedded') {
      out.push(wrap(
        `The signing key (ID: ${kr.keyId ?? 'unknown'}) was extracted ` +
        `from the ${terms.container} itself (embedded key). See the trust level ` +
        'warning in Section 1.'
      ));
    } else if (kr.source === 'pinned') {
      out.push(wrap(
        `The signing key (ID: ${kr.keyId ?? 'unknown'}) was provided ` +
        'directly by the party performing this verification.'
      ));
    }
    out.push('');
  }

  out.push(wrap(
    'Verification was performed locally on the machine identified in ' +
    'the Methodology section. No data was transmitted to external ' +
    'services during verification.'
  ));
  out.push('');
  out.push(wrap(
    'This report is plain text and is not itself digitally signed. ' +
    'The integrity of the verification results can be confirmed by ' +
    're-running the verification using the instructions in the ' +
    'Methodology section.'
  ));
  out.push('');

  // Section 5: Applicable Legal Standards
  out.push('5. APPLICABLE LEGAL STANDARDS');
  out.push(LINE);
  out.push('');
  out.push(wrap(
    'United States -- Federal Rule of Evidence 901(b)(9): This rule ' +
    'provides for authentication of evidence through "evidence ' +
    'describing a process or system and showing that it produces an ' +
    `accurate result." This verification report describes how the ${terms.noun} ` +
    `was checked. It does not describe ${terms.notDescribed}.`
  ));
  out.push('');

  // eIDAS section -- always present, but qualified timestamp significance
  // highlighted when one exists
  const hasQualified = capture.qualifiedTimestamp?.qualified === true;
  out.push(wrap(
    'European Union -- eIDAS Regulation (EU) No 910/2014: Article 41(1) ' +
    'provides that an electronic timestamp shall not be denied legal ' +
    'effect and admissibility as evidence in legal proceedings solely ' +
    'on the grounds that it is in electronic form or that it does not ' +
    'meet the requirements of a qualified electronic timestamp.'
  ));
  out.push('');

  if (hasQualified) {
    out.push(wrap(
      `This ${terms.noun} includes a qualified electronic timestamp. Under ` +
      'Article 41(2), a qualified electronic timestamp enjoys a ' +
      'presumption of the accuracy of the date and time it indicates ' +
      'and of the integrity of the data to which the date and time ' +
      'are bound. This presumption is rebuttable but shifts the burden ' +
      'of proof.'
    ));
    out.push('');
  }

  out.push(wrap(LEGAL_DISCLAIMER));
  out.push('');

  // Section 6: Methodology
  out.push('6. METHODOLOGY');
  out.push(LINE);
  out.push('');
  out.push(`Tool:        @w-r-l/verify`);
  out.push(`Version:     ${version}`);
  out.push(`Source:      https://www.npmjs.com/package/@w-r-l/verify`);
  out.push(`Runtime:     Node.js ${process.versions.node}`);
  out.push(`Platform:    ${process.platform} ${process.arch}`);
  out.push('');

  out.push('Cryptographic algorithms:');
  for (const alg of ALGORITHMS) {
    out.push(`  ${alg.name.padEnd(12)} ${alg.standard.padEnd(20)} ${alg.purpose}`);
  }
  out.push('');

  out.push(wrap(
    'All cryptographic operations use the Node.js built-in crypto ' +
    'module (Web Crypto API for Ed25519 signature verification).'
  ));
  out.push('');

  out.push('Limitations:');
  for (const lim of LIMITATIONS(terms)) {
    out.push(wrap(`- ${lim}`, 2));
  }
  out.push('');

  // Reproducibility
  out.push('Reproducibility:');
  out.push(wrap(
    `To independently verify this ${terms.noun}, install @w-r-l/verify ` +
    `version ${version} and run:`
  ));
  out.push('');
  // Build command from result, not process.argv (security: avoid leaking paths)
  let cmd = `  npx @w-r-l/verify@${version} ${shellQuote(result.source ?? '<file-or-url>')}`;
  if (kr?.source === 'origin' && kr.origin) {
    cmd += ` --origin ${shellQuote(kr.origin)}`;
  } else if (kr?.source === 'embedded') {
    cmd += ' --trust-embedded';
  }
  if (record?.files.some(f => !f.supplied)) {
    cmd += ' --without-files';
  }
  if (report?.captures[0]?.status) {
    cmd += " --captures '<folder>'";
  }
  if (opts.requireTimestamp) {
    cmd += ' --require-timestamp';
  }
  cmd += ' --legal';
  out.push(cmd);
  out.push('');
  out.push(wrap(
    'If custom trust root certificates were used during the original ' +
    'verification (via --trust-root), they must be supplied again when ' +
    're-running the command above.'
  ));
  out.push('');

  // Section 7: Full Technical Details
  out.push('7. FULL TECHNICAL DETAILS');
  out.push(LINE);
  out.push('');
  out.push(wrap(
    'The following values are provided untruncated for independent ' +
    'verification and cross-reference with other records.'
  ));
  out.push('');

  if (capture.bundleHash) {
    out.push(`Bundle hash:       ${capture.bundleHash}`);
  }
  if (capture.signature) {
    out.push(`Signature:         ${capture.signature}`);
  }
  if (capture.publicKey) {
    out.push(`Embedded key:      ${capture.publicKey}`);
    // Repeat trust warning inline for embedded key
    if (kr?.source === 'embedded') {
      out.push('                   (SELF-ASSERTED -- see trust warning in');
      out.push('                   Section 1)');
    }
  }
  if (kr?.keyId) {
    out.push(`Key ID:            ${kr.keyId}`);
  }
  if (kr?.source) {
    const sourceLabel = kr.source === 'origin'
      ? `operator (${kr.origin ?? 'unknown'})`
      : kr.source === 'embedded'
        ? `embedded in ${terms.container} (self-asserted)`
        : 'user-provided';
    out.push(`Key source:        ${sourceLabel}`);
  }
  out.push('');

  out.push('Timestamps:');
  out.push('');
  if (capture.signedAt) {
    out.push(`  ${terms.timeLabel}      ${capture.signedAt}`);
    out.push(`                     (${terms.timeSource})`);
  }
  if (capture.timestamp) {
    out.push(`  TSA time:          ${capture.timestamp.genTime}`);
    out.push(`  TSA identity:      ${authorityName(capture.timestamp)}`);
    out.push(`                     (${capture.timestamp.checked ? 'independent RFC 3161 timestamp' : 'authority not checked'})`);
  }
  if (capture.qualifiedTimestamp) {
    out.push(`  QTSA time:         ${capture.qualifiedTimestamp.genTime}`);
    out.push(`  QTSA identity:     ${authorityName(capture.qualifiedTimestamp)}`);
    out.push(`                     (${hasQualified ? 'qualified timestamp, eIDAS Art. 41' : 'not checked as qualified'})`);
  }
  out.push(`  Verification time: ${verifiedAt}`);
  out.push('                     (time this report was generated)');
  out.push('');

  out.push(DOUBLE);
  out.push('END OF VERIFICATION REPORT');
  out.push(DOUBLE);
  out.push('');

  process.stdout.write(out.join('\n'));
}

// ---------------------------------------------------------------------------
// formatLegalJson -- JSON legal report
// ---------------------------------------------------------------------------

/**
 * Formats a verification result as a JSON legal report.
 * Includes explanatory fields, legal context, and methodology.
 *
 * @param {object} result  The verification result from verifyWacz()
 * @param {{ version: string }} opts  Options including tool version
 */
export function formatLegalJson(result, opts = {}) {
  const version = opts.version ?? '0.0.0';
  const verifiedAt = new Date().toISOString();
  const { record, report } = result;
  const terms = termsOf(result);
  const capture = record ?? report ?? result.capture ?? {};
  const kr = result.keyResolution ?? {};
  const checks = result.checks ?? [];

  const applicable = checks.filter(c => c.status !== 'skip');
  const failed = applicable.filter(c => c.status === 'fail');

  let summaryStatement;
  if (record) {
    summaryStatement = recordVerdict(checks, record);
  } else if (report) {
    summaryStatement = reportVerdict(checks, report);
  } else if (failed.length === 0 && hasNoTimestamp(checks)) {
    summaryStatement = undatedVerdict();
  } else if (failed.length === 0) {
    summaryStatement =
      `All ${applicable.length} cryptographic checks passed. ` +
      'No evidence of modification was detected.';
  } else {
    summaryStatement =
      `${failed.length} of ${applicable.length} check(s) failed. ` +
      'This capture cannot be verified as unmodified.';
  }

  const enrichedChecks = checks.map(c => {
    const expl = explanationOf(terms, c.name) ?? {};
    return {
      name: c.name,
      label: checkLabel(c.name),
      status: c.status,
      detail: c.detail ?? null,
      explanation: expl.what ?? null,
      result: expl[c.status] ?? null,
      significance: expl.significance ?? null,
    };
  });

  // Timestamps -- separate standard and qualified
  const timestamps = {};
  if (capture.timestamp) {
    timestamps.standard = {
      genTime: capture.timestamp.genTime,
      tsa: capture.timestamp.tsa,
      authority: capture.timestamp.authority ?? null,
      checked: capture.timestamp.checked ?? null,
      type: 'RFC 3161',
    };
  }
  if (capture.qualifiedTimestamp) {
    timestamps.qualified = {
      genTime: capture.qualifiedTimestamp.genTime,
      tsa: capture.qualifiedTimestamp.tsa,
      authority: capture.qualifiedTimestamp.authority ?? null,
      checked: capture.qualifiedTimestamp.checked ?? null,
      type: capture.qualifiedTimestamp.qualified
        ? 'eIDAS qualified (EU No 910/2014, Art. 41)'
        : 'RFC 3161, not checked as qualified',
    };
  }
  if (capture.signedAt) {
    timestamps[terms.noun] = {
      time: capture.signedAt,
      source: terms.timeSource,
    };
  }
  timestamps.verification = {
    time: verifiedAt,
    source: 'generated by verification tool',
  };

  // Key resolution with trust model
  let trustModel;
  if (kr.source === 'embedded') {
    trustModel = 'Self-asserted (limited). The signing key was embedded ' +
      `in the ${terms.container}. This proves internal consistency only, not provenance.`;
  } else if (kr.source === 'origin') {
    trustModel = `Operator-published. The signing key was retrieved from ` +
      `${kr.origin ?? 'the operator'} over HTTPS.`;
  } else if (kr.source === 'pinned') {
    trustModel = 'User-provided. The signing key was supplied directly ' +
      'by the verifier.';
  } else {
    trustModel = null;
  }

  const out = {
    reportFormat: REPORT_FORMAT,
    verified: result.verified ?? null,
    tool: {
      name: '@w-r-l/verify',
      version,
      nodeVersion: process.versions.node,
      platform: process.platform,
      arch: process.arch,
    },
    summary: {
      statement: summaryStatement,
      verified: result.verified ?? null,
      timeConfirmed: result.timeConfirmed ?? null,
      warnings: result.warnings ?? [],
      source: result.source ?? null,
      ...(record
        ? { recordedAt: record.signedAt ?? null }
        : report
          ? { reportedAt: report.signedAt ?? null }
          : { capturedUrl: capture.url ?? null, captureDate: capture.signedAt ?? null }),
    },
    checks: enrichedChecks,
    [terms.noun]: {
      bundleHash: capture.bundleHash ?? null,
      signature: capture.signature ?? null,
      embeddedPublicKey: capture.publicKey ?? null,
      signedAt: capture.signedAt ?? null,
      unlistedFiles: capture.unlistedFiles ?? null,
      ...(record
        ? {
            id: record.id,
            tool: record.tool,
            toolStatedBy: record.toolStatedBy,
            pageUrl: record.pageUrl,
            seenAt: record.seenAt,
            statement: record.statement,
            files: record.files,
          }
        : report
          ? { name: report.name, counts: report.counts, captures: report.captures }
          : {
              url: capture.url ?? null,
              finalUrl: capture.finalUrl ?? null,
              capturedAt: capture.capturedAt ?? null,
              quality: capture.quality ?? null,
              browserLocation: capture.browserLocation ?? null,
            }),
    },
    timestamps,
    keyResolution: {
      keyId: kr.keyId ?? null,
      source: kr.source ?? null,
      origin: kr.origin ?? null,
      endpoint: kr.endpoint ?? null,
      compromisedSince: kr.compromisedSince ?? null,
      publicKey: capture.publicKey ?? null,
      trustModel,
    },
    legalContext: {
      disclaimer: LEGAL_DISCLAIMER.replace(/\n/g, ' '),
      applicableFrameworks: [
        {
          jurisdiction: 'United States',
          reference: 'Federal Rule of Evidence 901(b)(9)',
          relevance: 'Authentication of evidence through description of ' +
            'a process or system showing it produces an accurate result.',
        },
        {
          jurisdiction: 'European Union',
          reference: 'eIDAS Regulation (EU) No 910/2014, Article 41',
          relevance: 'Electronic timestamps shall not be denied legal ' +
            'effect solely on the grounds of electronic form.',
        },
      ],
    },
    methodology: {
      algorithms: ALGORITHMS.map(a => ({
        name: a.name,
        standard: a.standard,
        purpose: a.purpose,
      })),
      cryptoLibrary: 'Node.js built-in crypto (Web Crypto API for Ed25519)',
      limitations: LIMITATIONS(terms),
    },
    verifiedAt,
  };

  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
}
