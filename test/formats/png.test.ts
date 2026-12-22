import { describe, expect, test } from 'bun:test';
import { crc32 } from '../../src/core/bytes';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field } from '../helpers';

/** A chunk with its length and CRC. */
const chunk = (type: string, data: number[]) => {
  const b = new Uint8Array(12 + data.length);
  const v = new DataView(b.buffer);
  v.setUint32(0, data.length);
  b.set(new TextEncoder().encode(type), 4);
  b.set(data, 8);
  v.setUint32(8 + data.length, crc32(b, 4, 8 + data.length));
  return [...b];
};
const SIG = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10];
const IHDR = chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
const row = [0, 1, 2, 3, 4];

describe('PNG', () => {
  test('an iOS PNG: CgBI comes first and IDAT holds raw DEFLATE, in the tour and in the fields', () => {
    const b = Uint8Array.from([...SIG, ...chunk('CgBI', [0x50, 0, 0x20, 2]), ...IHDR, ...chunk('IDAT', [...Bun.deflateSync(Uint8Array.from(row))]), ...chunk('IEND', [])]);
    const m = parse(b, 'en');
    expect(m.fmt).toBe(FORMATS.find((f) => f.key === 'png')!.name);
    expectCoverage(m, b.length);
    const say = m.tour!.map((s) => s.say).join('\n');
    expect(say).toContain('Apple’s iOS variant of PNG');
    expect(say).toContain('Read IHDR, which here follows CgBI');
    expect(say).toContain('inflates the raw DEFLATE data');
    expect(say).not.toContain('first chunk');
    expect(say).not.toContain('zlib stream');
    const idat = m.fields.filter((f) => m.groups[f.gi]!.name === 'IDAT chunk');
    expect(idat.some((f) => f.desc.includes('raw DEFLATE'))).toBe(true);
    expect(idat.some((f) => f.desc.includes('(zlib/DEFLATE)'))).toBe(false);
    expect(field(m, 'Colour type')?.val).toBe('6 · RGBA');
    expect(field(m, 'Colour type')?.desc).toContain('BGRA');
    const tr = parse(b, 'tr');
    expect(tr.tour!.map((s) => [s.o, s.n])).toEqual(m.tour!.map((s) => [s.o, s.n]));
    expect(tr.tour!.map((s) => s.say).join('\n')).toContain('ham DEFLATE');
  });
});
