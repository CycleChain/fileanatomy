import { describe, expect, test } from 'bun:test';
import { diagnose } from '../src/core/diagnose';
import { translator } from '../src/core/i18n';
import { parse } from '../src/formats';

const file = async (p: string) => new Uint8Array(await Bun.file(p).arrayBuffer());
const first = async (p: string) => {
  const m = parse(await file(p));
  expect(m.fmt).toBe('X.509 / PEM');
  expect(m.err).toBe('');
  expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  return m;
};

test('the key, signature and encryption algorithms are named on the first field', async () => {
  expect((await first('samples/x509/sample.crt')).fields[0]!.val).toBe('EC P-256 key · signed with ECDSA with SHA-256');
  expect((await first('test/fixtures/x509-rsa.der')).fields[0]!.val).toBe('RSA 2048 key · signed with RSA PKCS#1 v1.5 with SHA-384');
  expect((await first('test/fixtures/x509-ed25519.crt')).fields[0]!.val).toBe('Ed25519 key · signed with Ed25519 (EdDSA)');
  expect((await first('test/fixtures/pkcs8-encrypted.pem')).fields[0]!.val).toBe('encrypted with aes-256-cbc (PBKDF2)');
  expect((await first('test/fixtures/rsa-legacy-encrypted.key')).fields[0]!.val).toBe('RSA key · encrypted with AES-256-CBC');
});

test('PEM fields point at the base64 characters that carry them', async () => {
  const b = await file('samples/x509/sample.crt');
  const m = await first('samples/x509/sample.crt');
  const after = m.fields.find((f) => f.name === 'Not after')!;
  // UTCTime value, 13 ASCII bytes, so its characters decode to the date
  const chars = new TextDecoder().decode(b.subarray(after.o, after.o + after.n)).replace(/\s/g, '');
  expect(after.val).toMatch(/^20\d\d-\d\d-\d\d \d\d:\d\d:\d\d UTC$/);
  expect(chars.length).toBeGreaterThan(18);
  expect(m.fields.find((f) => f.name === 'Subject alternative name' && f.k === 'dat')!.val).toBe('DNS:fileanatomy.com, DNS:www.fileanatomy.com');
});

test('a chain of two certificates gives two groups of fields', async () => {
  const one = new TextDecoder().decode(await file('samples/x509/sample.crt'));
  const m = parse(new TextEncoder().encode(one + one));
  expect(m.fields.filter((f) => f.k === 'sig' && f.name.includes('CERTIFICATE')).length).toBe(2);
  expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
});

describe('files as readers accept them', () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  const hex = (s: string) => new Uint8Array(Buffer.from(s.replace(/ /g, ''), 'hex'));
  const pem = (label: string, der: string) => `-----BEGIN ${label}-----\n${Buffer.from(hex(der)).toString('base64')}\n-----END ${label}-----\n`;
  const open = (b: Uint8Array | string) => {
    const x = typeof b === 'string' ? enc(b) : b;
    const m = parse(x);
    const d = diagnose(m, x, translator('en'));
    const tr = parse(x, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(m.fields.map((f) => [f.o, f.n]));
    expect(tr.tour?.map((s) => [s.o, s.n])).toEqual(m.tour?.map((s) => [s.o, s.n]));
    return { m, status: d.status, titles: d.findings.map((f) => f.title), gaps: m.fields.filter((f) => f.k === 'gap').length, say: (m.tour ?? []).map((s) => s.say).join('\n'), val: (n: string) => m.fields.find((f) => f.name === n)?.val };
  };
  /** One DER element from its tag and its parts, all in hex. */
  const el = (tag: string, ...parts: string[]) => {
    const v = parts.join('').replace(/ /g, '');
    const n = v.length / 2;
    return tag + (n < 128 ? '' : '81') + n.toString(16).padStart(2, '0') + v;
  };
  const alg = el('30', '06 03 2B 65 70');
  const spki = el('30', alg, '03 02 00 9D');
  const sig = '03 02 00 11';
  const day = '17 0D 323030313031303030303030 5A';
  const ok = pem('FOO', '30 03 02 01 05');

  test('blank lines and text around the blocks are fields, and the file is healthy', () => {
    for (const s of [ok + '\n', '\n' + ok, ok + '# next\n' + ok, ok + '    Data: x\n'.repeat(40) + ok + 'end']) {
      const r = open(s);
      expect([r.m.fmt, r.gaps, r.status]).toEqual(['X.509 / PEM', 0, 'healthy']);
    }
    expect(open(ok + '# next\n' + ok).val('Text outside the blocks')).toBe('# next');
    expect(open(ok + '# next\n' + ok).say).toContain('Skip the text outside the blocks');
    expect(open(ok + '\n').val('Blank lines')).toBeDefined();
  });

  test('a damaged BEGIN line and binary data after the last block are not passed off as text', () => {
    expect(open(ok + ok.replace('FOO-----', 'FOO---')).status).toBe('suspicious');
    expect(open(new Uint8Array([...enc(ok), ...new Uint8Array(300).fill(1)])).status).toBe('suspicious');
  });

  test('bundles of more than 64 blocks are read to the end; past 1,000 the rest is one field', () => {
    const r = open(ok.repeat(65));
    expect([r.gaps, r.status, r.m.fields.filter((f) => f.name.startsWith('PEM begin')).length]).toEqual([0, 'healthy', 65]);
    const big = open(ok.repeat(1003));
    expect([big.gaps, big.status]).toEqual([0, 'healthy']);
    expect(big.m.fields.at(-1)!.name).toBe('More PEM blocks');
    expect(big.m.fields.at(-1)!.n).toBe(3 * ok.length);
  });

  test('text before the first BEGIN line does not hide a PEM file', () => {
    const key = pem('PUBLIC KEY', '30 2A 30 05 06 03 2B 65 70 03 21 00' + '9D'.repeat(32));
    const r = open('# Issuer: CN=Test\n# Serial: 1\n' + key);
    expect([r.m.fmt, r.gaps, r.status]).toEqual(['X.509 / PEM', 0, 'healthy']);
    expect(r.say).toContain('Skip the text before the first BEGIN line');
    expect(open('0 leading digit\n' + key).m.fmt).toBe('X.509 / PEM');
    expect(open('see ' + key).m.fmt).toBe('Unknown');
    expect(open('# note\n' + ok).m.fmt).toBe('Unknown');
    expect(open('const ca = `\n' + key + '`;\n').m.fmt).toBe('Unknown');
    const line = 'A'.repeat(64) + '\n';
    expect(open('# cut\n-----BEGIN CERTIFICATE-----\n' + line.repeat(3) + 'AAAA').status).toBe('broken');
    expect(open('<a>\n' + key).m.fmt).toBe('Unknown');
  });

  test('DER v1 certificates, requests and public keys are recognised; a CRL is not', async () => {
    const key = open(hex('30 2A 30 05 06 03 2B 65 70 03 21 00' + '9D'.repeat(32)));
    expect([key.m.fmt, key.gaps, key.status]).toEqual(['X.509 / PEM', 0, 'healthy']);
    expect(key.m.fields[0]!.val).toBe('Ed25519 key');
    const csr = Buffer.from((await Bun.file('samples/x509/presets/request.csr').text()).replace(/-----[^-]+-----|\s/g, ''), 'base64');
    const q = open(new Uint8Array(csr));
    expect([q.m.fmt, q.gaps, q.status]).toEqual(['X.509 / PEM', 0, 'healthy']);
    expect(q.say).toContain('certificationRequestInfo');
    const v1 = open(hex(el('30', el('30', '02 01 07', alg, '30 00', el('30', day, day), '30 00', spki), alg, sig)));
    expect([v1.m.fmt, v1.gaps, v1.status]).toEqual(['X.509 / PEM', 0, 'healthy']);
    expect(v1.say).toContain('so the version is v1');
    expect(open(hex(el('30', el('30', '02 01 01', alg, '30 00', day, day), alg, sig))).m.fmt).toBe('Unknown');
  });

  test('a certificate or key whose body is not DER is flagged; OpenSSH keys, CMS and unknown labels are not', () => {
    const r = open('-----BEGIN CERTIFICATE-----\nJust bad cert data\n-----END CERTIFICATE-----\n');
    expect(r.titles).toEqual(['Unexpected value: Base64 body (CERTIFICATE)']);
    expect(r.val('Base64 body')).toContain('bad ASN.1 length');
    for (const l of ['OPENSSH PRIVATE KEY', 'CMS', 'FOO']) expect(open(pem(l, '6F 70 65 6E 73 73 68 2D 6B 65 79 2D 76 31 00')).status).toBe('healthy');
  });

  test('raw key bytes are not read as nested ASN.1 by chance', () => {
    const ed = open(pem('PUBLIC KEY', '30 43 30 05 06 03 2B 65 71 03 3A 00 FA 37' + '9D'.repeat(55)));
    expect([ed.gaps, ed.status]).toEqual([0, 'healthy']);
    expect(ed.val('BIT STRING')).toContain('57 byte');
    const ec = open(pem('PUBLIC KEY', '30 59 30 13 06 07 2A 86 48 CE 3D 02 01 06 08 2A 86 48 CE 3D 03 01 07 03 42 00 04 3F' + '11'.repeat(63)));
    expect(ec.val('OCTET STRING')).toBeUndefined();
    // looks like SEQUENCE { … } from outside, but its inner element runs past the end
    const seq = open(pem('PUBLIC KEY', '30 0F 30 05 06 03 2B 65 71 03 06 00 30 03 02 7F 01'));
    expect([seq.gaps, seq.val('BIT STRING')]).toEqual([0, '30:03:02:7F:01 · 5 byte']);
  });

  test('OpenPGP armour gets its name, and an OpenSSH key is not called DER', () => {
    const pgp = '-----BEGIN PGP SIGNATURE-----\n\niQEz\n=abcd\n-----END PGP SIGNATURE-----\n';
    expect(open(pgp).m.fmt).toBe('OpenPGP armour');
    expect(open('Hello\n' + pgp).m.fmt).toBe('Unknown');
    const ssh = open('-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEA\n-----END OPENSSH PRIVATE KEY-----\n');
    expect(ssh.say).toContain('openssh-key-v1');
    expect(ssh.say).not.toMatch(/holds DER|Each DER|first DER|ASN\.1/);
    expect(JSON.stringify(ssh.m.fields)).not.toContain('ASN.1');
  });

  test('alternative names: directory names, other names, registered IDs and IPv6', () => {
    const ext = (v: string) => {
      const list = el('A3', el('30', el('30', '06 03 55 1D 11', el('04', v))));
      const tbs = el('30', 'A0 03 02 01 02', '02 01 07', alg, '30 00', el('30', day, day), '30 00', spki, list);
      return open(pem('CERTIFICATE', el('30', tbs, alg, sig))).m.fields.find((f) => f.name === 'Subject alternative name' && f.k === 'dat')?.val;
    };
    expect(ext('30 24 A4 10 30 0E 31 0C 30 0A 06 03 55 04 03 0C 03 61 62 63 87 10' + '00'.repeat(15) + '01')).toBe('dirName:CN = abc, IP:0:0:0:0:0:0:0:1');
    expect(ext('30 13 A0 0A 06 03 2A 03 04 A0 03 0C 01 61 88 02 2A 03 82 01 61')).toBe('otherName:1.2.3.4 (3 byte), registeredID:1.2.3, DNS:a');
  });

  test('bytes after the first DER element of a block are mapped', () => {
    const r = open(pem('FOO', '30 03 02 01 05 30 00'));
    expect([r.gaps, r.titles]).toEqual([0, ['Unexpected value: Trailing data (FOO)']]);
    const cert = '30 02 30 00';
    const trusted = open(pem('TRUSTED CERTIFICATE', cert + '30 0C 30 0A 06 08 2B 06 01 05 05 07 03 01'));
    expect([trusted.gaps, trusted.status]).toEqual([0, 'healthy']);
    expect(trusted.m.groups.map((g) => g.name)).toContain('OpenSSL trust settings');
    expect(trusted.m.fields.some((f) => String(f.val).startsWith('serverAuth'))).toBe(true);
    expect(open(pem('TRUSTED CERTIFICATE', cert + '30 7F')).gaps).toBe(0);
  });

  test('a BEGIN line without its END line is flagged, and many of them cost no time', () => {
    const line = '-----BEGIN CERTIFICATE-----\n';
    const b = new TextEncoder().encode(line.repeat(100000) + '-----END CERTIFICATE-----\n');
    const start = performance.now();
    const m = parse(b);
    expect(performance.now() - start).toBeLessThan(500);
    expect(m.fields[0]).toMatchObject({ bad: 'value', val: 'CERTIFICATE · END line missing' });
    expect(m.err).toContain('1000');
  });

  test('a label with a number sign opens a block', () => {
    const pem = 'text\n-----BEGIN PKCS #7 SIGNED DATA-----\nMAA=\n-----END PKCS #7 SIGNED DATA-----\n';
    const m = parse(new TextEncoder().encode(pem));
    expect(m.fmt).toBe('X.509 / PEM');
    expect(m.fields.filter((f) => f.k === 'gap')).toEqual([]);
    expect(m.fields.at(-1)?.name).toBe('PEM end');
  });
});
