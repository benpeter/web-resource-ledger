# Decisions

## What was wrong

Tested with tokens made in the test and with a real capture. 0.9.0 accepted

- a changed time, hash or claim in the content of a token (nothing compared the
  signed `messageDigest` with the content)
- a token signed with a certificate somebody made themselves, whose issuer field
  names "DigiCert Trusted G4 TimeStamping RSA4096 SHA256 2025 CA1".
  `X509Certificate.checkIssued()` compares names and key identifiers only
- a certificate issued by one that is no authority, or by one that had expired
- a missing or wrong `contentType`, two signatures, an unknown digest algorithm
- a certificate other than the one the token names

SHA-1 and missing signed attributes were refused by accident (a failed signature
and an exception). Now they have their own texts.

The gap is in every published version, 0.1.0 to 0.9.0. The label "qualified" came
with 0.2.1, the presumption in the legal report with 0.3.0.

## The checks

- **`openssl ts -verify` is the reference.** It refuses the same tokens, also one
  without the certificate identifier. So a token without it fails, though the
  brief only asked to check it when it is there. RFC 3161, 2.4.1 says MUST.
- **The content is hashed as the time reader sees it.** `extractContent()` in
  rfc3161.js gives the bytes to both, so two parsers can't see two contents.
- **SHA-1 is refused as digest algorithm**, but accepted in the old certificate
  identifier (ESSCertID), where RFC 3161 fixes it. The signature covers that hash.
- **An anchor has to be an authority.** The package's folder of trusted roots also
  has DigiCert's intermediate and one signer certificate, because tokens of early
  2026 came without certificates. The signer only helps to build the chain.
- **`verifyCmsChain()` reads the time from the token.** Its third parameter is
  gone. A caller that still sends one is not affected.
- **Not checked:** revocation (the tool works without a network, and the legal
  report says so), and name constraints (none of these authorities has any).

## The qualified timestamp

- **The anchor is Sectigo Qualified Time Stamping CA R35**, and not the root above
  it. The EU Trusted List names this certificate as the service. Another authority
  below the same root would not be a qualified one.
- **Where the certificate is from**, all read on 25 December 2026:
  - the Trusted List of Spain, https://tsl.digital.gob.es/TSL.xml, number 192 of
    22 December 2026, provider "Sectigo (Europe) SL", service type `TSA/QTST`,
    status `granted` since 5 May 2021. The certificate that signed this list is one
    of the two that the EU's list of lists
    (https://ec.europa.eu/tools/lotl/eu-lotl.xml) names for Spain. The XML
    signatures themselves were not verified
  - Sectigo, http://crt.sectigo.com/SectigoQualifiedTimeStampingCAR35.crt
  - a timestamp WRL got on 24 December 2026

  SHA-256 of all three:
  `cd0a3e00a1bdae3a159fa9e3d70f8e664f560fdce16357cbe440ed0b0d88244f`
- **The certificate has no qcStatements.** The brief expected them there. ETSI EN
  319 422, 9.1 and annex B put the statement `esi4-qtstStatement-1` into the token,
  where the authority signs it, and Sectigo does so. Both are needed: this anchor
  and this statement.
- **Another authority with that label fails**, and is not "not checked". WRL asks
  one authority for these. If it ever asks another, the package needs its
  certificate first, as with DigiCert. `--trust-root` does not make a timestamp
  qualified, because the tool can't know what that root is.
- **Two new checks in place of a changed one.** `qualifiedTimestamp` still means
  "the hash is right" for programs that read it. `qualifiedTimestampChain` is new.

## The time

- **Before the signed time: fails**, with 60 seconds of room. In 26 stamps from
  23 files (March to December 2026) the difference was between -0.9 and +2.1
  seconds. The minus comes from DigiCert's times, which have no milliseconds.
- **More than an hour later: a note**, not a failure. A capture, a record and a
  report are stamped within seconds. The list of a crawl waits up to 10 minutes for
  the authority. The list of a crawl that ended before lists existed can have a
  stamp from days later, and that is no fault of the file.
- **A time from a token that failed is not shown**, in no output. In 0.9.0 the
  legal report printed the false one.

## Files without a timestamp

- **Exit code 0 stays.** Nothing was changed, scripts depend on the 0, and older
  captures are like that. `--require-timestamp` is there for who wants an error.
- **The first line changes**, because many people read no further.
- **The name shown for an authority comes from its certificate.** The `tsa` address
  in the file is signed by nobody. It is still in the JSON.

## The Worker

- **It checks nonce, hash and `messageDigest` before it stores a stamp.** It
  accepted a stamp without the nonce it had sent. It also refused a good one when
  the random nonce began with a zero byte, 1 in 256, because it compared texts.
- **It does not check the signature.** The full check takes 6.5 ms of CPU time for
  each stamp (measured in Node.js) and adds pkijs and asn1js, 870 KB of source, to
  the Worker. A forged answer on the plain HTTP path to DigiCert would be stored
  and then refused by every verifier. Somebody who can do that can also block the
  request, with the same result: a file without a confirmed date.
- `verifyTimestamp()` in the Worker, behind the verification page, still compares
  the hash only. It reads WRL's own stored copy. What the page says about it is
  phase 0341.
