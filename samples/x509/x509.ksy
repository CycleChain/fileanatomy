meta:
  id: x509
  title: X.509 certificate (DER)
  file-extension:
    - der
    - cer
    - crt
  xref:
    mime: application/pkix-cert
    rfc: 5280
  license: Apache-2.0
  ks-version: '0.11'
  endian: be
doc: |
  An X.509 v3 certificate encoded with ASN.1 DER. Every value is a TLV: one
  tag byte (bits 7-6 class, bit 5 constructed, bits 4-0 number), a length
  (one byte below 0x80; otherwise 0x80 | n followed by an n-byte big-endian
  length) and the value. The certificate is a SEQUENCE of the to-be-signed
  part (tbsCertificate), the signature algorithm and the signature as a BIT
  STRING. tbsCertificate holds an optional [0] version, the serial number,
  the signature algorithm again, issuer, validity, subject, the public key and
  optional [1] / [2] unique IDs and [3] extensions.

  PEM files (.pem, .crt) are this DER encoded as base64 text between
  "-----BEGIN CERTIFICATE-----" and "-----END CERTIFICATE-----" lines; strip
  the armour and decode the base64 to DER before parsing with this spec.
  Extension values (OCTET STRING contents) are parsed as generic TLV trees.
doc-ref: https://www.rfc-editor.org/rfc/rfc5280#section-4.1
seq:
  - id: tag
    type: u1
    valid: 0x30
    doc: SEQUENCE, constructed.
  - id: len
    type: der_len
  - id: body
    type: certificate
    size: len.value
types:
  der_len:
    doc: DER length. Short form below 0x80, else 0x80 | number of length bytes (1-4 here).
    seq:
      - id: first
        type: u1
      - id: long_value
        type:
          switch-on: first
          cases:
            0x81: u1
            0x82: u2
            0x83: b24
            0x84: u4
        if: first >= 0x80
    instances:
      value:
        value: 'first < 0x80 ? first : long_value'
  tlv:
    doc: Any DER value. Constructed values hold a list of nested TLVs; primitive ones raw bytes.
    seq:
      - id: tag
        type: u1
      - id: len
        type: der_len
      - id: children
        type: tlv_list
        size: len.value
        if: is_constructed
      - id: value
        size: len.value
        if: not is_constructed
    instances:
      tag_class:
        value: tag >> 6
        enum: tag_class
      is_constructed:
        value: (tag & 0x20) != 0
      tag_number:
        value: tag & 0x1f
        doc: Universal numbers are listed in the universal_tag enum.
  tlv_list:
    seq:
      - id: items
        type: tlv
        repeat: eos
  certificate:
    seq:
      - id: tbs_tag
        type: u1
        valid: 0x30
      - id: tbs_len
        type: der_len
      - id: tbs_certificate
        type: tbs_certificate
        size: tbs_len.value
        doc: The signed bytes are this whole TLV (tag, length and body).
      - id: signature_algorithm
        type: algorithm_identifier
        doc: Must equal tbs_certificate.signature.
      - id: signature_value
        type: bit_string
        doc: RSA signature bytes, or for ECDSA a DER SEQUENCE { r INTEGER, s INTEGER }.
  tbs_certificate:
    seq:
      - id: version
        type: explicit_version
        if: first_tag == 0xa0
        doc: '[0] EXPLICIT INTEGER; absent means v1. Value 2 means v3.'
      - id: serial_number
        type: der_integer
      - id: signature
        type: algorithm_identifier
      - id: issuer
        type: name
      - id: validity
        type: validity
      - id: subject
        type: name
      - id: subject_public_key_info
        type: subject_public_key_info
      - id: optional_fields
        type: tbs_optional
        repeat: eos
        doc: '[1] issuerUniqueID, [2] subjectUniqueID (v2+), [3] extensions (v3).'
    instances:
      first_tag:
        pos: 0
        type: u1
  explicit_version:
    seq:
      - id: tag
        type: u1
        valid: 0xa0
      - id: len
        type: der_len
      - id: value
        type: der_integer
  der_integer:
    doc: INTEGER, two's complement big-endian; serial numbers may be up to 20 bytes.
    seq:
      - id: tag
        type: u1
        valid: 0x02
      - id: len
        type: der_len
      - id: value
        size: len.value
  oid:
    doc: OBJECT IDENTIFIER. First byte is 40 * arc1 + arc2, then base-128 arcs (high bit = more bytes follow).
    seq:
      - id: tag
        type: u1
        valid: 0x06
      - id: len
        type: der_len
      - id: arcs
        type: oid_arcs
        size: len.value
  oid_arcs:
    seq:
      - id: arcs
        type: oid_arc
        repeat: eos
  oid_arc:
    seq:
      - id: groups
        type: u1
        repeat: until
        repeat-until: _ < 0x80
        doc: 7 bits per byte, most significant group first.
  algorithm_identifier:
    seq:
      - id: tag
        type: u1
        valid: 0x30
      - id: len
        type: der_len
      - id: body
        type: algorithm_identifier_body
        size: len.value
  algorithm_identifier_body:
    seq:
      - id: algorithm
        type: oid
        doc: e.g. 1.2.840.10045.4.3.2 ecdsa-with-SHA256, 1.2.840.113549.1.1.12 sha384WithRSAEncryption, 1.3.101.112 Ed25519.
      - id: parameters
        type: tlv
        repeat: eos
        doc: Zero or one value. NULL for RSA, a curve OID for EC keys, absent for ECDSA signatures and Ed25519.
  name:
    doc: RDNSequence, a SEQUENCE OF RelativeDistinguishedName.
    seq:
      - id: tag
        type: u1
        valid: 0x30
      - id: len
        type: der_len
      - id: body
        type: name_body
        size: len.value
  name_body:
    seq:
      - id: rdns
        type: relative_distinguished_name
        repeat: eos
  relative_distinguished_name:
    doc: SET OF AttributeTypeAndValue, usually exactly one.
    seq:
      - id: tag
        type: u1
        valid: 0x31
      - id: len
        type: der_len
      - id: body
        type: rdn_body
        size: len.value
  rdn_body:
    seq:
      - id: attributes
        type: attribute_type_and_value
        repeat: eos
  attribute_type_and_value:
    seq:
      - id: tag
        type: u1
        valid: 0x30
      - id: len
        type: der_len
      - id: body
        type: attribute_body
        size: len.value
  attribute_body:
    seq:
      - id: type
        type: oid
        doc: e.g. 2.5.4.3 commonName, 2.5.4.6 countryName, 2.5.4.10 organizationName.
      - id: value_tag
        type: u1
        enum: universal_tag
        doc: Usually UTF8String or PrintableString.
      - id: value_len
        type: der_len
      - id: value
        type: str
        size: value_len.value
        encoding: UTF-8
        if: value_tag != universal_tag::bmp_string
        doc: PrintableString, IA5String and UTF8String all decode as UTF-8.
      - id: value_bmp
        type: str
        size: value_len.value
        encoding: UTF-16BE
        if: value_tag == universal_tag::bmp_string
  validity:
    seq:
      - id: tag
        type: u1
        valid: 0x30
      - id: len
        type: der_len
      - id: not_before
        type: time
      - id: not_after
        type: time
  time:
    seq:
      - id: tag
        type: u1
        enum: universal_tag
        doc: UTCTime (YYMMDDHHMMSSZ) up to 2049, GeneralizedTime (YYYYMMDDHHMMSSZ) from 2050.
      - id: len
        type: der_len
      - id: value
        type: str
        size: len.value
        encoding: ASCII
  subject_public_key_info:
    seq:
      - id: tag
        type: u1
        valid: 0x30
      - id: len
        type: der_len
      - id: algorithm
        type: algorithm_identifier
        doc: 1.2.840.113549.1.1.1 rsaEncryption, 1.2.840.10045.2.1 id-ecPublicKey, 1.3.101.112 Ed25519.
      - id: subject_public_key
        type: bit_string
        doc: RSA - DER SEQUENCE { modulus, publicExponent }; EC - uncompressed point 04 || X || Y; Ed25519 - 32 raw bytes.
  bit_string:
    seq:
      - id: tag
        type: u1
        valid: 0x03
      - id: len
        type: der_len
      - id: unused_bits
        type: u1
        doc: Padding bits in the last byte, 0 for keys and signatures.
      - id: data
        size: len.value - 1
  tbs_optional:
    seq:
      - id: tag
        type: u1
        doc: 0x81 issuerUniqueID, 0x82 subjectUniqueID (IMPLICIT BIT STRING), 0xA3 extensions.
      - id: len
        type: der_len
      - id: body
        size: len.value
        type:
          switch-on: tag
          cases:
            0xa3: extensions
  extensions:
    doc: '[3] EXPLICIT SEQUENCE OF Extension.'
    seq:
      - id: tag
        type: u1
        valid: 0x30
      - id: len
        type: der_len
      - id: body
        type: extension_list
        size: len.value
  extension_list:
    seq:
      - id: items
        type: extension
        repeat: eos
  extension:
    seq:
      - id: tag
        type: u1
        valid: 0x30
      - id: len
        type: der_len
      - id: body
        type: extension_body
        size: len.value
  extension_body:
    seq:
      - id: extn_id
        type: oid
        doc: e.g. 2.5.29.19 basicConstraints, 2.5.29.15 keyUsage, 2.5.29.37 extKeyUsage, 2.5.29.17 subjectAltName, 2.5.29.14 SKI, 2.5.29.35 AKI.
      - id: critical
        type: der_boolean
        if: not _io.eof and next_tag == 0x01
        doc: BOOLEAN DEFAULT FALSE, so DER omits it when false.
      - id: extn_tag
        type: u1
        valid: 0x04
        doc: OCTET STRING wrapping the DER of the extension's own value.
      - id: extn_len
        type: der_len
      - id: extn_value
        type: tlv
        size: extn_len.value
    instances:
      next_tag:
        pos: _io.pos
        type: u1
        doc: Peeks the byte after extn_id; read once while parsing the seq.
  der_boolean:
    seq:
      - id: tag
        type: u1
        valid: 0x01
      - id: len
        type: der_len
      - id: value
        type: u1
        doc: 0xFF true, 0x00 false.
enums:
  tag_class:
    0: universal
    1: application
    2: context_specific
    3: private
  universal_tag:
    0x01: boolean
    0x02: integer
    0x03: bit_string
    0x04: octet_string
    0x05: null_value
    0x06: object_identifier
    0x0c: utf8_string
    0x13: printable_string
    0x14: teletex_string
    0x16: ia5_string
    0x17: utc_time
    0x18: generalized_time
    0x1e: bmp_string
    0x30: sequence
    0x31: set
