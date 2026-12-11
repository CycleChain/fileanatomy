---
title: Inside an X.509 certificate, byte by byte
description: An X.509 certificate is DER-encoded ASN.1, a tree of tag, length and value. We decode an 802-byte PEM file into its 552 bytes and read every field.
date: 2026-12-11
tags: x509, certificate, asn.1, der, pem, tls
formats: x509
---

In almost every HTTPS handshake the server sends an X.509 certificate. Underneath the base64 is a small, strict tree: every value is a tag byte, a length and the value.

The examples below use the 802-byte sample certificate from the [X.509 / PEM page](/x509/), where every field is clickable. It is a self-signed certificate for `fileanatomy.com` with an elliptic curve P-256 key.

## PEM is base64 between two text lines

The sample file starts with plain ASCII:

```
00000000: 2d2d 2d2d 2d42 4547 494e 2043 4552 5449  -----BEGIN CERTI
00000010: 4649 4341 5445 2d2d 2d2d 2d0a 4d49 4943  FICATE-----.MIIC
00000020: 4a44 4343 4163 7167 4177 4942 4167 4949  JDCCAcqgAwIBAgII
```

The first 28 bytes are the line `-----BEGIN CERTIFICATE-----` and a newline. The five dashes are what identify a [PEM](/glossary/pem/) file, and the [`2D 2D 2D 2D` dictionary entry](/magic/2d-2d-2d-2d/) lists the other labels that share them, such as `PRIVATE KEY` and `CERTIFICATE REQUEST`.

From offset 28 the file is base64, wrapped at 64 characters per line. The last base64 line ends at offset 775, and the footer fills offsets 776 to 801:

```
00000300: 7a57 4852 422b 410a 2d2d 2d2d 2d45 4e44  zWHRB+A.-----END
00000310: 2043 4552 5449 4649 4341 5445 2d2d 2d2d   CERTIFICATE----
00000320: 2d0a                                     -.
```

The sizes add up exactly. Base64 turns the 552-byte certificate into 736 characters: 11 lines of 64 and one of 32, plus 12 newlines, is 748 bytes. With the 28-byte header and 26-byte footer that makes 802 bytes.

PEM is only a wrapper. Decode the base64 and you have the DER certificate that a `.der` file holds directly.

## DER: tag, length, value

[ASN.1 DER](/glossary/asn1-der/) is a [TLV](/glossary/tlv/) encoding. Each element is one tag byte, a length and the value. The first four decoded bytes are:

```
30 82 02 24
```

| Byte | Meaning |
|---|---|
| `30` | Tag: SEQUENCE, constructed |
| `82` | Long length form: the next 2 bytes are the length |
| `02 24` | Length 548 |

A length below 128 fits in one byte. Longer ones start with `80` plus the count of length bytes. The certificate is 4 header bytes plus 548 content bytes: 552.

This is why almost every PEM certificate starts with `MII`. The bytes `30 82` followed by a length between 256 and 16383 always encode to `MII` plus one more character. Here `30 82 02` becomes `MIIC`.

The certificate SEQUENCE holds exactly three elements:

| Decoded offset | Element | Size |
|---|---|---|
| 0x004 | TBSCertificate, the part that gets signed | 462 bytes |
| 0x1D2 | Signature algorithm | 12 bytes |
| 0x1DE | Signature value, a BIT STRING | 74 bytes |

## Version and serial number

The TBSCertificate opens with `30 82 01 CA`, a SEQUENCE of 458 bytes. Its first field is the version:

```
A0 03 02 01 02
```

`A0` is the context tag `[0]` wrapping an INTEGER (`02`) of value 2. Versions count from zero, so 2 means v3, the only version with extensions.

The serial number follows as a plain INTEGER: `02 08 1F 2E 3D 4C 5B 6A 79 80`. That is 8 bytes, `1F:2E:3D:4C:5B:6A:79:80`. RFC 5280 allows up to 20 bytes, and the issuer must never reuse a serial.

## The signature algorithm, as an OID

```
30 0A 06 08 2A 86 48 CE 3D 04 03 02
```

Tag `06` is an OBJECT IDENTIFIER. The 8 bytes decode to `1.2.840.10045.4.3.2`, which is ECDSA with SHA-256. The first byte packs two numbers: `2A` is 42, which is 1 × 40 + 2. Every later number is written 7 bits per byte, with the high bit set on every byte except the last. So `86 48` is 840 and `CE 3D` is 10045.

It appears again after the TBSCertificate; the inner copy is signed.

## Issuer and subject names

The issuer starts at decoded offset 0x023 with `30 3E`, a 62-byte SEQUENCE. A name is a list of SETs, and each SET holds one attribute: an OID and a string.

| Attribute | OID | String type | Value |
|---|---|---|---|
| C | 2.5.4.6 (`55 04 06`) | PrintableString (`13`) | `TR` |
| O | 2.5.4.10 (`55 04 0A`) | UTF8String (`0C`) | `File Anatomy` |
| CN | 2.5.4.3 (`55 04 03`) | UTF8String (`0C`) | `fileanatomy.com` |

The subject at 0x083 holds the same 62 bytes. Issuer equal to subject is the mark of a self-signed certificate.

## Validity

The validity SEQUENCE at 0x063 holds two UTCTime values, tag `17`, 13 bytes each:

| Field | Raw text | Meaning |
|---|---|---|
| Not before | `261210213617Z` | 2026-12-10 21:36:17 UTC |
| Not after | `361207213617Z` | 2036-12-07 21:36:17 UTC |

UTCTime has a two-digit year. Values 50 to 99 mean 19xx and 00 to 49 mean 20xx. RFC 5280 requires GeneralizedTime (tag `18`, four-digit year) for dates in 2050 or later.

## The public key

SubjectPublicKeyInfo at 0x0C3 is a SEQUENCE of 89 bytes. It names the key type and then carries the key:

- `1.2.840.10045.2.1`: ecPublicKey.
- `1.2.840.10045.3.1.7`: the curve prime256v1, also called P-256.
- `03 42 00 04 A8 B7 …`: a BIT STRING of 66 bytes.

A BIT STRING's first byte counts unused bits, here 0. Then `04` marks an uncompressed point: 32 bytes of X, 32 of Y.

## Extensions

At 0x11E the tag `A3` opens the `[3]` extensions wrapper, 177 bytes. Each is an OID, an optional critical flag (`01 01 FF`) and an OCTET STRING of nested DER. Six here:

| Extension | OID | Critical | Value |
|---|---|---|---|
| Basic constraints | 2.5.29.19 | yes | CA: FALSE |
| Key usage | 2.5.29.15 | yes | digitalSignature |
| Extended key usage | 2.5.29.37 | no | serverAuth, clientAuth |
| Subject alternative name | 2.5.29.17 | no | DNS:fileanatomy.com, DNS:www.fileanatomy.com |
| Subject key identifier | 2.5.29.14 | no | 5D:BA:1C:17:… (20 bytes) |
| Authority key identifier | 2.5.29.35 | no | keyid 5D:BA:1C:17:… |

Key usage is the BIT STRING `03 02 07 80`: 7 unused bits, then `80`, so only bit 0, digitalSignature, is set. Matching key identifiers again show the certificate signed itself.

## The signature

The signature BIT STRING at 0x1DE is `03 48 00` followed by 71 bytes. For ECDSA those bytes are another DER SEQUENCE of two INTEGERs, r and s:

```
30 45 02 21 00 DA 21 48 … 02 20 31 13 17 3B …
```

r is 33 bytes: its first byte `DA` has the high bit set, and DER INTEGERs are signed, so a `00` keeps it positive. s starts with `31` and stays 32 bytes. The signature covers exactly the 462 bytes of the TBSCertificate, from decoded offset 4 to 465.

## Reading one yourself

```bash
openssl x509 -in sample.crt -noout -text
openssl asn1parse -in sample.crt
```

Or drop a `.crt`, `.pem` or `.der` file on the [X.509 page](/x509/). Nothing is uploaded.

## Frequently asked questions

### What is the difference between PEM and DER?

DER is the binary encoding of the certificate. PEM is the same DER bytes in base64, wrapped at 64 characters and placed between `-----BEGIN` and `-----END` lines. Converting changes no field and keeps the signature valid.

### Why does every certificate start with MII?

A certificate is a DER SEQUENCE (`30`) whose length usually needs two bytes (`82`). Base64 turns `30 82` plus a first length byte below `40` hex into `MII` and one more character. Every certificate whose content is 256 to 16383 bytes long starts that way.

### What does the TBSCertificate contain?

TBS stands for "to be signed". It holds everything from the version to the extensions. The issuer signs these DER bytes alone.

### How can I tell if a certificate is self-signed?

Compare the issuer and subject names: in a self-signed certificate they are identical. The authority key identifier also equals the subject key identifier, `5D:BA:1C:17:…` in the sample.

### Why is an ECDSA P-256 signature about 71 bytes instead of 64?

The two 32-byte numbers r and s are stored as DER INTEGERs inside a SEQUENCE. That adds 6 bytes of tags and lengths, plus one `00` byte for each number whose top bit is set. The sample signature is 71 bytes because only r needed that byte.
