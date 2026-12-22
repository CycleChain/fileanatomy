// X.509 certificates and the other PEM/DER objects next to them (keys, CSRs): an ASN.1 DER walk
// with certificate fields named, OIDs resolved, and the key, signature and encryption algorithms
// summed up. PEM text is decoded and every DER field is mapped back to the base64 characters that
// carry it, so the byte map still points into the file as it is on disk.
import { hx } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder, Kind } from '../core/model';

/** Object identifiers worth a name: algorithms, curves, name attributes, extensions. */
const OID: Record<string, string> = {
  '1.2.840.113549.1.1.1': 'rsaEncryption',
  '1.2.840.113549.1.1.4': 'md5WithRSAEncryption',
  '1.2.840.113549.1.1.5': 'sha1WithRSAEncryption',
  '1.2.840.113549.1.1.10': 'RSASSA-PSS',
  '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption',
  '1.2.840.113549.1.1.12': 'sha384WithRSAEncryption',
  '1.2.840.113549.1.1.13': 'sha512WithRSAEncryption',
  '1.2.840.10040.4.1': 'DSA',
  '1.2.840.10040.4.3': 'dsa-with-SHA1',
  '1.2.840.10045.2.1': 'ecPublicKey',
  '1.2.840.10045.4.1': 'ecdsa-with-SHA1',
  '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256',
  '1.2.840.10045.4.3.3': 'ecdsa-with-SHA384',
  '1.2.840.10045.4.3.4': 'ecdsa-with-SHA512',
  '1.2.840.10045.3.1.7': 'prime256v1 (P-256)',
  '1.3.132.0.34': 'secp384r1 (P-384)',
  '1.3.132.0.35': 'secp521r1 (P-521)',
  '1.3.132.0.10': 'secp256k1',
  '1.3.36.3.3.2.8.1.1.7': 'brainpoolP256r1',
  '1.3.36.3.3.2.8.1.1.11': 'brainpoolP384r1',
  '1.3.101.110': 'X25519',
  '1.3.101.111': 'X448',
  '1.3.101.112': 'Ed25519',
  '1.3.101.113': 'Ed448',
  '2.16.840.1.101.3.4.3.17': 'ML-DSA-44',
  '2.16.840.1.101.3.4.3.18': 'ML-DSA-65',
  '2.16.840.1.101.3.4.3.19': 'ML-DSA-87',
  '1.2.156.10197.1.301': 'SM2',
  '1.2.840.113549.1.5.13': 'PBES2',
  '1.2.840.113549.1.5.12': 'PBKDF2',
  '1.3.6.1.4.1.11591.4.11': 'scrypt',
  '1.2.840.113549.2.7': 'hmacWithSHA1',
  '1.2.840.113549.2.9': 'hmacWithSHA256',
  '1.2.840.113549.2.10': 'hmacWithSHA384',
  '1.2.840.113549.2.11': 'hmacWithSHA512',
  '2.16.840.1.101.3.4.1.2': 'aes-128-cbc',
  '2.16.840.1.101.3.4.1.22': 'aes-192-cbc',
  '2.16.840.1.101.3.4.1.42': 'aes-256-cbc',
  '2.16.840.1.101.3.4.1.6': 'aes-128-gcm',
  '2.16.840.1.101.3.4.1.46': 'aes-256-gcm',
  '1.2.840.113549.3.7': 'des-ede3-cbc',
  '1.3.14.3.2.7': 'des-cbc',
  '1.2.840.113549.1.12.1.3': 'pbeWithSHAAnd3-KeyTripleDES-CBC',
  '1.2.840.113549.1.12.1.6': 'pbeWithSHAAnd40BitRC2-CBC',
  '2.16.840.1.101.3.4.2.1': 'sha256',
  '2.16.840.1.101.3.4.2.2': 'sha384',
  '2.16.840.1.101.3.4.2.3': 'sha512',
  '1.3.14.3.2.26': 'sha1',
  '1.2.840.113549.1.1.8': 'mgf1',
  '2.5.4.3': 'CN',
  '2.5.4.4': 'SN',
  '2.5.4.5': 'serialNumber',
  '2.5.4.6': 'C',
  '2.5.4.7': 'L',
  '2.5.4.8': 'ST',
  '2.5.4.9': 'street',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '2.5.4.12': 'title',
  '2.5.4.42': 'GN',
  '2.5.4.97': 'organizationIdentifier',
  '0.9.2342.19200300.100.1.25': 'DC',
  '1.2.840.113549.1.9.1': 'emailAddress',
  '1.2.840.113549.1.9.14': 'extensionRequest',
  '2.5.29.14': 'Subject key identifier',
  '2.5.29.15': 'Key usage',
  '2.5.29.17': 'Subject alternative name',
  '2.5.29.18': 'Issuer alternative name',
  '2.5.29.19': 'Basic constraints',
  '2.5.29.30': 'Name constraints',
  '2.5.29.31': 'CRL distribution points',
  '2.5.29.32': 'Certificate policies',
  '2.5.29.35': 'Authority key identifier',
  '2.5.29.37': 'Extended key usage',
  '1.3.6.1.5.5.7.1.1': 'Authority information access',
  '1.3.6.1.4.1.11129.2.4.2': 'Signed certificate timestamps (CT)',
  '1.3.6.1.5.5.7.3.1': 'serverAuth',
  '1.3.6.1.5.5.7.3.2': 'clientAuth',
  '1.3.6.1.5.5.7.3.3': 'codeSigning',
  '1.3.6.1.5.5.7.3.4': 'emailProtection',
  '1.3.6.1.5.5.7.3.8': 'timeStamping',
  '1.3.6.1.5.5.7.3.9': 'OCSPSigning',
  '1.3.6.1.5.5.7.48.1': 'OCSP',
  '1.3.6.1.5.5.7.48.2': 'caIssuers',
  '2.23.140.1.2.1': 'domain validated (DV)',
  '2.23.140.1.2.2': 'organization validated (OV)',
  '2.23.140.1.1': 'extended validation (EV)',
};

/** Signature algorithms in words. */
const SIG: Record<string, string> = {
  md5WithRSAEncryption: 'RSA with MD5 (broken)',
  sha1WithRSAEncryption: 'RSA with SHA-1 (weak)',
  sha256WithRSAEncryption: 'RSA PKCS#1 v1.5 with SHA-256',
  sha384WithRSAEncryption: 'RSA PKCS#1 v1.5 with SHA-384',
  sha512WithRSAEncryption: 'RSA PKCS#1 v1.5 with SHA-512',
  'RSASSA-PSS': 'RSA-PSS',
  'dsa-with-SHA1': 'DSA with SHA-1 (weak)',
  'ecdsa-with-SHA1': 'ECDSA with SHA-1 (weak)',
  'ecdsa-with-SHA256': 'ECDSA with SHA-256',
  'ecdsa-with-SHA384': 'ECDSA with SHA-384',
  'ecdsa-with-SHA512': 'ECDSA with SHA-512',
  Ed25519: 'Ed25519 (EdDSA)',
  Ed448: 'Ed448 (EdDSA)',
  'ML-DSA-44': 'ML-DSA-44 (post-quantum)',
  'ML-DSA-65': 'ML-DSA-65 (post-quantum)',
  'ML-DSA-87': 'ML-DSA-87 (post-quantum)',
  SM2: 'SM2',
};
const KEY = new Set(['rsaEncryption', 'RSASSA-PSS', 'DSA', 'ecPublicKey', 'X25519', 'X448', 'Ed25519', 'Ed448', 'ML-DSA-44', 'ML-DSA-65', 'ML-DSA-87', 'SM2']);
const CIPHER = /^(aes|des|pbeWith)/;
const KDF = new Set(['PBKDF2', 'scrypt']);
const CURVE = /^(prime|secp|brainpool)/;

const UNIVERSAL: Record<number, string> = {
  1: 'BOOLEAN', 2: 'INTEGER', 3: 'BIT STRING', 4: 'OCTET STRING', 5: 'NULL', 6: 'OBJECT IDENTIFIER', 10: 'ENUMERATED', 12: 'UTF8String',
  16: 'SEQUENCE', 17: 'SET', 19: 'PrintableString', 20: 'T61String', 22: 'IA5String', 23: 'UTCTime', 24: 'GeneralizedTime', 26: 'VisibleString', 30: 'BMPString',
};
const STRINGS = new Set([12, 19, 20, 22, 26, 30]);

interface Node {
  /** DER offsets: header start, value start, value end. */
  o: number;
  vs: number;
  ve: number;
  cls: number;
  cons: boolean;
  tag: number;
}

const MAX_DEPTH = 40;

function node(d: Uint8Array, p: number, end: number): Node {
  if (p + 2 > end) throw new Error('truncated ASN.1 header');
  const id = d[p]!;
  let q = p + 1;
  let tag = id & 0x1f;
  if (tag === 0x1f) {
    tag = 0;
    for (let i = 0; ; i++) {
      if (q >= end || i > 3) throw new Error('bad ASN.1 tag');
      const c = d[q++]!;
      tag = tag * 128 + (c & 0x7f);
      if (!(c & 0x80)) break;
    }
  }
  if (q >= end) throw new Error('truncated ASN.1 length');
  let len = d[q++]!;
  if (len === 0x80) throw new Error('indefinite length is not DER');
  if (len > 0x80) {
    const n = len & 0x7f;
    if (n > 4 || q + n > end) throw new Error('bad ASN.1 length');
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + d[q++]!;
  }
  if (q + len > end) throw new Error('ASN.1 value runs past its parent');
  return { o: p, vs: q, ve: q + len, cls: id >> 6, cons: !!(id & 0x20), tag };
}

function children(d: Uint8Array, n: Node, max = Infinity): Node[] {
  const out: Node[] = [];
  for (let p = n.vs; p < n.ve; ) {
    if (out.length === max) throw new Error('more ASN.1 elements than expected');
    const c = node(d, p, n.ve);
    out.push(c);
    p = c.ve;
  }
  return out;
}

const oidOf = (d: Uint8Array, n: Node) => {
  // BigInt: arcs such as 2.25.<UUID> pass 2^53; capped at 64 bytes so a huge OID stays cheap
  const a: bigint[] = [];
  let v = 0n;
  for (let i = n.vs; i < Math.min(n.ve, n.vs + 64); i++) {
    v = v * 128n + BigInt(d[i]! & 0x7f);
    if (!(d[i]! & 0x80)) {
      if (!a.length) a.push(v < 80n ? v / 40n : 2n, v < 80n ? v % 40n : v - 80n);
      else a.push(v);
      v = 0n;
    }
  }
  return a.join('.') + (n.ve - n.vs > 64 ? '…' : '');
};

const latin = (d: Uint8Array, a: number, z: number) => String.fromCharCode(...d.subarray(a, Math.min(z, a + 200)));
const text = (d: Uint8Array, n: Node) =>
  n.tag === 30
    ? String.fromCharCode(...Array.from({ length: Math.min(100, (n.ve - n.vs) >> 1) }, (_, i) => (d[n.vs + 2 * i]! << 8) | d[n.vs + 2 * i + 1]!))
    : n.tag === 12
      ? new TextDecoder().decode(d.subarray(n.vs, Math.min(n.ve, n.vs + 200)))
      : latin(d, n.vs, n.ve);

function time(d: Uint8Array, n: Node) {
  const s = latin(d, n.vs, n.ve);
  const m = (n.tag === 23 ? /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?Z$/ : /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?(?:\.\d+)?Z$/).exec(s);
  if (!m) return s;
  const y = m[1]!.length === 2 ? (Number(m[1]) < 50 ? '20' : '19') + m[1] : m[1];
  return `${y}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6] ?? '00'} UTC`;
}

const hexOf = (d: Uint8Array, a: number, z: number, max = 32) =>
  Array.from(d.subarray(a, Math.min(z, a + max)), (x) => x.toString(16).padStart(2, '0').toUpperCase()).join(':') + (z - a > max ? '…' : '');

/** Bit length of an unsigned big-endian integer. */
function bits(d: Uint8Array, a: number, z: number) {
  while (a < z && d[a] === 0) a++;
  return a < z ? (z - a - 1) * 8 + (32 - Math.clz32(d[a]!)) : 0;
}

function integer(d: Uint8Array, n: Node) {
  const len = n.ve - n.vs;
  if (len <= 6) {
    let v = 0;
    for (let i = n.vs; i < n.ve; i++) v = v * 256 + d[i]!;
    if (len && d[n.vs]! & 0x80) v -= 2 ** (8 * len);
    return String(v);
  }
  return hexOf(d, n.vs, n.ve) + ` (${bits(d, n.vs, n.ve)} bit)`;
}

const KEY_USAGE = ['digitalSignature', 'nonRepudiation', 'keyEncipherment', 'dataEncipherment', 'keyAgreement', 'keyCertSign', 'cRLSign', 'encipherOnly', 'decipherOnly'];

const KU_DESC: [string, string][] = [
  ['The key verifies signatures other than on certificates and CRLs (TLS handshakes, documents).', 'Anahtar sertifika ve CRL dışındaki imzaları doğrular (TLS el sıkışmaları, belgeler).'],
  ['Also called contentCommitment: signatures meant as a commitment by the signer.', 'contentCommitment olarak da bilinir: imzalayanın taahhüdü olarak atılan imzalar.'],
  ['The key encrypts other keys, as in RSA key transport.', 'Anahtar başka anahtarları şifreler; RSA anahtar taşımasındaki gibi.'],
  ['The key encrypts user data directly; rarely used.', 'Anahtar kullanıcı verisini doğrudan şifreler; nadiren kullanılır.'],
  ['The key takes part in key agreement, as with (EC)DH.', 'Anahtar (EC)DH’deki gibi anahtar anlaşmasına katılır.'],
  ['The key verifies signatures on certificates: a CA key.', 'Anahtar sertifikalardaki imzaları doğrular: bir CA anahtarı.'],
  ['The key verifies signatures on certificate revocation lists.', 'Anahtar sertifika iptal listelerindeki imzaları doğrular.'],
  ['With keyAgreement: the key may only encipher during key agreement.', 'keyAgreement ile: anahtar anlaşmada yalnızca şifrelemek için kullanılabilir.'],
  ['With keyAgreement: the key may only decipher during key agreement.', 'keyAgreement ile: anahtar anlaşmada yalnızca şifre çözmek için kullanılabilir.'],
];

/** One line for an extension's value: SAN names, key usage bits, CA flag, purposes. */
function extValue(d: Uint8Array, name: string, oct: Node): string {
  try {
    const v = node(d, oct.vs, oct.ve);
    switch (name) {
      case 'Subject alternative name':
      case 'Issuer alternative name':
        return children(d, v)
          .map((g) => {
            const n = g.ve - g.vs;
            switch (g.tag) {
              case 0: {
                const [type, value] = children(d, g);
                return `otherName:${oidOf(d, type!)} (${value ? value.ve - value.vs : 0} byte)`;
              }
              case 1:
                return 'email:' + latin(d, g.vs, g.ve);
              case 2:
                return 'DNS:' + latin(d, g.vs, g.ve);
              case 4:
                return 'dirName:' + nameOf(d, node(d, g.vs, g.ve)).s;
              case 6:
                return 'URI:' + latin(d, g.vs, g.ve);
              case 7:
                return 'IP:' + (n === 16 ? Array.from({ length: 8 }, (_, i) => ((d[g.vs + 2 * i]! << 8) | d[g.vs + 2 * i + 1]!).toString(16)).join(':') : Array.from(d.subarray(g.vs, g.ve)).join(n === 4 ? '.' : ','));
              case 8:
                return 'registeredID:' + oidOf(d, g);
              default:
                return `[${g.tag}] ${n} byte`;
            }
          })
          .join(', ');
      case 'Key usage': {
        const used: string[] = [];
        for (let i = 0; i < 9; i++) if (v.vs + 1 + (i >> 3) < v.ve && d[v.vs + 1 + (i >> 3)]! & (0x80 >> (i & 7))) used.push(KEY_USAGE[i]!);
        return used.join(', ');
      }
      case 'Basic constraints': {
        const c = children(d, v);
        const ca = c[0]?.tag === 1 && d[c[0].vs] !== 0;
        const path = c.find((x) => x.tag === 2);
        return (ca ? 'CA: TRUE' : 'CA: FALSE') + (path ? ` · path length ${integer(d, path)}` : '');
      }
      case 'Extended key usage':
        return children(d, v)
          .map((o) => OID[oidOf(d, o)] ?? oidOf(d, o))
          .join(', ');
      case 'Subject key identifier':
        return hexOf(d, v.vs, v.ve);
      case 'Authority key identifier': {
        const k = children(d, v).find((x) => x.cls === 2 && x.tag === 0);
        return k ? 'keyid ' + hexOf(d, k.vs, k.ve) : '';
      }
    }
  } catch {
    // value is not what its OID promises: shown as bytes
  }
  return '';
}

/** Where a decoded DER byte range sits in the file; identity for DER, base64 characters for PEM. */
type Place = (a: number, z: number) => [number, number];

interface Found {
  key: string;
  curve: string;
  sig: string;
  cipher: string;
  kdf: string;
  keyBits: number;
}

function walkDer(d: Uint8Array, B: Builder, at: Place, root: Node, isCert: boolean, skipRoot = false): Found {
  const { t } = B;
  const f: Found = { key: '', curve: '', sig: '', cipher: '', kdf: '', keyBits: 0 };
  const put = (a: number, z: number, k: Kind, name: string, val: string, desc = '') => {
    const [o, e] = at(a, z);
    if (e > o) B.add(o, e - o, k, name, val, desc);
  };
  const head = (n: Node, name: string, desc = '') =>
    put(n.o, n.vs, 'len', name, `${tagName(n)} · ${n.ve - n.vs} byte`, desc || t('Tag and length of a DER element: the bytes that follow it belong to it.', 'Bir DER öğesinin etiketi ve uzunluğu: ardından gelen byte’lar ona aittir.'));
  const tagName = (n: Node) => (n.cls === 0 ? (UNIVERSAL[n.tag] ?? `tag ${n.tag}`) : n.cls === 2 ? `[${n.tag}]` : `${['universal', 'application', 'context', 'private'][n.cls]} ${n.tag}`);

  // the first key algorithm is the key; a later one (Ed25519, RSA-PSS, SM2 name both) is the signature
  const seen = (name: string) => {
    if (KEY.has(name) && !f.key) f.key = name;
    else if (SIG[name]) f.sig = name;
    if (CURVE.test(name) && !f.curve) f.curve = name;
    if (CIPHER.test(name)) f.cipher = name;
    if (KDF.has(name)) f.kdf = name;
  };

  // DER maps bytes one to one; PEM maps them to base64 characters, whose integer means nothing bit by bit
  const raw = at(1, 2)[0] === 1;
  /** Key usage (RFC 5280 §4.2.1.3): named bit 0 is the most significant bit of the first content byte of the BIT STRING. */
  const keyUsageBits = (oct: Node, name: string, v: string) => {
    const k = oct.ve - oct.vs - 3; // OCTET STRING value: BIT STRING tag, length, unused-bits byte, then k bytes
    if (k < 1 || k > 2 || oct.ve - oct.o > 8) return put(oct.o, oct.ve, 'dat', name, v);
    put(oct.o, oct.ve - k, 'dat', name, v, t('OCTET STRING and BIT STRING tag and length, then the unused-bits count of the last byte.', 'OCTET STRING ve BIT STRING etiketi ve uzunluğu, ardından son byte’ın kullanılmayan bit sayısı.'));
    put(oct.ve - k, oct.ve, 'dat', t('Key usage bits', 'Anahtar kullanım bitleri'), v, t('Bit 0 (digitalSignature) is the most significant bit of the first byte.', 'Bit 0 (digitalSignature) ilk byte’ın en anlamlı bitidir.'));
    B.bits(
      KEY_USAGE.slice(0, 8 * k).map((name, i) => ({ at: (k - 1 - (i >> 3)) * 8 + 7 - (i & 7), name, desc: KU_DESC[i] ? t(...KU_DESC[i]!) : undefined })),
      false,
    );
  };
  /** Throws when walk() would: a container inside does not parse or is nested too deep. */
  function check(n: Node, depth: number) {
    if (depth > MAX_DEPTH) throw new Error('ASN.1 nested too deep');
    if (n.cons) for (const x of children(d, n)) check(x, depth + 1);
  }
  /** Any element, named by its tag; containers are opened, OIDs resolved. */
  function walk(n: Node, depth: number, label?: string) {
    if (depth > MAX_DEPTH) throw new Error('ASN.1 nested too deep');
    const name = label ?? tagName(n);
    if (n.cons) {
      head(n, name);
      const c = children(d, n);
      c.forEach((x) => {
        if (x.cls === 0 && x.tag === 6) seen(OID[oidOf(d, x)] ?? '');
        walk(x, depth + 1);
      });
      return;
    }
    if (n.cls !== 0) return put(n.o, n.ve, 'dat', name, hexOf(d, n.vs, n.ve));
    switch (n.tag) {
      case 6: {
        const id = oidOf(d, n);
        return put(n.o, n.ve, 'hdr', label ?? t('Object identifier', 'Nesne tanımlayıcı'), OID[id] ? `${OID[id]} · ${id}` : id, t('An OID names an algorithm, attribute or extension.', 'OID bir algoritmayı, özniteliği ya da uzantıyı adlandırır.'));
      }
      case 2:
        if (n.ve - n.vs > 64) f.keyBits = Math.max(f.keyBits, bits(d, n.vs, n.ve));
        return put(n.o, n.ve, 'dat', name, integer(d, n));
      case 1:
        return put(n.o, n.ve, 'hdr', name, d[n.vs] ? 'TRUE' : 'FALSE');
      case 5:
        return put(n.o, n.ve, 'hdr', name, 'NULL');
      case 23:
      case 24:
        return put(n.o, n.ve, 'str', name, time(d, n));
      case 3:
      case 4: {
        // a BIT or OCTET STRING often wraps more DER (a public key, a private key, an extension)
        const skip = n.tag === 3 ? 1 : 0;
        if (n.ve - n.vs > skip + 1) {
          try {
            const inner = node(d, n.vs + skip, n.ve);
            // in a BIT STRING 04 is not an OCTET STRING: an uncompressed EC point starts with it
            const der = inner.cls === 0 && (inner.cons ? inner.tag === 16 || inner.tag === 17 : inner.tag === 2 || (inner.tag === 4 && n.tag === 4));
            if (inner.ve === n.ve && der) {
              check(inner, depth + 1);
              put(n.o, n.vs + skip, 'len', name, `${tagName(n)} · ${n.ve - n.vs} byte`, t('Holds another DER element.', 'İçinde başka bir DER öğesi taşır.'));
              walk(inner, depth + 1);
              return;
            }
          } catch {
            // not DER inside: plain bytes
          }
        }
        return put(n.o, n.ve, 'dat', name, hexOf(d, n.vs + skip, n.ve) + ` · ${n.ve - n.vs - skip} byte`);
      }
      default:
        return put(n.o, n.ve, STRINGS.has(n.tag) ? 'str' : 'dat', name, STRINGS.has(n.tag) ? text(d, n) : hexOf(d, n.vs, n.ve));
    }
  }

  /** A certificate's AlgorithmIdentifier; the role is known from its place, not guessed from the OID. */
  function algorithm(n: Node, name: string, desc: string, role: 'key' | 'sig') {
    const c = children(d, n);
    const id = c[0]?.tag === 6 ? oidOf(d, c[0]) : '';
    const word = OID[id] ?? id;
    const param = c[1]?.tag === 6 ? (OID[oidOf(d, c[1])] ?? oidOf(d, c[1])) : '';
    let sig = SIG[word] ?? word;
    if (word === 'RSASSA-PSS') {
      // RSASSA-PSS-params: [0] hashAlgorithm, SHA-1 when absent (RFC 4055)
      const h = c[1]?.cons ? children(d, c[1]).find((x) => x.cls === 2 && x.tag === 0 && x.cons) : undefined;
      const ha = h && children(d, h)[0];
      const ho = ha?.cons ? children(d, ha)[0] : undefined;
      sig += ' with ' + (ho?.tag === 6 ? (OID[oidOf(d, ho)] ?? oidOf(d, ho)) : 'sha1').replace(/^sha/, 'SHA-');
    }
    if (role === 'key') {
      f.key = word;
      f.curve = param;
    } else f.sig = sig;
    put(n.o, n.ve, 'hdr', name, (role === 'sig' ? sig : word) + (param ? ' · ' + param : ''), desc);
  }

  function x500(n: Node, name: string, desc: string) {
    head(n, name, desc);
    for (const rdn of children(d, n)) {
      const parts = children(d, rdn).map((atv) => {
        const [o, v] = children(d, atv);
        const id = o ? oidOf(d, o) : '';
        return `${OID[id] ?? id} = ${v ? text(d, v) : ''}`;
      });
      put(rdn.o, rdn.ve, 'str', t('Name attribute', 'Ad özniteliği'), parts.join(' + '), t('One relative distinguished name: an attribute type (CN common name, O organisation, C country…) and its value.', 'Bir göreli ayırt edici ad: bir öznitelik türü (CN ortak ad, O kuruluş, C ülke…) ve değeri.'));
    }
  }

  function certificate() {
    const [tbs, sigAlg, sigVal] = children(d, root);
    if (!skipRoot) head(root, 'Certificate', t('The outer SEQUENCE: the signed part (TBSCertificate), the signature algorithm and the signature (RFC 5280 §4.1).', 'Dış SEQUENCE: imzalanan kısım (TBSCertificate), imza algoritması ve imza (RFC 5280 §4.1).'));
    if (!tbs) return;
    head(tbs, 'TBSCertificate', t('“To be signed”: everything the issuer’s signature covers.', '“İmzalanacak”: düzenleyicinin imzasının kapsadığı her şey.'));
    const parts = children(d, tbs);
    const plain = parts.filter((x) => x.cls === 0);
    for (const x of parts.filter((p) => p.cls === 2)) {
      if (x.tag === 0) {
        const v = children(d, x)[0];
        head(x, t('Version wrapper [0]', 'Sürüm sarmalayıcısı [0]'));
        if (v) put(v.o, v.ve, 'hdr', t('Version', 'Sürüm'), v.ve - v.vs > 6 ? integer(d, v) : `v${Number(integer(d, v)) + 1}`, t('0 means v1, 2 means v3; only v3 certificates carry extensions.', '0 v1, 2 v3 demektir; yalnızca v3 sertifikalar uzantı taşır.'));
      }
    }
    const [serial, alg, issuer, validity, subject, spki] = plain;
    if (serial) put(serial.o, serial.ve, 'hdr', t('Serial number', 'Seri numarası'), hexOf(d, serial.vs, serial.ve), t('Unique per issuer; at most 20 bytes, positive.', 'Düzenleyici başına benzersiz; en çok 20 byte, pozitif.'));
    if (alg) algorithm(alg, t('Signature algorithm (signed copy)', 'İmza algoritması (imzalı kopya)'), t('Must equal the signatureAlgorithm after the TBSCertificate, so the algorithm cannot be swapped.', 'TBSCertificate’ten sonraki signatureAlgorithm ile aynı olmalı; böylece algoritma değiştirilemez.'), 'sig');
    if (issuer) {
      B.group(t('Issuer', 'Düzenleyen'));
      x500(issuer, t('Issuer', 'Düzenleyen'), t('Who signed this certificate.', 'Bu sertifikayı kimin imzaladığı.'));
    }
    if (validity) {
      B.group(t('Validity', 'Geçerlilik'));
      head(validity, t('Validity', 'Geçerlilik'));
      const [nb, na] = children(d, validity);
      if (nb) put(nb.o, nb.ve, 'str', t('Not before', 'Başlangıç'), time(d, nb), t('The certificate is not valid before this time.', 'Sertifika bu zamandan önce geçerli değildir.'));
      if (na) put(na.o, na.ve, 'str', t('Not after', 'Bitiş'), time(d, na), t('The certificate expires after this time.', 'Sertifika bu zamandan sonra geçersizdir.'));
    }
    if (subject) {
      B.group(t('Subject', 'Konu'));
      x500(subject, t('Subject', 'Konu'), t('Whom the certificate is about; for web servers the names that count are in the Subject alternative name extension.', 'Sertifikanın kimi tanımladığı; web sunucuları için geçerli adlar Subject alternative name uzantısındadır.'));
    }
    if (spki) {
      B.group(t('Subject public key', 'Konu açık anahtarı'));
      head(spki, 'SubjectPublicKeyInfo');
      const [ka, key] = children(d, spki);
      if (ka) algorithm(ka, t('Public key algorithm', 'Açık anahtar algoritması'), t('The key type, and for elliptic curves the named curve.', 'Anahtar türü; eliptik eğrilerde adlandırılmış eğri.'), 'key');
      if (key) {
        if (f.key === 'rsaEncryption' || f.key === 'RSASSA-PSS') walk(key, 1, t('Public key', 'Açık anahtar'));
        else put(key.o, key.ve, 'dat', t('Public key', 'Açık anahtar'), hexOf(d, key.vs + 1, key.ve) + ` · ${key.ve - key.vs - 1} byte`, t('For EC the point (04 = uncompressed, then X and Y); for Ed25519 the 32-byte key.', 'EC için nokta (04 = sıkıştırılmamış, ardından X ve Y); Ed25519 için 32 byte’lık anahtar.'));
      }
    }
    for (const x of parts.filter((p) => p.cls === 2 && p.tag !== 0)) {
      if (x.tag !== 3) {
        walk(x, 1);
        continue;
      }
      B.group(t('Extensions', 'Uzantılar'));
      head(x, t('Extensions [3]', 'Uzantılar [3]'));
      const list = children(d, x)[0];
      if (!list) continue;
      head(list, t('Extension list', 'Uzantı listesi'));
      for (const e of children(d, list)) {
        const c = children(d, e);
        const id = c[0] ? oidOf(d, c[0]) : '';
        const name = OID[id] ?? id;
        head(e, name);
        if (c[0]) put(c[0].o, c[0].ve, 'hdr', t('Extension ID', 'Uzantı kimliği'), `${name} · ${id}`);
        const crit = c.find((y) => y.tag === 1);
        if (crit) put(crit.o, crit.ve, 'hdr', t('Critical', 'Kritik'), d[crit.vs] ? 'TRUE' : 'FALSE', t('A client that does not understand a critical extension must reject the certificate.', 'Kritik bir uzantıyı anlamayan istemci sertifikayı reddetmelidir.'));
        const oct = c[c.length - 1];
        if (oct && oct.tag === 4) {
          const v = extValue(d, name, oct);
          if (v) {
            if (name === 'Key usage' && raw) keyUsageBits(oct, name, v);
            else put(oct.o, oct.ve, 'dat', name, v);
          } else walk(oct, 2, t('Extension value', 'Uzantı değeri'));
        }
      }
    }
    B.group(t('Signature', 'İmza'));
    if (sigAlg) algorithm(sigAlg, t('Signature algorithm', 'İmza algoritması'), t('How the issuer signed the TBSCertificate: the key type and the hash.', 'Düzenleyicinin TBSCertificate’i nasıl imzaladığı: anahtar türü ve özet (hash).'), 'sig');
    if (sigVal) put(sigVal.o, sigVal.ve, 'chk', t('Signature value', 'İmza değeri'), hexOf(d, sigVal.vs + 1, sigVal.ve) + ` · ${sigVal.ve - sigVal.vs - 1} byte`, t('The issuer’s signature over the DER bytes of TBSCertificate. Checking it needs the issuer’s public key.', 'Düzenleyicinin TBSCertificate’in DER byte’ları üzerindeki imzası. Doğrulamak için düzenleyicinin açık anahtarı gerekir.'));
  }

  if (isCert) certificate();
  else if (skipRoot && root.cons) children(d, root).forEach((x) => walk(x, 1));
  else walk(root, 0);
  return f;
}

/** “EC P-256 key · signed with ECDSA with SHA-256 · encrypted with aes-256-cbc (PBKDF2)” */
function summary(f: Found, label: string, t: T, legacy = '') {
  const out: string[] = [];
  const keyWord =
    f.key === 'rsaEncryption' || f.key === 'RSASSA-PSS' || (!f.key && /RSA/.test(label))
      ? `${f.key === 'RSASSA-PSS' ? 'RSA-PSS' : 'RSA'}${f.keyBits ? ' ' + f.keyBits : ''}`
      : f.key === 'ecPublicKey' || (!f.key && /^EC /.test(label))
        ? `EC ${f.curve ? f.curve.replace(/^.*\((.*)\)$/, '$1') : ''}`.trim()
        : f.key;
  if (keyWord) out.push(t(`${keyWord} key`, `${keyWord} anahtar`));
  if (f.sig) out.push(t('signed with ', 'imza: ') + (SIG[f.sig] ?? f.sig));
  if (legacy) out.push(t('encrypted with ', 'şifreleme: ') + legacy);
  else if (f.cipher) out.push(t('encrypted with ', 'şifreleme: ') + f.cipher + (f.kdf ? ` (${f.kdf})` : ''));
  return out.join(' · ');
}

const B64 = new Uint8Array(256).fill(255);
'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.split('').forEach((c, i) => (B64[c.charCodeAt(0)] = i));

/** Labels whose body must be DER; PKCS7 and CMS are not here, RFC 7468 allows BER in them. */
const DER_LABEL = '(?:TRUSTED |X509 )?CERTIFICATE|X509 CRL|(?:NEW )?CERTIFICATE REQUEST|(?:[A-Z0-9]+ )*(?:PRIVATE KEY|PUBLIC KEY|PARAMETERS)';
const MUST_BE_DER = new RegExp(`^(?:${DER_LABEL})$`);
const BEGIN_LINE = new RegExp(`^-----BEGIN (?:${DER_LABEL}|PKCS7|PKCS #7 SIGNED DATA|CMS)-----[ \\t]*\\r?\\n`, 'm');
/** The file ends with an END line, or inside a base64 body when it was cut; source code that quotes a certificate goes on after it. */
const PEM_TAIL = /(?:-----END [A-Z0-9 #]+-----|\n[A-Za-z0-9+/]{64}\r?\n[A-Za-z0-9+/=]*)\s*$/;
const OPENSSH = 'OPENSSH PRIVATE KEY';

/** PEM: a BEGIN line first, or after other text in the first 8 KiB (RFC 7468 §5.2) when its label is a known one. */
function pemMatch(b: Uint8Array) {
  let p = 0;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) p = 3;
  while (p < b.length && p < 64 && (b[p] === 0x20 || b[p] === 0x0a || b[p] === 0x0d || b[p] === 0x09)) p++;
  const start = String.fromCharCode(...b.subarray(p, p + 15));
  // OpenPGP armour (RFC 9580) has the same lines around packets that are not DER
  if (start.startsWith('-----BEGIN ') && !start.endsWith('PGP ')) return true;
  // '<' starts SVG and other XML, which may quote a certificate
  const text = b.subarray(0, 8192);
  const latin1 = new TextDecoder('latin1');
  return b[p] !== 0x3c && !text.some((x) => x < 9) && BEGIN_LINE.test(latin1.decode(text)) && PEM_TAIL.test(latin1.decode(b.subarray(-512)));
}

/** What a binary DER file holds, by the tags of its first two levels; undefined when it is none of these. */
function derKind(b: Uint8Array): 'cert' | 'csr' | 'other' | undefined {
  if (b[0] !== 0x30 || b.length < 16) return;
  // v2 and v3 certificates: SEQUENCE { SEQUENCE { [0] { INTEGER version } … } }
  const skip = (q: number) => (b[q]! < 0x80 ? 1 : 1 + (b[q]! & 0x7f));
  const q = 1 + skip(1);
  if (b[q] !== 0x30) return;
  const r = q + 1 + skip(q + 1);
  if (b[r] === 0xa0 && b[r + 1] === 0x03 && b[r + 2] === 0x02 && b[r + 3] === 0x01) return 'cert';
  // the rest has no version tag to go by, so the outer SEQUENCE must fill the file
  try {
    const root = node(b, 0, b.length);
    if (root.ve !== b.length) return;
    const top = children(b, root, 3);
    const tags = (n: Node[]) => n.map((x) => b[x.o]!.toString(16)).join(' ');
    const inner = children(b, top[0]!, 6);
    if (tags(top) === '30 3') return b[inner[0]!.o] === 6 ? 'other' : undefined; // SubjectPublicKeyInfo
    if (tags(top) !== '30 30 3') return;
    if (tags(inner) === '2 30 30 30 30 30') return 'cert'; // v1; a CRL has a time where validity would be
    if (tags(inner) === '2 30 30 a0' && b[inner[0]!.vs] === 0) return 'csr';
  } catch {
    // not DER
  }
}

/** True when the file is PEM text, or DER that holds a certificate, a certificate request or a public key. */
export const x509Match = (b: Uint8Array) => pemMatch(b) || derKind(b) !== undefined;

/** PEM blocks mapped one by one; the rest of a longer file is one field. */
const MAX_BLOCKS = 1000;

export function x509(b: Uint8Array, B: Builder) {
  const { t } = B;
  if (!pemMatch(b)) {
    // binary DER: one element, mapped one to one
    const kind = derKind(b) ?? 'other';
    const isCert = kind === 'cert';
    const id: Place = (a, z) => [a, z];
    tourDer(b, B, id, true, kind);
    const root = node(b, 0, b.length);
    const s = summary(walkDer(b, dry(t), id, root, isCert, true), isCert ? 'CERTIFICATE' : '', t);
    B.group(isCert ? t('Certificate', 'Sertifika') : 'DER');
    B.add(root.o, root.vs - root.o, 'len', isCert ? t('Certificate · DER', 'Sertifika · DER') : 'DER', s || `SEQUENCE · ${root.ve - root.vs} byte`, t('Binary DER encoding; the value sums up the key and signature algorithms found inside.', 'İkili DER kodlaması; değer, içinde bulunan anahtar ve imza algoritmalarını özetler.'));
    walkDer(b, B, id, root, isCert, true);
    if (root.ve < b.length) {
      B.group(t('Trailing data', 'Artık veri'));
      B.add(root.ve, b.length - root.ve, 'dat', t('Trailing data', 'Artık veri'), b.length - root.ve + ' byte');
      B.step(root.ve, b.length - root.ve, t(`The DER element ends at ${hx(root.ve)}: the ${size(t, b.length - root.ve)} after it are not part of it.`, `DER öğesi ${hx(root.ve)} konumunda bitiyor: ardından gelen ${size(t, b.length - root.ve)} ona ait değil.`));
      B.trailing();
    }
    return;
  }

  const str = new TextDecoder('latin1').decode(b);
  // BEGIN lines found by regex, their END by indexOf up to the next BEGIN: a backreferencing regex went quadratic on BEGINs without END
  const begin = /-----BEGIN (?<=^(?:\xef\xbb\xbf)?[ \t]*-----BEGIN )(?!PGP )([A-Z0-9 #]+)-----[ \t]*\r?\n/gm;
  const later: { start: number; end: number; label: string; der: Uint8Array; isCert: boolean; cut: boolean; legacy: string }[] = [];
  let first: Uint8Array | null = null;
  let m: RegExpExecArray | null;
  let n = 0;
  let done = 0;
  const texts: [number, number][] = [];
  /** Maps what lies between the end of the last block and `to`; readers ignore it (RFC 7468 §2). */
  const outside = (to: number) => {
    const s = str.slice(done, to);
    // control bytes are not explanatory text: they stay unmapped, so the findings show them
    if (!s || /[\0-\x08\x0e-\x1f]/.test(s)) return;
    const val = new TextDecoder().decode(b.subarray(done, to)).trim();
    B.group(t('Outside the blocks', 'Blokların dışı'));
    if (!val) return B.add(done, to - done, 'str', t('Blank lines', 'Boş satırlar'), `${to - done} byte`, t('Line breaks, spaces or a byte order mark outside the blocks; readers skip them.', 'Blokların dışındaki satır sonları, boşluklar ya da byte sırası işareti; okuyucular bunları atlar.'));
    B.add(done, to - done, 'str', t('Text outside the blocks', 'Blokların dışındaki metin'), val.slice(0, 4096), t('Explanatory text: readers ignore everything before a BEGIN line and after an END line (RFC 7468 §2).', 'Açıklama metni: okuyucular bir BEGIN satırından önceki ve bir END satırından sonraki her şeyi yok sayar (RFC 7468 §2).'));
    // an armour line that opened no block is a damaged block, not a comment
    if (/^-----(?:BEGIN|END) (?!PGP )/m.test(s)) B.bad();
    texts.push([done, to]);
  };
  while ((m = begin.exec(str))) {
    const start = m.index;
    outside(start);
    if (n === MAX_BLOCKS) {
      B.group(t('More PEM blocks', 'Diğer PEM blokları'));
      const cap = t(`Only the first ${MAX_BLOCKS} blocks are mapped one by one.`, `Yalnızca ilk ${MAX_BLOCKS} blok tek tek gösterilir.`);
      B.add(start, b.length - start, 'str', t('More PEM blocks', 'Diğer PEM blokları'), size(t, b.length - start), cap);
      B.partial(cap);
      done = b.length;
      break;
    }
    n++;
    const label = m[1]!;
    const beginEnd = start + m[0].length;
    const bodyStart = beginEnd;
    const next = str.indexOf('-----BEGIN ', bodyStart);
    let endLine = str.slice(bodyStart, next < 0 ? undefined : next).indexOf(`-----END ${label}-----`);
    // no END, or another BEGIN before it: the block is cut short and its body stops at the next dashes
    const cut = endLine < 0;
    endLine += bodyStart;
    let blockEnd;
    if (cut) {
      endLine = str.indexOf('-----', bodyStart);
      if (endLine < 0) endLine = str.length;
      blockEnd = next >= 0 ? next : str.length;
    } else {
      blockEnd = endLine + 14 + label.length;
      while (str[blockEnd] === ' ' || str[blockEnd] === '\t') blockEnd++;
      if (str[blockEnd] === '\r') blockEnd++;
      if (str[blockEnd] === '\n') blockEnd++;
    }
    begin.lastIndex = blockEnd;
    done = blockEnd;
    // RFC 1421 headers (Proc-Type, DEK-Info) come before a blank line
    let legacy = '';
    let b64Start = bodyStart;
    const hdr = /^((?:[A-Za-z-]+:[^\r\n]*\r?\n)+)\r?\n/.exec(str.slice(bodyStart, endLine));
    const grp = n === 1 ? label : `${label} #${n}`;
    B.group(grp);
    const isCert = label === 'CERTIFICATE' || label === 'X509 CERTIFICATE' || label === 'TRUSTED CERTIFICATE';
    if (hdr) {
      b64Start = bodyStart + hdr[0].length;
      const dek = /DEK-Info: *([A-Za-z0-9-]+)/.exec(hdr[1]!);
      legacy = dek?.[1] ?? '';
      B.add(bodyStart, hdr[0].length, 'hdr', t('Encryption headers', 'Şifreleme başlıkları'), hdr[1]!.trim().replace(/\r?\n/g, ' · '), t(
        'OpenSSL’s traditional encrypted PEM: Proc-Type 4,ENCRYPTED and DEK-Info naming the cipher and its IV in hex. The key is derived from the password with MD5 (EVP_BytesToKey), which is weak; PKCS#8 with PBES2 is the modern form.',
        'OpenSSL’in geleneksel şifreli PEM biçimi: Proc-Type 4,ENCRYPTED ve şifreyi ile IV’sini onaltılık veren DEK-Info. Anahtar paroladan MD5 ile türetilir (EVP_BytesToKey), bu zayıftır; modern biçim PBES2’li PKCS#8’dir.',
      ));
    }
    // decode the base64 body, keeping the file offset of every character
    const pos: number[] = [];
    for (let i = b64Start; i < endLine; i++) if (B64[b[i]!] !== 255) pos.push(i);
    const der = new Uint8Array(Math.floor((pos.length * 6) / 8));
    for (let k = 0, acc = 0, nb = 0, o = 0; k < pos.length; k++) {
      acc = (acc << 6) | B64[b[pos[k]!]!]!;
      nb += 6;
      if (nb >= 8) {
        nb -= 8;
        if (o < der.length) der[o++] = (acc >> nb) & 0xff;
      }
    }
    // byte i is carried by the characters whose first bit lies inside it: ceil(8a/6) up to ceil(8z/6)
    const place: Place = (a, z) => {
      const ks = Math.ceil((8 * a) / 6);
      const ke = Math.ceil((8 * z) / 6);
      if (ks >= pos.length || ke <= ks) return [0, 0];
      return [pos[ks]!, ke < pos.length ? pos[ke]! : endLine];
    };
    let f: Found | null = null;
    let why = '';
    let root: Node | null = null;
    const ssh = label === OPENSSH;
    if (!legacy && !ssh) {
      try {
        root = node(der, 0, der.length);
        f = walkDer(der, dry(t), place, root, isCert);
      } catch (e) {
        why = e instanceof Error ? e.message : String(e);
      }
    }
    const s = summary(f ?? { key: '', curve: '', sig: '', cipher: '', kdf: '', keyBits: 0 }, label, t, legacy);
    B.add(start, beginEnd - start, 'sig', t(`PEM begin · ${label}`, `PEM başlangıcı · ${label}`), (s || label) + (cut ? t(' · END line missing', ' · END satırı yok') : ''), t(
      'PEM armour (RFC 7468): the label says what the base64 between the lines holds. The value sums up the algorithms found inside.',
      'PEM zırhı (RFC 7468): etiket, satırlar arasındaki base64’ün ne taşıdığını söyler. Değer, içinde bulunan algoritmaları özetler.',
    ));
    if (cut && next >= 0) B.bad();
    let trust: Node | null = null;
    if (f && root) {
      walkDer(der, B, place, root, isCert);
      let end = root.ve;
      if (label === 'TRUSTED CERTIFICATE' && end < der.length) {
        try {
          const aux = node(der, end, der.length);
          walkDer(der, dry(t), place, aux, false);
          B.group(t('OpenSSL trust settings', 'OpenSSL güven ayarları'));
          walkDer(der, B, place, (trust = aux), false);
          end = aux.ve;
        } catch {
          // not DER: trailing data
        }
      }
      const [o, e] = place(end, der.length);
      if (e > o) {
        B.group(grp);
        B.add(o, e - o, 'str', t('Trailing data', 'Artık veri'), `${der.length - end} byte`, t('Bytes in the base64 body after the end of its DER element; readers ignore them.', 'Base64 gövdede, DER öğesi bittikten sonra gelen byte’lar; okuyucular bunları yok sayar.'));
        B.bad();
      }
    } else {
      const bad = !!why && MUST_BE_DER.test(label);
      B.add(b64Start, endLine - b64Start, bad ? 'str' : 'dat', legacy ? t('Encrypted key (base64)', 'Şifreli anahtar (base64)') : t('Base64 body', 'Base64 gövde'), `${der.length} byte` + (why ? ' · ' + why : ''), legacy ? t('Ciphertext: the DER key encrypted with the cipher named in DEK-Info.', 'Şifreli metin: DEK-Info’da adı geçen şifreyle şifrelenmiş DER anahtar.') : ssh ? t('A key in OpenSSH’s own binary layout, which starts with “openssh-key-v1”; it is not DER.', 'OpenSSH’in “openssh-key-v1” ile başlayan kendi ikili düzeninde bir anahtar; DER değildir.') : '');
      if (bad) B.bad();
    }
    if (n > 1) later.push({ start, end: blockEnd, label, der, isCert, cut, legacy });
    else {
      if (isCert) first = der;
      const kind: TourKind = isCert ? 'cert' : /CERTIFICATE REQUEST$/.test(label) ? 'csr' : label === 'PRIVATE KEY' ? 'p8' : 'other';
      const [en, tr] = ({ cert: ['one DER certificate', 'tek bir DER sertifika'], csr: ['a PKCS#10 certificate request', 'bir PKCS#10 sertifika isteği'], p8: ['a PKCS#8 private key', 'bir PKCS#8 özel anahtar'], other: ssh ? ['a private key in OpenSSH’s own binary layout, which starts with “openssh-key-v1”', 'OpenSSH’in “openssh-key-v1” ile başlayan kendi ikili düzeninde bir özel anahtar'] : ['DER data', 'DER verisi'] } as const)[kind];
      if (texts[0]) B.step(0, start, t('Skip the text before the first BEGIN line: a reader ignores it.', 'İlk BEGIN satırından önceki metni geç: okuyucu onu yok sayar.'));
      B.step(start, beginEnd - start, t(`Find the armour line “-----BEGIN ${label}-----” at ${hx(start)}: the label says the base64 up to the END line with the same label holds ${en}.`, `${hx(start)} konumundaki “-----BEGIN ${label}-----” zırh satırını bul: etiket, aynı etiketli END satırına kadar olan base64’ün ${tr} taşıdığını söyler.`));
      if (hdr) B.step(bodyStart, hdr[0].length, !legacy ? t('Skip the header lines before the blank line: there is no DEK-Info, so the body is plain base64 DER.', 'Boş satırdan önceki başlık satırlarını geç: DEK-Info yok, yani gövde düz base64 DER.') : t(`Read the header lines before the blank line: Proc-Type and DEK-Info say the body is encrypted with ${legacy || 'a cipher not named'}. Without the password the DER inside cannot be read.`, `Boş satırdan önceki başlık satırlarını oku: Proc-Type ve DEK-Info, gövdenin ${legacy || 'adı verilmemiş bir şifreyle'}${legacy ? ' ile' : ''} şifrelendiğini söyler. Parola olmadan içerideki DER okunamaz.`));
      B.step(b64Start, endLine - b64Start, t(`Decode the base64 body from ${hx(b64Start)} to ${hx(endLine)}: ${pos.length} characters, skipping line breaks and anything outside the base64 alphabet, give ${size(t, der.length)}, 3 bytes for every 4 characters.`, `${hx(b64Start)} ile ${hx(endLine)} arasındaki base64 gövdeyi çöz: satır sonları ve base64 alfabesi dışındaki her şey atlanınca kalan ${pos.length} karakter ${size(t, der.length)} verir; her 4 karakter 3 byte taşır.`) + (legacy || ssh ? '' : t(' Each DER step below selects the characters that carry its bytes.', ' Aşağıdaki her DER adımı, byte’larını taşıyan karakterleri seçer.')));
      if (!legacy && !ssh) tourDer(der, B, place, false, kind);
      if (trust) {
        const [o, e] = place(trust.o, trust.ve);
        B.step(o, e - o, t(`A second DER element of ${size(t, trust.ve - trust.o)} follows the certificate: the trust settings OpenSSL keeps in a TRUSTED CERTIFICATE block.`, `Sertifikayı ${size(t, trust.ve - trust.o)} tutan ikinci bir DER öğesi izler: OpenSSL’in TRUSTED CERTIFICATE bloğunda tuttuğu güven ayarları.`));
      }
      B.step(Math.min(endLine, b.length - 1), blockEnd - endLine, !cut
        ? t(`Find the END line “-----END ${label}-----” at ${hx(endLine)}: the same label as the BEGIN line, so the block is complete.`, `${hx(endLine)} konumundaki “-----END ${label}-----” satırını bul: BEGIN satırıyla aynı etiket, yani blok tamam.`)
        : next >= 0
          ? t(`No END line for ${label} comes before the next BEGIN line at ${hx(next)}: the block is cut. RFC 7468 requires an END line with the same label.`, `${hx(next)} konumundaki sonraki BEGIN satırından önce ${label} için END satırı yok: blok yarıda kesilmiş. RFC 7468 aynı etiketli bir END satırı ister.`)
          : t(`The file ends at ${hx(b.length)} with no END line for ${label}: the block is cut. RFC 7468 requires an END line with the same label.`, `Dosya ${hx(b.length)} konumunda, ${label} için END satırı olmadan bitiyor: blok yarıda kesilmiş. RFC 7468 aynı etiketli bir END satırı ister.`));
    }
    B.group(grp);
    B.add(endLine, blockEnd - endLine, 'sig', t('PEM end', 'PEM sonu'), cut ? t(`${label} · END line missing`, `${label} · END satırı yok`) : label);
    if (cut && next < 0) B.short(b.length);
  }
  if (n) outside(b.length);
  // later blocks in one step each: a chain reader checks that each subject is the issuer of the block before
  let prev = first ? certNames(first) : null;
  let prevDer = first;
  for (const [i, x] of later.slice(0, 6).entries()) {
    const nm = x.isCert ? certNames(x.der) : null;
    let say = x.legacy
      ? t(`PEM block ${i + 2} at ${hx(x.start)}: ${x.label}, encrypted with ${x.legacy}; without the password its DER cannot be read.`, `${hx(x.start)} konumunda ${i + 2}. PEM bloğu: ${x.label}, ${x.legacy} ile şifrelenmiş; parola olmadan DER’i okunamaz.`)
      : x.label === OPENSSH ? t(`PEM block ${i + 2} at ${hx(x.start)}: ${x.label}, ${size(t, x.der.length)} in OpenSSH’s own layout, not DER.`, `${hx(x.start)} konumunda ${i + 2}. PEM bloğu: ${x.label}, OpenSSH’in kendi düzeninde ${size(t, x.der.length)}; DER değil.`)
      : t(`PEM block ${i + 2} at ${hx(x.start)}: ${x.label}, ${size(t, x.der.length)} of DER, read the same way.`, `${hx(x.start)} konumunda ${i + 2}. PEM bloğu: ${x.label}, ${size(t, x.der.length)} DER; aynı biçimde okunur.`);
    if (nm) {
      const ns = (n: Node) => {
        try {
          return nameOf(x.der, n).s;
        } catch {
          return t('unreadable', 'okunamıyor');
        }
      };
      say += t(` Subject ${ns(nm.sub)}; issuer ${ns(nm.iss)}.`, ` Konu ${ns(nm.sub)}; düzenleyen ${ns(nm.iss)}.`);
      if (prev && prevDer) say += same(x.der, nm.sub, prevDer, prev.iss)
        ? t(` Its subject is byte for byte the issuer of block ${i + 1}, so a chain reader checks block ${i + 1}’s signature with its public key; this page does not.`, ` Konusu, ${i + 1}. bloğun düzenleyeniyle byte byte aynı; yani zincir okuyucu ${i + 1}. bloğun imzasını bunun açık anahtarıyla doğrular; bu sayfa doğrulamaz.`)
        : t(` Its subject is not the issuer of block ${i + 1}.`, ` Konusu, ${i + 1}. bloğun düzenleyeni değil.`);
      if (same(x.der, nm.sub, x.der, nm.iss)) say += t(' Subject and issuer are identical: it is self-issued.', ' Konu ve düzenleyen aynı: kendi kendine düzenlenmiş.');
    }
    if (x.isCert && !nm) say += t(' Its DER does not decode as far as the subject, so a reader rejects it.', ' DER’i konuya kadar çözülemiyor; okuyucu reddeder.');
    if (x.cut) say += t(' It has no END line: the block is cut.', ' END satırı yok: blok yarıda kesilmiş.');
    B.step(x.start, x.end - x.start, say);
    prev = nm;
    prevDer = x.der;
  }
  if (later.length > 6) {
    const rest = later.slice(6);
    B.step(rest[0]!.start, rest.at(-1)!.end - rest[0]!.start, t(`${rest.length} more PEM block${rest.length > 1 ? 's follow' : ' follows'} up to ${hx(rest.at(-1)!.end)}, each read the same way.`, `${hx(rest.at(-1)!.end)} konumuna kadar ${rest.length} PEM bloğu daha gelir; her biri aynı biçimde okunur.`));
  }
  const inner = texts.filter(([o]) => o > 0);
  if (inner[0]) {
    const [o, e] = inner[0];
    B.step(o, e - o, inner.length > 1
      ? t(`Skip the text outside the blocks, ${inner.length} runs from ${hx(o)} on: a reader ignores it.`, `Blokların dışındaki metni geç, ${hx(o)} konumundan başlayarak ${inner.length} parça: okuyucu onu yok sayar.`)
      : t(`Skip the text outside the blocks at ${hx(o)}: a reader ignores it.`, `${hx(o)} konumundaki, blokların dışındaki metni geç: okuyucu onu yok sayar.`));
  }
  if (!n) {
    const p = str.indexOf('-----BEGIN ');
    B.step(p, b.length - p, t(`Look for a BEGIN line at ${hx(p)}: “-----BEGIN ” is there, but no complete “-----BEGIN LABEL-----” line with a line break, so a reader finds no block.`, `${hx(p)} konumunda bir BEGIN satırı ara: “-----BEGIN ” var, ama satır sonuyla biten eksiksiz bir “-----BEGIN ETİKET-----” satırı yok; okuyucu blok bulamaz.`));
    B.add(p, b.length - p, 'sig', t('PEM begin (incomplete)', 'PEM başlangıcı (eksik)'), str.slice(p, p + 64).trim());
  }
}

/** A builder that records nothing: a first pass to learn the algorithms before the fields go out. */
const dry = (t: T): Builder => ({ t, group() {}, add: (o, n) => o + n, bad() {}, bits() {}, trailing() {}, short() {}, partial() {}, trait() {}, step() {} });

/** Maps the DER certificate at [o, end) of `d` to fields at the same offsets, e.g. one inside a PKCS#7 blob of a larger file. */
export const x509CertAt = (d: Uint8Array, B: Builder, o: number, end: number) => walkDer(d, B, (a, z) => [a, z], node(d, o, end), true);

const WHY: Record<string, string> = {
  'truncated ASN.1 header': 'ASN.1 başlığı yarıda kesilmiş',
  'bad ASN.1 tag': 'ASN.1 etiketi bozuk',
  'truncated ASN.1 length': 'ASN.1 uzunluğu yarıda kesilmiş',
  'indefinite length is not DER': 'belirsiz uzunluk DER’de yasak',
  'bad ASN.1 length': 'ASN.1 uzunluğu bozuk',
  'ASN.1 value runs past its parent': 'ASN.1 değeri üst öğesinin sonunu aşıyor',
};

type TourKind = 'cert' | 'csr' | 'p8' | 'other';

/** A certificate's issuer and subject Name elements, or null when the DER does not get that far. */
function certNames(d: Uint8Array) {
  try {
    const plain = children(d, children(d, node(d, 0, d.length))[0]!).filter((x) => x.cls === 0);
    return plain[4] ? { iss: plain[2]!, sub: plain[4] } : null;
  } catch {
    return null;
  }
}
const same = (d: Uint8Array, a: Node, e: Uint8Array, b: Node) => a.ve - a.o === b.ve - b.o && d.subarray(a.o, a.ve).every((x, i) => x === e[b.o + i]);

/** “C = TR, O = File Anatomy, CN = fileanatomy.com”, at most 8 RDNs. */
function nameOf(d: Uint8Array, n: Node) {
  const rdns = children(d, n);
  const s = rdns.slice(0, 8).map((rdn) =>
    children(d, rdn).map((atv) => {
      const [o, v] = children(d, atv);
      const id = o?.tag === 6 ? oidOf(d, o) : '';
      return `${OID[id] ?? id} = ${v ? text(d, v) : ''}`;
    }).join(' + '),
  ).join(', ');
  return { count: rdns.length, s: s + (rdns.length > 8 ? ', …' : '') };
}

/** Records how a DER reader walks one object: a certificate, a PKCS#10 request, a PKCS#8 key, or any other DER element by its top-level parts. */
function tourDer(d: Uint8Array, B: Builder, at: Place, raw: boolean, kind: TourKind) {
  const { t } = B;
  const lim = d.length;
  const st = (a: number, z: number, say: string) => {
    const [o, e] = at(a, Math.min(Math.max(a + 1, z), lim));
    if (e > o) B.step(o, e - o, say);
  };
  const where = (x: number) => (raw ? t(`at ${hx(x)}`, `${hx(x)} konumunda`) : t(`at DER offset ${hx(x)}`, `DER’de ${hx(x)} konumunda`));
  const what = { cert: t('certificate', 'sertifika'), csr: t('request', 'istek'), p8: t('key', 'anahtar'), other: t('element', 'öğe') }[kind];
  const algo = (n: Node) => {
    const c = children(d, n);
    const id = c[0]?.tag === 6 ? oidOf(d, c[0]) : '';
    const p = c[1]?.tag === 6 ? oidOf(d, c[1]) : '';
    return { id, word: OID[id] ?? id, s: (OID[id] ? `${OID[id]} (${id})` : id || t('no OID', 'OID yok')) + (p ? t(', with parameter ', ', parametresi ') + (OID[p] ?? p) : '') };
  };
  /** One element of DER that is not a certificate, request or PKCS#8 key, by its tag. */
  const part = (x: Node) => {
    const tag = x.cls === 0 ? (UNIVERSAL[x.tag] ?? `tag ${x.tag}`) : `[${x.tag}]`;
    let s = '';
    if (x.cls === 0 && x.tag === 16) {
      const c0 = children(d, x)[0];
      if (c0?.tag === 6) s = t(`, an algorithm: ${algo(x).s}`, `, bir algoritma: ${algo(x).s}`);
    } else if (x.cls === 0 && x.tag === 6) s = `: ${OID[oidOf(d, x)] ?? oidOf(d, x)}`;
    else if (x.cls === 0 && x.tag === 2 && x.ve - x.vs === 1) s = `: ${d[x.vs]}`;
    st(x.o, x.ve, t(`Read the ${tag} ${where(x.o)}, ${size(t, x.ve - x.vs)}${s}.`, `${where(x.o)} ${tag} öğesini oku, ${size(t, x.ve - x.vs)}${s}.`));
  };

  // the outer header, read leniently so a cut file still says how far it claims to go
  if (lim < 2) return st(0, lim, t(`The DER is only ${size(t, lim)} long: no room for a tag and a length.`, `DER yalnızca ${size(t, lim)}: bir etiket ve uzunluğa yer yok.`));
  // other PEM labels may hold a bare element, such as the OID of EC PARAMETERS
  if (d[0] !== 0x30 && kind === 'other') {
    try {
      return part(node(d, 0, lim));
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      return st(0, lim, t(`Read the first DER element: ${why}, so a DER reader stops here.`, `İlk DER öğesini oku: ${WHY[why] ?? why}; DER okuyucu burada durur.`));
    }
  }
  if (d[0] !== 0x30) return st(0, 1, t(`Read the first DER byte, ${hx(d[0]!)}: not 0x30 (SEQUENCE), so a reader rejects the file as no ${what}.`, `İlk DER byte’ını oku: ${hx(d[0]!)}; 0x30 (SEQUENCE) değil, bu yüzden okuyucu dosyayı reddeder.`));
  const L = d[1]!;
  const k = L & 0x7f;
  if (L === 0x80 || (L > 0x80 && (k > 4 || 2 + k > lim)))
    return st(0, Math.min(lim, 2 + k), t(`Read 0x30 (SEQUENCE), then the length byte ${hx(L)}: ${L === 0x80 ? 'indefinite length, which DER forbids' : k > 4 ? `${k} length bytes, more than any file needs` : 'its length bytes are cut'}, so a reader stops here.`, `0x30’ı (SEQUENCE), ardından uzunluk byte’ını oku: ${hx(L)}; ${L === 0x80 ? 'belirsiz uzunluk, DER bunu yasaklar' : k > 4 ? `${k} uzunluk byte’ı, hiçbir dosyanın gerekmediği kadar çok` : 'uzunluk byte’ları yarıda kesilmiş'}; okuyucu burada durur.`));
  let len = L;
  if (L > 0x80) {
    len = 0;
    for (let i = 0; i < k; i++) len = len * 256 + d[2 + i]!;
  }
  const vs = L > 0x80 ? 2 + k : 2;
  const lenBytes = Array.from(d.subarray(2, vs), (x) => x.toString(16).padStart(2, '0').toUpperCase()).join(' ');
  const form = L < 0x80
    ? t(`the length byte ${hx(L)} is below 0x80, a short-form length of ${len}`, `uzunluk byte’ı ${hx(L)} 0x80’in altında: kısa biçim, ${len}`)
    : t(`the length byte ${hx(L)} is long form: its low 7 bits say ${k} length byte${k > 1 ? 's follow' : ' follows'}, ${lenBytes} = ${len}`, `uzunluk byte’ı ${hx(L)} uzun biçim: alt 7 biti ardından ${k} uzunluk byte’ı geldiğini söyler, ${lenBytes} = ${len}`)
      + (len < 0x80 || d[2] === 0 ? t(', longer than needed, which DER forbids (X.690 10.1)', '; gerekenden uzun, DER bunu yasaklar (X.690 10.1)') : '');
  const ve = vs + len;
  if (ve > lim)
    return st(0, vs, t(`Read the first DER byte, 0x30, a SEQUENCE; ${form}. The ${what} would run to ${hx(ve - 1)}, but the DER has only ${size(t, lim)}: it is cut, and a reader rejects it before reading on.`, `İlk DER byte’ını oku: 0x30, bir SEQUENCE; ${form}. Değer ${hx(ve - 1)} konumuna kadar sürmeliydi, ama DER yalnızca ${size(t, lim)}: yarıda kesilmiş, okuyucu daha ileri okumadan reddeder.`));
  st(0, vs, t(`Read the first DER byte, 0x30, a SEQUENCE; ${form}. ${len ? `Its value fills ${hx(vs)} to ${hx(ve - 1)}.` : 'Its value is empty.'}`, `İlk DER byte’ını oku: 0x30, bir SEQUENCE; ${form}. ${len ? `Değeri ${hx(vs)}–${hx(ve - 1)} arasını doldurur.` : 'Değeri boş.'}`));
  const root: Node = { o: 0, vs, ve, cls: 0, cons: true, tag: 16 };

  let cur = root;
  let curName = t('the outer SEQUENCE', 'dış SEQUENCE');
  const enter = (n: Node, en: string, tr: string) => ((cur = n), (curName = t(en, tr)));
  const name = (n: Node, en: string, tr: string, also = '') => {
    enter(n, `the ${en} Name`, `${tr} adı`);
    const { count, s } = nameOf(d, n);
    st(n.o, n.ve, (count
      ? t(`Read the ${en} Name ${where(n.o)}: ${count} RDN set${count > 1 ? 's' : ''} of attribute OIDs and values: ${s}.`, `${where(n.o)} ${tr} adını (Name) oku: öznitelik OID’leri ve değerlerinden oluşan ${count} RDN kümesi: ${s}.`)
      : t(`Read the ${en} Name ${where(n.o)}: it is empty, with no RDN sets.`, `${where(n.o)} ${tr} adını (Name) oku: boş, hiç RDN kümesi yok.`)) + also);
  };
  const spki = (n: Node) => {
    enter(n, 'SubjectPublicKeyInfo', 'SubjectPublicKeyInfo');
    const [ka, key] = children(d, n);
    const a = ka?.cons ? algo(ka) : null;
    st(n.o, ka ? ka.ve : n.ve, a ? t(`Enter SubjectPublicKeyInfo ${where(n.o)} and read its algorithm: ${a.s}.`, `${where(n.o)} SubjectPublicKeyInfo’ya gir ve algoritmasını oku: ${a.s}.`) : t(`Enter SubjectPublicKeyInfo ${where(n.o)}: it has no algorithm SEQUENCE, so a reader cannot tell the key type.`, `${where(n.o)} SubjectPublicKeyInfo’ya gir: algoritma SEQUENCE’i yok, okuyucu anahtar türünü bilemez.`));
    if (!a || !key) return;
    if (key.tag !== 3 || key.ve <= key.vs) return st(key.o, key.ve, t(`The key ${where(key.o)} should be a BIT STRING (0x03) and is not, so a reader rejects it.`, `${where(key.o)} anahtar bir BIT STRING (0x03) olmalı ama değil; okuyucu reddeder.`));
    const body = key.ve - key.vs - 1;
    let more = '';
    if (a.word === 'rsaEncryption' || a.word === 'RSASSA-PSS') {
      try {
        const [m, e] = children(d, node(d, key.vs + 1, key.ve));
        if (m?.tag === 2 && e?.tag === 2) more = t(` Inside, a SEQUENCE of the modulus, ${bits(d, m.vs, m.ve)} bits, and the public exponent ${integer(d, e)}.`, ` İçinde, modül (${bits(d, m.vs, m.ve)} bit) ve açık üs (${integer(d, e)}) taşıyan bir SEQUENCE var.`);
      } catch {
        more = t(' The RSA SEQUENCE of modulus and exponent inside does not parse.', ' İçerideki modül ve üs SEQUENCE’i çözülemiyor.');
      }
    } else if (a.word === 'ecPublicKey' && body > 0) {
      const f = d[key.vs + 1]!;
      more = f === 4
        ? t(` The key’s first byte, 0x04, marks an uncompressed point: X and Y of ${(body - 1) >> 1} bytes each.`, ` Anahtarın ilk byte’ı, 0x04, sıkıştırılmamış bir noktayı belirtir: her biri ${(body - 1) >> 1} byte olan X ve Y.`)
        : f === 2 || f === 3
          ? t(` The key’s first byte, ${hx(f)}, marks a compressed point: X only, ${body - 1} bytes, and the parity of Y.`, ` Anahtarın ilk byte’ı, ${hx(f)}, sıkıştırılmış bir noktayı belirtir: yalnızca ${body - 1} byte’lık X ve Y’nin tek/çift bilgisi.`)
          : t(` The key’s first byte, ${hx(f)}, is not 02, 03 or 04, the point forms SEC 1 defines for a public key.`, ` Anahtarın ilk byte’ı, ${hx(f)}, SEC 1’in açık anahtar için tanımladığı nokta biçimlerinden (02, 03, 04) biri değil.`);
    } else if (/^(Ed|X)(25519|448)$/.test(a.word)) more = t(' They are the key itself, with no inner structure (RFC 8410).', ' Bunlar iç yapısı olmayan anahtarın kendisidir (RFC 8410).');
    st(key.o, key.ve, t(`Read the public key BIT STRING ${where(key.o)}: its first byte, ${hx(d[key.vs]!)}, counts the unused bits of the last byte, then ${size(t, body)} of key follow.`, `${where(key.o)} açık anahtar BIT STRING’ini oku: ilk byte’ı (${hx(d[key.vs]!)}) son byte’ın kullanılmayan bit sayısıdır, ardından ${size(t, body)} anahtar gelir.`) + more);
  };
  const ver = (v: Node | undefined, names: string[]) => (v?.tag === 2 && v.ve - v.vs === 1 && names[d[v.vs]!] ? names[d[v.vs]!]! : '');
  /** signatureAlgorithm and signatureValue after the signed part, whose DER bytes they cover. */
  const after = (x: number) => Math.min(x, ve - 1);
  const signature = (signed: Node, inner: Node | undefined, sa: Node | undefined, sv: Node | undefined, en: string, tr: string, key: [string, string]) => {
    enter(root, 'the outer SEQUENCE', 'dış SEQUENCE');
    if (sa && !sa.cons) return st(sa.o, sa.ve, t(`Read signatureAlgorithm ${where(sa.o)}: tag ${hx(d[sa.o]!)} is not a SEQUENCE, so a reader rejects the ${what}.`, `${where(sa.o)} signatureAlgorithm’i oku: ${hx(d[sa.o]!)} etiketi bir SEQUENCE değil; okuyucu reddeder.`));
    if (!sa) return st(after(signed.ve), ve, t(`The ${what} ends at ${hx(ve)} with no signatureAlgorithm after ${en}, so a reader rejects it.`, `Öğe ${hx(ve)} konumunda, ${tr} sonrasında signatureAlgorithm olmadan bitiyor; okuyucu reddeder.`));
    const a = algo(sa);
    const eq = inner ? same(d, inner, d, sa) : true;
    st(sa.o, sa.ve, t(`Read signatureAlgorithm ${where(sa.o)}: ${a.s}.`, `${where(sa.o)} signatureAlgorithm’i oku: ${a.s}.`) + (inner ? (eq
      ? t(` Its DER bytes equal the copy inside ${en}, as RFC 5280 requires.`, ` DER byte’ları ${tr} içindeki kopyayla aynı; RFC 5280 bunu şart koşar.`)
      : t(` Its DER bytes differ from the copy inside ${en}; RFC 5280 requires them to be equal, so the ${what} is invalid.`, ` DER byte’ları ${tr} içindeki kopyadan farklı; RFC 5280 aynı olmalarını şart koşar, bu yüzden geçersiz.`)) : ''));
    if (sv && (d[sv.o] !== 3 || sv.ve <= sv.vs)) return st(sv.o, sv.ve, t(`Read signatureValue ${where(sv.o)}: ${d[sv.o] === 3 ? 'an empty BIT STRING' : `tag ${hx(d[sv.o]!)} is not a BIT STRING`}, so there is nothing to verify and a reader rejects the ${what}.`, `${where(sv.o)} signatureValue’yu oku: ${d[sv.o] === 3 ? 'boş bir BIT STRING' : `${hx(d[sv.o]!)} etiketi bir BIT STRING değil`}; doğrulanacak bir şey yok, okuyucu reddeder.`));
    if (!sv) return st(after(sa.ve), ve, t(`No signatureValue BIT STRING follows ${where(sa.ve)}, so there is nothing to verify and a reader rejects the ${what}.`, `${where(sa.ve)} signatureValue BIT STRING’i yok; doğrulanacak bir şey yok, okuyucu reddeder.`));
    let rs = '';
    try {
      const [r, s] = /ecdsa|^SM2|^DSA|dsa-/.test(a.word) ? children(d, node(d, sv.vs + 1, sv.ve)) : [];
      if (r?.tag === 2 && s?.tag === 2) rs = t(` For ${a.word} they are a DER SEQUENCE of two INTEGERs, r (${size(t, r.ve - r.vs)}) and s (${size(t, s.ve - s.vs)}).`, ` ${a.word} için bunlar iki INTEGER’dan oluşan bir DER SEQUENCE’tir: r (${size(t, r.ve - r.vs)}) ve s (${size(t, s.ve - s.vs)}).`);
    } catch {
      // not an (r, s) SEQUENCE: plain signature bytes
    }
    st(sv.o, sv.ve, t(`Read signatureValue ${where(sv.o)}: a BIT STRING whose first byte, ${hx(d[sv.vs]!)}, counts unused bits, then ${size(t, sv.ve - sv.vs - 1)} of signature.`, `${where(sv.o)} signatureValue’yu oku: ilk byte’ı (${hx(d[sv.vs]!)}) kullanılmayan bit sayısı olan bir BIT STRING, ardından ${size(t, sv.ve - sv.vs - 1)} imza.`) + rs
      + t(` A reader verifies it over the DER bytes of ${en}, ${hx(signed.o)} to ${hx(signed.ve - 1)}, with ${key[0]}; this page does not check it.`, ` Okuyucu imzayı ${tr} DER byte’ları (${hx(signed.o)}–${hx(signed.ve - 1)}) üzerinde, ${key[1]} doğrular; bu sayfa doğrulamaz.`));
  };

  try {
    const top = children(d, root);
    if (kind === 'cert') {
      const [tbs, sa, sv] = top;
      if (!tbs?.cons) return st(0, ve, t('The outer SEQUENCE holds no tbsCertificate SEQUENCE, so a reader rejects it.', 'Dış SEQUENCE bir tbsCertificate SEQUENCE’i taşımıyor; okuyucu reddeder.'));
      enter(tbs, 'tbsCertificate', 'tbsCertificate');
      const parts = children(d, tbs);
      st(tbs.o, tbs.vs, t(`Enter tbsCertificate ${where(tbs.o)}: a SEQUENCE of ${size(t, tbs.ve - tbs.vs)}. The issuer’s signature covers exactly its DER bytes, ${hx(tbs.o)} to ${hx(tbs.ve - 1)}.`, `${where(tbs.o)} tbsCertificate’e gir: ${size(t, tbs.ve - tbs.vs)} tutan bir SEQUENCE. Düzenleyenin imzası tam olarak onun DER byte’larını (${hx(tbs.o)}–${hx(tbs.ve - 1)}) kapsar.`));
      const v0 = parts[0]?.cls === 2 && parts[0].tag === 0 ? parts[0] : undefined;
      const v = v0 && children(d, v0)[0];
      const vn = ver(v, ['v1', 'v2', 'v3']);
      if (v0) st(v0.o, v0.ve, vn ? t(`Read the [0] EXPLICIT tag ${hx(d[v0.o]!)} and the INTEGER inside: ${d[v!.vs]}, meaning ${vn}${vn === 'v3' ? ', the only version that may carry extensions' : ''}.`, `[0] EXPLICIT etiketini (${hx(d[v0.o]!)}) ve içindeki INTEGER’ı oku: ${d[v!.vs]}, yani ${vn}${vn === 'v3' ? '; uzantı taşıyabilen tek sürüm' : ''}.`) : t(`Read the [0] EXPLICIT version tag ${hx(d[v0.o]!)}: what it holds is not version 0, 1 or 2, which RFC 5280 defines.`, `[0] EXPLICIT sürüm etiketini (${hx(d[v0.o]!)}) oku: içindeki, RFC 5280’in tanımladığı 0, 1 ya da 2 sürümü değil.`));
      const plain = parts.filter((x) => x.cls === 0);
      const [serial, alg, issuer, validity, subject, key] = plain;
      const missing = (x: Node | undefined, en: string, tr: string) => x
        ? st(x.o, x.ve, t(`Read the ${en} ${where(x.o)}: tag ${hx(d[x.o]!)} is not the type RFC 5280 requires there, so a reader rejects the certificate.`, `${where(x.o)} ${tr} alanını oku: ${hx(d[x.o]!)} etiketi, RFC 5280’in orada istediği tür değil; okuyucu sertifikayı reddeder.`))
        : st(tbs.o, tbs.ve, t(`tbsCertificate ends at ${hx(tbs.ve)} before the ${en}, so a reader rejects the certificate.`, `tbsCertificate ${hx(tbs.ve)} konumunda, ${tr} gelmeden bitiyor; okuyucu sertifikayı reddeder.`));
      if (serial?.tag !== 2) return missing(serial, 'serial number', 'seri numarası');
      const sn = serial.ve - serial.vs;
      st(serial.o, serial.ve, (v0 ? '' : t('There is no [0] tag, so the version is v1 and no extensions may follow. ', '[0] etiketi yok, yani sürüm v1 ve uzantı gelemez. ')) + t(`Read the serial number ${where(serial.o)}: an INTEGER of ${size(t, sn)}, ${hexOf(d, serial.vs, serial.ve)}.`, `${where(serial.o)} seri numarasını oku: ${size(t, sn)} tutan bir INTEGER, ${hexOf(d, serial.vs, serial.ve)}.`) + (sn > 20 ? t(' RFC 5280 allows at most 20 bytes.', ' RFC 5280 en çok 20 byte’a izin verir.') : ''));
      if (!alg?.cons) return missing(alg, 'signature algorithm', 'imza algoritması');
      enter(alg, 'the signature AlgorithmIdentifier', 'imza AlgorithmIdentifier’ı');
      st(alg.o, alg.ve, t(`Read the signature algorithm ${where(alg.o)}: ${algo(alg).s}. It names how the issuer signed this certificate.`, `${where(alg.o)} imza algoritmasını oku: ${algo(alg).s}. Düzenleyenin bu sertifikayı nasıl imzaladığını adlandırır.`));
      if (!issuer?.cons) return missing(issuer, 'issuer', 'düzenleyen');
      name(issuer, 'issuer', 'düzenleyen');
      if (!validity?.cons) return missing(validity, 'validity', 'geçerlilik');
      enter(validity, 'the validity', 'geçerlilik');
      const times = children(d, validity);
      for (const [i, n] of times.slice(0, 2).entries()) {
        const s = latin(d, n.vs, n.ve).slice(0, 32).replace(/[^\x20-\x7e]/g, '·');
        const ok = n.tag === 23 || n.tag === 24 ? time(d, n) : '';
        const field = i ? 'notAfter' : 'notBefore';
        const yy = s.slice(0, 2);
        if (!ok) return st(n.o, n.ve, t(`Read ${field} ${where(n.o)}: tag ${hx(d[n.o]!)} is neither UTCTime (0x17) nor GeneralizedTime (0x18), so a reader rejects the certificate.`, `${where(n.o)} ${field} alanını oku: ${hx(d[n.o]!)} etiketi ne UTCTime (0x17) ne de GeneralizedTime (0x18); okuyucu sertifikayı reddeder.`));
        st(n.o, n.ve, !ok.endsWith(' UTC')
            ? t(`Read ${field} ${where(n.o)}: “${s}” does not have the ${n.tag === 23 ? 'YYMMDDHHMMSSZ' : 'YYYYMMDDHHMMSSZ'} form RFC 5280 requires.`, `${where(n.o)} ${field} alanını oku: “${s}”, RFC 5280’in istediği ${n.tag === 23 ? 'YYMMDDHHMMSSZ' : 'YYYYMMDDHHMMSSZ'} biçiminde değil.`)
            : n.tag === 23
              ? t(`Read ${field} ${where(n.o)}: UTCTime (0x17) “${s}”. The two-digit year ${yy} is ${+yy < 50 ? 'below 50, so it means 20' : '50 or more, so it means 19'}${yy} (RFC 5280): ${ok}.`, `${where(n.o)} ${field} alanını oku: UTCTime (0x17) “${s}”. İki haneli yıl ${yy}, ${+yy < 50 ? '50’nin altında, yani 20' : '50 ya da üstünde, yani 19'}${yy} (RFC 5280): ${ok}.`)
              : +ok.slice(0, 4) >= 2050
                ? t(`Read ${field} ${where(n.o)}: GeneralizedTime (0x18) “${s}”, a four-digit year, which RFC 5280 requires from 2050 on: ${ok}.`, `${where(n.o)} ${field} alanını oku: GeneralizedTime (0x18) “${s}”, dört haneli yıl; RFC 5280 bunu 2050’den itibaren şart koşar: ${ok}.`)
                : t(`Read ${field} ${where(n.o)}: GeneralizedTime (0x18) “${s}”, a four-digit year: ${ok}. RFC 5280 requires UTCTime for dates before 2050, so this encoding does not conform.`, `${where(n.o)} ${field} alanını oku: GeneralizedTime (0x18) “${s}”, dört haneli yıl: ${ok}. RFC 5280, 2050’den önceki tarihler için UTCTime ister; bu kodlama uyumlu değil.`));
      }
      if (times.length < 2) return st(validity.o, validity.ve, t(`The validity SEQUENCE holds ${times.length} of its 2 times, so a reader rejects the certificate.`, `Geçerlilik SEQUENCE’i 2 zamanın yalnızca ${times.length} tanesini taşıyor; okuyucu sertifikayı reddeder.`));
      if (!subject?.cons) return missing(subject, 'subject', 'konu');
      name(subject, 'subject', 'konu', same(d, issuer, d, subject) ? t(' Its DER bytes equal the issuer’s, so the certificate is self-issued.', ' DER byte’ları düzenleyeninkiyle aynı, yani sertifika kendi kendine düzenlenmiş (self-issued).') : '');
      if (!key?.cons) return missing(key, 'subject public key', 'konu açık anahtarı');
      spki(key);
      // RFC 5280 defines [1] and [2] unique identifiers and one [3]; anything past four tagged parts is summed up
      const tagged = parts.filter((p) => p.cls === 2 && p.tag !== 0);
      let ext3 = false;
      for (const x of tagged.slice(0, 4)) {
        const uid = x.tag === 1 ? 'issuerUniqueID' : x.tag === 2 ? 'subjectUniqueID' : '';
        if (uid) {
          st(x.o, x.ve, t(`Skip the [${x.tag}] ${uid} ${where(x.o)}: ${size(t, x.ve - x.vs)}.`, `${where(x.o)} [${x.tag}] ${uid} alanını geç: ${size(t, x.ve - x.vs)}.`));
          continue;
        }
        if (x.tag !== 3 || !x.cons || ext3)
          return st(x.o, x.ve, x.tag !== 3
            ? t(`Read the [${x.tag}] element ${where(x.o)}, ${size(t, x.ve - x.vs)}: tbsCertificate has no such field in RFC 5280, so a reader rejects the certificate.`, `${where(x.o)} [${x.tag}] öğesini oku, ${size(t, x.ve - x.vs)}: RFC 5280’de tbsCertificate’in böyle bir alanı yok; okuyucu sertifikayı reddeder.`)
            : ext3
              ? t(`Read a second [3] ${where(x.o)}: RFC 5280 allows one extensions field, so a reader rejects the certificate.`, `${where(x.o)} ikinci bir [3] öğesini oku: RFC 5280 tek bir uzantılar alanına izin verir; okuyucu sertifikayı reddeder.`)
              : t(`Read the [3] tag ${hx(d[x.o]!)} ${where(x.o)}: it is primitive, but the extensions field is a constructed [3] EXPLICIT, so a reader rejects the certificate.`, `${where(x.o)} [3] etiketini (${hx(d[x.o]!)}) oku: ilkel, oysa uzantılar alanı yapılandırılmış bir [3] EXPLICIT olmalı; okuyucu sertifikayı reddeder.`));
        ext3 = true;
        enter(x, 'the extensions', 'uzantılar');
        const list = children(d, x)[0];
        const exts = list?.cons ? children(d, list) : [];
        st(x.o, list ? list.vs : x.ve, t(`Read the [3] EXPLICIT tag ${hx(d[x.o]!)}: the extensions, ${exts.length} in a SEQUENCE of ${size(t, list ? list.ve - list.vs : 0)}. Each is an OID, an optional critical flag, and its value in an OCTET STRING; a reader that does not know a critical one must reject the certificate (RFC 5280).`, `[3] EXPLICIT etiketini (${hx(d[x.o]!)}) oku: ${size(t, list ? list.ve - list.vs : 0)} tutan bir SEQUENCE içinde ${exts.length} uzantı. Her biri bir OID, isteğe bağlı bir kritik bayrağı ve bir OCTET STRING içindeki değerden oluşur; kritik bir uzantıyı tanımayan okuyucu sertifikayı reddetmelidir (RFC 5280).`) + (vn && vn !== 'v3' ? t(` This is ${vn}, which may not carry extensions.`, ` Bu ${vn}; uzantı taşıyamaz.`) : ''));
        for (const e of exts.slice(0, 10)) {
          const c = e.cons ? children(d, e) : [];
          const id = c[0]?.tag === 6 ? oidOf(d, c[0]) : '';
          const nm = OID[id] ?? (id || '?');
          const crit = c.find((y) => y.cls === 0 && y.tag === 1);
          const oct = c.at(-1);
          const val = oct?.tag === 4 ? extValue(d, nm, oct) : '';
          const isCrit = !!crit && d[crit.vs] !== 0;
          st(e.o, e.ve, t(`Read the extension ${nm} (${id || 'no OID'})${isCrit ? ', critical' : ''}: ${val || (oct?.tag === 4 ? size(t, oct.ve - oct.vs) + ' of value' : 'no OCTET STRING value')}.`, `${nm} (${id || 'OID yok'}) uzantısını oku${isCrit ? ', kritik' : ''}: ${val || (oct?.tag === 4 ? size(t, oct.ve - oct.vs) + ' değer' : 'OCTET STRING değeri yok')}.`));
        }
        if (exts.length > 10) {
          const rest = exts.slice(10);
          st(rest[0]!.o, list!.ve, t(`${rest.length} more extension${rest.length > 1 ? 's follow' : ' follows'} up to ${hx(list!.ve)}; a reader reads each the same way.`, `${hx(list!.ve)} konumuna kadar ${rest.length} uzantı daha gelir; okuyucu her birini aynı biçimde okur.`));
        }
      }
      if (tagged.length > 4) st(tagged[4]!.o, tagged.at(-1)!.ve, t(`${tagged.length - 4} more tagged element${tagged.length > 5 ? 's follow' : ' follows'} up to ${hx(tagged.at(-1)!.ve)}.`, `${hx(tagged.at(-1)!.ve)} konumuna kadar ${tagged.length - 4} etiketli öğe daha gelir.`));
      return signature(tbs, alg, sa, sv, 'tbsCertificate', 'tbsCertificate', ['the issuer’s public key', 'düzenleyenin açık anahtarıyla']);
    }
    if (kind === 'csr') {
      const [info, sa, sv] = top;
      if (!info?.cons) return st(0, ve, t('The outer SEQUENCE holds no certificationRequestInfo SEQUENCE, so a reader rejects it.', 'Dış SEQUENCE bir certificationRequestInfo SEQUENCE’i taşımıyor; okuyucu reddeder.'));
      enter(info, 'certificationRequestInfo', 'certificationRequestInfo');
      const [v, subject, key, attrs] = children(d, info);
      const vn = ver(v, ['v1']);
      st(info.o, v ? v.ve : info.vs, t(`Enter certificationRequestInfo ${where(info.o)}, ${size(t, info.ve - info.vs)}, and read its version: ${vn ? '0, meaning v1, the only one PKCS#10 defines' : 'not 0 (v1), the only version PKCS#10 defines'}.`, `${where(info.o)} certificationRequestInfo’ya (${size(t, info.ve - info.vs)}) gir ve sürümünü oku: ${vn ? '0, yani PKCS#10’un tanımladığı tek sürüm olan v1' : 'PKCS#10’un tanımladığı tek sürüm olan 0 (v1) değil'}.`));
      if (subject?.cons) name(subject, 'subject', 'konu');
      if (key?.cons) spki(key);
      if (attrs?.cls === 2 && attrs.tag === 0) {
        enter(attrs, 'the [0] attributes', '[0] öznitelikleri');
        const list = children(d, attrs);
        const said = list.slice(0, 4).map((a) => {
          const [o, set] = a.cons ? children(d, a) : [];
          const id = o?.tag === 6 ? oidOf(d, o) : '';
          const nm = OID[id] ?? id;
          if (nm !== 'extensionRequest' || !set?.cons) return nm;
          const exts = children(d, set)[0];
          const names = exts?.cons ? children(d, exts).map((e) => { const o2 = e.cons ? children(d, e)[0] : undefined; const i2 = o2?.tag === 6 ? oidOf(d, o2) : ''; return OID[i2] ?? i2; }) : [];
          return `${nm} (${names.slice(0, 6).join(', ')}${names.length > 6 ? ', …' : ''})`;
        });
        st(attrs.o, attrs.ve, t(`Read the [0] attributes ${where(attrs.o)}: ${list.length === 1 ? '1 attribute' : `${list.length} attributes`}${list.length ? ', ' + said.join('; ') + (list.length > 4 ? '; …' : '') : ''}. An extensionRequest lists the extensions the requester asks the CA to put in the certificate.`, `${where(attrs.o)} [0] özniteliklerini oku: ${list.length} öznitelik${list.length ? ', ' + said.join('; ') + (list.length > 4 ? '; …' : '') : ''}. extensionRequest, isteyenin CA’dan sertifikaya koymasını istediği uzantıları listeler.`));
      }
      return signature(info, undefined, sa, sv, 'certificationRequestInfo', 'certificationRequestInfo', ['the public key inside the request', 'isteğin içindeki açık anahtarla']);
    }
    if (kind === 'p8') {
      const [v, alg, key, ...rest] = top;
      const vn = ver(v, ['v1', 'v2']);
      st(vs, v ? v.ve : vs + 1, vn ? t(`Read the version INTEGER ${where(vs)}: ${d[v!.vs]}, meaning ${vn}${vn === 'v2' ? ', which may carry the public key in [1] (RFC 5958)' : ''}.`, `${where(vs)} sürüm INTEGER’ını oku: ${d[v!.vs]}, yani ${vn}${vn === 'v2' ? '; açık anahtarı [1] içinde taşıyabilir (RFC 5958)' : ''}.`) : t(`Read the version ${where(vs)}: not the INTEGER 0 or 1 that PKCS#8 defines, so a reader rejects the key.`, `${where(vs)} sürümü oku: PKCS#8’in tanımladığı 0 ya da 1 INTEGER’ı değil; okuyucu anahtarı reddeder.`));
      if (!vn) return;
      if (!alg?.cons) return st(after(v!.ve), ve, t('No privateKeyAlgorithm SEQUENCE follows, so a reader rejects the key.', 'Ardından privateKeyAlgorithm SEQUENCE’i gelmiyor; okuyucu anahtarı reddeder.'));
      enter(alg, 'the privateKeyAlgorithm', 'privateKeyAlgorithm');
      const a = algo(alg);
      st(alg.o, alg.ve, t(`Read privateKeyAlgorithm ${where(alg.o)}: ${a.s}.`, `${where(alg.o)} privateKeyAlgorithm’i oku: ${a.s}.`));
      if (key?.tag !== 4) return st(after(alg.ve), ve, t('No privateKey OCTET STRING follows, so a reader rejects the key.', 'Ardından privateKey OCTET STRING’i gelmiyor; okuyucu anahtarı reddeder.'));
      let inner = '';
      try {
        const x = node(d, key.vs, key.ve);
        if (x.ve === key.ve) {
          if (/^(Ed|X)(25519|448)$/.test(a.word) && x.tag === 4) inner = t(` It wraps another OCTET STRING of ${size(t, x.ve - x.vs)}: the private key itself (RFC 8410).`, ` İçinde ${size(t, x.ve - x.vs)} tutan bir OCTET STRING daha var: özel anahtarın kendisi (RFC 8410).`);
          else if (a.word === 'rsaEncryption' && x.cons) inner = t(' It wraps the PKCS#1 RSAPrivateKey SEQUENCE.', ' İçinde PKCS#1 RSAPrivateKey SEQUENCE’i var.');
          else if (a.word === 'ecPublicKey' && x.cons) inner = t(' It wraps the SEC 1 ECPrivateKey SEQUENCE.', ' İçinde SEC 1 ECPrivateKey SEQUENCE’i var.');
        }
      } catch {
        // not DER inside: the key bytes as they are
      }
      st(key.o, key.ve, t(`Read the privateKey OCTET STRING ${where(key.o)}: ${size(t, key.ve - key.vs)}.`, `${where(key.o)} privateKey OCTET STRING’ini oku: ${size(t, key.ve - key.vs)}.`) + inner + t(' These are secret bytes: whoever has them can use the key.', ' Bunlar gizli byte’lardır: elinde olan anahtarı kullanabilir.'));
      for (const x of rest.slice(0, 4)) st(x.o, x.ve, x.cls === 2 && x.tag < 2 ? t(`Read [${x.tag}] ${where(x.o)}: ${x.tag ? 'the public key' : 'the attributes'}, ${size(t, x.ve - x.vs)}.`, `${where(x.o)} [${x.tag}] alanını oku: ${x.tag ? 'açık anahtar' : 'öznitelikler'}, ${size(t, x.ve - x.vs)}.`) : t(`Skip an element PKCS#8 does not define ${where(x.o)}: ${size(t, x.ve - x.o)}.`, `${where(x.o)} PKCS#8’in tanımlamadığı bir öğeyi geç: ${size(t, x.ve - x.o)}.`));
      return;
    }
    // any other DER: its top-level parts by tag
    top.slice(0, 8).forEach(part);
    if (top.length > 8) st(top[8]!.o, ve, t(`${top.length - 8} more element${top.length > 9 ? 's follow' : ' follows'} up to ${hx(ve)}.`, `${hx(ve)} konumuna kadar ${top.length - 8} öğe daha gelir.`));
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    st(cur.o, cur.ve, t(`Read on inside ${curName}: ${why}. A DER reader stops and rejects the ${what} here.`, `${curName} içinde okumayı sürdür: ${WHY[why] ?? why}. DER okuyucu burada durur ve reddeder.`));
  }
}
