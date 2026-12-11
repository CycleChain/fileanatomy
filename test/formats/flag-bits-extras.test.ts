import { describe, expect, test } from 'bun:test';
import { parse } from '../../src/formats';
import { mp3 } from '../../src/formats/mp3';
import { expectCoverage, field, run } from '../helpers';

describe('flag bits: ID3v2.2 header, X.509 key usage', () => {
  test('ID3v2.2 flags bit 6 is compression, and frames are still mapped', () => {
    const body = [0, ...Buffer.from('Hi')];
    const frame = [...Buffer.from('TT2'), 0, 0, body.length, ...body];
    const b = Uint8Array.from([...Buffer.from('ID3'), 2, 0, 0x40, 0, 0, 0, frame.length, ...frame]);
    const m = run(mp3, b);
    expectCoverage(m, b.length);
    const f = field(m, 'Flags')!;
    expect(f.val).toBe('0x40 · compression');
    expect(f.bits!.map((x) => [x.at, x.name])).toEqual([
      [7, 'Unsynchronisation'],
      [6, 'Compression'],
    ]);
    expect(field(m, 'Extended header')).toBeUndefined();
    expect(field(m, 'Frame ID')?.val).toBe('TT2');
    expect(field(m, 'Frame ID')?.o).toBe(10);
  });

  test('X.509 key usage bits sit on the BIT STRING content bytes only', () => {
    // openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -addext keyUsage=digitalSignature,keyCertSign -outform DER
    const b = Uint8Array.from(
      Buffer.from(
        'MIIBXDCCAQGgAwIBAgIUb/GZENkiWZtnZWewZmIwIEzVeaMwCgYIKoZIzj0EAwIwDTELMAkGA1UEAwwCa3UwHhcNMjYxMjExMDIxMjEyWhcNMjYxMjEyMDIxMjEyWjANMQswCQYDVQQDDAJrdTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABIHfm+x8JW7owwMTkK/tMUicd5YUNj2d/CVcHi+Ru0EY8CUUuU1bAlvQYWNtsUMqUoefK5Ry0qCWhwEXxjUExMyjPzA9MB0GA1UdDgQWBBSOOAKzDlZFz8lQKaA4iLcU5qksbzAPBgNVHRMBAf8EBTADAQH/MAsGA1UdDwQEAwIChDAKBggqhkjOPQQDAgNJADBGAiEAobhasf9Vg8ut+7HmSZlvnJl3yxjfkXQ+cm5u9eTe/ggCIQCpSyzJBNSJdjLHs7ZpleP6F1cAI7Izi6NMIJcFJ6yGig==',
        'base64',
      ),
    );
    const m = parse(b, 'en');
    expectCoverage(m, b.length);
    expect(m.fields.some((x) => x.k === 'gap')).toBe(false);
    const head = m.fields.find((x) => x.name === 'Key usage' && x.k === 'dat')!;
    expect([head.o, head.n, head.bits]).toEqual([259, 5, undefined]); // 04 04 03 02 02
    const f = m.fields.find((x) => x.name === 'Key usage bits')!;
    expect([f.o, f.n]).toEqual([264, 1]);
    expect(b[f.o]).toBe(0x84);
    const on = f.bits!.filter((x) => (b[f.o]! >> x.at) & 1).map((x) => x.name);
    expect(on).toEqual(['digitalSignature', 'keyCertSign']);
  });
});
