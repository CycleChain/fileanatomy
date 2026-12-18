import { describe, expect, test } from 'bun:test';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/x509/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const says = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
/** PEM armour around DER bytes, 64 characters a line. */
const pem = (label: string, der: number[] | Uint8Array) =>
  new TextEncoder().encode(`-----BEGIN ${label}-----\n${Buffer.from(der).toString('base64').replace(/.{64}/g, '$&\n').replace(/\n?$/, '\n')}-----END ${label}-----\n`);

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(0);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|Infinity|\[object/);
  }
}

describe('X.509 read-order tour', () => {
  test('sample PEM: armour, base64, the DER length, tbsCertificate field by field, the extensions, the signature, the END line', () => {
    const b = load('sample.crt');
    expect(at(b)).toEqual([
      [0, 28], [0x1c, 748], [0x1c, 6], [0x22, 5], [0x27, 7], [0x2e, 13], [0x3b, 16], [0x4b, 87], [0xa5, 20], [0xb9, 20], [0xcd, 87], [0x124, 31], [0x143, 92],
      [0x19f, 9], [0x1a8, 18], [0x1ba, 22], [0x1d0, 42], [0x1fa, 66], [0x23c, 43], [0x267, 44], [0x293, 16], [0x2a3, 101], [0x308, 26],
    ]);
    const s = says(b);
    expect(s[1]).toContain('736 characters');
    expect(s[1]).toContain('give 552 bytes');
    expect(s[2]).toContain('the length byte 0x82 is long form: its low 7 bits say 2 length bytes follow, 02 24 = 548');
    expect(s[3]).toContain('covers exactly its DER bytes, 0x4 to 0x1D1');
    expect(s[4]).toContain('2, meaning v3');
    expect(s[5]).toContain('1F:2E:3D:4C:5B:6A:79:80');
    expect(s[7]).toContain('3 RDN sets');
    expect(s[7]).toContain('C = TR, O = File Anatomy, CN = fileanatomy.com');
    expect(s[8]).toContain('“261210213617Z”. The two-digit year 26 is below 50, so it means 2026 (RFC 5280): 2026-12-10 21:36:17 UTC');
    expect(s[10]).toContain('so the certificate is self-issued');
    expect(s[11]).toContain('ecPublicKey (1.2.840.10045.2.1), with parameter prime256v1 (P-256)');
    expect(s[12]).toContain('0x04, marks an uncompressed point: X and Y of 32 bytes each');
    expect(s[13]).toContain('6 in a SEQUENCE of 174 bytes');
    expect(s[14]).toBe('Read the extension Basic constraints (2.5.29.19), critical: CA: FALSE.');
    expect(s[17]).toContain('DNS:fileanatomy.com, DNS:www.fileanatomy.com');
    expect(s[20]).toContain('equal the copy inside tbsCertificate');
    expect(s[21]).toContain('then 71 bytes of signature');
    expect(s[21]).toContain('r (33 bytes) and s (32 bytes)');
    expect(s[21]).toContain('this page does not check it');
    expect(s[22]).toContain('“-----END CERTIFICATE-----” at 0x308');
    same(b);
  });

  test('DER RSA certificate: file offsets are DER offsets, the modulus and exponent, and the signature is the last move', () => {
    const b = load('presets/rsa.der');
    expect(at(b)).toEqual([[0, 4], [4, 4], [8, 5], [0xd, 22], [0x23, 15], [0x32, 68], [0x78, 15], [0x87, 15], [0x96, 68], [0xda, 19], [0xed, 275], [0x200, 4], [0x204, 31], [0x223, 16], [0x233, 14], [0x241, 32], [0x261, 15], [0x270, 261]]);
    const s = says(b);
    expect(s[0]).toContain('03 71 = 881');
    expect(s[3]).toContain('Read the serial number at 0xD: an INTEGER of 20 bytes');
    expect(s[10]).toContain('the modulus, 2048 bits, and the public exponent 65537');
    expect(s[13]).toContain('Key usage (2.5.29.15), critical: digitalSignature, keyEncipherment');
    expect(s[17]).toContain('then 256 bytes of signature');
    expect(s[17]).not.toContain('r (');
    same(b);
  });

  test('chain: the first certificate in full, the CA in one step that links it to the leaf', () => {
    const b = load('presets/chain.pem');
    const t = at(b);
    expect(t.length).toBe(21);
    expect(t.at(-2)).toEqual([0x29a, 26]);
    expect(t.at(-1)).toEqual([0x2b4, 684]);
    expect(last(b)).toContain('PEM block 2 at 0x2B4: CERTIFICATE, 465 bytes of DER');
    expect(last(b)).toContain('CN = File Anatomy Demo CA; issuer');
    expect(last(b)).toContain('byte for byte the issuer of block 1');
    expect(last(b)).toContain('it is self-issued');
    expect(says(b)[10]).not.toContain('self-issued');
    same(b);
  });

  test('CSR: certificationRequestInfo, the extensionRequest, and a signature made with the key inside the request', () => {
    const b = load('presets/request.csr');
    expect(at(b)).toEqual([[0, 36], [0x24, 415], [0x24, 6], [0x2a, 8], [0x32, 91], [0x8d, 32], [0xad, 92], [0x109, 69], [0x14e, 16], [0x15e, 101], [0x1c3, 34]]);
    const s = says(b);
    expect(s[0]).toContain('a PKCS#10 certificate request');
    expect(s[3]).toContain('213 bytes, and read its version: 0, meaning v1');
    expect(s[7]).toContain('1 attribute, extensionRequest (Subject alternative name)');
    expect(s[9]).toContain('with the public key inside the request');
    expect(s[9]).toContain('certificationRequestInfo, 0x4 to 0xDB');
    same(b);
  });

  test('PKCS#8 Ed25519 key: version, algorithm, the wrapped private key, and no key bytes in the sentences', () => {
    const b = load('presets/ed25519.key');
    expect(at(b)).toEqual([[0, 28], [0x1c, 65], [0x1c, 3], [0x1f, 4], [0x23, 9], [0x2c, 49], [0x5d, 26]]);
    const s = says(b);
    expect(s[2]).toContain('the length byte 0x2E is below 0x80, a short-form length of 46');
    expect(s[3]).toContain('0, meaning v1');
    expect(s[4]).toContain('Ed25519 (1.3.101.112)');
    expect(s[5]).toContain('34 bytes. It wraps another OCTET STRING of 32 bytes');
    const der = Buffer.from(new TextDecoder().decode(b).split('\n')[1]!, 'base64');
    const seed = Array.from(der.subarray(16, 20), (x) => x.toString(16).padStart(2, '0').toUpperCase()).join(':');
    for (const x of [...s, ...tour(b, 'tr').map((y) => y.say)]) expect(x).not.toContain(seed);
    same(b);
  });

  test('cut files: inside the BEGIN line, inside the base64, inside the DER, and DER with bytes after it', () => {
    const crt = load('sample.crt');
    const begin = crt.slice(0, 20);
    expect(at(begin)).toEqual([[0, 20]]);
    expect(last(begin)).toContain('no complete “-----BEGIN LABEL-----” line');
    same(begin);

    const body = crt.slice(0, 400);
    expect(at(body)).toEqual([[0, 28], [0x1c, 372], [0x1c, 6], [0x18f, 1]]);
    expect(says(body)[2]).toContain('would run to 0x227, but the DER has only 275 bytes: it is cut');
    expect(last(body)).toContain('The file ends at 0x190 with no END line for CERTIFICATE');
    same(body);

    const der = load('presets/rsa.der');
    const cut = der.slice(0, 600);
    expect(at(cut)).toEqual([[0, 4]]);
    expect(last(cut)).toContain('would run to 0x374, but the DER has only 600 bytes');
    same(cut);

    const extra = new Uint8Array([...der, 1, 2, 3]);
    expect(at(extra).at(-1)).toEqual([der.length, 3]);
    expect(last(extra)).toContain('the 3 bytes after it are not part of it');
    same(extra);

    const chain = load('presets/chain.pem').slice(0, 900);
    expect(last(chain)).toContain('does not decode as far as the subject');
    expect(last(chain)).toContain('It has no END line');
    same(chain);
  });

  test('damaged DER: a broken inner length, a non-SEQUENCE start, indefinite and oversized lengths', () => {
    const der = load('presets/rsa.der');
    const bad = der.slice();
    bad[0x33] = 0x7f; // the issuer Name’s length now runs past tbsCertificate
    expect(at(bad)).toEqual([[0, 4], [4, 605]]);
    expect(last(bad)).toContain('Read on inside tbsCertificate');
    same(bad);

    const notSeq = pem('CERTIFICATE', [0x31, 3, 2, 1, 0]);
    expect(says(notSeq)[2]).toContain('not 0x30 (SEQUENCE)');
    same(notSeq);
    const indef = pem('CERTIFICATE', [0x30, 0x80, 0, 0]);
    expect(says(indef)[2]).toContain('indefinite length, which DER forbids');
    same(indef);
    const huge = pem('CERTIFICATE', [0x30, 0x84, 0xff, 0xff, 0xff, 0xff, 0x30, 0]);
    expect(says(huge)[2]).toContain('FF FF FF FF = 4294967295');
    expect(says(huge)[2]).toContain('it is cut');
    same(huge);
    const empty = pem('CERTIFICATE', [0x30, 0]);
    expect(says(empty)[2]).toContain('a short-form length of 0. Its value is empty.');
    expect(says(empty)[3]).toContain('holds no tbsCertificate');
    same(empty);
  });

  test('times: a two-digit year of 50 or more is 19YY, and GeneralizedTime from 2050 on', () => {
    const der = load('presets/rsa.der');
    const old = der.slice();
    old[0x7a] = 0x39; // notBefore “26…” becomes “96…”
    expect(says(old)[6]).toContain('The two-digit year 96 is 50 or more, so it means 1996 (RFC 5280): 1996-12-11 01:51:33 UTC');
    same(old);

    // notAfter at 0x87 becomes a 17-byte GeneralizedTime; the three lengths around it grow by 2
    const gt = new Uint8Array([...der.subarray(0, 0x87), 0x18, 0x0f, ...new TextEncoder().encode('20510101000000Z'), ...der.subarray(0x96)]);
    gt[3] += 2;
    gt[7] += 2;
    gt[0x77] += 2;
    const s = says(gt);
    expect(s[7]).toContain('GeneralizedTime (0x18) “20510101000000Z”, a four-digit year, which RFC 5280 requires from 2050 on: 2051-01-01 00:00:00 UTC');
    expect(at(gt).at(-1)![0]).toBe(0x272);
    same(gt);
  });

  test('legacy encrypted and PKCS#8 encrypted keys stop where the password is needed', () => {
    const legacy = new Uint8Array(readFileSync('test/fixtures/rsa-legacy-encrypted.key'));
    expect(at(legacy).length).toBe(4);
    expect(says(legacy)[1]).toContain('encrypted with AES-256-CBC. Without the password');
    same(legacy);
    const p8 = new Uint8Array(readFileSync('test/fixtures/pkcs8-encrypted.pem'));
    expect(says(p8)[3]).toContain('an algorithm: PBES2');
    same(p8);
  });

  test('a long run of PEM blocks ends in one summary step inside the cap', () => {
    const one = new TextDecoder().decode(load('sample.crt'));
    const b = new TextEncoder().encode(one.repeat(12));
    const t = tour(b);
    expect(t.length).toBe(23 + 6 + 1);
    expect(t.at(-1)!.o + t.at(-1)!.n).toBe(b.length);
    expect(t.at(-1)!.say).toContain('5 more PEM blocks follow');
    expect(t[23]!.say).toContain('Its subject is byte for byte the issuer of block 1');
    same(b);
  });

  describe('hostile and unusual DER', () => {
    const len = (n: number) => (n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]);
    const tlv = (tag: number, ...p: number[][]) => [tag, ...len(p.flat().length), ...p.flat()];
    /** The sample certificate’s DER, split into its tbsCertificate fields and the two signature parts. */
    const der = Array.from(Buffer.from(new TextDecoder().decode(load('sample.crt')).replace(/-----[^-]+-----|\s/g, ''), 'base64'));
    const kids = (a: number, z: number) => {
      const out: number[][] = [];
      for (let p = a; p < z; ) {
        const h = der[p + 1]! < 0x80 ? 2 : 2 + (der[p + 1]! & 0x7f);
        const n = h === 2 ? der[p + 1]! : der.slice(p + 2, p + h).reduce((x, y) => x * 256 + y, 0);
        out.push(der.slice(p, p + h + n));
        p += h + n;
      }
      return out;
    };
    const [sa, sv] = kids(4 + 462, der.length);
    const [ver, serial, alg, iss, val, sub, spki, ext] = kids(8, 4 + 462);
    const cert = (tbs: number[][], tail = [sa!, sv!]) => tlv(0x30, tlv(0x30, ...tbs), ...tail);
    const base = [ver!, serial!, alg!, iss!, val!, sub!, spki!];

    test('the split matches the sample, so the cases below change one thing each', () => {
      expect(cert([...base, ext!])).toEqual(der);
    });

    test('a PEM block holding a bare OID, as EC PARAMETERS does, is read, not rejected', () => {
      const b = pem('EC PARAMETERS', [0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07]);
      expect(says(b)[2]).toBe('Read the OBJECT IDENTIFIER at DER offset 0x0, 8 bytes: prime256v1 (P-256).');
      expect(says(b).join(' ')).not.toContain('rejects');
      same(b);
    });

    test('tagged junk in tbsCertificate stops the walk in one step instead of filling the cap', () => {
      const b = pem('CERTIFICATE', cert([...base, ...Array.from({ length: 50 }, () => [0x85, 1, 1]), ext!]));
      expect(tour(b).length).toBe(15);
      expect(says(b)[13]).toContain('Read the [5] element at DER offset 0x11E, 1 byte: tbsCertificate has no such field in RFC 5280');
      expect(last(b)).toContain('-----END CERTIFICATE-----');
      same(b);
      const uids = pem('CERTIFICATE', cert([...base, ...Array.from({ length: 30 }, () => [0x81, 1, 0]), ext!]));
      expect(says(uids)[13]).toContain('Skip the [1] issuerUniqueID');
      expect(says(uids)[17]).toContain('27 more tagged elements follow');
      expect(says(uids).at(-2)).toContain('Read signatureValue');
      same(uids);
    });

    test('a second [3] and a primitive [3] are named for what they are', () => {
      const two = pem('CERTIFICATE', cert([...base, ext!, ext!]));
      expect(says(two)[20]).toContain('Read a second [3] at DER offset 0x1D2: RFC 5280 allows one extensions field');
      expect(tour(two).length).toBe(22);
      same(two);
      const prim = pem('CERTIFICATE', cert([...base, [0x83, ...ext!.slice(1)]]));
      expect(says(prim)[13]).toContain('Read the [3] tag 0x83 at DER offset 0x11E: it is primitive');
      same(prim);
    });

    test('a missing signature is still the last move, in DER and in PEM', () => {
      const d = new Uint8Array(cert([...base, ext!], []));
      expect(at(d).at(-1)).toEqual([d.length - 1, 1]);
      expect(last(d)).toContain('The certificate ends at 0x1D2 with no signatureAlgorithm after tbsCertificate');
      same(d);
      const p = pem('CERTIFICATE', cert([...base, ext!], []));
      expect(says(p).at(-2)).toContain('with no signatureAlgorithm after tbsCertificate');
      same(p);
      const noValue = new Uint8Array(cert([...base, ext!], [sa!]));
      expect(last(noValue)).toContain('No signatureValue BIT STRING follows at 0x1DE');
      same(noValue);
      const notBits = new Uint8Array(cert([...base, ext!], [sa!, [0x04, 1, 0]]));
      expect(last(notBits)).toContain('Read signatureValue at 0x1DE: tag 0x4 is not a BIT STRING');
      same(notBits);
    });

    test('a field with the wrong type is named, not called missing', () => {
      const b = pem('CERTIFICATE', cert([ver!, [0x04, 2, 1, 2], alg!, iss!, val!, sub!, spki!, ext!]));
      expect(says(b)[5]).toBe('Read the serial number at DER offset 0xD: tag 0x4 is not the type RFC 5280 requires there, so a reader rejects the certificate.');
      expect(tour(b).length).toBe(7);
      same(b);
    });

    test('times: a wrong tag stops the walk, and GeneralizedTime before 2050 does not conform', () => {
      const bad = pem('CERTIFICATE', cert([ver!, serial!, alg!, iss!, tlv(0x30, [0x04, 1, 1], [0x04, 1, 2]), sub!, spki!, ext!]));
      expect(says(bad)[8]).toContain('so a reader rejects the certificate');
      expect(says(bad)[9]).toContain('-----END CERTIFICATE-----');
      same(bad);
      const enc = (s: string) => Array.from(new TextEncoder().encode(s));
      const gt = pem('CERTIFICATE', cert([ver!, serial!, alg!, iss!, tlv(0x30, tlv(0x18, enc('20300101000000Z')), tlv(0x18, enc('20510101000000Z'))), sub!, spki!, ext!]));
      expect(says(gt)[8]).toContain('2030-01-01 00:00:00 UTC. RFC 5280 requires UTCTime for dates before 2050, so this encoding does not conform.');
      expect(says(gt)[9]).toContain('which RFC 5280 requires from 2050 on: 2051-01-01');
      same(gt);
    });

    test('a long-form length that fits in short form is called out', () => {
      const b = pem('CERTIFICATE', [0x30, 0x81, 0x03, 0x02, 0x01, 0x00]);
      expect(says(b)[2]).toContain('03 = 3, longer than needed, which DER forbids (X.690 10.1)');
      same(b);
      expect(says(load('sample.crt'))[2]).not.toContain('longer than needed');
    });

    test('one leftover is singular: 11 extensions, 9 top-level parts', () => {
      const inner = ext!.slice(6); // after the [3] and SEQUENCE headers: six extensions, the last 33 bytes long
      const eleven = pem('CERTIFICATE', cert([...base, tlv(0xa3, tlv(0x30, inner, inner.slice(0, inner.length - 33)))]));
      expect(says(eleven).join('\n')).toContain('1 more extension follows up to');
      same(eleven);
      const nine = pem('PUBLIC KEY', tlv(0x30, ...Array.from({ length: 9 }, () => [0x05, 0])));
      expect(says(nine).at(-2)).toContain('1 more element follows up to 0x14.');
      same(nine);
    });
  });

  test('a chain block’s name match is what a reader follows, not a checked signature; an encrypted later block is not read as DER', () => {
    const chain = load('presets/chain.pem');
    expect(last(chain)).toContain('so a chain reader checks block 1’s signature with its public key; this page does not.');
    const legacy = new TextDecoder().decode(readFileSync('test/fixtures/rsa-legacy-encrypted.key'));
    const b = new TextEncoder().encode(new TextDecoder().decode(load('sample.crt')) + legacy);
    expect(last(b)).toContain('PEM block 2 at 0x322: RSA PRIVATE KEY, encrypted with AES-256-CBC; without the password its DER cannot be read.');
    same(b);
  });
});
