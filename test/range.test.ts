import { expect, test } from 'bun:test';
import { FORMATS, parse } from '../src/formats';
import { rangeDetails, readings } from '../src/view/render';

test('readings decode 1–8 bytes in both byte orders', () => {
  expect(readings(new Uint8Array([0xff]), 'en')).toEqual([['u8 LE', '255'], ['i8 LE', '-1']]);
  const r = Object.fromEntries(readings(new Uint8Array([0x01, 0x02, 0x03, 0x04]), 'en'));
  expect(r['u32 LE']).toBe(String(0x04030201));
  expect(r['u32 BE']).toBe(String(0x01020304));
  expect(r['f32 LE']).toBeDefined();
  expect(Object.fromEntries(readings(new Uint8Array(8).fill(0xff), 'en'))['u64 LE']).toBe('18446744073709551615');
  expect(readings(new Uint8Array(8).fill(0xff), 'en').at(-1)).toEqual(['f64 LE', 'NaN (not a number)']);
  expect(readings(new Uint8Array([0, 0, 0x80, 0xff]), 'tr').at(-1)).toEqual(['f32 LE', '-sonsuz']);
  expect(readings(new Uint8Array(9), 'en')).toEqual([]);
  expect(readings(new Uint8Array(0), 'en')).toEqual([]);
});

test('range inspector names bounds, crossed fields and text', async () => {
  const png = FORMATS.find((f) => f.key === 'png')!;
  const b = new Uint8Array(await Bun.file(`samples/${png.sample}`).arrayBuffer());
  const m = parse(b, 'en');
  const html = rangeDetails(m, b, 1, 15, 'en');
  expect(html).toContain('15 byte');
  expect(html).toContain('0x1 – 0xF');
  expect(html).toMatch(/\d+ · .+ → /); // crosses several fields
  expect(html).toContain('PNG'); // text preview of the signature
  expect(rangeDetails(m, b, 12, 15, 'tr')).toContain('Byte aralığı');
});
