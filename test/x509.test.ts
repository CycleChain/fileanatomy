import { expect, test } from 'bun:test';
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
