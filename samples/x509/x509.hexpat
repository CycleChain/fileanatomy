// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description X.509 certificate (DER)
#pragma MIME application/pkix-cert
#pragma MIME application/x-x509-ca-cert
#pragma endian big

// X.509 v3 certificate in ASN.1 DER. Every value is tag, length, value.
// Tag byte: bits 7-6 class, bit 5 constructed, bits 4-0 number.
// Length: one byte below 0x80, else 0x80 | n followed by n big-endian length bytes.
// Spec: https://www.rfc-editor.org/rfc/rfc5280#section-4.1
// PEM (.pem / .crt text starting with "-----BEGIN CERTIFICATE-----") is base64:
// decode it to DER first, this pattern reads binary DER only.

import std.mem;
import std.io;

// ---- Generic DER ----

struct Length {
    u8 first [[comment("< 0x80: the length itself; else 0x80 | number of length bytes")]];
    if (first >= 0x80) {
        u8 long_form[first & 0x7F] [[comment("Big-endian length")]];
    }
} [[format("format_length")]];

fn der_length(auto l) {
    if (l.first < 0x80) return l.first;
    return std::mem::read_unsigned(addressof(l) + 1, l.first & 0x7F, std::mem::Endian::Big);
};

fn format_length(auto l) {
    return std::format("{}", der_length(l));
};

fn peek_tag() {
    return std::mem::read_unsigned($, 1);
};

fn tag_name(u8 tag) {
    match (tag) {
        (0x01): return "BOOLEAN";
        (0x02): return "INTEGER";
        (0x03): return "BIT STRING";
        (0x04): return "OCTET STRING";
        (0x05): return "NULL";
        (0x06): return "OBJECT IDENTIFIER";
        (0x0C): return "UTF8String";
        (0x13): return "PrintableString";
        (0x16): return "IA5String";
        (0x17): return "UTCTime";
        (0x18): return "GeneralizedTime";
        (0x1E): return "BMPString";
        (0x30): return "SEQUENCE";
        (0x31): return "SET";
    }
    if ((tag & 0xC0) == 0x80) {
        return std::format("[{}]", tag & 0x1F);
    }
    return std::format("tag 0x{:02X}", tag);
};

using TLV;

// Any DER value: constructed ones hold nested TLVs, primitive ones raw bytes.
struct TLV {
    u8 tag [[comment("Bits 7-6 class, bit 5 constructed, bits 4-0 number")]];
    Length length;
    auto end = $ + der_length(length);
    if (tag & 0x20) {
        TLV children[while($ < end)];
    } else {
        u8 value[end - $];
    }
} [[format("format_tlv")]];

fn format_tlv(auto t) {
    return std::format("{} ({} bytes)", tag_name(t.tag), der_length(t.length));
};

// ---- Primitive types ----

// First byte is 40 * arc1 + arc2, then base-128 arcs (high bit = more bytes follow).
struct OID {
    u8 tag [[comment("0x06")]];
    Length length;
    u8 value[der_length(length)];
} [[format("format_oid")]];

fn oid_dotted(auto o) {
    str s = "";
    u64 arc = 0;
    bool first = true;
    for (u32 i = 0, i < sizeof(o.value), i = i + 1) {
        u8 b = o.value[i];
        arc = (arc << 7) | (b & 0x7F);
        if (b < 0x80) {
            if (first) {
                if (arc < 80) {
                    s = std::format("{}.{}", arc / 40, arc % 40);
                } else {
                    s = std::format("2.{}", arc - 80);
                }
                first = false;
            } else {
                s = s + std::format(".{}", arc);
            }
            arc = 0;
        }
    }
    return s;
};

fn oid_name(str d) {
    match (d) {
        ("1.2.840.113549.1.1.1"): return "rsaEncryption";
        ("1.2.840.113549.1.1.11"): return "sha256WithRSAEncryption";
        ("1.2.840.113549.1.1.12"): return "sha384WithRSAEncryption";
        ("1.2.840.113549.1.1.13"): return "sha512WithRSAEncryption";
        ("1.2.840.10045.2.1"): return "id-ecPublicKey";
        ("1.2.840.10045.3.1.7"): return "prime256v1";
        ("1.3.132.0.34"): return "secp384r1";
        ("1.2.840.10045.4.3.2"): return "ecdsa-with-SHA256";
        ("1.2.840.10045.4.3.3"): return "ecdsa-with-SHA384";
        ("1.3.101.112"): return "Ed25519";
        ("2.5.4.3"): return "commonName";
        ("2.5.4.6"): return "countryName";
        ("2.5.4.7"): return "localityName";
        ("2.5.4.8"): return "stateOrProvinceName";
        ("2.5.4.10"): return "organizationName";
        ("2.5.4.11"): return "organizationalUnitName";
        ("2.5.29.14"): return "subjectKeyIdentifier";
        ("2.5.29.15"): return "keyUsage";
        ("2.5.29.17"): return "subjectAltName";
        ("2.5.29.19"): return "basicConstraints";
        ("2.5.29.31"): return "cRLDistributionPoints";
        ("2.5.29.32"): return "certificatePolicies";
        ("2.5.29.35"): return "authorityKeyIdentifier";
        ("2.5.29.37"): return "extKeyUsage";
        ("1.3.6.1.5.5.7.1.1"): return "authorityInfoAccess";
    }
    return "";
};

fn format_oid(auto o) {
    str d = oid_dotted(o);
    str n = oid_name(d);
    if (n == "") return d;
    return std::format("{} ({})", n, d);
};

struct Integer {
    u8 tag [[comment("0x02")]];
    Length length;
    u8 value[der_length(length)] [[comment("Two's complement, big-endian")]];
};

struct Boolean {
    u8 tag [[comment("0x01")]];
    Length length;
    u8 value [[comment("0xFF true, 0x00 false")]];
};

struct BitString {
    u8 tag [[comment("0x03 (0x81 / 0x82 when IMPLICIT unique IDs)")]];
    Length length;
    u8 unused_bits [[comment("Padding bits in the last byte, 0 for keys and signatures")]];
    u8 data[der_length(length) - 1];
};

struct Time {
    u8 tag [[comment("0x17 UTCTime YYMMDDHHMMSSZ, 0x18 GeneralizedTime YYYYMMDDHHMMSSZ")]];
    Length length;
    char value[der_length(length)];
} [[format("format_time")]];

fn format_time(auto t) {
    return std::format("{}", t.value);
};

// ---- Certificate structure ----

struct AlgorithmIdentifier {
    u8 tag [[comment("0x30 SEQUENCE")]];
    Length length;
    auto end = $ + der_length(length);
    OID algorithm;
    if ($ < end) {
        TLV parameters [[comment("NULL for RSA, curve OID for EC keys; absent for ECDSA signatures and Ed25519")]];
    }
} [[format("format_algorithm")]];

fn format_algorithm(auto a) {
    return format_oid(a.algorithm);
};

struct AttributeTypeAndValue {
    u8 tag [[comment("0x30 SEQUENCE")]];
    Length length;
    OID type;
    u8 value_tag [[comment("Usually 0x0C UTF8String or 0x13 PrintableString")]];
    Length value_length;
    char value[der_length(value_length)];
} [[format("format_attribute")]];

fn format_attribute(auto a) {
    str d = oid_dotted(a.type);
    str n = oid_name(d);
    if (n == "") n = d;
    return std::format("{} = {}", n, a.value);
};

struct RelativeDistinguishedName {
    u8 tag [[comment("0x31 SET")]];
    Length length;
    auto end = $ + der_length(length);
    AttributeTypeAndValue attributes[while($ < end)];
};

struct Name {
    u8 tag [[comment("0x30 SEQUENCE OF RelativeDistinguishedName")]];
    Length length;
    auto end = $ + der_length(length);
    RelativeDistinguishedName rdns[while($ < end)];
};

struct Validity {
    u8 tag [[comment("0x30 SEQUENCE")]];
    Length length;
    Time not_before;
    Time not_after;
};

struct SubjectPublicKeyInfo {
    u8 tag [[comment("0x30 SEQUENCE")]];
    Length length;
    AlgorithmIdentifier algorithm;
    BitString subject_public_key [[comment("RSA: DER SEQUENCE {n, e}; EC: 04 || X || Y; Ed25519: 32 bytes")]];
};

struct Extension {
    u8 tag [[comment("0x30 SEQUENCE")]];
    Length length;
    OID extn_id;
    if (peek_tag() == 0x01) {
        Boolean critical [[comment("DEFAULT FALSE, so DER omits it when false")]];
    }
    u8 extn_tag [[comment("0x04 OCTET STRING wrapping the extension's own DER")]];
    Length extn_length;
    TLV extn_value;
} [[format("format_extension")]];

fn format_extension(auto e) {
    return format_oid(e.extn_id);
};

struct Extensions {
    u8 context_tag [[comment("0xA3 [3] EXPLICIT")]];
    Length context_length;
    u8 tag [[comment("0x30 SEQUENCE OF Extension")]];
    Length length;
    auto end = $ + der_length(length);
    Extension extensions[while($ < end)];
};

struct ExplicitVersion {
    u8 tag [[comment("0xA0 [0] EXPLICIT")]];
    Length length;
    Integer version [[comment("0 = v1, 1 = v2, 2 = v3")]];
};

struct TBSCertificate {
    u8 tag [[comment("0x30 SEQUENCE; the signature covers this whole TLV")]];
    Length length;
    auto end = $ + der_length(length);
    if (peek_tag() == 0xA0) {
        ExplicitVersion version;
    }
    Integer serial_number;
    AlgorithmIdentifier signature [[comment("Must equal signatureAlgorithm")]];
    Name issuer [[color("61AFEF")]];
    Validity validity [[color("E5C07B")]];
    Name subject [[color("98C379")]];
    SubjectPublicKeyInfo subject_public_key_info [[color("C678DD")]];
    if ($ < end && peek_tag() == 0x81) {
        BitString issuer_unique_id [[comment("[1] IMPLICIT, v2+")]];
    }
    if ($ < end && peek_tag() == 0x82) {
        BitString subject_unique_id [[comment("[2] IMPLICIT, v2+")]];
    }
    if ($ < end && peek_tag() == 0xA3) {
        Extensions extensions [[color("56B6C2")]];
    }
    if ($ < end) {
        padding[end - $];
    }
};

struct Certificate {
    u8 tag [[comment("0x30 SEQUENCE")]];
    Length length;
    TBSCertificate tbs_certificate;
    AlgorithmIdentifier signature_algorithm;
    BitString signature_value [[color("E06C75"), comment("RSA: raw signature; ECDSA: DER SEQUENCE {r, s}")]];
};

Certificate certificate @ 0x00;
