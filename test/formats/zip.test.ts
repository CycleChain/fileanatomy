import { describe, expect, test } from 'bun:test';
import { zipSync } from 'fflate';
import { crc32js } from '../../src/core/bytes';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { zip } from '../../src/formats/zip';
import { expectCoverage, field, run } from '../helpers';

const check = (b: Uint8Array) => diagnose(run(zip, b), b, translator('en'));

/** Little-endian bytes of n, `size` wide. */
const le = (n: number, size: number) => Array.from({ length: size }, (_, i) => Number((BigInt(n) >> BigInt(8 * i)) & 255n));

describe('zip', () => {
  test('a stored entry with a data descriptor is checked against the central directory CRC', () => {
    // as Python's zipfile writes to an unseekable stream: CRC and sizes are 0 in the local header
    const data = new TextEncoder().encode('x'.repeat(120));
    const crc = crc32js(data, 0, data.length);
    const name = [...new TextEncoder().encode('a.txt')];
    const head = [20, 0, 8, 0, 0, 0, 0, 0, 0, 0];
    const lfh = [0x50, 0x4b, 3, 4, ...head, ...le(0, 12), ...le(5, 2), 0, 0, ...name];
    const dd = [0x50, 0x4b, 7, 8, ...le(crc, 4), ...le(120, 4), ...le(120, 4)];
    const cd = [0x50, 0x4b, 1, 2, 20, 3, ...head, ...le(crc, 4), ...le(120, 4), ...le(120, 4), ...le(5, 2), ...le(0, 12), ...le(0, 4), ...name];
    const cdo = lfh.length + 120 + dd.length;
    const eocd = [0x50, 0x4b, 5, 6, 0, 0, 0, 0, 1, 0, 1, 0, ...le(cd.length, 4), ...le(cdo, 4), 0, 0];
    const b = new Uint8Array([...lfh, ...data, ...dd, ...cd, ...eocd]);
    const m = run(zip, b);
    expectCoverage(m, b.length);
    expect(field(m, 'File data')?.val).toBe('120 byte · CRC valid');
    expect(check(b).status).toBe('healthy');
    b[lfh.length] ^= 1;
    expect(field(run(zip, b), 'File data')?.val).toBe('120 byte · CRC MISMATCH');
  });

  test('ZIP64 end records are mapped and their count and offset followed', () => {
    const z = zipSync({ 'a.txt': new TextEncoder().encode('hello') }, { level: 0 });
    const e = z.length - 22;
    const cs = z[e + 12]! | (z[e + 13]! << 8);
    const co = z[e + 16]! | (z[e + 17]! << 8);
    const rec = [0x50, 0x4b, 6, 6, ...le(44, 8), 45, 3, 45, 0, ...le(0, 8), ...le(1, 8), ...le(1, 8), ...le(cs, 8), ...le(co, 8)];
    const loc = [0x50, 0x4b, 6, 7, ...le(0, 4), ...le(e, 8), ...le(1, 4)];
    const eocd = [0x50, 0x4b, 5, 6, 0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, ...le(cs, 4), 0xff, 0xff, 0xff, 0xff, 0, 0];
    const b = new Uint8Array([...z.subarray(0, e), ...rec, ...loc, ...eocd]);
    const m = run(zip, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['Local file · a.txt', 'Central directory · a.txt', 'ZIP64 end of central directory', 'ZIP64 end of central directory locator', 'End of central directory (EOCD)']);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(check(b).status).toBe('healthy');
    expect(run(zip, b, 'tr').groups.map((g) => g.name)).toContain('ZIP64 merkezi dizin sonu bulucusu');
  });
});
