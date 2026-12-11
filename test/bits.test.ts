import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { builder } from '../src/core/model';
import { bitfield, bitOn, flip, intHex, partValue } from '../src/view/bits';
import { details } from '../src/view/render';
import { parseFile } from '../src/formats';
import { field, load } from './helpers';

describe('bit fields', () => {
  test('bits attach to the field added last and survive done()', () => {
    const B = builder(translator('en'));
    B.add(0, 1, 'hdr', 'Flags');
    B.bits([{ at: 0, name: 'A' }]);
    B.add(1, 2, 'hdr', 'Mode');
    B.bits([{ at: 12, w: 4, name: 'Kind', vals: { 3: 'three' } }], false);
    B.add(3, 1, 'dat', 'Plain');
    const { fields } = B.done(new Uint8Array(4));
    expect(fields[0]!.bits).toEqual([{ at: 0, name: 'A' }]);
    expect(fields[0]!.le).toBeUndefined();
    expect(fields[1]!.le).toBe(false);
    expect(fields[2]!.bits).toBeUndefined();
  });

  test('bit positions follow the byte order', () => {
    const be = new Uint8Array([0x30, 0x01]);
    expect(partValue(be, false, { at: 12, w: 4, name: '' })).toBe(3);
    expect(bitOn(be, false, 0)).toBe(true);
    expect(intHex(be, false)).toBe('3001');
    const le = new Uint8Array([0x01, 0x30]);
    expect(partValue(le, true, { at: 12, w: 4, name: '' })).toBe(3);
    expect(intHex(flip(le, true, 8), true)).toBe('3101');
    expect(le[1]).toBe(0x30); // flip copies
  });

  test('the panel draws 8 boxes per byte, MSB first, with parts and their values', () => {
    const f = { o: 0, n: 1, k: 'hdr' as const, name: 'F', val: '', desc: '', gi: 0, bits: [{ at: 4, name: 'Alpha' }] };
    const h = bitfield(f, new Uint8Array([0x10]), new Uint8Array([0x00]), 'en');
    const boxes = [...h.matchAll(/data-at=(\d+) aria-pressed=(\w+)/g)].map((m) => [Number(m[1]), m[2]]);
    expect(boxes.map(([a]) => a)).toEqual([7, 6, 5, 4, 3, 2, 1, 0]);
    expect(boxes.find(([a]) => a === 4)![1]).toBe('true');
    expect(h).toContain('0x10 · 16');
    expect(h).toContain('modified');
    expect(h).toContain('class="bb bp0 bx"');
    expect(h).toContain('class="bb rs"');
    expect(bitfield(f, new Uint8Array([0x10]), new Uint8Array([0x10]), 'tr')).not.toContain('değiştirildi');
    // flips are said through one status line, not by re-reading the panel inside the live #det
    expect(h).toContain('id=bits aria-live=off');
    expect(h).toContain('role=status aria-live=polite');
  });

  test('WebP VP8X flags decode from the sample', async () => {
    const b = await load('sample.webp');
    const { m } = parseFile(b, 'en');
    const fi = m.fields.findIndex((f) => f.name === 'Feature flags');
    const f = field(m, 'Feature flags')!;
    const v = b.subarray(f.o, f.o + f.n);
    const on = Object.fromEntries(f.bits!.map((p) => [p.name, partValue(v, true, p)]));
    expect(on).toEqual({ 'ICC profile': 0, Alpha: 1, Exif: 0, XMP: 1, Animation: 0 }); // the sample carries ALPH and XMP chunks
    expect(f.bits!.map((p) => p.at)).toEqual([5, 4, 3, 2, 1]);
    expect(details(m, b, fi, 'en')).toContain('id=bits');
  });
});
