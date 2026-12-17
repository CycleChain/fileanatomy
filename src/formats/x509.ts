// X.509 certificates and the other PEM/DER objects next to them (keys, CSRs): an ASN.1 DER walk
// with certificate fields named, OIDs resolved, and the key, signature and encryption algorithms
// summed up. PEM text is decoded and every DER field is mapped back to the base64 characters that
// carry it, so the byte map still points into the file as it is on disk.
import type { T } from '../core/i18n';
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

function children(d: Uint8Array, n: Node): Node[] {
  const out: Node[] = [];
  for (let p = n.vs; p < n.ve; ) {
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
          .map((g) => (g.tag === 2 ? 'DNS:' : g.tag === 1 ? 'email:' : g.tag === 6 ? 'URI:' : g.tag === 7 ? 'IP:' : `[${g.tag}]:`) + (g.tag === 7 ? Array.from(d.subarray(g.vs, g.ve)).join(g.ve - g.vs === 4 ? '.' : ',') : latin(d, g.vs, g.ve)))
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
            if (inner.ve === n.ve && (inner.cons || inner.tag === 2 || inner.tag === 4)) {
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
        if (v) put(v.o, v.ve, 'hdr', t('Version', 'Sürüm'), `v${Number(integer(d, v)) + 1}`, t('0 means v1, 2 means v3; only v3 certificates carry extensions.', '0 v1, 2 v3 demektir; yalnızca v3 sertifikalar uzantı taşır.'));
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

/** True when the file is PEM text or a DER SEQUENCE that looks like a certificate. */
export function x509Match(b: Uint8Array) {
  let p = 0;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) p = 3;
  while (p < b.length && p < 64 && (b[p] === 0x20 || b[p] === 0x0a || b[p] === 0x0d || b[p] === 0x09)) p++;
  if (String.fromCharCode(...b.subarray(p, p + 11)) === '-----BEGIN ') return true;
  // DER: SEQUENCE { SEQUENCE { [0] { INTEGER version } … } }
  if (b[0] !== 0x30 || b.length < 16) return false;
  const skip = (q: number) => (b[q]! < 0x80 ? 1 : 1 + (b[q]! & 0x7f));
  const q = 1 + skip(1);
  if (b[q] !== 0x30) return false;
  const r = q + 1 + skip(q + 1);
  return b[r] === 0xa0 && b[r + 1] === 0x03 && b[r + 2] === 0x02 && b[r + 3] === 0x01;
}

export function x509(b: Uint8Array, B: Builder) {
  const { t } = B;
  const head = String.fromCharCode(...b.subarray(0, 80));
  // a DER certificate may carry "-----BEGIN " in a name; matched PEM never starts with 0x30
  if (b[0] === 0x30 || !/-----BEGIN /.test(head)) {
    // binary DER: one element, mapped one to one
    const root = node(b, 0, b.length);
    const isCert = x509Match(b);
    const id: Place = (a, z) => [a, z];
    const s = summary(walkDer(b, dry(t), id, root, isCert, true), isCert ? 'CERTIFICATE' : '', t);
    B.group(isCert ? t('Certificate', 'Sertifika') : 'DER');
    B.add(root.o, root.vs - root.o, 'len', isCert ? t('Certificate · DER', 'Sertifika · DER') : 'DER', s || `SEQUENCE · ${root.ve - root.vs} byte`, t('Binary DER encoding; the value sums up the key and signature algorithms found inside.', 'İkili DER kodlaması; değer, içinde bulunan anahtar ve imza algoritmalarını özetler.'));
    walkDer(b, B, id, root, isCert, true);
    if (root.ve < b.length) {
      B.group(t('Trailing data', 'Artık veri'));
      B.add(root.ve, b.length - root.ve, 'dat', t('Trailing data', 'Artık veri'), b.length - root.ve + ' byte');
      B.trailing();
    }
    return;
  }

  const str = new TextDecoder('latin1').decode(b);
  // BEGIN lines found by regex, their END by indexOf: a backreferencing regex went quadratic on BEGINs without END
  const begin = /-----BEGIN ([A-Z0-9 ]+)-----[ \t]*\r?\n/g;
  const noEnd = new Set<string>();
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = begin.exec(str)) && n < 64) {
    n++;
    const label = m[1]!;
    const start = m.index;
    const beginEnd = start + m[0].length;
    const bodyStart = beginEnd;
    let endLine = noEnd.has(label) ? -1 : str.indexOf(`-----END ${label}-----`, bodyStart);
    if (endLine < 0) noEnd.add(label);
    const next = str.indexOf('-----BEGIN ', bodyStart);
    // no END, or another BEGIN before it: the block is cut short and its body stops at the next dashes
    const cut = endLine < 0 || (next >= 0 && next < endLine);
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
    if (!legacy) {
      try {
        root = node(der, 0, der.length);
        f = walkDer(der, dry(t), place, root, isCert);
      } catch (e) {
        why = e instanceof Error ? e.message : String(e);
      }
    }
    const s = summary(f ?? { key: '', curve: '', sig: '', cipher: '', kdf: '', keyBits: 0 }, label, t, legacy);
    B.add(start, beginEnd - start, 'sig', t(`PEM begin · ${label}`, `PEM başlangıcı · ${label}`), s || label, t(
      'PEM armour (RFC 7468): the label says what the base64 between the lines holds. The value sums up the algorithms found inside.',
      'PEM zırhı (RFC 7468): etiket, satırlar arasındaki base64’ün ne taşıdığını söyler. Değer, içinde bulunan algoritmaları özetler.',
    ));
    if (f && root) walkDer(der, B, place, root, isCert);
    else {
      B.add(b64Start, endLine - b64Start, 'dat', legacy ? t('Encrypted key (base64)', 'Şifreli anahtar (base64)') : t('Base64 body', 'Base64 gövde'), `${der.length} byte` + (why ? ' · ' + why : ''), legacy ? t('Ciphertext: the DER key encrypted with the cipher named in DEK-Info.', 'Şifreli metin: DEK-Info’da adı geçen şifreyle şifrelenmiş DER anahtar.') : '');
    }
    B.group(grp);
    B.add(endLine, blockEnd - endLine, 'sig', t('PEM end', 'PEM sonu'), cut ? t(`${label} · END line missing`, `${label} · END satırı yok`) : label);
    if (cut && next < 0) B.short(b.length);
  }
  if (!n) {
    const p = str.indexOf('-----BEGIN ');
    B.add(p, b.length - p, 'sig', t('PEM begin (incomplete)', 'PEM başlangıcı (eksik)'), str.slice(p, p + 64).trim());
  }
}

/** A builder that records nothing: a first pass to learn the algorithms before the fields go out. */
const dry = (t: T): Builder => ({ t, group() {}, add: (o, n) => o + n, bad() {}, bits() {}, trailing() {}, short() {}, trait() {}, step() {} });

/** Maps the DER certificate at [o, end) of `d` to fields at the same offsets, e.g. one inside a PKCS#7 blob of a larger file. */
export const x509CertAt = (d: Uint8Array, B: Builder, o: number, end: number) => walkDer(d, B, (a, z) => [a, z], node(d, o, end), true);
